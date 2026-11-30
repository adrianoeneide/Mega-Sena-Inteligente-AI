/**
 * MÓDULO 2: DATA / AI — Ferramenta Administrativa de Rotação e Reassinatura HMAC em Lotes no Firestore (AUD-06)
 * Identificador: MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1
 *
 * Responsabilidades:
 * - Executar em modo `dryRun: true` obrigatório por padrão (zero gravações remotas sem autorização explícita).
 * - Bloquear execução contra Cloud Firestore de produção salvo autorização administrativa explícita e bloqueio padrão em ambientes não autorizados.
 * - Paginar coleções (`aiConversations`, `aiAuditRecords`) com cursor determinístico por ID (`__name__`), concorrência otimista (`updateTime`),
 *   idempotência (ignora documentos já assinados pela subchave HKDF ativa) e retomada após falhas parciais.
 * - Criar backup pré-rotação local e diário de estado assinado com HMAC (`MIGRATION_EXECUTION_STATE`) para rollback e reconciliação.
 * - Impedir aposentadoria de chaves anteriores (`safeToRetirePreviousKeys`) enquanto existirem documentos válidos dependentes delas.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ServerHmacKeyManager, type HmacKeyManagerOptions } from '../../security/ServerHmacKeyManager';
import { computeSha256Hex } from '../importers/OfficialCaixaSyncEngine';
import {
  CloudFirestoreRestTransport,
  FirestoreAiAuditRepository,
  type FirestoreAiTransport,
  type FirestoreDocumentSnapshot,
} from './FirestoreAiAuditRepository';

export type FirestoreRotationTargetEnvironment = 'EMULATOR' | 'NON_PROD_DEV' | 'PRODUCTION';

export interface FirestoreHmacRotationStateRecord {
  readonly rotationId: string;
  readonly targetEnvironment: FirestoreRotationTargetEnvironment;
  readonly dryRun: boolean;
  readonly status: 'IN_PROGRESS' | 'COMPLETED_VERIFIED' | 'PARTIAL_FAILED_REQUIRES_RECOVERY';
  readonly activeKeyFingerprint: string;
  readonly startedAtUtc: string;
  readonly updatedAtUtc: string;
  readonly lastCompletedCollection: string | null;
  readonly lastProcessedDocId: string | null;
  readonly completedDocKeys: readonly string[];
  readonly rollbackBackupPath: string | null;
  readonly failedCollection: string | null;
  readonly failedDocId: string | null;
  readonly errorSummary: string | null;
  readonly stateHmacSha256: string;
}

export interface FirestoreHmacRotationOptions {
  readonly repository: FirestoreAiAuditRepository;
  readonly targetEnvironment: FirestoreRotationTargetEnvironment;
  /**
   * Padrão obrigatório: `true`. Apenas com `dryRun: false` e ambiente permitido ocorrerão escritas.
   */
  readonly dryRun?: boolean;
  /**
   * Bloqueio adicional de segurança contra gravação acidental em Firestore de produção (padrão: `false`).
   */
  readonly allowProductionExecution?: boolean;
  readonly batchSize?: number;
  readonly maxConcurrencyRetries?: number;
  readonly stateFilePath?: string;
  readonly rollbackBackupPath?: string;
  readonly allowResumeAfterPartialFailure?: boolean;
  readonly acceptLegacyPreHkdfArtifacts?: boolean;
}

export interface FirestoreHmacRotationReport {
  readonly rotationId: string;
  readonly executedAtUtc: string;
  readonly targetEnvironment: FirestoreRotationTargetEnvironment;
  readonly dryRun: boolean;
  readonly activeKeyFingerprint: string;
  readonly batchesProcessed: number;
  readonly scannedAuditRecords: number;
  readonly scannedConversations: number;
  readonly reSignedAuditRecords: number;
  readonly reSignedConversations: number;
  readonly skippedAlreadyActive: number;
  readonly resumedSkippedAlreadyCompleted: number;
  readonly dependentOnPreviousKeysBefore: number;
  readonly dependentOnLegacyPreHkdfBefore: number;
  readonly remainingPreviousKeyDocumentsCount: number;
  readonly failedDocumentsCount: number;
  readonly tamperedDocumentsCount: number;
  readonly safeToRetirePreviousKeys: boolean;
  readonly retirementGateReason: string;
  readonly rollbackBackupPath: string | null;
  readonly rollbackBackupSha256: string | null;
  readonly stateFilePath: string | null;
}

const AI_AUDIT_DOMAIN = 'AI_AUDIT_AND_CHAT' as const;
const STATE_DOMAIN = 'MIGRATION_EXECUTION_STATE' as const;

function canonicalizeRotationState(
  state: Omit<FirestoreHmacRotationStateRecord, 'stateHmacSha256'>
): string {
  return JSON.stringify({
    rotationId: state.rotationId,
    targetEnvironment: state.targetEnvironment,
    dryRun: state.dryRun,
    status: state.status,
    activeKeyFingerprint: state.activeKeyFingerprint,
    startedAtUtc: state.startedAtUtc,
    updatedAtUtc: state.updatedAtUtc,
    lastCompletedCollection: state.lastCompletedCollection,
    lastProcessedDocId: state.lastProcessedDocId,
    completedDocKeys: state.completedDocKeys,
    rollbackBackupPath: state.rollbackBackupPath,
    failedCollection: state.failedCollection,
    failedDocId: state.failedDocId,
    errorSummary: state.errorSummary,
  });
}

function persistSignedRotationState(
  stateFilePath: string,
  baseState: Omit<FirestoreHmacRotationStateRecord, 'stateHmacSha256'>,
  hmacOptions: HmacKeyManagerOptions
): FirestoreHmacRotationStateRecord {
  const canonical = canonicalizeRotationState(baseState);
  const signed: FirestoreHmacRotationStateRecord = {
    ...baseState,
    stateHmacSha256: ServerHmacKeyManager.signHex(canonical, {
      ...hmacOptions,
      domain: STATE_DOMAIN,
    }),
  };
  fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
  const tmpPath = `${stateFilePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(signed, null, 2), 'utf8');
  fs.renameSync(tmpPath, stateFilePath);
  return signed;
}

export class FirestoreHmacRotationService {
  private static assertSafeNonProductionTarget(
    options: FirestoreHmacRotationOptions,
    transport: FirestoreAiTransport,
    dryRun: boolean
  ): void {
    if (options.targetEnvironment === 'PRODUCTION') {
      if (!dryRun && options.allowProductionExecution !== true) {
        throw new Error(
          'ROTATION_PRODUCTION_BLOCKED: Execução de rotação em lotes no Firestore de PRODUCTION está bloqueada por padrão. Utilize dryRun=true ou fluxo administrativo autorizado.'
        );
      }
      if (!dryRun) {
        throw new Error(
          'ROTATION_PRODUCTION_BLOCKED: Gravações diretas em Firestore de produção permanecem bloqueadas nesta fase.'
        );
      }
    }

    if (
      !dryRun &&
      transport instanceof CloudFirestoreRestTransport &&
      !transport.isLocalOrEmulatorTransport()
    ) {
      throw new Error(
        'ROTATION_PRODUCTION_BLOCKED: Transporte aponta para endpoint Cloud Firestore remoto fora de Emulator/local HTTP.'
      );
    }
  }

  private static async listCollectionAllBatches(
    transport: FirestoreAiTransport,
    collection: string,
    batchSize: number
  ): Promise<{
    readonly pages: ReadonlyArray<readonly FirestoreDocumentSnapshot[]>;
    readonly allDocs: readonly FirestoreDocumentSnapshot[];
  }> {
    if (typeof transport.listCollectionPage !== 'function') {
      throw new Error(
        'ROTATION_TRANSPORT_UNSUPPORTED: Transporte Firestore não implementa listCollectionPage para paginação segura em lotes.'
      );
    }

    const pages: Array<readonly FirestoreDocumentSnapshot[]> = [];
    const allDocs: FirestoreDocumentSnapshot[] = [];
    let cursorDocId: string | null = null;
    const seenIds = new Set<string>();

    while (true) {
      const batch = await transport.listCollectionPage({
        collection,
        limit: batchSize,
        startAfterDocumentId: cursorDocId,
      });
      if (batch.length === 0) {
        break;
      }

      const freshDocs = batch.filter((d) => !seenIds.has(d.documentId));
      if (freshDocs.length === 0) {
        break;
      }
      for (const d of freshDocs) {
        seenIds.add(d.documentId);
        allDocs.push(d);
      }
      pages.push(freshDocs);
      cursorDocId = freshDocs[freshDocs.length - 1].documentId;

      if (batch.length < batchSize) {
        break;
      }
    }

    return { pages, allDocs };
  }

  public static async rotateCollectionHmacSignatures(
    options: FirestoreHmacRotationOptions
  ): Promise<FirestoreHmacRotationReport> {
    const dryRun = options.dryRun ?? true;
    const batchSize = Math.max(1, Math.min(200, Math.floor(options.batchSize ?? 25)));
    const maxConcurrencyRetries = Math.max(
      0,
      Math.min(10, Math.floor(options.maxConcurrencyRetries ?? 4))
    );

    const transport = options.repository.getTransport();
    FirestoreHmacRotationService.assertSafeNonProductionTarget(options, transport, dryRun);

    const baseHmacOpts: HmacKeyManagerOptions = {
      ...options.repository.getHmacOptions(),
      domain: AI_AUDIT_DOMAIN,
      allowLegacyMasterKeyTransition:
        options.acceptLegacyPreHkdfArtifacts ??
        options.repository.getHmacOptions().allowLegacyMasterKeyTransition,
    };
    const keyRing = ServerHmacKeyManager.getKeyRing(baseHmacOpts);
    const { conversationsCollection, auditRecordsCollection } =
      options.repository.getCollectionNames();

    const rotationId = `rot-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const stateFilePath = options.stateFilePath ?? null;
    const rollbackBackupPath = options.rollbackBackupPath ?? null;
    let rollbackBackupSha256: string | null = null;

    const alreadyCompletedKeys = new Set<string>();
    if (!dryRun && stateFilePath && fs.existsSync(stateFilePath)) {
      const prevState = JSON.parse(
        fs.readFileSync(stateFilePath, 'utf8')
      ) as FirestoreHmacRotationStateRecord;
      const prevSig = ServerHmacKeyManager.verifyHex(
        canonicalizeRotationState(prevState),
        prevState.stateHmacSha256,
        { ...baseHmacOpts, domain: STATE_DOMAIN }
      );
      if (!prevSig.valid) {
        throw new Error(
          'ROTATION_STATE_TAMPERED: Diário de estado de rotação Firestore falhou na verificação HMAC-SHA256.'
        );
      }
      if (
        (prevState.status === 'PARTIAL_FAILED_REQUIRES_RECOVERY' ||
          prevState.status === 'IN_PROGRESS') &&
        options.allowResumeAfterPartialFailure !== true
      ) {
        throw new Error(
          `ROTATION_PREVIOUS_PARTIAL_FAILURE_REQUIRES_RECOVERY: Execução anterior em estado '${prevState.status}' (${prevState.rotationId}).`
        );
      }
      if (options.allowResumeAfterPartialFailure === true) {
        for (const k of prevState.completedDocKeys ?? []) {
          alreadyCompletedKeys.add(k);
        }
      }
    }

    const auditScan = await FirestoreHmacRotationService.listCollectionAllBatches(
      transport,
      auditRecordsCollection,
      batchSize
    );
    const convScan = await FirestoreHmacRotationService.listCollectionAllBatches(
      transport,
      conversationsCollection,
      batchSize
    );

    const startedAtUtc = new Date().toISOString();

    if (!dryRun && rollbackBackupPath) {
      const backupPayload = {
        rotationId,
        capturedAtUtc: startedAtUtc,
        activeKeyFingerprint: keyRing.activeKeyFingerprint,
        collections: {
          [auditRecordsCollection]: auditScan.allDocs,
          [conversationsCollection]: convScan.allDocs,
        },
      };
      const serialized = JSON.stringify(backupPayload, null, 2);
      rollbackBackupSha256 = computeSha256Hex(serialized);
      fs.mkdirSync(path.dirname(rollbackBackupPath), { recursive: true });
      const tmpBackup = `${rollbackBackupPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmpBackup, serialized, 'utf8');
      fs.renameSync(tmpBackup, rollbackBackupPath);
    }

    if (!dryRun && stateFilePath) {
      persistSignedRotationState(
        stateFilePath,
        {
          rotationId,
          targetEnvironment: options.targetEnvironment,
          dryRun: false,
          status: 'IN_PROGRESS',
          activeKeyFingerprint: keyRing.activeKeyFingerprint,
          startedAtUtc,
          updatedAtUtc: startedAtUtc,
          lastCompletedCollection: null,
          lastProcessedDocId: null,
          completedDocKeys: [...alreadyCompletedKeys],
          rollbackBackupPath,
          failedCollection: null,
          failedDocId: null,
          errorSummary: null,
        },
        baseHmacOpts
      );
    }

    let reSignedAuditRecords = 0;
    let reSignedConversations = 0;
    let skippedAlreadyActive = 0;
    let resumedSkippedAlreadyCompleted = 0;
    let dependentOnPreviousKeysBefore = 0;
    let dependentOnLegacyPreHkdfBefore = 0;
    let dependentOnAnyNonActiveKeyBefore = 0;
    let tamperedDocumentsCount = 0;
    const completedKeysList = new Set<string>(alreadyCompletedKeys);

    const processCollectionBatches = async (
      collection: string,
      pages: ReadonlyArray<readonly FirestoreDocumentSnapshot[]>,
      kind: 'AUDIT' | 'CONVERSATION'
    ): Promise<void> => {
      for (const page of pages) {
        for (const snap of page) {
          const docKey = `${collection}/${snap.documentId}`;
          if (!dryRun && completedKeysList.has(docKey)) {
            resumedSkippedAlreadyCompleted += 1;
            continue;
          }

          let verifiedCanonical = '';
          let usedPrev = false;
          let usedLegacy = false;
          try {
            if (kind === 'AUDIT') {
              const res = FirestoreAiAuditRepository.verifyPersistedAuditDocWithStatus(
                snap.data,
                baseHmacOpts
              );
              verifiedCanonical = res.canonical;
              usedPrev = res.usedPreviousKey;
              usedLegacy = res.usedLegacyPreHkdfKey;
            } else {
              const res = FirestoreAiAuditRepository.verifyPersistedConversationDocWithStatus(
                snap.data,
                baseHmacOpts
              );
              verifiedCanonical = res.canonical;
              usedPrev = res.usedPreviousKey;
              usedLegacy = res.usedLegacyPreHkdfKey;
            }
          } catch {
            tamperedDocumentsCount += 1;
            throw new Error(
              `AI_PERSISTENCE_TAMPERED: Documento '${docKey}' falhou na verificação criptográfica antes da rotação.`
            );
          }

          if (usedPrev) dependentOnPreviousKeysBefore += 1;
          if (usedLegacy) dependentOnLegacyPreHkdfBefore += 1;
          if (usedPrev || usedLegacy) dependentOnAnyNonActiveKeyBefore += 1;

          if (!usedPrev && !usedLegacy) {
            skippedAlreadyActive += 1;
            if (!dryRun) {
              completedKeysList.add(docKey);
            }
            continue;
          }

          if (dryRun) {
            continue;
          }

          const newSig = ServerHmacKeyManager.signHex(verifiedCanonical, {
            ...baseHmacOpts,
            domain: AI_AUDIT_DOMAIN,
          });

          let updated = false;
          let currentSnap = snap;
          for (let attempt = 0; attempt <= maxConcurrencyRetries; attempt++) {
            const payloadToWrite: Record<string, unknown> = {
              ...currentSnap.data,
              ...(kind === 'AUDIT'
                ? { recordHmacSha256: newSig }
                : { threadHmacSha256: newSig }),
            };
            try {
              await transport.upsertDocument(
                collection,
                currentSnap.documentId,
                payloadToWrite,
                currentSnap.updateTime
              );
              updated = true;
              break;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              if (
                msg.includes('AI_FIRESTORE_CONCURRENCY_CONFLICT') &&
                attempt < maxConcurrencyRetries
              ) {
                const refreshed = await transport.getDocument(collection, currentSnap.documentId);
                if (!refreshed) {
                  throw new Error(`ROTATION_DOC_DELETED_DURING_CONCURRENCY: ${docKey}`);
                }
                currentSnap = refreshed;
                continue;
              }
              if (stateFilePath) {
                persistSignedRotationState(
                  stateFilePath,
                  {
                    rotationId,
                    targetEnvironment: options.targetEnvironment,
                    dryRun: false,
                    status: 'PARTIAL_FAILED_REQUIRES_RECOVERY',
                    activeKeyFingerprint: keyRing.activeKeyFingerprint,
                    startedAtUtc,
                    updatedAtUtc: new Date().toISOString(),
                    lastCompletedCollection: collection,
                    lastProcessedDocId: snap.documentId,
                    completedDocKeys: [...completedKeysList],
                    rollbackBackupPath,
                    failedCollection: collection,
                    failedDocId: snap.documentId,
                    errorSummary: msg.slice(0, 300),
                  },
                  baseHmacOpts
                );
              }
              throw err;
            }
          }

          if (updated) {
            if (kind === 'AUDIT') reSignedAuditRecords += 1;
            else reSignedConversations += 1;
            completedKeysList.add(docKey);
            if (stateFilePath) {
              persistSignedRotationState(
                stateFilePath,
                {
                  rotationId,
                  targetEnvironment: options.targetEnvironment,
                  dryRun: false,
                  status: 'IN_PROGRESS',
                  activeKeyFingerprint: keyRing.activeKeyFingerprint,
                  startedAtUtc,
                  updatedAtUtc: new Date().toISOString(),
                  lastCompletedCollection: collection,
                  lastProcessedDocId: snap.documentId,
                  completedDocKeys: [...completedKeysList],
                  rollbackBackupPath,
                  failedCollection: null,
                  failedDocId: null,
                  errorSummary: null,
                },
                baseHmacOpts
              );
            }
          }
        }
      }
    };

    try {
      await processCollectionBatches(auditRecordsCollection, auditScan.pages, 'AUDIT');
      await processCollectionBatches(conversationsCollection, convScan.pages, 'CONVERSATION');
    } catch (err) {
      if (!dryRun && stateFilePath) {
        const msg = err instanceof Error ? err.message : String(err);
        persistSignedRotationState(
          stateFilePath,
          {
            rotationId,
            targetEnvironment: options.targetEnvironment,
            dryRun: false,
            status: 'PARTIAL_FAILED_REQUIRES_RECOVERY',
            activeKeyFingerprint: keyRing.activeKeyFingerprint,
            startedAtUtc,
            updatedAtUtc: new Date().toISOString(),
            lastCompletedCollection: null,
            lastProcessedDocId: null,
            completedDocKeys: [...completedKeysList],
            rollbackBackupPath,
            failedCollection: null,
            failedDocId: null,
            errorSummary: msg.slice(0, 300),
          },
          baseHmacOpts
        );
      }
      throw err;
    }

    // Reconciliação pós-rotação usando SOMENTE a subchave HKDF ativa (sem previousSecrets) para aferir pendências
    let remainingPreviousKeyDocumentsCount = 0;
    const activeOnlyOpts: HmacKeyManagerOptions = {
      domain: AI_AUDIT_DOMAIN,
      secret: keyRing.activeSecret,
      previousSecrets: [],
      allowLegacyMasterKeyTransition: false,
    };

    if (dryRun) {
      remainingPreviousKeyDocumentsCount = dependentOnAnyNonActiveKeyBefore;
    } else {
      const postAudits = await FirestoreHmacRotationService.listCollectionAllBatches(
        transport,
        auditRecordsCollection,
        batchSize
      );
      for (const snap of postAudits.allDocs) {
        try {
          FirestoreAiAuditRepository.verifyPersistedAuditDocWithStatus(snap.data, activeOnlyOpts);
        } catch {
          remainingPreviousKeyDocumentsCount += 1;
        }
      }
      const postConvs = await FirestoreHmacRotationService.listCollectionAllBatches(
        transport,
        conversationsCollection,
        batchSize
      );
      for (const snap of postConvs.allDocs) {
        try {
          FirestoreAiAuditRepository.verifyPersistedConversationDocWithStatus(
            snap.data,
            activeOnlyOpts
          );
        } catch {
          remainingPreviousKeyDocumentsCount += 1;
        }
      }
    }

    if (!dryRun && stateFilePath) {
      persistSignedRotationState(
        stateFilePath,
        {
          rotationId,
          targetEnvironment: options.targetEnvironment,
          dryRun: false,
          status: 'COMPLETED_VERIFIED',
          activeKeyFingerprint: keyRing.activeKeyFingerprint,
          startedAtUtc,
          updatedAtUtc: new Date().toISOString(),
          lastCompletedCollection: conversationsCollection,
          lastProcessedDocId:
            convScan.allDocs.length > 0
              ? convScan.allDocs[convScan.allDocs.length - 1].documentId
              : null,
          completedDocKeys: [...completedKeysList],
          rollbackBackupPath,
          failedCollection: null,
          failedDocId: null,
          errorSummary: null,
        },
        baseHmacOpts
      );
    }

    const safeToRetirePreviousKeys =
      !dryRun && remainingPreviousKeyDocumentsCount === 0 && tamperedDocumentsCount === 0;
    const retirementGateReason = dryRun
      ? `Modo dryRun ativo: ${remainingPreviousKeyDocumentsCount} documento(s) ainda dependem de chave anterior ou pré-HKDF; não aposente COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS.`
      : remainingPreviousKeyDocumentsCount > 0
      ? `Existem ${remainingPreviousKeyDocumentsCount} documento(s) ainda dependentes de chave anterior; mantenha COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS.`
      : '100% dos documentos verificados com a subchave HKDF ativa; seguro encerrar janela de transição após expiração das sessões.';

    return {
      rotationId,
      executedAtUtc: new Date().toISOString(),
      targetEnvironment: options.targetEnvironment,
      dryRun,
      activeKeyFingerprint: keyRing.activeKeyFingerprint,
      batchesProcessed: auditScan.pages.length + convScan.pages.length,
      scannedAuditRecords: auditScan.allDocs.length,
      scannedConversations: convScan.allDocs.length,
      reSignedAuditRecords,
      reSignedConversations,
      skippedAlreadyActive,
      resumedSkippedAlreadyCompleted,
      dependentOnPreviousKeysBefore,
      dependentOnLegacyPreHkdfBefore,
      remainingPreviousKeyDocumentsCount,
      failedDocumentsCount: 0,
      tamperedDocumentsCount,
      safeToRetirePreviousKeys,
      retirementGateReason,
      rollbackBackupPath,
      rollbackBackupSha256,
      stateFilePath,
    };
  }
}
