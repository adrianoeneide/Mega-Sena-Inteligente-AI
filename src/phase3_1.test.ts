/**
 * MÓDULO 9: TESTING — Suíte Automatizada Completa da Fase 3.1 (Correção da Persistência, Integração e Homologação)
 *
 * Cobre integralmente todos os grupos exigidos na Etapa G da Fase 3.1:
 * 1. Testes de Dados (3.079 registros, Concurso 1, Concurso 3.079, lacunas, 6 dezenas 1..60, hashes SHA-256, datas, schemaVersion 3.1.0)
 * 2. Testes de Persistência e Migração (gravação em lotes com checkpoints, leitura, reexecução idempotente, retomada após interrupção, divergência de hash -> NEEDS_REVIEW, reconciliação independente de 3 vias, redação de credenciais)
 * 3. Testes de Segurança (cliente não autenticado, autenticado comum, sem autorização admin, leitura de VALIDATED, bloqueio de leitura não validada, bloqueio de escrita cliente, bloqueio de coleções administrativas)
 * 4. Testes de Integração (paginação por cursor e página, consulta com filtro de validação, continuidade entre páginas, tratamento de erros vs estado vazio, ausência de duplicação, bloqueio de cache incompleto como histórico completo)
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidationStatus } from './core/AppConfig';
import {
  FirestoreAdminMigrator,
  InMemoryFirestoreStorageAdapter,
  MigrationCheckpoint,
  mergeCursorPagesWithoutDuplicates,
  redactSensitiveStrings,
  verifyHistoryCompleteness,
} from './data/importers/FirestoreAdminMigrator';
import { OfficialCaixaContestRepository } from './data/importers/OfficialCaixaSyncEngine';
import { Contest, ensureUnifiedContestSchema } from './domain/models/Entities';
import { evaluateFirestoreRuleRequest } from './testing/firestoreIsolationSimulator';

const CACHE_PATH = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');
const RECONCILIATION_PATH = path.resolve(
  process.cwd(),
  'data/firestore_phase3_1_reconciliation_report.json'
);

const rawCache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
const officialContests: Contest[] = rawCache.contests;

describe('FASE 3.1 — Etapa G.1: Testes de Dados (Concursos Oficiais #1 a #3080)', () => {
  it('1. Valida todos os registros esperados sem lacunas e sem duplicações', () => {
    const report = FirestoreAdminMigrator.validateSourceContestsBeforeMigration(officialContests);
    expect(report.isValid).toBe(true);
    expect(report.totalContests).toBe(3080);
    expect(report.firstContestNumber).toBe(1);
    expect(report.lastContestNumber).toBe(3080);
    expect(report.missingGaps).toHaveLength(0);
    expect(report.duplicateNumbers).toHaveLength(0);
    expect(report.invalidStructureContests).toHaveLength(0);
    expect(report.sha256VerifiedCount).toBe(3080);
  });

  it('2. Valida Concurso #1, Concurso #3079 e Concurso #3080 com todos os campos da Fase 3 e Fase 3.1', () => {
    const c1 = officialContests[0];
    const c3079 = officialContests.find((c) => c.contestNumber === 3079)!;
    const c3080 = officialContests[officialContests.length - 1];

    expect(c1.contestNumber).toBe(1);
    expect(c1.drawDate).toBe('1996-03-11');
    expect(c1.drawnNumbers).toEqual([4, 5, 30, 33, 41, 52]);
    expect(c1.numbers).toEqual([4, 5, 30, 33, 41, 52]);
    expect(c1.drawOrder).toEqual([41, 5, 4, 52, 30, 33]);
    expect(c1.validationStatus).toBe(ValidationStatus.VALIDATED);
    expect(c1.payloadHash).toBe('300dfd40b8dffc114f75322aaa06bbf22d147c622fccf2650ff3b1ab08c53508');
    expect(c1.sourceHash).toBe('300dfd40b8dffc114f75322aaa06bbf22d147c622fccf2650ff3b1ab08c53508');
    expect(c1.importedAt).toBe(c1.sourceFetchedAt);
    expect(c1.schemaVersion).toBe('3.1.0');

    expect(c3079.contestNumber).toBe(3079);
    expect(c3079.drawDate).toBe('2026-10-30');
    expect(c3079.drawnNumbers).toEqual([5, 9, 16, 40, 41, 59]);
    expect(c3079.numbers).toEqual([5, 9, 16, 40, 41, 59]);
    expect(c3079.drawOrder).toEqual([5, 40, 9, 59, 41, 16]);
    expect(c3079.validationStatus).toBe(ValidationStatus.VALIDATED);
    expect(c3079.payloadHash).toBe(
      '8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9'
    );
    expect(c3079.sourceHash).toBe(
      '8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9'
    );
    expect(c3079.schemaVersion).toBe('3.1.0');

    expect(c3080.contestNumber).toBe(3080);
    expect(c3080.drawDate).toBe('2026-11-01');
    expect(c3080.numbers).toEqual([13, 17, 28, 29, 39, 58]);
    expect(c3080.drawOrder).toEqual([29, 28, 13, 17, 58, 39]);
  });

  it('3. Valida seis dezenas inteiras entre 1 e 60, sem repetição, ordenadas e integridade dos hashes SHA-256', () => {
    const shaRegex = /^[a-f0-9]{64}$/;
    for (let i = 0; i < officialContests.length; i++) {
      const c = officialContests[i];
      expect(c.contestNumber).toBe(i + 1);
      expect(c.drawnNumbers).toHaveLength(6);
      expect(c.numbers).toEqual(c.drawnNumbers);
      expect(new Set(c.drawnNumbers).size).toBe(6);
      for (let j = 0; j < 6; j++) {
        const n = c.drawnNumbers[j];
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(60);
        if (j > 0) {
          expect(n).toBeGreaterThan(c.drawnNumbers[j - 1]);
        }
      }
      expect(shaRegex.test(c.payloadHash)).toBe(true);
      expect(c.sourceHash).toBe(c.payloadHash);
    }
  });
});

describe('FASE 3.1 — Etapa G.2: Testes de Persistência, Checkpoints, Idempotência e Reconciliação', () => {
  it('4. Executa migração dos concursos em lotes, lê todos os documentos gravados e reconcilia 100%', async () => {
    const storage = new InMemoryFirestoreStorageAdapter();
    const checkpoints: MigrationCheckpoint[] = [];

    const { checkpoint, batchRecord } =
      await FirestoreAdminMigrator.runIdempotentMigrationWithCheckpoints(officialContests, storage, {
        batchSize: 250,
        onCheckpoint: (cp) => {
          checkpoints.push(cp);
        },
      });

    expect(checkpoint.status).toBe('COMPLETED');
    expect(checkpoint.lastCompletedContestNumber).toBe(3080);
    expect(checkpoint.insertedCount).toBe(3080);
    expect(checkpoint.skippedIdempotentCount).toBe(0);
    expect(checkpoints.length).toBe(Math.ceil(3080 / 250));
    expect(batchRecord.status).toBe('COMPLETED');

    // Reconciliação independente de 3 vias (Etapa D)
    const reconciliation = await FirestoreAdminMigrator.reconcileSourceAndFirestore(
      officialContests,
      storage,
      {
        importedValidatedCount: checkpoint.insertedCount,
        skippedIdempotentCount: checkpoint.skippedIdempotentCount,
        flaggedNeedsReviewCount: checkpoint.flaggedNeedsReviewCount,
      }
    );

    expect(reconciliation.isFullyReconciled).toBe(true);
    expect(reconciliation.reconciliationStatus).toBe('RECONCILED_3079_IN_FIRESTORE');
    expect(reconciliation.sourceFileCount).toBe(3080);
    expect(reconciliation.firestorePersistedCount).toBe(3080);
    expect(reconciliation.firestoreValidatedCount).toBe(3080);
    expect(reconciliation.firestoreMissingGaps).toHaveLength(0);
    expect(reconciliation.firestoreDuplicateIds).toHaveLength(0);
    expect(reconciliation.hashMismatchesWithSource).toHaveLength(0);
  });

  it('5. Comprova idempotência na reexecução da migração (0 novas inserções, todos ignorados por hash idêntico, 0 duplicatas)', async () => {
    const storage = new InMemoryFirestoreStorageAdapter(officialContests);

    const { checkpoint } = await FirestoreAdminMigrator.runIdempotentMigrationWithCheckpoints(
      officialContests,
      storage,
      { batchSize: 500 }
    );

    expect(checkpoint.status).toBe('COMPLETED');
    expect(checkpoint.insertedCount).toBe(0);
    expect(checkpoint.skippedIdempotentCount).toBe(3080);
    expect(checkpoint.flaggedNeedsReviewCount).toBe(0);

    const allPersisted = await storage.listAllPersistedContests();
    expect(allPersisted).toHaveLength(3080);
  });

  it('6. Comprova recuperação exata por checkpoint após interrupção no concurso #1200', async () => {
    const storage = new InMemoryFirestoreStorageAdapter();

    // Execução 1: interrompida após 1.200 concursos
    const run1 = await FirestoreAdminMigrator.runIdempotentMigrationWithCheckpoints(
      officialContests,
      storage,
      {
        batchSize: 200,
        stopAfterProcessedCount: 1200,
      }
    );

    expect(run1.checkpoint.status).toBe('INTERRUPTED');
    expect(run1.checkpoint.lastCompletedContestNumber).toBe(1200);
    expect(run1.checkpoint.insertedCount).toBe(1200);
    expect((await storage.listAllPersistedContests()).length).toBe(1200);

    // Execução 2: retomada a partir do checkpoint salvo em run1.checkpoint
    const run2 = await FirestoreAdminMigrator.runIdempotentMigrationWithCheckpoints(
      officialContests,
      storage,
      {
        batchSize: 300,
        resumeCheckpoint: run1.checkpoint,
      }
    );

    expect(run2.checkpoint.status).toBe('COMPLETED');
    expect(run2.checkpoint.lastCompletedContestNumber).toBe(3080);
    expect(run2.checkpoint.processedCount).toBe(3080);
    expect(run2.checkpoint.insertedCount).toBe(3080);
    expect((await storage.listAllPersistedContests()).length).toBe(3080);
  });

  it('7. Marca documento divergente como NEEDS_REVIEW sem sobrescrevê-lo silenciosamente (Etapa C & H)', async () => {
    const sample10 = officialContests.slice(0, 10);
    const storage = new InMemoryFirestoreStorageAdapter(sample10);

    // Simula que o concurso #5 na fonte teve seu hash ou dezenas alterados sem autorização
    const alteredSource = sample10.map((c) =>
      c.contestNumber === 5
        ? ensureUnifiedContestSchema({
            ...c,
            drawnNumbers: [1, 2, 3, 4, 5, 6],
            drawOrder: [6, 5, 4, 3, 2, 1],
            payloadHash: 'f'.repeat(64),
          })
        : c
    );

    const { checkpoint } = await FirestoreAdminMigrator.runIdempotentMigrationWithCheckpoints(
      alteredSource,
      storage,
      { batchSize: 10 }
    );

    expect(checkpoint.skippedIdempotentCount).toBe(9);
    expect(checkpoint.flaggedNeedsReviewCount).toBe(1);

    const storedContest5 = await storage.getContestDocument(5);
    expect(storedContest5).not.toBeNull();
    expect(storedContest5!.validationStatus).toBe(ValidationStatus.NEEDS_REVIEW);
    // Preserva as dezenas originais (não sobrescreveu silenciosamente com [1,2,3,4,5,6])
    expect(storedContest5!.drawnNumbers).toEqual(sample10[4].drawnNumbers);

    const logs = storage.getAuditLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].eventType).toBe('FLAGGED_NEEDS_REVIEW');
    expect(logs[0].reason).toContain('Divergência de hash detectada');
  });

  it('8. Redige chaves privadas, tokens OAuth2 e API keys em logs administrativos (Etapa B)', () => {
    const rawLog =
      'Error with key -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\n-----END PRIVATE KEY----- and header Bearer ya29.a0AfH6SMBx1234567890 and key AIzaSyA2-9p7xNkGTfNgAL4G9Hi_5W_NClGH2JQ';
    const sanitized = redactSensitiveStrings(rawLog);
    expect(sanitized).not.toContain('BEGIN PRIVATE KEY');
    expect(sanitized).not.toContain('ya29.');
    expect(sanitized).not.toContain('AIzaSyA2');
    expect(sanitized).toContain('[REDACTED_PRIVATE_KEY]');
    expect(sanitized).toContain('Bearer [REDACTED_TOKEN]');
    expect(sanitized).toContain('[REDACTED_API_KEY]');
  });

  it('9. Verifica que o relatório de diagnóstico e reconciliação foi gerado com auditoria de fuso horário UTC', () => {
    expect(fs.existsSync(RECONCILIATION_PATH)).toBe(true);
    const report = JSON.parse(fs.readFileSync(RECONCILIATION_PATH, 'utf8'));
    expect(report.targetProjectId).toBe('affable-keep-6c70r');
    expect(report.targetDatabaseId).toBe('ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff');
    expect(report.sourceFileAudit.totalContests).toBe(3080);
    expect(report.sourceFileAudit.missingGapsCount).toBe(0);
    expect(report.timezoneAudit.containerClockTimezone).toContain('UTC');
    expect(report.timezoneAudit.collectionStartUtc).toBe('2026-11-01T02:20:15.187Z');
    expect(report.timezoneAudit.collectionStartLocalPdt).toBe('2026-10-31T19:20:15.187-07:00');
  });
});

describe('FASE 3.1 — Etapa G.3: Testes de Segurança (Firestore Security Rules)', () => {
  it('10. Permite leitura de concurso VALIDATED para cliente não autenticado e usuário autenticado comum', () => {
    const validatedDoc = { contestNumber: 3079, validationStatus: 'VALIDATED' };

    const unauthRead = evaluateFirestoreRuleRequest({
      path: '/contests/3079',
      operation: 'get',
      auth: null,
      existingData: validatedDoc,
    });
    expect(unauthRead.allowed).toBe(true);

    const regularUserRead = evaluateFirestoreRuleRequest({
      path: '/contests/3079',
      operation: 'get',
      auth: { uid: 'user_regular_1', email: 'cliente@exemplo.com', email_verified: true },
      existingData: validatedDoc,
    });
    expect(regularUserRead.allowed).toBe(true);
  });

  it('11. Bloqueia tentativa de leitura de concurso não validado (PENDING_VALIDATION / REJECTED / NEEDS_REVIEW) por clientes comuns', () => {
    for (const status of ['PENDING_VALIDATION', 'REJECTED', 'NEEDS_REVIEW']) {
      const unauthAttempt = evaluateFirestoreRuleRequest({
        path: '/contests/999',
        operation: 'get',
        auth: null,
        existingData: { contestNumber: 999, validationStatus: status },
      });
      expect(unauthAttempt.allowed).toBe(false);

      const userAttempt = evaluateFirestoreRuleRequest({
        path: '/contests/999',
        operation: 'get',
        auth: { uid: 'user_regular_1', email: 'cliente@exemplo.com', email_verified: true },
        existingData: { contestNumber: 999, validationStatus: status },
      });
      expect(userAttempt.allowed).toBe(false);
    }
  });

  it('12. Bloqueia tentativa de escrita em /contests e acesso a coleções administrativas por clientes', () => {
    const regularUser = {
      uid: 'user_regular_1',
      email: 'cliente@exemplo.com',
      email_verified: true,
    };

    const writeAttempt = evaluateFirestoreRuleRequest({
      path: '/contests/3080',
      operation: 'create',
      auth: regularUser,
      incomingData: { contestNumber: 3080, validationStatus: 'VALIDATED' },
    });
    expect(writeAttempt.allowed).toBe(false);

    const batchReadAttempt = evaluateFirestoreRuleRequest({
      path: '/import_batches/batch_1',
      operation: 'get',
      auth: regularUser,
      existingData: { batchId: 'batch_1' },
    });
    expect(batchReadAttempt.allowed).toBe(false);

    const logReadAttempt = evaluateFirestoreRuleRequest({
      path: '/import_audit_logs/log_1',
      operation: 'get',
      auth: regularUser,
      existingData: { logId: 'log_1' },
    });
    expect(logReadAttempt.allowed).toBe(false);
  });
});

describe('FASE 3.1 — Etapa G.4: Testes de Integração (Paginação por Cursor, Continuidade, Deduplicação e Completude)', () => {
  const repo = new OfficialCaixaContestRepository(officialContests);

  it('13. Paginação por cursor (afterContestNumber) garante continuidade exata entre páginas sem duplicação', () => {
    // Página 1 decrescente (20 itens: #3080 .. #3061)
    const p1 = repo.queryValidatedContestsPaginated({
      direction: 'desc',
      pageSize: 20,
    });
    expect(p1.items).toHaveLength(20);
    expect(p1.firstContestInPage).toBe(3080);
    expect(p1.lastContestInPage).toBe(3061);
    expect(p1.nextCursorContestNumber).toBe(3061);

    // Página 2 usando o cursor afterContestNumber = 3061 (#3060 .. #3041)
    const p2 = repo.queryValidatedContestsPaginated({
      direction: 'desc',
      pageSize: 20,
      afterContestNumber: p1.nextCursorContestNumber,
    });
    expect(p2.items).toHaveLength(20);
    expect(p2.firstContestInPage).toBe(3060);
    expect(p2.lastContestInPage).toBe(3041);

    // Merge das duas páginas garante 40 itens únicos sem duplicação
    const merged = mergeCursorPagesWithoutDuplicates(p1.items, p2.items, 'desc');
    expect(merged).toHaveLength(40);
    expect(merged[0].contestNumber).toBe(3080);
    expect(merged[39].contestNumber).toBe(3041);
  });

  it('14. Impede duplicação caso a mesma página seja mesclada mais de uma vez e filtra registros não validados', () => {
    const p1 = repo.queryValidatedContestsPaginated({ direction: 'desc', pageSize: 15 });
    const rejectedFake: Contest = ensureUnifiedContestSchema({
      ...p1.items[0],
      contestNumber: 9999,
      validationStatus: ValidationStatus.REJECTED,
    });

    const merged = mergeCursorPagesWithoutDuplicates(
      p1.items,
      [...p1.items, rejectedFake],
      'desc'
    );
    expect(merged).toHaveLength(15);
    expect(merged.some((c) => c.contestNumber === 9999)).toBe(false);
  });

  it('15. Impede apresentar cache incompleto como histórico completo (verifyHistoryCompleteness)', () => {
    const complete = verifyHistoryCompleteness({
      totalValidatedContests: 3080,
      firstContestNumber: 1,
      lastContestNumber: 3080,
      missingGapsCount: 0,
    });
    expect(complete.isCompleteHistory).toBe(true);
    expect(complete.statusLabel).toContain('HISTÓRICO OFICIAL COMPLETO');

    const incomplete = verifyHistoryCompleteness({
      totalValidatedContests: 1500,
      firstContestNumber: 1,
      lastContestNumber: 3080,
      missingGapsCount: 1580,
    });
    expect(incomplete.isCompleteHistory).toBe(false);
    expect(incomplete.statusLabel).toContain('HISTÓRICO PARCIAL/INCOMPLETO');
  });
});
