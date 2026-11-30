/**
 * BATERIA DE TESTES DE REMÉDIO DE AUDITORIA — FASE 6.2.2.4 (AUD-01 a AUD-07)
 * Identificador: MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1
 *
 * Escopo e transparência:
 * - Todos os testes operam localmente em ambiente isolado (sem escrita no Cloud Firestore remoto, sem chamadas Gemini faturadas, sem deploy).
 * - Certificados X.509 RSA-2048 reais (`BEGIN CERTIFICATE`) são gerados via OpenSSL local no diretório temporário do teste.
 * - O transporte Firestore usa servidor HTTP local em `127.0.0.1` com suporte a paginação `:runQuery` (`__name__` ASC) e concorrência otimista (`currentDocument.updateTime`).
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiExplanationService } from './application/ai/AiExplanationService';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { GameGenerationService } from './application/combinatorial/GameGenerationService';
import { GetStatisticalAnalysis } from './application/statistics/GetStatisticalAnalysis';
import { AiAuditRepository } from './data/ai/AiAuditRepository';
import { AiPersistenceMigrationService } from './data/ai/AiPersistenceMigrationService';
import { AiProviderAdapter } from './data/ai/AiProviderAdapter';
import {
  CloudFirestoreRestTransport,
  FirestoreAiAuditRepository,
  decodeFirestoreDocumentFields,
  encodeFirestoreDocumentFields,
} from './data/ai/FirestoreAiAuditRepository';
import { FirestoreHmacRotationService } from './data/ai/FirestoreHmacRotationService';
import { CombinatorialPersistenceRepository } from './data/combinatorial/CombinatorialPersistenceRepository';
import { redactSensitiveStrings } from './data/importers/FirestoreAdminMigrator';
import { PersistentOfficialHistoryStore } from './data/importers/PersistentOfficialHistoryStore';
import { computeSha256Hex } from './data/importers/OfficialCaixaSyncEngine';
import { HistoricalStatisticsRepository } from './data/statistics/HistoricalStatisticsRepository';
import { StatisticalSnapshotRepository } from './data/statistics/StatisticalSnapshotRepository';
import { FirebaseIdTokenVerifier } from './security/FirebaseIdTokenVerifier';
import { ServerHmacKeyManager, type HmacKeyDomain } from './security/ServerHmacKeyManager';

function createStrongSecret(tag: string): string {
  return `msia-6224-${tag}-${crypto.randomBytes(24).toString('base64url')}`;
}

function signRsa256Jwt(
  privateKeyPem: string,
  header: Record<string, unknown>,
  payload: Record<string, unknown>
): string {
  const h = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
  const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`, 'utf8');
  signer.end();
  const sig = signer.sign(privateKeyPem).toString('base64url');
  return `${h}.${p}.${sig}`;
}

/**
 * Gera chave privada RSA-2048 e certificado X.509 (`BEGIN CERTIFICATE`) real usando OpenSSL CLI.
 */
function generateSelfSignedX509CertPem(dir: string, label: string, days = 10): {
  privateKeyPem: string;
  certificatePem: string;
  validFromMs: number;
  validToMs: number;
} {
  const keyPath = path.join(dir, `${label}.key.pem`);
  const certPath = path.join(dir, `${label}.cert.pem`);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      String(days),
      '-subj',
      `/CN=${label}.firebase.test`,
    ],
    { stdio: 'ignore' }
  );
  const privateKeyPem = fs.readFileSync(keyPath, 'utf8');
  const certificatePem = fs.readFileSync(certPath, 'utf8');
  const parsed = new crypto.X509Certificate(certificatePem);
  return {
    privateKeyPem,
    certificatePem,
    validFromMs: Date.parse(parsed.validFrom),
    validToMs: Date.parse(parsed.validTo),
  };
}

class LocalPaginatedFirestoreServer {
  private readonly storeFile: string;
  private server: http.Server | null = null;
  public baseUrl = '';
  public failAfterWriteCount: number | null = null;
  public writeCount = 0;
  public injectOneTimeUpdateConflictForDocId: string | null = null;
  private seq = 0;

  public constructor(storeFile: string) {
    this.storeFile = storeFile;
    fs.writeFileSync(this.storeFile, JSON.stringify({}), 'utf8');
  }

  private readState(): Record<string, Record<string, { fields: Record<string, any>; updateTime: string }>> {
    return JSON.parse(fs.readFileSync(this.storeFile, 'utf8'));
  }

  private writeState(state: Record<string, any>): void {
    fs.writeFileSync(this.storeFile, JSON.stringify(state, null, 2), 'utf8');
  }

  public putRawDoc(collection: string, docId: string, data: Record<string, unknown>): string {
    const state = this.readState();
    state[collection] = state[collection] ?? {};
    this.seq += 1;
    const updateTime = `2026-11-17T08:00:${String(this.seq % 60).padStart(2, '0')}.${String(this.seq).padStart(6, '0')}Z`;
    state[collection][docId] = {
      fields: encodeFirestoreDocumentFields(data),
      updateTime,
    };
    this.writeState(state);
    return updateTime;
  }

  public readDoc(collection: string, docId: string): Record<string, unknown> | null {
    const state = this.readState();
    const entry = state[collection]?.[docId];
    return entry ? decodeFirestoreDocumentFields(entry.fields) : null;
  }

  public async start(): Promise<void> {
    this.server = http.createServer(async (req, res) => {
      try {
        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(parsedUrl.pathname);
        let rawBody = '';
        for await (const chunk of req) rawBody += chunk;

        if (req.method === 'POST' && pathname.endsWith('/documents:runQuery')) {
          const body = rawBody ? JSON.parse(rawBody) : {};
          const sq = body.structuredQuery ?? {};
          const collection = sq.from?.[0]?.collectionId;
          const filterUser = sq.where?.fieldFilter?.value?.stringValue;
          const orderField = sq.orderBy?.[0]?.field?.fieldPath ?? 'updatedAtUtc';
          const direction = sq.orderBy?.[0]?.direction ?? 'DESCENDING';
          const limit = typeof sq.limit === 'number' ? sq.limit : 50;
          const state = this.readState();
          const colDocs = state[collection] ?? {};

          let entries = Object.entries(colDocs).map(([docId, snap]) => ({
            docId,
            snap,
            decoded: decodeFirestoreDocumentFields(snap.fields),
          }));

          if (filterUser) {
            entries = entries.filter((item) => item.decoded.userId === filterUser);
          }

          if (orderField === '__name__') {
            entries.sort((a, b) =>
              direction === 'ASCENDING'
                ? a.docId.localeCompare(b.docId)
                : b.docId.localeCompare(a.docId)
            );
            const cursorRef: string | undefined = sq.startAt?.values?.[0]?.referenceValue;
            if (cursorRef) {
              const afterDocId = cursorRef.split('/').pop() ?? '';
              entries = entries.filter((item) => item.docId.localeCompare(afterDocId) > 0);
            }
          } else {
            entries.sort((a, b) =>
              String(b.decoded[orderField] ?? '').localeCompare(String(a.decoded[orderField] ?? ''))
            );
          }

          const matched = entries.slice(0, limit).map((item) => ({
            document: {
              name: `projects/test/databases/test/documents/${collection}/${item.docId}`,
              fields: item.snap.fields,
              updateTime: item.snap.updateTime,
            },
          }));
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(matched));
          return;
        }

        const idx = pathname.indexOf('/documents/');
        const parts = pathname.slice(idx + '/documents/'.length).split('/').filter(Boolean);
        const [collection, docId] = parts;
        const state = this.readState();
        state[collection] = state[collection] ?? {};

        if (req.method === 'GET') {
          const found = state[collection][docId];
          if (!found) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              name: `projects/test/databases/test/documents/${collection}/${docId}`,
              fields: found.fields,
              updateTime: found.updateTime,
            })
          );
          return;
        }

        if (req.method === 'PATCH') {
          this.writeCount += 1;
          if (this.failAfterWriteCount !== null && this.writeCount > this.failAfterWriteCount) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: { code: 503, message: 'Simulated outage during batch rotation/migration' } }));
            return;
          }

          if (this.injectOneTimeUpdateConflictForDocId === docId) {
            this.injectOneTimeUpdateConflictForDocId = null;
            // Avança updateTime no servidor simulando alteração concorrente externa
            this.seq += 1;
            if (state[collection][docId]) {
              state[collection][docId].updateTime = `2026-11-17T08:01:${String(this.seq % 60).padStart(2, '0')}.${String(this.seq).padStart(6, '0')}Z`;
              this.writeState(state);
            }
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, status: 'ABORTED', message: 'Concurrent update conflict' } }));
            return;
          }

          const body = rawBody ? JSON.parse(rawBody) : {};
          const existsPrecond = parsedUrl.searchParams.get('currentDocument.exists');
          const expectedUpdateTime = parsedUrl.searchParams.get('currentDocument.updateTime');
          const existing = state[collection][docId];

          if (existsPrecond === 'false' && existing) {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, message: 'ALREADY_EXISTS' } }));
            return;
          }
          if (expectedUpdateTime && existing && existing.updateTime !== expectedUpdateTime) {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, message: 'UPDATE_TIME_MISMATCH' } }));
            return;
          }

          this.seq += 1;
          const updateTime = `2026-11-17T08:02:${String(this.seq % 60).padStart(2, '0')}.${String(this.seq).padStart(6, '0')}Z`;
          state[collection][docId] = { fields: body.fields ?? {}, updateTime };
          this.writeState(state);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ name: docId, fields: body.fields ?? {}, updateTime }));
          return;
        }

        if (req.method === 'DELETE') {
          delete state[collection][docId];
          this.writeState(state);
          res.statusCode = 200;
          res.end(JSON.stringify({}));
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      } catch {
        if (!res.writableEnded) res.destroy();
      }
    });

    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', () => resolve()));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1`;
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}

describe('Fase 6.2.2.4 — Remédio dos Achados AUD-01 a AUD-07', () => {
  let tempDir = '';
  let firestoreServer: LocalPaginatedFirestoreServer;
  let x509Bundle: ReturnType<typeof generateSelfSignedX509CertPem>;
  const projectId = 'affable-keep-6c70r';
  const issuer = `https://securetoken.google.com/${projectId}`;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-p6224-'));
    x509Bundle = generateSelfSignedX509CertPem(tempDir, 'firebase-x509-rsa2048', 10);
    firestoreServer = new LocalPaginatedFirestoreServer(path.join(tempDir, 'firestore_p6224.json'));
    await firestoreServer.start();
  });

  afterAll(async () => {
    await firestoreServer?.stop();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  const makeX509Token = (
    overrides: Record<string, unknown> = {},
    nowSec: number = Math.floor(Date.now() / 1000)
  ): string =>
    signRsa256Jwt(
      x509Bundle.privateKeyPem,
      { alg: 'RS256', kid: 'kid-x509-1', typ: 'JWT' },
      {
        iss: issuer,
        aud: projectId,
        sub: 'uid-x509-alpha',
        user_id: 'uid-x509-alpha',
        auth_time: nowSec - 60,
        iat: nowSec - 30,
        exp: nowSec + 3600,
        email: 'user@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
        ...overrides,
      }
    );

  // =========================================================================
  // AUD-01: AUTORIDADE ADMINISTRATIVA ESTRITA
  // =========================================================================
  it('AUD-01: Exige MIGRATION_ADMIN_UIDS, claim específica MIGRATION_ADMIN e emailVerified=true; rejeita admins genéricos e usuários comuns', async () => {
    const prevAllowlist = process.env.MIGRATION_ADMIN_UIDS;
    const storePath = path.join(tempDir, 'aud01_store.json');
    const localRepo = new AiAuditRepository({ storageFilePath: storePath });
    localRepo.recordExplanationAudit({
      traceability: {
        requestId: 'req-aud01',
        userId: 'user-aud01',
        generatedAtUtc: '2026-11-17T08:00:00.000Z',
        explanationType: 'NUMBER',
        contestNumber: 3080,
        snapshotId: 'snap-aud01',
        inputHistoryHash: 'a'.repeat(64),
        statisticalEngineVersion: '4.0.0',
        classifierVersion: '4.0.0',
        combinatorialEngineVersion: '5.0.0',
        aiEngineVersion: '6.0.0',
        aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
        providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
        modelId: 'deterministic-grounded-explainer-v6.0.0',
        providerStatus: 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS',
        externalProviderConnected: false,
        providerDisclosure: 'Grounded',
        safetyValidationPassed: true,
        validationViolationsCorrected: [],
        requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE',
        latencyMs: 1,
        estimatedPromptTokens: 5,
        estimatedCompletionTokens: 10,
      },
      minimizedContextSummary: 'AUD-01 test',
    });

    const verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      certificatesProvider: async () => ({
        certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
        maxAgeSeconds: 300,
      }),
      revocationChecker: async () => ({ revoked: false }),
    });

    const commonUserToken = makeX509Token({ sub: 'common-user-1', user_id: 'common-user-1' });
    const genericAdminBoolToken = makeX509Token({
      sub: 'admin-generic-1',
      user_id: 'admin-generic-1',
      admin: true,
    });
    const genericSuperAdminRoleToken = makeX509Token({
      sub: 'admin-super-1',
      user_id: 'admin-super-1',
      role: 'SUPER_ADMIN',
    });
    const unverifiedMigAdminToken = makeX509Token({
      sub: 'mig-admin-ok',
      user_id: 'mig-admin-ok',
      role: 'MIGRATION_ADMIN',
      email_verified: false,
    });
    const unauthorizedUidMigAdminToken = makeX509Token({
      sub: 'mig-admin-outside-list',
      user_id: 'mig-admin-outside-list',
      role: 'MIGRATION_ADMIN',
      email_verified: true,
    });
    const authorizedMigAdminToken = makeX509Token({
      sub: 'mig-admin-ok',
      user_id: 'mig-admin-ok',
      role: 'MIGRATION_ADMIN',
      email_verified: true,
    });

    try {
      // 1. Configuração ausente/vazia em MIGRATION_ADMIN_UIDS bloqueia fail-closed
      delete process.env.MIGRATION_ADMIN_UIDS;
      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: authorizedMigAdminToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_ADMIN_ALLOWLIST_NOT_CONFIGURED/);

      process.env.MIGRATION_ADMIN_UIDS = '   ,  ';
      await expect(
        AiPersistenceMigrationService.issueProductionAuthorization({
          adminBearerToken: authorizedMigAdminToken,
          firebaseIdTokenVerifier: verifier,
          sourceFilePath: storePath,
          justification: 'Teste sem allowlist configurada',
        })
      ).rejects.toThrow(/MIGRATION_ADMIN_ALLOWLIST_NOT_CONFIGURED/);

      // Configura allowlist explícita
      process.env.MIGRATION_ADMIN_UIDS = 'mig-admin-ok,admin-generic-1,admin-super-1';

      // 2. Usuário comum rejeitado
      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: commonUserToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_NON_ADMIN_USER/);

      // 3. Claims genéricas (`admin: true` e `SUPER_ADMIN`) NÃO substituem `MIGRATION_ADMIN`
      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: genericAdminBoolToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_GENERIC_ADMIN_CLAIM/);

      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: genericSuperAdminRoleToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_GENERIC_ADMIN_CLAIM/);

      // 4. E-mail não verificado rejeitado mesmo com claim MIGRATION_ADMIN e UID na allowlist
      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: unverifiedMigAdminToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_UNVERIFIED_EMAIL/);

      // 5. UID fora de MIGRATION_ADMIN_UIDS rejeitado mesmo com claim MIGRATION_ADMIN e emailVerified
      await expect(
        AiPersistenceMigrationService.verifyMigrationAdminIdentity({
          adminBearerToken: unauthorizedUidMigAdminToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_UNAUTHORIZED_ADMIN_UID/);

      // 6. Admin válido (MIGRATION_ADMIN + emailVerified=true + UID autorizado + revogação verificada) aceito
      const verified = await AiPersistenceMigrationService.verifyMigrationAdminIdentity({
        adminBearerToken: authorizedMigAdminToken,
        firebaseIdTokenVerifier: verifier,
      });
      expect(verified.authorized).toBe(true);
      expect(verified.adminUid).toBe('mig-admin-ok');
      expect(verified.role).toBe('MIGRATION_ADMIN');
      expect(verified.emailVerified).toBe(true);
      expect(verified.revocationChecked).toBe(true);
    } finally {
      if (prevAllowlist === undefined) delete process.env.MIGRATION_ADMIN_UIDS;
      else process.env.MIGRATION_ADMIN_UIDS = prevAllowlist;
    }
  });

  // =========================================================================
  // AUD-02: CONSUMO SINGLE-USE, ANTI-REPLAY E TRAVA DE CONCORRÊNCIA
  // =========================================================================
  it('AUD-02: Consumo único atômico (approvalId + nonce), bloqueia replay, concorrência e falha sem gravar se inválido', async () => {
    const prevAllowlist = process.env.MIGRATION_ADMIN_UIDS;
    process.env.MIGRATION_ADMIN_UIDS = 'aud02-admin-1';

    try {
      const storePath = path.join(tempDir, 'aud02_store.json');
      const statePath = path.join(tempDir, 'aud02_state.json');
      const ledgerDir = path.join(tempDir, 'aud02_ledgers');
      const localRepo = new AiAuditRepository({ storageFilePath: storePath });
      localRepo.recordExplanationAudit({
        traceability: {
          requestId: 'req-aud02',
          userId: 'user-aud02',
          generatedAtUtc: '2026-11-17T08:05:00.000Z',
          explanationType: 'NUMBER',
          contestNumber: 3080,
          snapshotId: 'snap-aud02',
          inputHistoryHash: 'b'.repeat(64),
          statisticalEngineVersion: '4.0.0',
          classifierVersion: '4.0.0',
          combinatorialEngineVersion: '5.0.0',
          aiEngineVersion: '6.0.0',
          aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
          providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
          modelId: 'deterministic-grounded-explainer-v6.0.0',
          providerStatus: 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS',
          externalProviderConnected: false,
          providerDisclosure: 'Grounded',
          safetyValidationPassed: true,
          validationViolationsCorrected: [],
          requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE',
          latencyMs: 1,
          estimatedPromptTokens: 5,
          estimatedCompletionTokens: 10,
        },
        minimizedContextSummary: 'AUD-02 audit record',
      });

      const verifier = new FirebaseIdTokenVerifier({
        expectedProjectId: projectId,
        certificatesProvider: async () => ({
          certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
          maxAgeSeconds: 300,
        }),
        revocationChecker: async () => ({ revoked: false }),
      });
      const adminToken = makeX509Token({
        sub: 'aud02-admin-1',
        user_id: 'aud02-admin-1',
        role: 'MIGRATION_ADMIN',
        email_verified: true,
      });

      const targetRepo = new FirestoreAiAuditRepository({
        auditRecordsCollection: 'aud02Records',
        conversationsCollection: 'aud02Convs',
        transport: new CloudFirestoreRestTransport({ customBaseUrl: firestoreServer.baseUrl }),
      });

      const approval = await AiPersistenceMigrationService.issueProductionAuthorization({
        adminBearerToken: adminToken,
        firebaseIdTokenVerifier: verifier,
        sourceFilePath: storePath,
        justification: 'Teste AUD-02 single-use e concorrencia',
      });
      expect(approval.nonce).toMatch(/^[a-f0-9]{32}$/);

      // 1. Nonce adulterado é rejeitado ANTES de iniciar qualquer escrita no Firestore
      const writeCountBeforeTampered = firestoreServer.writeCount;
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: storePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: statePath,
          approvalLedgerDir: ledgerDir,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: { ...approval, nonce: 'f'.repeat(32) },
        })
      ).rejects.toThrow(/MIGRATION_BLOCKED_PRODUCTION_PROTECTION/);
      expect(firestoreServer.writeCount).toBe(writeCountBeforeTampered);

      // 2. Corrida concorrente com o mesmo approvalId/nonce (mesmo tentando contornar stateFilePath): apenas 1 executa e a outra falha antes de escrever
      const statePathA = path.join(tempDir, 'aud02_state_a.json');
      const statePathB = path.join(tempDir, 'aud02_state_b.json');
      const [resA, resB] = await Promise.allSettled([
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: storePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: statePathA,
          approvalLedgerDir: ledgerDir,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: approval,
        }),
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: storePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: statePathB,
          approvalLedgerDir: ledgerDir,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: approval,
        }),
      ]);
      const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
      const rejected = [resA, resB].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(String(rejected[0].reason)).toMatch(
        /MIGRATION_APPROVAL_CONCURRENT_USE_BLOCKED|MIGRATION_APPROVAL_ALREADY_CONSUMED/
      );

      // 3. Replay pós-conclusão bloqueado permanentemente (inclusive via dryRun)
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: storePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: statePathA,
          approvalLedgerDir: ledgerDir,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: approval,
        })
      ).rejects.toThrow(/MIGRATION_APPROVAL_ALREADY_CONSUMED/);

      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: storePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: true,
          migrationStateFilePath: statePathA,
          approvalLedgerDir: ledgerDir,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: approval,
        })
      ).rejects.toThrow(/MIGRATION_APPROVAL_ALREADY_CONSUMED/);
    } finally {
      if (prevAllowlist === undefined) delete process.env.MIGRATION_ADMIN_UIDS;
      else process.env.MIGRATION_ADMIN_UIDS = prevAllowlist;
    }
  });

  // =========================================================================
  // AUD-03: SEPARAÇÃO DE DOMÍNIOS HKDF-SHA256 E TRANSIÇÃO CONTROLADA
  // =========================================================================
  it('AUD-03: Deriva subchaves HKDF-SHA256 distintas por domínio, bloqueia reuso cross-domain e suporta upgrade legado controlado', () => {
    const master = createStrongSecret('hkdf-master');
    const domains: HmacKeyDomain[] = [
      'SESSION_TOKEN',
      'AI_AUDIT_AND_CHAT',
      'MIGRATION_PRODUCTION_APPROVAL',
      'MIGRATION_EXECUTION_STATE',
    ];

    // Subchaves distintas entre todos os 4 domínios
    const subkeyHexes = domains.map((d) => ServerHmacKeyManager.deriveDomainSubkey(master, d).toString('hex'));
    expect(new Set(subkeyHexes).size).toBe(4);
    for (const hex of subkeyHexes) {
      expect(hex).toHaveLength(64); // 256 bits
    }

    // Recusa uso sem domínio explícito
    expect(() => ServerHmacKeyManager.signHex('payload-sem-dominio', { secret: master })).toThrow(
      /HMAC_DOMAIN_REQUIRED/
    );

    // Assinatura de um domínio NÃO valida em nenhum outro domínio
    const payload = 'canonical-aud03-payload';
    const sessionSig = ServerHmacKeyManager.signHex(payload, { secret: master, domain: 'SESSION_TOKEN' });
    for (const other of domains.filter((d) => d !== 'SESSION_TOKEN')) {
      const check = ServerHmacKeyManager.verifyHex(payload, sessionSig, { secret: master, domain: other });
      expect(check.valid).toBe(false);
    }

    // Assinatura legada pré-HKDF (chave mestra direta) falha por padrão e passa SOMENTE em janela controlada de transição
    const legacyPreHkdfSig = crypto.createHmac('sha256', master).update(payload, 'utf8').digest('hex');
    const strictCheck = ServerHmacKeyManager.verifyHex(payload, legacyPreHkdfSig, {
      secret: master,
      domain: 'AI_AUDIT_AND_CHAT',
    });
    expect(strictCheck.valid).toBe(false);

    const transitionCheck = ServerHmacKeyManager.verifyHex(payload, legacyPreHkdfSig, {
      secret: master,
      domain: 'AI_AUDIT_AND_CHAT',
      allowLegacyMasterKeyTransition: true,
    });
    expect(transitionCheck.valid).toBe(true);
    expect(transitionCheck.usedLegacyPreHkdfKey).toBe(true);

    // Simula upgrade de store local assinado pré-HKDF -> reassinado para subchave HKDF ativa
    const upgradeStorePath = path.join(tempDir, 'aud03_legacy_upgrade.json');
    const canonicalAudit = JSON.stringify({
      auditId: 'audit-pre-hkdf-1',
      requestId: 'req-pre-1',
      userId: 'user-pre-1',
      timestampUtc: '2026-11-17T08:10:00.000Z',
      explanationType: 'NUMBER',
      contestNumber: 3080,
      snapshotId: 'snap-pre-1',
      inputHistoryHash: 'c'.repeat(64),
      statisticalEngineVersion: '4.0.0',
      combinatorialEngineVersion: '5.0.0',
      aiEngineVersion: '6.0.0',
      aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
      providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
      modelId: 'deterministic-grounded-explainer-v6.0.0',
      externalProviderConnected: false,
      requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE',
      safetyValidationPassed: true,
      violationsCorrectedCount: 0,
      minimizedContextSummary: 'Legacy pre-HKDF artifact',
    });
    const recordIntegritySha256 = computeSha256Hex(canonicalAudit);
    const legacyRecordHmacSha256 = crypto
      .createHmac('sha256', master)
      .update(canonicalAudit, 'utf8')
      .digest('hex');
    const legacyAuditEnvelopes = [
      {
        record: {
          ...JSON.parse(canonicalAudit),
          recordIntegritySha256,
        },
        recordHmacSha256: legacyRecordHmacSha256,
      },
    ];
    const innerStoreJson = JSON.stringify({
      schemaVersion: '6.1.0',
      auditRecords: legacyAuditEnvelopes,
      conversations: [],
    });
    const legacyStoreHmac = crypto
      .createHmac('sha256', master)
      .update(innerStoreJson, 'utf8')
      .digest('hex');

    fs.writeFileSync(
      upgradeStorePath,
      JSON.stringify(
        {
          schemaVersion: '6.1.0',
          updatedAtUtc: '2026-11-17T08:10:00.000Z',
          storeHmacSha256: legacyStoreHmac,
          auditRecords: legacyAuditEnvelopes,
          conversations: [],
        },
        null,
        2
      ),
      'utf8'
    );

    // Sem transição, leitura falha; com transição, reassina com HKDF e depois lê em modo estrito (sem transição)
    expect(() =>
      new AiAuditRepository({ storageFilePath: upgradeStorePath, hmacSecret: master }).listAuditRecordsForUser(
        'user-pre-1'
      )
    ).toThrow(/AI_PERSISTENCE_TAMPERED/);

    const repoUpgrade = new AiAuditRepository({
      storageFilePath: upgradeStorePath,
      hmacSecret: master,
      allowLegacyMasterKeyTransition: true,
    });
    const upgradeReport = repoUpgrade.rotateStoreHmacSignatures({ acceptLegacyPreHkdfArtifacts: true });
    expect(upgradeReport.verifiedLegacyPreHkdfTransition).toBe(true);
    expect(upgradeReport.reSignedAuditRecords).toBe(1);

    const repoStrictPostUpgrade = new AiAuditRepository({
      storageFilePath: upgradeStorePath,
      hmacSecret: master,
    });
    const upgradedRecords = repoStrictPostUpgrade.listAuditRecordsForUser('user-pre-1');
    expect(upgradedRecords).toHaveLength(1);
    expect(upgradedRecords[0].auditId).toBe('audit-pre-hkdf-1');
  });

  // =========================================================================
  // AUD-04 & AUD-07: VALIDAÇÃO TEMPORAL X.509, REVOGAÇÃO E CLOCK SKEW
  // =========================================================================
  it('AUD-04 & AUD-07: Valida temporalidade real X.509, impõe política de revogação, auth_time <= iat + skew e bounds', async () => {
    // 1. Certificado X.509 real válido no instante atual
    const nowReal = Math.floor(Date.now() / 1000);
    const validVerifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      nowEpochSecondsProvider: () => nowReal,
      certificatesProvider: async () => ({
        certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
        maxAgeSeconds: 300,
      }),
      revocationChecker: async () => ({ revoked: false }),
    });
    const okClaims = await validVerifier.verifyIdToken(makeX509Token({}, nowReal), {
      operationType: 'SESSION_EXCHANGE',
    });
    expect(okClaims.uid).toBe('uid-x509-alpha');
    expect(okClaims.revocationChecked).toBe(true);

    // 2. Certificado X.509 ainda não válido (now < validFrom) é rejeitado
    const beforeCertValidSec = Math.floor(x509Bundle.validFromMs / 1000) - 600;
    const futureCertVerifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      nowEpochSecondsProvider: () => beforeCertValidSec,
      certificatesProvider: async () => ({
        certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
        maxAgeSeconds: 300,
      }),
      revocationChecker: async () => ({ revoked: false }),
    });
    await expect(
      futureCertVerifier.verifyIdToken(makeX509Token({}, beforeCertValidSec))
    ).rejects.toThrow(/AUTH_FIREBASE_CERTIFICATE_INVALID/);

    // 3. Certificado X.509 expirado (now > validTo) é rejeitado mesmo com token recém-emitido para now
    const afterCertExpiredSec = Math.floor(x509Bundle.validToMs / 1000) + 600;
    const expiredCertVerifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      nowEpochSecondsProvider: () => afterCertExpiredSec,
      certificatesProvider: async () => ({
        certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
        maxAgeSeconds: 300,
      }),
      revocationChecker: async () => ({ revoked: false }),
    });
    await expect(
      expiredCertVerifier.verifyIdToken(makeX509Token({}, afterCertExpiredSec))
    ).rejects.toThrow(/AUTH_FIREBASE_CERTIFICATE_EXPIRED/);

    // 4. Revogação em MIGRATION_ADMIN não pode ser desligada (checkRevoked: false rejeitado com AUTH_POLICY_VIOLATION)
    await expect(
      validVerifier.verifyIdToken(makeX509Token({}, nowReal), {
        operationType: 'MIGRATION_ADMIN',
        checkRevoked: false,
      })
    ).rejects.toThrow(/AUTH_POLICY_VIOLATION/);

    // Revogação detectada bloqueia token
    const revokedCheckerVerifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      nowEpochSecondsProvider: () => nowReal,
      certificatesProvider: async () => ({
        certsByKid: { 'kid-x509-1': x509Bundle.certificatePem },
        maxAgeSeconds: 300,
      }),
      revocationChecker: async () => ({ revoked: true, reason: 'Revogado para teste AUD-04' }),
    });
    await expect(
      revokedCheckerVerifier.verifyIdToken(makeX509Token({}, nowReal), {
        operationType: 'MIGRATION_ADMIN',
      })
    ).rejects.toThrow(/AUTH_TOKEN_REVOKED/);

    // 5. AUD-07: auth_time > iat + clockSkewSeconds deve ser rejeitado
    const badAuthTimeToken = makeX509Token(
      {
        iat: nowReal - 60,
        auth_time: nowReal + 120, // muito após iat + 30s default skew
      },
      nowReal
    );
    await expect(validVerifier.verifyIdToken(badAuthTimeToken)).rejects.toThrow(/AUTH_INVALID_TOKEN/);

    // 6. AUD-07: Token expirado há 5s é rejeitado por padrão (expClockSkewSeconds=0 estrito)
    const slightlyExpiredToken = makeX509Token(
      {
        auth_time: nowReal - 400,
        iat: nowReal - 300,
        exp: nowReal - 5,
      },
      nowReal
    );
    await expect(validVerifier.verifyIdToken(slightlyExpiredToken)).rejects.toThrow(
      /AUTH_INVALID_TOKEN.*expirado/i
    );

    // Limite máximo de clock skew não permite valores abusivos
    expect(() => new FirebaseIdTokenVerifier({ expectedProjectId: projectId, clockSkewSeconds: 600 })).toThrow(
      /AUTH_FIREBASE_MISCONFIGURED/
    );
    expect(() => new FirebaseIdTokenVerifier({ expectedProjectId: projectId, expClockSkewSeconds: 120 })).toThrow(
      /AUTH_FIREBASE_MISCONFIGURED/
    );
  });

  // =========================================================================
  // AUD-05: IDENTIDADE OBRIGATÓRIA DE USUÁRIO (SEM FALLBACK local-default-user)
  // =========================================================================
  it('AUD-05: Rejeita identidade ausente ou fallback local-default-user com INVALID_USER_ID e preserva usuário autenticado', async () => {
    const historyStore = new PersistentOfficialHistoryStore();
    const statService = new GetStatisticalAnalysis(
      new HistoricalStatisticsRepository(historyStore),
      new StatisticalSnapshotRepository()
    );
    const combRepo = new CombinatorialPersistenceRepository({
      targetContestNumber: 3081,
      storageFilePath: null,
    });
    const combService = new GameGenerationService(statService, combRepo);

    expect(() => GameGenerationService.sanitizeUserId(undefined)).toThrow(/INVALID_USER_ID/);
    expect(() => GameGenerationService.sanitizeUserId('')).toThrow(/INVALID_USER_ID/);
    expect(() => GameGenerationService.sanitizeUserId('   ')).toThrow(/INVALID_USER_ID/);
    expect(() => GameGenerationService.sanitizeUserId('local-default-user')).toThrow(/INVALID_USER_ID/);
    expect(() => combService.getConfigSummary('local-default-user', 3081)).toThrow(/INVALID_USER_ID/);
    expect(() => combService.getConfigSummary('', 3081)).toThrow(/INVALID_USER_ID/);

    // Fluxo autenticado legítimo continua funcionando normalmente
    const cfg = combService.getConfigSummary('firebase-uid-valid-05', 3081);
    expect(cfg.userId).toBe('firebase-uid-valid-05');

    const aiService = new AiExplanationService({
      statisticalService: statService,
      combinatorialService: combService,
      providerAdapter: new AiProviderAdapter({ apiKey: null }),
      auditRepository: new AiAuditRepository({ storageFilePath: null }),
    });
    await expect(aiService.explainNumber('', { number: 10 })).rejects.toThrow(/INVALID_USER_ID/);
    await expect(aiService.explainNumber('local-default-user', { number: 10 })).rejects.toThrow(
      /INVALID_USER_ID/
    );
  });

  // =========================================================================
  // AUD-06: ROTAÇÃO FIRESTORE EM LOTES (DRY-RUN, PAGINAÇÃO, CONCORRÊNCIA, RETOMADA, ROLLBACK E GATE)
  // =========================================================================
  it('AUD-06: Pagina em lotes, exige dryRun=true padrão, trata concorrência otimista, retoma falha parcial e controla gate de aposentadoria', async () => {
    const oldSecret = createStrongSecret('aud06-old');
    const newSecret = createStrongSecret('aud06-new');

    const transport = new CloudFirestoreRestTransport({ customBaseUrl: firestoreServer.baseUrl });
    const auditCol = 'aud06AuditRecords';
    const convCol = 'aud06Conversations';

    // Popula 5 registros de auditoria (3 com oldSecret HKDF, 2 legados pré-HKDF com oldSecret) + 2 conversas (oldSecret)
    for (let i = 1; i <= 5; i++) {
      const docId = `aud06-rec-${String(i).padStart(2, '0')}`;
      const baseAudit = {
        auditId: docId,
        requestId: `req-rot-${i}`,
        userId: `user-rot-${(i % 2) + 1}`,
        timestampUtc: `2026-11-17T08:1${i}:00.000Z`,
        explanationType: 'NUMBER' as const,
        contestNumber: 3080,
        snapshotId: `snap-rot-${i}`,
        inputHistoryHash: 'd'.repeat(64),
        statisticalEngineVersion: '4.0.0',
        combinatorialEngineVersion: '5.0.0',
        aiEngineVersion: '6.0.0',
        aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
        providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER' as const,
        modelId: 'deterministic-grounded-explainer-v6.0.0',
        externalProviderConnected: false,
        requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE' as const,
        safetyValidationPassed: true,
        violationsCorrectedCount: 0,
        minimizedContextSummary: `Registro AUD-06 #${i}`,
      };
      const canonical = FirestoreAiAuditRepository.canonicalizeAuditRecord(baseAudit);
      const recordIntegritySha256 = computeSha256Hex(canonical);
      const recordHmacSha256 =
        i <= 2
          ? crypto.createHmac('sha256', oldSecret).update(canonical, 'utf8').digest('hex') // pré-HKDF antigo
          : ServerHmacKeyManager.signHex(canonical, { secret: oldSecret, domain: 'AI_AUDIT_AND_CHAT' });

      firestoreServer.putRawDoc(auditCol, docId, {
        ...baseAudit,
        recordIntegritySha256,
        recordHmacSha256,
        expiresAtUtc: '2027-02-15T08:00:00.000Z',
      });
    }

    for (let j = 1; j <= 2; j++) {
      const convId = `aud06-conv-${String(j).padStart(2, '0')}`;
      const thread = {
        conversationId: convId,
        userId: `user-rot-${j}`,
        title: `Conversa Rotação ${j}`,
        contestNumber: 3080,
        createdAtUtc: '2026-11-17T08:20:00.000Z',
        updatedAtUtc: '2026-11-17T08:21:00.000Z',
        snapshotId: 'snap-rot-conv',
        inputHistoryHash: 'e'.repeat(64),
        messages: [
          {
            messageId: `m-${j}`,
            role: 'user' as const,
            content: 'Analise estatistica neutra',
            createdAtUtc: '2026-11-17T08:20:30.000Z',
          },
        ],
      };
      const canonicalConv = FirestoreAiAuditRepository.canonicalizeConversationThread(thread);
      firestoreServer.putRawDoc(convCol, convId, {
        ...thread,
        threadHmacSha256: ServerHmacKeyManager.signHex(canonicalConv, {
          secret: oldSecret,
          domain: 'AI_AUDIT_AND_CHAT',
        }),
        version: 1,
        expiresAtUtc: '2027-02-15T08:00:00.000Z',
      });
    }

    const repoDualKey = new FirestoreAiAuditRepository({
      transport,
      auditRecordsCollection: auditCol,
      conversationsCollection: convCol,
      hmacSecret: newSecret,
      previousHmacSecrets: [oldSecret],
      allowLegacyMasterKeyTransition: true,
    });

    // 1. Bloqueio rígido de execução real em PRODUCTION
    await expect(
      FirestoreHmacRotationService.rotateCollectionHmacSignatures({
        repository: repoDualKey,
        targetEnvironment: 'PRODUCTION',
        dryRun: false,
        allowProductionExecution: true,
      })
    ).rejects.toThrow(/ROTATION_PRODUCTION_BLOCKED/);

    // 2. Padrão obrigatório dryRun=true: pagina lotes, zero escritas e bloqueia aposentadoria da chave antiga
    const writesBeforeDry = firestoreServer.writeCount;
    const dryReport = await FirestoreHmacRotationService.rotateCollectionHmacSignatures({
      repository: repoDualKey,
      targetEnvironment: 'EMULATOR',
      batchSize: 2,
      acceptLegacyPreHkdfArtifacts: true,
    });
    expect(dryReport.dryRun).toBe(true);
    expect(firestoreServer.writeCount).toBe(writesBeforeDry);
    expect(dryReport.scannedAuditRecords).toBe(5);
    expect(dryReport.scannedConversations).toBe(2);
    expect(dryReport.dependentOnLegacyPreHkdfBefore).toBe(2);
    expect(dryReport.dependentOnPreviousKeysBefore).toBe(7);
    expect(dryReport.remainingPreviousKeyDocumentsCount).toBe(7);
    expect(dryReport.safeToRetirePreviousKeys).toBe(false);

    // 3. Execução com falha parcial controlada após 3 escritas + criação de backup rollback + checkpoint assinado
    const stateFilePath = path.join(tempDir, 'aud06_rotation_state.json');
    const rollbackBackupPath = path.join(tempDir, 'aud06_rotation_backup.json');
    firestoreServer.writeCount = 0;
    firestoreServer.failAfterWriteCount = 3; // grava 3 docs e falha no 4o

    await expect(
      FirestoreHmacRotationService.rotateCollectionHmacSignatures({
        repository: repoDualKey,
        targetEnvironment: 'EMULATOR',
        dryRun: false,
        batchSize: 2,
        stateFilePath,
        rollbackBackupPath,
        acceptLegacyPreHkdfArtifacts: true,
      })
    ).rejects.toThrow(/AI_FIRESTORE_UNAVAILABLE|503/);

    expect(fs.existsSync(rollbackBackupPath)).toBe(true);
    const partialState = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    expect(partialState.status).toBe('PARTIAL_FAILED_REQUIRES_RECOVERY');
    expect(partialState.completedDocKeys).toHaveLength(3);

    // Tentativa sem allowResumeAfterPartialFailure é bloqueada
    firestoreServer.failAfterWriteCount = null;
    await expect(
      FirestoreHmacRotationService.rotateCollectionHmacSignatures({
        repository: repoDualKey,
        targetEnvironment: 'EMULATOR',
        dryRun: false,
        batchSize: 2,
        stateFilePath,
        rollbackBackupPath,
        acceptLegacyPreHkdfArtifacts: true,
      })
    ).rejects.toThrow(/ROTATION_PREVIOUS_PARTIAL_FAILURE_REQUIRES_RECOVERY/);

    // 4. Retomada autorizada + conflito de concorrência otimista em aud06-rec-05 (resolvido via retry)
    firestoreServer.injectOneTimeUpdateConflictForDocId = 'aud06-rec-05';
    const resumedReport = await FirestoreHmacRotationService.rotateCollectionHmacSignatures({
      repository: repoDualKey,
      targetEnvironment: 'EMULATOR',
      dryRun: false,
      batchSize: 2,
      stateFilePath,
      rollbackBackupPath,
      allowResumeAfterPartialFailure: true,
      acceptLegacyPreHkdfArtifacts: true,
    });
    expect(resumedReport.resumedSkippedAlreadyCompleted).toBe(3);
    expect(resumedReport.reSignedAuditRecords + resumedReport.reSignedConversations).toBe(4);
    expect(resumedReport.remainingPreviousKeyDocumentsCount).toBe(0);
    expect(resumedReport.safeToRetirePreviousKeys).toBe(true);
    expect(resumedReport.rollbackBackupSha256).toHaveLength(64);
    expect(computeSha256Hex(fs.readFileSync(rollbackBackupPath, 'utf8'))).toBe(
      resumedReport.rollbackBackupSha256
    );

    // 5. Idempotência em segunda passagem completa (sem state prévio bloqueante)
    const idempotentReport = await FirestoreHmacRotationService.rotateCollectionHmacSignatures({
      repository: repoDualKey,
      targetEnvironment: 'EMULATOR',
      dryRun: false,
      batchSize: 2,
      acceptLegacyPreHkdfArtifacts: true,
    });
    expect(idempotentReport.reSignedAuditRecords).toBe(0);
    expect(idempotentReport.reSignedConversations).toBe(0);
    expect(idempotentReport.skippedAlreadyActive).toBe(7);
    expect(idempotentReport.safeToRetirePreviousKeys).toBe(true);

    // 6. Após aposentar chave antiga + desativar transição pré-HKDF, todos os documentos continuam íntegros com newSecret apenas
    const repoNewOnly = new FirestoreAiAuditRepository({
      transport,
      auditRecordsCollection: auditCol,
      conversationsCollection: convCol,
      hmacSecret: newSecret,
    });
    const user1Audits = await repoNewOnly.listAuditRecordsForUser('user-rot-1');
    const user2Audits = await repoNewOnly.listAuditRecordsForUser('user-rot-2');
    expect(user1Audits.length + user2Audits.length).toBe(5);
    const user1Convs = await repoNewOnly.listConversationsForUser('user-rot-1');
    expect(user1Convs).toHaveLength(1);
  });

  // =========================================================================
  // AUD-07: REDAÇÃO DE JWTs AVULSOS E BEARER TOKENS SEM FALSOS POSITIVOS
  // =========================================================================
  it('AUD-07: Redige JWTs avulsos e tokens Bearer sem destruir códigos operacionais, hashes ou URLs benignas', () => {
    const fakeJwt = `${Buffer.from('{"alg":"RS256","kid":"k1"}').toString('base64url')}.${Buffer.from('{"sub":"u1"}').toString('base64url')}.${Buffer.from('signature-bytes-12345').toString('base64url')}`;
    const rawLog =
      `[AUTH_INVALID_TOKEN] Falha ao processar Bearer secret-token-xyz, JWT avulso=${fakeJwt} e msia_tok.payload123.sig456; ` +
      `contestNumber=3080 snapshot=snap-2026.01.v2 sha256=${'ab'.repeat(32)} endpoint=https://example.org/api/v1.2/status`;

    const clean = redactSensitiveStrings(rawLog);
    expect(clean).not.toContain(fakeJwt);
    expect(clean).not.toContain('secret-token-xyz');
    expect(clean).not.toContain('msia_tok.payload123');
    expect(clean).toContain('[REDACTED_JWT]');
    expect(clean).toContain('Bearer [REDACTED_TOKEN]');
    // Preserva metadados operacionais críticos sem falsos positivos
    expect(clean).toContain('AUTH_INVALID_TOKEN');
    expect(clean).toContain('contestNumber=3080');
    expect(clean).toContain('snap-2026.01.v2');
    expect(clean).toContain('ab'.repeat(32));
    expect(clean).toContain('https://example.org/api/v1.2/status');
  });
});
