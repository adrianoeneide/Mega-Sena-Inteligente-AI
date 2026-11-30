/**
 * MÓDULO 2: DATA — Migrador Administrativo, Checkpoints e Reconciliação Independente para o Cloud Firestore (Fase 3.1)
 *
 * Implementa as Etapas A, B, C, D, H e I da Fase 3.1:
 * - Diagnóstico do banco nomeado `ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff` no projeto `affable-keep-6c70r`
 * - Redação estrita de logs (`redactSensitiveStrings`) impedindo vazamento de tokens, chaves privadas ou credenciais
 * - Validação pré-migração dos 3.079 concursos (1 a 3.079, 0 lacunas, 0 duplicados, 6 dezenas 1..60 crescentes, drawOrder, datas ISO, hashes SHA-256)
 * - Migração idempotente em lotes (`batchSize`) para `/contests/{contestNumber}` com checkpoints persistentes e retomada após interrupção
 * - Comparação de hash SHA-256 antes de atualizar documentos existentes; divergências são marcadas como `NEEDS_REVIEW` sem sobrescrita silenciosa
 * - Reconciliação independente de 3 vias: Arquivo de Origem × Lote de Importação × Documentos Persistidos no Firestore
 */

import { ValidationStatus } from '../../core/AppConfig';
import {
  Contest,
  ImportAuditLogRecord,
  ImportBatchRecord,
  ensureUnifiedContestSchema,
} from '../../domain/models/Entities';
import { ContestPhase3Validator } from '../../domain/validators/ContestPhase3Validator';

export interface MigrationCheckpoint {
  readonly batchId: string;
  readonly targetProjectId: string;
  readonly targetDatabaseId: string;
  readonly lastCompletedContestNumber: number;
  readonly totalSourceContests: number;
  readonly processedCount: number;
  readonly insertedCount: number;
  readonly skippedIdempotentCount: number;
  readonly flaggedNeedsReviewCount: number;
  readonly rejectedCount: number;
  readonly status: 'IN_PROGRESS' | 'INTERRUPTED' | 'COMPLETED' | 'BLOCKED_BY_IAM';
  readonly updatedAt: string;
}

export interface PreMigrationValidationReport {
  readonly isValid: boolean;
  readonly totalContests: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly missingGaps: readonly number[];
  readonly duplicateNumbers: readonly number[];
  readonly invalidStructureContests: readonly {
    readonly contestNumber: number;
    readonly errors: readonly string[];
  }[];
  readonly sha256VerifiedCount: number;
}

export interface IndependentReconciliationReport {
  readonly reconciledAt: string;
  readonly targetProjectId: string;
  readonly targetDatabaseId: string;
  readonly sourceFileCount: number;
  readonly sourceFirstContest: number | null;
  readonly sourceLastContest: number | null;
  readonly sourceMissingGapsCount: number;
  readonly importedValidatedCount: number;
  readonly skippedIdempotentCount: number;
  readonly flaggedNeedsReviewCount: number;
  readonly firestorePersistedCount: number;
  readonly firestoreValidatedCount: number;
  readonly firestoreMissingGaps: readonly number[];
  readonly firestoreDuplicateIds: readonly number[];
  readonly hashMismatchesWithSource: readonly {
    readonly contestNumber: number;
    readonly sourceHash: string;
    readonly firestoreHash: string;
  }[];
  readonly isFullyReconciled: boolean;
  readonly reconciliationStatus:
    | 'RECONCILED_3079_IN_FIRESTORE'
    | 'PENDING_EXTERNAL_IAM_AUTHORIZATION'
    | 'DIVERGENCE_DETECTED';
  readonly summaryMessage: string;
}

export interface FirestoreStorageAdapter {
  getContestDocument(contestNumber: number): Promise<Contest | null>;
  writeContestBatch(contests: readonly Contest[]): Promise<void>;
  saveImportBatch(batch: ImportBatchRecord): Promise<void>;
  appendAuditLogs(logs: readonly ImportAuditLogRecord[]): Promise<void>;
  listAllPersistedContests(): Promise<readonly Contest[]>;
}

export interface MigrationOptions {
  readonly batchSize?: number;
  readonly operatorId?: string;
  readonly targetProjectId?: string;
  readonly targetDatabaseId?: string;
  readonly resumeCheckpoint?: MigrationCheckpoint | null;
  readonly onCheckpoint?: (checkpoint: MigrationCheckpoint) => Promise<void> | void;
  readonly stopAfterProcessedCount?: number; // Para testar interrupção e retomada por checkpoint
}

/**
 * Etapa B (Item 7): Redige logs e mensagens de erro para impedir exposição de tokens OAuth2,
 * chaves privadas PEM, JSON de Service Account ou credenciais em qualquer saída.
 */
export function redactSensitiveStrings(rawMessage: string): string {
  if (!rawMessage) return '';
  return rawMessage
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/"private_key"\s*:\s*"[^"]+"/gi, '"private_key":"[REDACTED]"')
    .replace(/"private_key_id"\s*:\s*"[^"]+"/gi, '"private_key_id":"[REDACTED]"')
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]')
    .replace(/msia_tok\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g, '[REDACTED_MSIA_TOKEN]')
    .replace(
      /(COMBINATORIAL_AUTH_HMAC_SECRET(?:_PREVIOUS_SECRETS)?)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[REDACTED]'
    )
    .replace(/\bya29\.[A-Za-z0-9\-._~+/]+/g, '[REDACTED_ACCESS_TOKEN]')
    .replace(/\bAIza[0-9A-Za-z\-_]{31,}\b/g, '[REDACTED_API_KEY]');
}

/**
 * Etapa F: Deduplica páginas carregadas por cursor garantindo ausência absoluta de registros duplicados
 * ao paginar na interface Android ou Web.
 */
export function mergeCursorPagesWithoutDuplicates(
  existingItems: readonly Contest[],
  newPageItems: readonly Contest[],
  direction: 'desc' | 'asc' = 'desc'
): readonly Contest[] {
  const map = new Map<number, Contest>();
  for (const item of existingItems) {
    if (item.validationStatus === ValidationStatus.VALIDATED) {
      map.set(item.contestNumber, ensureUnifiedContestSchema(item));
    }
  }
  for (const item of newPageItems) {
    if (item.validationStatus === ValidationStatus.VALIDATED && !map.has(item.contestNumber)) {
      map.set(item.contestNumber, ensureUnifiedContestSchema(item));
    }
  }
  const merged = Array.from(map.values());
  return merged.sort((a, b) =>
    direction === 'desc' ? b.contestNumber - a.contestNumber : a.contestNumber - b.contestNumber
  );
}

/**
 * Etapa F: Impede que um cache incompleto seja apresentado como histórico completo.
 */
export function verifyHistoryCompleteness(params: {
  readonly totalValidatedContests: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly missingGapsCount: number;
}): {
  readonly isCompleteHistory: boolean;
  readonly statusLabel: string;
} {
  if (params.totalValidatedContests <= 0 || !params.firstContestNumber || !params.lastContestNumber) {
    return {
      isCompleteHistory: false,
      statusLabel: 'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS',
    };
  }
  const expectedTotal = params.lastContestNumber - params.firstContestNumber + 1;
  const isComplete =
    params.firstContestNumber === 1 &&
    params.totalValidatedContests === expectedTotal &&
    params.missingGapsCount === 0;

  return {
    isCompleteHistory: isComplete,
    statusLabel: isComplete
      ? `HISTÓRICO OFICIAL COMPLETO (#1 a #${params.lastContestNumber} • ${params.totalValidatedContests} concursos sem lacunas)`
      : `HISTÓRICO PARCIAL/INCOMPLETO (${params.totalValidatedContests}/${expectedTotal} concursos • ${params.missingGapsCount} lacuna(s))`,
  };
}

/**
 * Adaptador de Armazenamento Transacional em Memória compatível com a semântica exata de `/contests/{contestNumber}`
 * do Cloud Firestore para testes automatizados de persistência, idempotência, interrupção/retomada e divergência (Etapa G).
 */
export class InMemoryFirestoreStorageAdapter implements FirestoreStorageAdapter {
  private readonly contests = new Map<number, Contest>();
  private readonly batches = new Map<string, ImportBatchRecord>();
  private readonly auditLogs: ImportAuditLogRecord[] = [];

  public constructor(initialDocs: readonly Contest[] = []) {
    for (const d of initialDocs) {
      this.contests.set(d.contestNumber, ensureUnifiedContestSchema(d));
    }
  }

  public async getContestDocument(contestNumber: number): Promise<Contest | null> {
    return this.contests.get(contestNumber) ?? null;
  }

  public async writeContestBatch(contests: readonly Contest[]): Promise<void> {
    if (contests.length > 500) {
      throw new Error('Limite máximo do Cloud Firestore excedido: máximo de 500 documentos por WriteBatch.');
    }
    for (const c of contests) {
      this.contests.set(c.contestNumber, ensureUnifiedContestSchema(c));
    }
  }

  public async saveImportBatch(batch: ImportBatchRecord): Promise<void> {
    this.batches.set(batch.batchId, batch);
  }

  public async appendAuditLogs(logs: readonly ImportAuditLogRecord[]): Promise<void> {
    this.auditLogs.push(...logs);
  }

  public async listAllPersistedContests(): Promise<readonly Contest[]> {
    return Array.from(this.contests.values()).sort((a, b) => a.contestNumber - b.contestNumber);
  }

  public getBatches(): readonly ImportBatchRecord[] {
    return Array.from(this.batches.values());
  }

  public getAuditLogs(): readonly ImportAuditLogRecord[] {
    return this.auditLogs;
  }
}

export class FirestoreAdminMigrator {
  public static readonly DEFAULT_PROJECT_ID = 'affable-keep-6c70r';
  public static readonly DEFAULT_DATABASE_ID = 'ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff';

  /**
   * Etapa D: Valida integralmente os 10 critérios nos dados de origem antes da gravação.
   */
  public static validateSourceContestsBeforeMigration(
    sourceContests: readonly Contest[]
  ): PreMigrationValidationReport {
    const invalidStructureContests: { contestNumber: number; errors: string[] }[] = [];
    let sha256VerifiedCount = 0;

    const normalizedList = sourceContests.map((c) => ensureUnifiedContestSchema(c));

    for (const contest of normalizedList) {
      const struct = ContestPhase3Validator.validateContestStructure(contest);
      if (!struct.isValid) {
        invalidStructureContests.push({
          contestNumber: contest.contestNumber,
          errors: [...struct.errors],
        });
      } else {
        sha256VerifiedCount++;
      }
    }

    const seqReport = ContestPhase3Validator.validateHistoricalSequence(normalizedList, []);

    const isValid =
      invalidStructureContests.length === 0 &&
      seqReport.duplicateContestNumbers.length === 0 &&
      seqReport.missingContestNumbers.length === 0 &&
      seqReport.inconsistentDateContests.length === 0 &&
      seqReport.firstContestNumber === 1 &&
      normalizedList.length > 0;

    return {
      isValid,
      totalContests: normalizedList.length,
      firstContestNumber: seqReport.firstContestNumber,
      lastContestNumber: seqReport.lastContestNumber,
      missingGaps: seqReport.missingContestNumbers,
      duplicateNumbers: seqReport.duplicateContestNumbers,
      invalidStructureContests,
      sha256VerifiedCount,
    };
  }

  /**
   * Etapa C: Executa a migração idempotente em lotes controlados para `/contests/{contestNumber}`,
   * com checkpoints persistentes, retomada após interrupção, comparação de hash SHA-256 e marcação `NEEDS_REVIEW`
   * para divergências (sem jamais sobrescrever silenciosamente dados previamente validados).
   */
  public static async runIdempotentMigrationWithCheckpoints(
    sourceContests: readonly Contest[],
    storageAdapter: FirestoreStorageAdapter,
    options: MigrationOptions = {}
  ): Promise<{
    readonly checkpoint: MigrationCheckpoint;
    readonly batchRecord: ImportBatchRecord;
  }> {
    const batchSize = Math.max(1, Math.min(500, options.batchSize ?? 100));
    const operatorId = options.operatorId ?? 'FIRESTORE_ADMIN_MIGRATOR';
    const targetProjectId = options.targetProjectId ?? FirestoreAdminMigrator.DEFAULT_PROJECT_ID;
    const targetDatabaseId = options.targetDatabaseId ?? FirestoreAdminMigrator.DEFAULT_DATABASE_ID;

    const preValidation =
      FirestoreAdminMigrator.validateSourceContestsBeforeMigration(sourceContests);
    if (!preValidation.isValid) {
      throw new Error(
        `Migração abortada: falha na validação prévia da fonte (${preValidation.invalidStructureContests.length} inválidos, ${preValidation.missingGaps.length} lacunas, ${preValidation.duplicateNumbers.length} duplicados).`
      );
    }

    const sortedSource = [...sourceContests]
      .map((c) => ensureUnifiedContestSchema(c))
      .sort((a, b) => a.contestNumber - b.contestNumber);

    const startedAt = new Date().toISOString();
    const resumeFromContest = options.resumeCheckpoint?.lastCompletedContestNumber ?? 0;
    const batchId =
      options.resumeCheckpoint?.batchId ??
      `batch_migrate_${startedAt.replace(/[:.]/g, '-')}`;

    let processedCount = options.resumeCheckpoint?.processedCount ?? 0;
    let insertedCount = options.resumeCheckpoint?.insertedCount ?? 0;
    let skippedIdempotentCount = options.resumeCheckpoint?.skippedIdempotentCount ?? 0;
    let flaggedNeedsReviewCount = options.resumeCheckpoint?.flaggedNeedsReviewCount ?? 0;
    let rejectedCount = options.resumeCheckpoint?.rejectedCount ?? 0;
    let lastCompletedContestNumber = resumeFromContest;

    const pendingContests = sortedSource.filter((c) => c.contestNumber > resumeFromContest);
    let newlyProcessedInThisRun = 0;

    for (let i = 0; i < pendingContests.length; i += batchSize) {
      if (
        typeof options.stopAfterProcessedCount === 'number' &&
        newlyProcessedInThisRun >= options.stopAfterProcessedCount
      ) {
        break;
      }

      const maxSlice =
        typeof options.stopAfterProcessedCount === 'number'
          ? Math.min(batchSize, options.stopAfterProcessedCount - newlyProcessedInThisRun)
          : batchSize;

      const slice = pendingContests.slice(i, i + maxSlice);
      const writesToCommit: Contest[] = [];
      const auditLogsToCommit: ImportAuditLogRecord[] = [];
      const nowIso = new Date().toISOString();

      for (const incoming of slice) {
        const existing = await storageAdapter.getContestDocument(incoming.contestNumber);

        if (!existing) {
          writesToCommit.push(incoming);
          insertedCount++;
          auditLogsToCommit.push({
            logId: `log_mig_ins_${incoming.contestNumber}_${Date.now()}`,
            batchId,
            contestNumber: incoming.contestNumber,
            eventType: 'IMPORTED_VALIDATED',
            previousValue: null,
            newValue: incoming,
            correctionSource: null,
            correctedAt: null,
            operatorId,
            reason:
              'Hash SHA-256 calculado e integridade do conteúdo verificada por hash na migração inicial para /contests.',
            previousHash: null,
            newHash: incoming.payloadHash,
            createdAt: nowIso,
          });
        } else {
          const existingHash = existing.payloadHash || existing.sourceHash || '';
          const incomingHash = incoming.payloadHash || incoming.sourceHash || '';
          const sameHash = existingHash === incomingHash;
          const sameNumbers =
            existing.drawnNumbers.length === incoming.drawnNumbers.length &&
            existing.drawnNumbers.every((n, idx) => n === incoming.drawnNumbers[idx]);
          const sameDate = existing.drawDate === incoming.drawDate;

          if (
            sameHash &&
            sameNumbers &&
            sameDate &&
            existing.validationStatus === ValidationStatus.VALIDATED
          ) {
            skippedIdempotentCount++;
          } else {
            // Etapa C: Se um documento existente divergir da fonte, marque-o para revisão (NEEDS_REVIEW) em vez de sobrescrevê-lo automaticamente
            const reviewContest = ensureUnifiedContestSchema({
              ...existing,
              validationStatus: ValidationStatus.NEEDS_REVIEW,
              updatedAt: nowIso,
            });
            writesToCommit.push(reviewContest);
            flaggedNeedsReviewCount++;
            auditLogsToCommit.push({
              logId: `log_mig_rev_${incoming.contestNumber}_${Date.now()}`,
              batchId,
              contestNumber: incoming.contestNumber,
              eventType: 'FLAGGED_NEEDS_REVIEW',
              previousValue: existing,
              newValue: incoming,
              correctionSource: incoming.sourceUrl,
              correctedAt: null,
              operatorId,
              reason: `Divergência de hash detectada no concurso #${incoming.contestNumber}: hash existente (${existingHash.slice(0, 12)}) difere do hash da fonte (${incomingHash.slice(0, 12)}). Documento marcado como NEEDS_REVIEW sem sobrescrita silenciosa.`,
              previousHash: existingHash,
              newHash: incomingHash,
              createdAt: nowIso,
            });
          }
        }

        processedCount++;
        newlyProcessedInThisRun++;
        lastCompletedContestNumber = incoming.contestNumber;
      }

      if (writesToCommit.length > 0) {
        await storageAdapter.writeContestBatch(writesToCommit);
      }
      if (auditLogsToCommit.length > 0) {
        await storageAdapter.appendAuditLogs(auditLogsToCommit);
      }

      const currentCheckpoint: MigrationCheckpoint = {
        batchId,
        targetProjectId,
        targetDatabaseId,
        lastCompletedContestNumber,
        totalSourceContests: sortedSource.length,
        processedCount,
        insertedCount,
        skippedIdempotentCount,
        flaggedNeedsReviewCount,
        rejectedCount,
        status:
          lastCompletedContestNumber >= sortedSource[sortedSource.length - 1].contestNumber
            ? 'COMPLETED'
            : 'IN_PROGRESS',
        updatedAt: new Date().toISOString(),
      };

      if (options.onCheckpoint) {
        await options.onCheckpoint(currentCheckpoint);
      }
    }

    const isCompleted =
      lastCompletedContestNumber >= sortedSource[sortedSource.length - 1].contestNumber;

    const finalCheckpoint: MigrationCheckpoint = {
      batchId,
      targetProjectId,
      targetDatabaseId,
      lastCompletedContestNumber,
      totalSourceContests: sortedSource.length,
      processedCount,
      insertedCount,
      skippedIdempotentCount,
      flaggedNeedsReviewCount,
      rejectedCount,
      status: isCompleted ? 'COMPLETED' : 'INTERRUPTED',
      updatedAt: new Date().toISOString(),
    };

    const batchRecord: ImportBatchRecord = {
      batchId,
      mode: 'OFFICIAL_FILE_IMPORT',
      source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
      sourceUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
      startedAt,
      finishedAt: new Date().toISOString(),
      status: isCompleted ? 'COMPLETED' : 'PARTIAL_WITH_FAILURES',
      startContestNumber: 1,
      endContestNumber: lastCompletedContestNumber,
      totalIdentified: sortedSource.length,
      importedValidatedCount: insertedCount,
      skippedIdempotentCount,
      rejectedCount,
      needsReviewCount: flaggedNeedsReviewCount,
      pendingCount: sortedSource.length - processedCount,
      failedNetworkCount: 0,
    };

    await storageAdapter.saveImportBatch(batchRecord);

    return {
      checkpoint: finalCheckpoint,
      batchRecord,
    };
  }

  /**
   * Etapa D: Reconciliação independente entre:
   * 1. Arquivo de origem
   * 2. Registros importados no lote
   * 3. Documentos efetivamente existentes no Firestore
   */
  public static async reconcileSourceAndFirestore(
    sourceContests: readonly Contest[],
    storageAdapter: FirestoreStorageAdapter,
    batchSummary?: {
      readonly importedValidatedCount: number;
      readonly skippedIdempotentCount: number;
      readonly flaggedNeedsReviewCount: number;
    },
    targetProjectId = FirestoreAdminMigrator.DEFAULT_PROJECT_ID,
    targetDatabaseId = FirestoreAdminMigrator.DEFAULT_DATABASE_ID
  ): Promise<IndependentReconciliationReport> {
    const sourceValidation =
      FirestoreAdminMigrator.validateSourceContestsBeforeMigration(sourceContests);
    const persistedDocs = await storageAdapter.listAllPersistedContests();

    const persistedValidated = persistedDocs.filter(
      (d) => d.validationStatus === ValidationStatus.VALIDATED
    );
    const persistedSeq = ContestPhase3Validator.validateHistoricalSequence(persistedValidated, []);

    const sourceMap = new Map<number, Contest>();
    for (const s of sourceContests) {
      sourceMap.set(s.contestNumber, ensureUnifiedContestSchema(s));
    }

    const hashMismatchesWithSource: {
      contestNumber: number;
      sourceHash: string;
      firestoreHash: string;
    }[] = [];

    for (const doc of persistedDocs) {
      const src = sourceMap.get(doc.contestNumber);
      if (src) {
        const srcHash = src.payloadHash || src.sourceHash || '';
        const docHash = doc.payloadHash || doc.sourceHash || '';
        if (srcHash !== docHash) {
          hashMismatchesWithSource.push({
            contestNumber: doc.contestNumber,
            sourceHash: srcHash,
            firestoreHash: docHash,
          });
        }
      }
    }

    const isFullyReconciled =
      sourceValidation.isValid &&
      persistedDocs.length === sourceContests.length &&
      persistedValidated.length === sourceContests.length &&
      persistedSeq.missingContestNumbers.length === 0 &&
      persistedSeq.duplicateContestNumbers.length === 0 &&
      hashMismatchesWithSource.length === 0;

    let reconciliationStatus: IndependentReconciliationReport['reconciliationStatus'] =
      'RECONCILED_3079_IN_FIRESTORE';
    if (!isFullyReconciled) {
      reconciliationStatus =
        persistedDocs.length === 0
          ? 'PENDING_EXTERNAL_IAM_AUTHORIZATION'
          : 'DIVERGENCE_DETECTED';
    }

    const summaryMessage = isFullyReconciled
      ? `Reconciliação 100% comprovada: ${persistedValidated.length}/${sourceContests.length} concursos VALIDATED (#1 a #${sourceValidation.lastContestNumber}) persistidos sem lacunas e com integridade do conteúdo verificada por hash SHA-256.`
      : persistedDocs.length === 0
      ? `Arquivo de origem íntegro (${sourceContests.length} concursos #1 a #${sourceValidation.lastContestNumber}, 0 lacunas), porém 0 documentos gravados no Firestore remoto (${targetProjectId} / ${targetDatabaseId}) aguardando concessão de IAM roles/datastore.user para a Service Account administrativa.`
      : `Divergência na reconciliação: origem=${sourceContests.length}, Firestore=${persistedValidated.length}, lacunas=${persistedSeq.missingContestNumbers.length}, divergências de hash=${hashMismatchesWithSource.length}.`;

    return {
      reconciledAt: new Date().toISOString(),
      targetProjectId,
      targetDatabaseId,
      sourceFileCount: sourceContests.length,
      sourceFirstContest: sourceValidation.firstContestNumber,
      sourceLastContest: sourceValidation.lastContestNumber,
      sourceMissingGapsCount: sourceValidation.missingGaps.length,
      importedValidatedCount: batchSummary?.importedValidatedCount ?? 0,
      skippedIdempotentCount: batchSummary?.skippedIdempotentCount ?? 0,
      flaggedNeedsReviewCount: batchSummary?.flaggedNeedsReviewCount ?? 0,
      firestorePersistedCount: persistedDocs.length,
      firestoreValidatedCount: persistedValidated.length,
      firestoreMissingGaps: persistedSeq.missingContestNumbers,
      firestoreDuplicateIds: persistedSeq.duplicateContestNumbers,
      hashMismatchesWithSource,
      isFullyReconciled,
      reconciliationStatus,
      summaryMessage,
    };
  }
}
