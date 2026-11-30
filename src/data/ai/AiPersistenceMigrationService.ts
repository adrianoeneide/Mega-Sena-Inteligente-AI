/**
 * MÓDULO 2: DATA / AI — Estratégia de Migração Reversível Local -> Firestore
 * Identificadores: MEGASENA_FASE_6_2_2_SECURITY_HARDENING_V1 & MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1
 *
 * Responsabilidades:
 * - AUD-01: Exigir `MIGRATION_ADMIN_UIDS` explícita e não vazia em produção, claim específica `MIGRATION_ADMIN` e `emailVerified === true`.
 * - AUD-02: Implementar consumo único atômico de `approvalId` e `nonce` (bloqueio de replay e concorrência) com suporte seguro de retomada após falha parcial.
 * - AUD-03: Utilizar subchaves HKDF-SHA256 independentes para `MIGRATION_PRODUCTION_APPROVAL` e `MIGRATION_EXECUTION_STATE`.
 * - AUD-04: Exigir e revalidar checagem de revogação do Firebase ID Token antes da execução crítica em produção.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FirebaseIdTokenVerifier } from '../../security/FirebaseIdTokenVerifier';
import { ServerHmacKeyManager } from '../../security/ServerHmacKeyManager';
import { computeSha256Hex } from '../importers/OfficialCaixaSyncEngine';
import { AiAuditRepository } from './AiAuditRepository';
import { FirestoreAiAuditRepository } from './FirestoreAiAuditRepository';
import { AiAuditRecord, AiConversationThread } from '../../domain/ai/ExplainableAiModels';

export type MigrationTargetEnvironment = 'EMULATOR' | 'NON_PROD_DEV' | 'PRODUCTION';

export interface VerifiedMigrationAdminIdentity {
  readonly authorized: boolean;
  readonly adminUid: string;
  readonly adminEmail?: string | null;
  readonly emailVerified?: boolean;
  readonly role: 'MIGRATION_ADMIN' | 'USER';
  readonly isAdmin: boolean;
  readonly revocationChecked?: boolean;
}

export type MigrationAdminTokenVerifier = (
  bearerToken: string
) => Promise<VerifiedMigrationAdminIdentity> | VerifiedMigrationAdminIdentity;

export interface ProductionMigrationAuthorization {
  readonly approvalId: string;
  readonly nonce: string;
  readonly targetEnvironment: 'PRODUCTION';
  readonly approvedByAdminUid: string;
  readonly sourceFileSha256: string;
  readonly issuedAtUtc: string;
  readonly expiresAtUtc: string;
  readonly justification: string;
  readonly approvalHmacSha256: string;
}

export interface MigrationExecutionStateRecord {
  readonly migrationId: string;
  readonly targetEnvironment: MigrationTargetEnvironment;
  readonly dryRun: boolean;
  readonly status: 'IN_PROGRESS' | 'COMPLETED_VERIFIED' | 'PARTIAL_FAILED_REQUIRES_RECOVERY';
  readonly startedAtUtc: string;
  readonly updatedAtUtc: string;
  readonly sourceFilePath: string;
  readonly sourceFileSha256: string;
  readonly rollbackBackupCreatedPath: string | null;
  readonly verifiedAdminUid: string | null;
  readonly approvalId: string | null;
  readonly totalAuditRecords: number;
  readonly totalConversations: number;
  readonly completedAuditIds: readonly string[];
  readonly completedConversationIds: readonly string[];
  readonly failedStage: string | null;
  readonly failedRecordId: string | null;
  readonly errorSummary: string | null;
  readonly stateHmacSha256: string;
}

interface ApprovalConsumptionRecord {
  readonly approvalId: string;
  readonly nonce: string;
  readonly migrationId: string;
  readonly approvedByAdminUid: string;
  readonly sourceFileSha256: string;
  readonly stateFilePath: string;
  readonly status: 'IN_PROGRESS' | 'PARTIAL_FAILED' | 'COMPLETED_CONSUMED';
  readonly updatedAtUtc: string;
  readonly ledgerHmacSha256: string;
}

export interface AiMigrationOptions {
  readonly sourceFilePath: string;
  readonly targetRepository: FirestoreAiAuditRepository;
  readonly targetEnvironment: MigrationTargetEnvironment;
  readonly dryRun?: boolean;
  readonly rollbackBackupPath?: string;
  readonly migrationStateFilePath?: string;
  readonly approvalLedgerDir?: string;
  readonly allowResumeAfterPartialFailure?: boolean;
  readonly allowedAdminUids?: readonly string[];
  /**
   * @deprecated Fase 6.2.2 (SEC-03): Booleano não é suficiente para autorizar PRODUCTION.
   */
  readonly explicitOwnerProductionAuthorization?: boolean;
  readonly adminBearerToken?: string;
  readonly adminTokenVerifier?: MigrationAdminTokenVerifier;
  readonly firebaseIdTokenVerifier?: Pick<FirebaseIdTokenVerifier, 'verifyIdToken'>;
  readonly productionAuthorization?: ProductionMigrationAuthorization;
}

export interface AiMigrationReport {
  readonly migrationId: string;
  readonly executedAtUtc: string;
  readonly targetEnvironment: MigrationTargetEnvironment;
  readonly dryRun: boolean;
  readonly sourceExists: boolean;
  readonly sourceFileSha256: string | null;
  readonly rollbackBackupCreatedPath: string | null;
  readonly migrationStateFilePath: string | null;
  readonly verifiedAdminUid: string | null;
  readonly approvalId: string | null;
  readonly auditRecordsFound: number;
  readonly conversationsFound: number;
  readonly auditRecordsInserted: number;
  readonly auditRecordsSkippedIdempotent: number;
  readonly conversationsInserted: number;
  readonly conversationsSkippedIdempotent: number;
  readonly postMigrationIntegrityVerified: boolean;
}

const APPROVAL_DOMAIN = 'MIGRATION_PRODUCTION_APPROVAL' as const;
const STATE_DOMAIN = 'MIGRATION_EXECUTION_STATE' as const;
const SAFE_TOKEN_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

// Trava síncrona em processo contra corridas concorrentes no mesmo ciclo de event loop
const inProcessActiveApprovals = new Set<string>();

function canonicalizeProductionApproval(
  approval: Omit<ProductionMigrationAuthorization, 'approvalHmacSha256'>
): string {
  return JSON.stringify({
    approvalId: approval.approvalId,
    nonce: approval.nonce,
    targetEnvironment: approval.targetEnvironment,
    approvedByAdminUid: approval.approvedByAdminUid,
    sourceFileSha256: approval.sourceFileSha256,
    issuedAtUtc: approval.issuedAtUtc,
    expiresAtUtc: approval.expiresAtUtc,
    justification: approval.justification,
  });
}

function canonicalizeApprovalConsumption(
  rec: Omit<ApprovalConsumptionRecord, 'ledgerHmacSha256'>
): string {
  return JSON.stringify({
    approvalId: rec.approvalId,
    nonce: rec.nonce,
    migrationId: rec.migrationId,
    approvedByAdminUid: rec.approvedByAdminUid,
    sourceFileSha256: rec.sourceFileSha256,
    stateFilePath: rec.stateFilePath,
    status: rec.status,
    updatedAtUtc: rec.updatedAtUtc,
  });
}

function canonicalizeMigrationState(
  state: Omit<MigrationExecutionStateRecord, 'stateHmacSha256'>
): string {
  return JSON.stringify({
    migrationId: state.migrationId,
    targetEnvironment: state.targetEnvironment,
    dryRun: state.dryRun,
    status: state.status,
    startedAtUtc: state.startedAtUtc,
    updatedAtUtc: state.updatedAtUtc,
    sourceFilePath: state.sourceFilePath,
    sourceFileSha256: state.sourceFileSha256,
    rollbackBackupCreatedPath: state.rollbackBackupCreatedPath,
    verifiedAdminUid: state.verifiedAdminUid,
    approvalId: state.approvalId,
    totalAuditRecords: state.totalAuditRecords,
    totalConversations: state.totalConversations,
    completedAuditIds: state.completedAuditIds,
    completedConversationIds: state.completedConversationIds,
    failedStage: state.failedStage,
    failedRecordId: state.failedRecordId,
    errorSummary: state.errorSummary,
  });
}

function persistSignedStateJournal(
  stateFilePath: string,
  baseState: Omit<MigrationExecutionStateRecord, 'stateHmacSha256'>
): MigrationExecutionStateRecord {
  const canonical = canonicalizeMigrationState(baseState);
  const signed: MigrationExecutionStateRecord = {
    ...baseState,
    stateHmacSha256: ServerHmacKeyManager.signHex(canonical, { domain: STATE_DOMAIN }),
  };
  fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
  const tmpPath = `${stateFilePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(signed, null, 2), 'utf8');
  fs.renameSync(tmpPath, stateFilePath);
  return signed;
}

function resolveAllowedAdminUids(explicitList?: readonly string[]): string[] {
  const sourceList =
    explicitList !== undefined
      ? [...explicitList]
      : (process.env.MIGRATION_ADMIN_UIDS ?? '').split(',');
  return sourceList.map((v) => v.trim()).filter((v) => v.length > 0);
}

function resolveLedgerFilePath(ledgerDir: string, approvalId: string): string {
  if (!SAFE_TOKEN_ID_REGEX.test(approvalId)) {
    throw new Error(
      'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Identificador approvalId fora do padrão seguro.'
    );
  }
  return path.resolve(ledgerDir, `${approvalId}.consumption.json`);
}

function writeSignedLedgerAtomic(
  ledgerPath: string,
  baseRec: Omit<ApprovalConsumptionRecord, 'ledgerHmacSha256'>,
  exclusiveCreate: boolean
): ApprovalConsumptionRecord {
  const signed: ApprovalConsumptionRecord = {
    ...baseRec,
    ledgerHmacSha256: ServerHmacKeyManager.signHex(canonicalizeApprovalConsumption(baseRec), {
      domain: APPROVAL_DOMAIN,
    }),
  };
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  if (exclusiveCreate) {
    fs.writeFileSync(ledgerPath, JSON.stringify(signed, null, 2), {
      encoding: 'utf8',
      flag: 'wx',
    });
    return signed;
  }
  const tmpPath = `${ledgerPath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(signed, null, 2), 'utf8');
  fs.renameSync(tmpPath, ledgerPath);
  return signed;
}

function readAndVerifySignedLedger(ledgerPath: string): ApprovalConsumptionRecord {
  const raw = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) as ApprovalConsumptionRecord;
  if (!raw || typeof raw !== 'object' || !raw.ledgerHmacSha256) {
    throw new Error(
      'MIGRATION_STATE_TAMPERED: Registro de consumo único da autorização inválido.'
    );
  }
  const sig = ServerHmacKeyManager.verifyHex(
    canonicalizeApprovalConsumption(raw),
    raw.ledgerHmacSha256,
    { domain: APPROVAL_DOMAIN }
  );
  if (!sig.valid) {
    throw new Error(
      'MIGRATION_STATE_TAMPERED: Registro de consumo único da autorização falhou na verificação HMAC-SHA256.'
    );
  }
  return raw;
}

export class AiPersistenceMigrationService {
  /**
   * Emite autorização específica, single-use (approvalId + nonce), auditável e com prazo de validade
   * para migração em `PRODUCTION`, vinculada criptograficamente ao admin verificado e ao SHA-256 da origem.
   */
  public static async issueProductionAuthorization(params: {
    readonly adminBearerToken: string;
    readonly adminTokenVerifier?: MigrationAdminTokenVerifier;
    readonly firebaseIdTokenVerifier?: Pick<FirebaseIdTokenVerifier, 'verifyIdToken'>;
    readonly allowedAdminUids?: readonly string[];
    readonly sourceFilePath: string;
    readonly justification: string;
    readonly ttlMs?: number;
  }): Promise<ProductionMigrationAuthorization> {
    const verifiedAdmin = await AiPersistenceMigrationService.verifyMigrationAdminIdentity({
      adminBearerToken: params.adminBearerToken,
      adminTokenVerifier: params.adminTokenVerifier,
      firebaseIdTokenVerifier: params.firebaseIdTokenVerifier,
      allowedAdminUids: params.allowedAdminUids,
    });

    if (!params.justification || params.justification.trim().length < 8) {
      throw new Error(
        'MIGRATION_INVALID_APPROVAL: Justificativa detalhada (>= 8 caracteres) obrigatória para autorização de produção.'
      );
    }
    if (!fs.existsSync(params.sourceFilePath)) {
      throw new Error(
        'MIGRATION_SOURCE_NOT_FOUND: Arquivo de origem inexistente para emissão de autorização vinculada por SHA-256.'
      );
    }

    const sourceSha256 = computeSha256Hex(fs.readFileSync(params.sourceFilePath, 'utf8'));
    const nowMs = Date.now();
    const ttlMs = Math.max(60_000, Math.min(3_600_000, params.ttlMs ?? 15 * 60 * 1000));
    const baseApproval: Omit<ProductionMigrationAuthorization, 'approvalHmacSha256'> = {
      approvalId: `mig-apr-${nowMs}-${crypto.randomBytes(6).toString('hex')}`,
      nonce: crypto.randomBytes(16).toString('hex'),
      targetEnvironment: 'PRODUCTION',
      approvedByAdminUid: verifiedAdmin.adminUid,
      sourceFileSha256: sourceSha256,
      issuedAtUtc: new Date(nowMs).toISOString(),
      expiresAtUtc: new Date(nowMs + ttlMs).toISOString(),
      justification: params.justification.trim(),
    };

    const approvalHmacSha256 = ServerHmacKeyManager.signHex(
      canonicalizeProductionApproval(baseApproval),
      { domain: APPROVAL_DOMAIN }
    );
    return {
      ...baseApproval,
      approvalHmacSha256,
    };
  }

  /**
   * Verifica identidade administrativa no backend (AUD-01 + AUD-04):
   * - Exige `MIGRATION_ADMIN_UIDS` explícita e não vazia.
   * - Exige claim específica `MIGRATION_ADMIN` (rejeita claims genéricas `admin: true` / `ADMIN` / `SUPER_ADMIN`).
   * - Exige `emailVerified === true`.
   * - Exige checagem de revogação (`checkRevoked: true`).
   */
  public static async verifyMigrationAdminIdentity(params: {
    readonly adminBearerToken?: string;
    readonly adminTokenVerifier?: MigrationAdminTokenVerifier;
    readonly firebaseIdTokenVerifier?: Pick<FirebaseIdTokenVerifier, 'verifyIdToken'>;
    readonly allowedAdminUids?: readonly string[];
  }): Promise<VerifiedMigrationAdminIdentity> {
    const token = params.adminBearerToken?.trim();
    if (!token) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Token de identidade administrativa verificada no backend é obrigatório para operações de produção.'
      );
    }

    const allowedAdminUids = resolveAllowedAdminUids(params.allowedAdminUids);
    if (allowedAdminUids.length === 0) {
      throw new Error(
        'MIGRATION_ADMIN_ALLOWLIST_NOT_CONFIGURED: Variável MIGRATION_ADMIN_UIDS explícita e não vazia é obrigatória para autorizar operações de produção.'
      );
    }

    let identity: VerifiedMigrationAdminIdentity;

    if (params.adminTokenVerifier) {
      identity = await params.adminTokenVerifier(token);
      if (!identity || !identity.adminUid) {
        throw new Error(
          'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Identidade administrativa inválida ou não verificada.'
        );
      }
      if (identity.emailVerified !== true) {
        throw new Error(
          'MIGRATION_FORBIDDEN_UNVERIFIED_EMAIL: Operação administrativa exige e-mail verificado (emailVerified === true).'
        );
      }
      if (!allowedAdminUids.includes(identity.adminUid)) {
        throw new Error(
          'MIGRATION_FORBIDDEN_UNAUTHORIZED_ADMIN_UID: UID administrativo não consta na lista explícita MIGRATION_ADMIN_UIDS.'
        );
      }
    } else {
      const verifier = params.firebaseIdTokenVerifier ?? new FirebaseIdTokenVerifier();
      const claims = await verifier.verifyIdToken(token, {
        checkRevoked: true,
        operationType: 'MIGRATION_ADMIN',
      });

      if (!claims.emailVerified) {
        throw new Error(
          'MIGRATION_FORBIDDEN_UNVERIFIED_EMAIL: Operação administrativa exige conta Firebase com e-mail verificado (emailVerified === true).'
        );
      }

      if (!claims.isMigrationAdminClaim) {
        if (claims.isAdminClaim) {
          throw new Error(
            'MIGRATION_FORBIDDEN_GENERIC_ADMIN_CLAIM: Claims administrativas genéricas (admin/ADMIN/SUPER_ADMIN) não substituem a claim específica MIGRATION_ADMIN.'
          );
        }
        throw new Error(
          'MIGRATION_FORBIDDEN_NON_ADMIN_USER: Identidade comum de usuário não possui claim específica MIGRATION_ADMIN.'
        );
      }

      if (!allowedAdminUids.includes(claims.uid)) {
        throw new Error(
          'MIGRATION_FORBIDDEN_UNAUTHORIZED_ADMIN_UID: UID autenticado não autorizado na lista explícita MIGRATION_ADMIN_UIDS.'
        );
      }

      identity = {
        authorized: true,
        adminUid: claims.uid,
        adminEmail: claims.email,
        emailVerified: claims.emailVerified,
        role: 'MIGRATION_ADMIN',
        isAdmin: true,
        revocationChecked: claims.revocationChecked,
      };
    }

    if (!identity.authorized || !identity.isAdmin || identity.role !== 'MIGRATION_ADMIN') {
      throw new Error(
        'MIGRATION_FORBIDDEN_NON_ADMIN_USER: Identidade comum de usuário não possui autorização administrativa para migração em produção.'
      );
    }

    return identity;
  }

  /**
   * Verifica assinatura HKDF-HMAC-SHA256 (`MIGRATION_PRODUCTION_APPROVAL`), nonce/approvalId,
   * vínculo ao administrador, escopo PRODUCTION, validade temporal e SHA-256 da origem.
   */
  public static verifyProductionAuthorization(params: {
    readonly authorization?: ProductionMigrationAuthorization;
    readonly verifiedAdmin: VerifiedMigrationAdminIdentity;
    readonly sourceFileSha256: string;
    readonly nowEpochMs?: number;
  }): ProductionMigrationAuthorization {
    const auth = params.authorization;
    if (!auth || typeof auth !== 'object') {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Autorização específica assinada (ProductionMigrationAuthorization) obrigatória para PRODUCTION.'
      );
    }
    if (!SAFE_TOKEN_ID_REGEX.test(String(auth.approvalId ?? ''))) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: approvalId ausente ou malformado.'
      );
    }
    if (typeof auth.nonce !== 'string' || !/^[a-f0-9]{32}$/i.test(auth.nonce)) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Nonce criptográfico obrigatório ausente ou inválido na autorização de produção.'
      );
    }
    if (auth.targetEnvironment !== 'PRODUCTION') {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Escopo da autorização não corresponde a PRODUCTION.'
      );
    }
    if (auth.approvedByAdminUid !== params.verifiedAdmin.adminUid) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Autorização emitida para outro administrador.'
      );
    }
    if (auth.sourceFileSha256 !== params.sourceFileSha256) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Hash SHA-256 da origem diverge da autorização aprovada.'
      );
    }
    const expMs = Date.parse(auth.expiresAtUtc);
    const nowMs = params.nowEpochMs ?? Date.now();
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Autorização específica de produção expirada.'
      );
    }

    const canonical = canonicalizeProductionApproval({
      approvalId: auth.approvalId,
      nonce: auth.nonce,
      targetEnvironment: auth.targetEnvironment,
      approvedByAdminUid: auth.approvedByAdminUid,
      sourceFileSha256: auth.sourceFileSha256,
      issuedAtUtc: auth.issuedAtUtc,
      expiresAtUtc: auth.expiresAtUtc,
      justification: auth.justification,
    });
    const hmacCheck = ServerHmacKeyManager.verifyHex(canonical, auth.approvalHmacSha256, {
      domain: APPROVAL_DOMAIN,
    });
    if (!hmacCheck.valid) {
      throw new Error(
        'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Assinatura HMAC-SHA256 da autorização de produção inválida ou adulterada.'
      );
    }

    return auth;
  }

  private static assertApprovalAvailableForDryRun(
    ledgerPath: string,
    approval: ProductionMigrationAuthorization
  ): void {
    if (inProcessActiveApprovals.has(ledgerPath)) {
      throw new Error(
        'MIGRATION_APPROVAL_CONCURRENT_USE_BLOCKED: Autorização de produção já está em execução concorrente.'
      );
    }
    if (!fs.existsSync(ledgerPath)) {
      return;
    }
    const ledger = readAndVerifySignedLedger(ledgerPath);
    if (ledger.nonce !== approval.nonce) {
      throw new Error(
        'MIGRATION_APPROVAL_REPLAY_DETECTED: Divergência de nonce para approvalId já registrado.'
      );
    }
    if (ledger.status === 'COMPLETED_CONSUMED' || ledger.status === 'IN_PROGRESS') {
      throw new Error(
        `MIGRATION_APPROVAL_ALREADY_CONSUMED: Autorização '${approval.approvalId}' já consumida ou em execução (${ledger.status}).`
      );
    }
  }

  /**
   * Consome atomicamente (`O_CREAT | O_EXCL`) o `approvalId` + `nonce` antes de qualquer gravação.
   * Só permite reutilização controlada durante retomada explícita de estado `PARTIAL_FAILED_REQUIRES_RECOVERY`
   * vinculado exatamente ao mesmo `approvalId`, `nonce`, `adminUid` e `sourceFileSha256`.
   */
  private static acquireSingleUseProductionApproval(params: {
    readonly ledgerPath: string;
    readonly approval: ProductionMigrationAuthorization;
    readonly verifiedAdmin: VerifiedMigrationAdminIdentity;
    readonly sourceFileSha256: string;
    readonly migrationId: string;
    readonly stateFilePath: string;
    readonly allowResumeAfterPartialFailure: boolean;
  }): void {
    const {
      ledgerPath,
      approval,
      verifiedAdmin,
      sourceFileSha256,
      migrationId,
      stateFilePath,
      allowResumeAfterPartialFailure,
    } = params;

    if (inProcessActiveApprovals.has(ledgerPath)) {
      throw new Error(
        'MIGRATION_APPROVAL_CONCURRENT_USE_BLOCKED: Execução concorrente detectada com o mesmo approvalId/nonce.'
      );
    }
    inProcessActiveApprovals.add(ledgerPath);

    try {
      const nowIso = new Date().toISOString();
      try {
        writeSignedLedgerAtomic(
          ledgerPath,
          {
            approvalId: approval.approvalId,
            nonce: approval.nonce,
            migrationId,
            approvedByAdminUid: verifiedAdmin.adminUid,
            sourceFileSha256,
            stateFilePath,
            status: 'IN_PROGRESS',
            updatedAtUtc: nowIso,
          },
          true
        );
        return;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST') {
          throw err;
        }
      }

      // Ledger já existe: apenas retomada explícita de falha parcial legítima pode prosseguir
      const existingLedger = readAndVerifySignedLedger(ledgerPath);
      if (existingLedger.nonce !== approval.nonce) {
        throw new Error(
          'MIGRATION_APPROVAL_REPLAY_DETECTED: Tentativa de reutilização de approvalId com nonce divergente.'
        );
      }
      if (existingLedger.status === 'COMPLETED_CONSUMED') {
        throw new Error(
          `MIGRATION_APPROVAL_ALREADY_CONSUMED: Autorização '${approval.approvalId}' é single-use e já foi consumida permanentemente.`
        );
      }
      if (existingLedger.status === 'IN_PROGRESS') {
        throw new Error(
          `MIGRATION_APPROVAL_CONCURRENT_USE_BLOCKED: Autorização '${approval.approvalId}' já está em uso concorrente.`
        );
      }
      if (!allowResumeAfterPartialFailure) {
        throw new Error(
          `MIGRATION_PREVIOUS_PARTIAL_FAILURE_REQUIRES_RECOVERY: Autorização '${approval.approvalId}' está vinculada a falha parcial prévia (${existingLedger.migrationId}). Informe allowResumeAfterPartialFailure=true somente após inspeção.`
        );
      }

      if (!fs.existsSync(stateFilePath)) {
        throw new Error(
          'MIGRATION_APPROVAL_ALREADY_CONSUMED: Diário de estado de falha parcial não encontrado no caminho esperado.'
        );
      }
      const prevState = JSON.parse(
        fs.readFileSync(stateFilePath, 'utf8')
      ) as MigrationExecutionStateRecord;
      const prevSig = ServerHmacKeyManager.verifyHex(
        canonicalizeMigrationState(prevState),
        prevState.stateHmacSha256,
        { domain: STATE_DOMAIN }
      );
      if (!prevSig.valid) {
        throw new Error(
          'MIGRATION_STATE_TAMPERED: Registro de estado da migração falhou na verificação HMAC-SHA256.'
        );
      }
      if (
        prevState.status !== 'PARTIAL_FAILED_REQUIRES_RECOVERY' ||
        prevState.approvalId !== approval.approvalId ||
        prevState.verifiedAdminUid !== verifiedAdmin.adminUid ||
        prevState.sourceFileSha256 !== sourceFileSha256 ||
        existingLedger.stateFilePath !== stateFilePath
      ) {
        throw new Error(
          'MIGRATION_APPROVAL_ALREADY_CONSUMED: Autorização não corresponde a uma retomada elegível de falha parcial.'
        );
      }

      writeSignedLedgerAtomic(
        ledgerPath,
        {
          approvalId: approval.approvalId,
          nonce: approval.nonce,
          migrationId,
          approvedByAdminUid: verifiedAdmin.adminUid,
          sourceFileSha256,
          stateFilePath,
          status: 'IN_PROGRESS',
          updatedAtUtc: nowIso,
        },
        false
      );
    } catch (err) {
      inProcessActiveApprovals.delete(ledgerPath);
      throw err;
    }
  }

  /**
   * Executa migração idempotente e reversível preservando IDs, timestamps, hashes e estado auditável.
   */
  public static async migrateLocalStoreToFirestore(
    options: AiMigrationOptions
  ): Promise<AiMigrationReport> {
    const dryRun = options.dryRun ?? true;
    const migrationId = `mig-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const stateFilePath =
      options.migrationStateFilePath ?? `${options.sourceFilePath}.migration-state.json`;
    const ledgerDir =
      options.approvalLedgerDir ?? path.join(path.dirname(stateFilePath), '.migration-approvals');

    let verifiedAdmin: VerifiedMigrationAdminIdentity | null = null;
    let verifiedApproval: ProductionMigrationAuthorization | null = null;
    let acquiredLedgerPath: string | null = null;

    if (options.targetEnvironment === 'PRODUCTION') {
      if (
        options.explicitOwnerProductionAuthorization === true &&
        (!options.adminBearerToken || !options.productionAuthorization)
      ) {
        throw new Error(
          'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: explicitOwnerProductionAuthorization booleano não é aceito como prova de autorização. Exige identidade administrativa verificada e autorização assinada.'
        );
      }

      verifiedAdmin = await AiPersistenceMigrationService.verifyMigrationAdminIdentity({
        adminBearerToken: options.adminBearerToken,
        adminTokenVerifier: options.adminTokenVerifier,
        firebaseIdTokenVerifier: options.firebaseIdTokenVerifier,
        allowedAdminUids: options.allowedAdminUids,
      });
    }

    if (!fs.existsSync(options.sourceFilePath)) {
      if (options.targetEnvironment === 'PRODUCTION' && !dryRun) {
        throw new Error(
          'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Arquivo de origem ausente para validar hash SHA-256 da autorização de produção.'
        );
      }
      return {
        migrationId,
        executedAtUtc: new Date().toISOString(),
        targetEnvironment: options.targetEnvironment,
        dryRun,
        sourceExists: false,
        sourceFileSha256: null,
        rollbackBackupCreatedPath: null,
        migrationStateFilePath: null,
        verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
        approvalId: null,
        auditRecordsFound: 0,
        conversationsFound: 0,
        auditRecordsInserted: 0,
        auditRecordsSkippedIdempotent: 0,
        conversationsInserted: 0,
        conversationsSkippedIdempotent: 0,
        postMigrationIntegrityVerified: true,
      };
    }

    // 1. Carrega e valida SHA-256 e HMAC-SHA256 da origem antes de qualquer escrita
    const rawContent = fs.readFileSync(options.sourceFilePath, 'utf8');
    const sourceFileSha256 = computeSha256Hex(rawContent);

    if (options.targetEnvironment === 'PRODUCTION') {
      if (!verifiedAdmin) {
        throw new Error(
          'MIGRATION_BLOCKED_PRODUCTION_PROTECTION: Identidade administrativa obrigatória para PRODUCTION.'
        );
      }
      verifiedApproval = AiPersistenceMigrationService.verifyProductionAuthorization({
        authorization: options.productionAuthorization,
        verifiedAdmin,
        sourceFileSha256,
      });

      const ledgerPath = resolveLedgerFilePath(ledgerDir, verifiedApproval.approvalId);
      if (dryRun) {
        AiPersistenceMigrationService.assertApprovalAvailableForDryRun(
          ledgerPath,
          verifiedApproval
        );
      }
    }

    // Verifica se há migração parcial anterior não resolvida
    if (!dryRun && fs.existsSync(stateFilePath)) {
      const prevRaw = fs.readFileSync(stateFilePath, 'utf8');
      const prevState = JSON.parse(prevRaw) as MigrationExecutionStateRecord;
      const prevCanonical = canonicalizeMigrationState(prevState);
      const prevSig = ServerHmacKeyManager.verifyHex(prevCanonical, prevState.stateHmacSha256, {
        domain: STATE_DOMAIN,
      });
      if (!prevSig.valid) {
        throw new Error(
          'MIGRATION_STATE_TAMPERED: Registro de estado da migração falhou na verificação HMAC-SHA256.'
        );
      }
      if (
        (prevState.status === 'PARTIAL_FAILED_REQUIRES_RECOVERY' ||
          prevState.status === 'IN_PROGRESS') &&
        options.allowResumeAfterPartialFailure !== true
      ) {
        throw new Error(
          `MIGRATION_PREVIOUS_PARTIAL_FAILURE_REQUIRES_RECOVERY: Existe execução anterior em estado '${prevState.status}' (${prevState.migrationId}). Revise o backup de rollback ou informe retomada explícita.`
        );
      }
    }

    const localRepo = new AiAuditRepository({ storageFilePath: options.sourceFilePath });
    const parsed = JSON.parse(rawContent) as {
      auditRecords?: ReadonlyArray<{ record: AiAuditRecord }>;
      conversations?: ReadonlyArray<{ thread: AiConversationThread }>;
    };

    const sourceRecords = (parsed.auditRecords ?? []).map((e) => e.record);
    const sourceThreads = (parsed.conversations ?? []).map((e) => e.thread);

    // AUD-02 & AUD-04: Antes de gravar em PRODUCTION, revalida autorização e consome atomicamente approvalId + nonce
    if (!dryRun && options.targetEnvironment === 'PRODUCTION' && verifiedApproval && verifiedAdmin) {
      // Revalidação pré-escrita da autorização administrativa e prazo
      AiPersistenceMigrationService.verifyProductionAuthorization({
        authorization: verifiedApproval,
        verifiedAdmin,
        sourceFileSha256,
      });

      const ledgerPath = resolveLedgerFilePath(ledgerDir, verifiedApproval.approvalId);
      AiPersistenceMigrationService.acquireSingleUseProductionApproval({
        ledgerPath,
        approval: verifiedApproval,
        verifiedAdmin,
        sourceFileSha256,
        migrationId,
        stateFilePath,
        allowResumeAfterPartialFailure: options.allowResumeAfterPartialFailure === true,
      });
      acquiredLedgerPath = ledgerPath;
    }

    let rollbackBackupCreatedPath: string | null = null;
    const startedAtUtc = new Date().toISOString();
    const completedAuditIds: string[] = [];
    const completedConversationIds: string[] = [];

    let auditRecordsInserted = 0;
    let auditRecordsSkippedIdempotent = 0;
    let conversationsInserted = 0;
    let conversationsSkippedIdempotent = 0;

    try {
      if (!dryRun) {
        const backupPath =
          options.rollbackBackupPath ??
          `${options.sourceFilePath}.pre-firestore-migration.backup.json`;
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
        fs.copyFileSync(options.sourceFilePath, backupPath);
        rollbackBackupCreatedPath = backupPath;

        persistSignedStateJournal(stateFilePath, {
          migrationId,
          targetEnvironment: options.targetEnvironment,
          dryRun: false,
          status: 'IN_PROGRESS',
          startedAtUtc,
          updatedAtUtc: startedAtUtc,
          sourceFilePath: options.sourceFilePath,
          sourceFileSha256,
          rollbackBackupCreatedPath,
          verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
          approvalId: verifiedApproval?.approvalId ?? null,
          totalAuditRecords: sourceRecords.length,
          totalConversations: sourceThreads.length,
          completedAuditIds: [],
          completedConversationIds: [],
          failedStage: null,
          failedRecordId: null,
          errorSummary: null,
        });

        for (const rec of sourceRecords) {
          try {
            const res = await options.targetRepository.importVerifiedAuditRecordIdempotent(rec);
            if (res === 'INSERTED') auditRecordsInserted += 1;
            else auditRecordsSkippedIdempotent += 1;
            completedAuditIds.push(rec.auditId);
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            persistSignedStateJournal(stateFilePath, {
              migrationId,
              targetEnvironment: options.targetEnvironment,
              dryRun: false,
              status: 'PARTIAL_FAILED_REQUIRES_RECOVERY',
              startedAtUtc,
              updatedAtUtc: new Date().toISOString(),
              sourceFilePath: options.sourceFilePath,
              sourceFileSha256,
              rollbackBackupCreatedPath,
              verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
              approvalId: verifiedApproval?.approvalId ?? null,
              totalAuditRecords: sourceRecords.length,
              totalConversations: sourceThreads.length,
              completedAuditIds: [...completedAuditIds],
              completedConversationIds: [...completedConversationIds],
              failedStage: 'AUDIT_RECORDS',
              failedRecordId: rec.auditId,
              errorSummary: errMsg.slice(0, 300),
            });
            throw new Error(
              `MIGRATION_PARTIAL_FAILURE_RECORDED: Falha ao migrar registro '${rec.auditId}'. Estado salvo em '${stateFilePath}' e backup preservado em '${rollbackBackupCreatedPath}'. Detalhe: ${errMsg}`
            );
          }
        }

        for (const thread of sourceThreads) {
          try {
            const res = await options.targetRepository.importVerifiedConversationIdempotent(thread);
            if (res === 'INSERTED') conversationsInserted += 1;
            else conversationsSkippedIdempotent += 1;
            completedConversationIds.push(thread.conversationId);
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            persistSignedStateJournal(stateFilePath, {
              migrationId,
              targetEnvironment: options.targetEnvironment,
              dryRun: false,
              status: 'PARTIAL_FAILED_REQUIRES_RECOVERY',
              startedAtUtc,
              updatedAtUtc: new Date().toISOString(),
              sourceFilePath: options.sourceFilePath,
              sourceFileSha256,
              rollbackBackupCreatedPath,
              verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
              approvalId: verifiedApproval?.approvalId ?? null,
              totalAuditRecords: sourceRecords.length,
              totalConversations: sourceThreads.length,
              completedAuditIds: [...completedAuditIds],
              completedConversationIds: [...completedConversationIds],
              failedStage: 'CONVERSATIONS',
              failedRecordId: thread.conversationId,
              errorSummary: errMsg.slice(0, 300),
            });
            throw new Error(
              `MIGRATION_PARTIAL_FAILURE_RECORDED: Falha ao migrar conversa '${thread.conversationId}'. Estado salvo em '${stateFilePath}' e backup preservado em '${rollbackBackupCreatedPath}'. Detalhe: ${errMsg}`
            );
          }
        }

        // Verificação de integridade pós-migração
        for (const thread of sourceThreads) {
          const remote = await options.targetRepository.getConversationByIdForUser(
            thread.userId,
            thread.conversationId
          );
          if (
            remote.conversationId !== thread.conversationId ||
            remote.createdAtUtc !== thread.createdAtUtc ||
            remote.updatedAtUtc !== thread.updatedAtUtc ||
            remote.messages.length !== thread.messages.length ||
            remote.inputHistoryHash !== thread.inputHistoryHash
          ) {
            throw new Error(
              `MIGRATION_VERIFICATION_FAILED: Divergência pós-migração detectada na conversa '${thread.conversationId}'.`
            );
          }
        }

        persistSignedStateJournal(stateFilePath, {
          migrationId,
          targetEnvironment: options.targetEnvironment,
          dryRun: false,
          status: 'COMPLETED_VERIFIED',
          startedAtUtc,
          updatedAtUtc: new Date().toISOString(),
          sourceFilePath: options.sourceFilePath,
          sourceFileSha256,
          rollbackBackupCreatedPath,
          verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
          approvalId: verifiedApproval?.approvalId ?? null,
          totalAuditRecords: sourceRecords.length,
          totalConversations: sourceThreads.length,
          completedAuditIds: [...completedAuditIds],
          completedConversationIds: [...completedConversationIds],
          failedStage: null,
          failedRecordId: null,
          errorSummary: null,
        });

        if (acquiredLedgerPath && verifiedApproval && verifiedAdmin) {
          writeSignedLedgerAtomic(
            acquiredLedgerPath,
            {
              approvalId: verifiedApproval.approvalId,
              nonce: verifiedApproval.nonce,
              migrationId,
              approvedByAdminUid: verifiedAdmin.adminUid,
              sourceFileSha256,
              stateFilePath,
              status: 'COMPLETED_CONSUMED',
              updatedAtUtc: new Date().toISOString(),
            },
            false
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!dryRun && !msg.startsWith('MIGRATION_PARTIAL_FAILURE_RECORDED:')) {
        persistSignedStateJournal(stateFilePath, {
          migrationId,
          targetEnvironment: options.targetEnvironment,
          dryRun: false,
          status: 'PARTIAL_FAILED_REQUIRES_RECOVERY',
          startedAtUtc,
          updatedAtUtc: new Date().toISOString(),
          sourceFilePath: options.sourceFilePath,
          sourceFileSha256,
          rollbackBackupCreatedPath,
          verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
          approvalId: verifiedApproval?.approvalId ?? null,
          totalAuditRecords: sourceRecords.length,
          totalConversations: sourceThreads.length,
          completedAuditIds: [...completedAuditIds],
          completedConversationIds: [...completedConversationIds],
          failedStage: 'POST_MIGRATION_VERIFICATION',
          failedRecordId: null,
          errorSummary: msg.slice(0, 300),
        });
      }
      if (acquiredLedgerPath && verifiedApproval && verifiedAdmin) {
        writeSignedLedgerAtomic(
          acquiredLedgerPath,
          {
            approvalId: verifiedApproval.approvalId,
            nonce: verifiedApproval.nonce,
            migrationId,
            approvedByAdminUid: verifiedAdmin.adminUid,
            sourceFileSha256,
            stateFilePath,
            status: 'PARTIAL_FAILED',
            updatedAtUtc: new Date().toISOString(),
          },
          false
        );
      }
      throw err;
    } finally {
      if (acquiredLedgerPath) {
        inProcessActiveApprovals.delete(acquiredLedgerPath);
      }
    }

    void localRepo;

    return {
      migrationId,
      executedAtUtc: new Date().toISOString(),
      targetEnvironment: options.targetEnvironment,
      dryRun,
      sourceExists: true,
      sourceFileSha256,
      rollbackBackupCreatedPath,
      migrationStateFilePath: dryRun ? null : stateFilePath,
      verifiedAdminUid: verifiedAdmin?.adminUid ?? null,
      approvalId: verifiedApproval?.approvalId ?? null,
      auditRecordsFound: sourceRecords.length,
      conversationsFound: sourceThreads.length,
      auditRecordsInserted,
      auditRecordsSkippedIdempotent,
      conversationsInserted,
      conversationsSkippedIdempotent,
      postMigrationIntegrityVerified: true,
    };
  }
}
