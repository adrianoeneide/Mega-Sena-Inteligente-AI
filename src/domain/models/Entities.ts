/**
 * MÓDULO 2: DOMAIN — Entidades de Domínio (Fases 1 a 3/10)
 *
 * Inclui a entidade oficial `Contest` (Seção 3 da Fase 3/10), estruturas de auditoria
 * de importação (`ImportBatchRecord`, `ImportAuditLogRecord`, `SystemLotteryDataConfig`)
 * e mantém compatibilidade com a interface `Concurso` da Fase 1.
 */

import {
  AnalysisWindow,
  NumberCategory,
  StrategyType,
  ValidationStatus,
} from '../../core/AppConfig';

export type SixDrawnNumbers = readonly [number, number, number, number, number, number];

/**
 * Informações verificadas de premiação oficial (valores monetários estritamente em centavos inteiros).
 * Campos desconhecidos ou não verificados permanecem `null` (nunca preenchidos com valores fictícios).
 */
export interface ContestPrizeInformation {
  readonly senaWinners: number | null;
  readonly senaPrizeCents: number | null;
  readonly quinaWinners: number | null;
  readonly quinaPrizeCents: number | null;
  readonly quadraWinners: number | null;
  readonly quadraPrizeCents: number | null;
  readonly totalCollectedCents: number | null;
  readonly estimatedNextPrizeCents: number | null;
}

/**
 * Entidade Oficial da Fase 3 e Fase 3.1: Contest
 * Representa um concurso da Mega-Sena em `/contests/{contestNumber}` com rastreabilidade completa de origem,
 * hash SHA-256 calculado (integridade do conteúdo verificada por hash) e versão de validação/schema.
 * Mantém simultaneamente os nomes adotados na Fase 3 (`drawnNumbers`, `payloadHash`, `sourceFetchedAt`, `validationVersion`)
 * e os campos padronizados da Fase 3.1 (`numbers`, `sourceHash`, `importedAt`, `schemaVersion`).
 */
export interface Contest {
  readonly contestNumber: number;
  readonly drawDate: string; // ISO-8601 YYYY-MM-DD
  readonly drawnNumbers: SixDrawnNumbers; // 6 dezenas em ordem estritamente crescente
  readonly numbers?: SixDrawnNumbers; // Campo padronizado Fase 3.1 (idêntico a drawnNumbers)
  readonly drawOrder: SixDrawnNumbers | null; // Ordem original do sorteio quando disponível, ou null
  readonly accumulated: boolean | null; // Indicador de acumulação quando disponível, ou null
  readonly prizeInformation: ContestPrizeInformation | null; // Informações de premiação verificadas, ou null
  readonly source: string; // Identificação da fonte oficial (ex: CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL)
  readonly sourceUrl: string; // Endereço exato consultado
  readonly sourceFetchedAt: string; // Data/hora ISO-8601 UTC da coleta
  readonly importedAt?: string; // Campo padronizado Fase 3.1 (ISO-8601 UTC da importação)
  readonly payloadHash: string; // Hash SHA-256 calculado (64 hex chars) do conteúdo bruto original
  readonly sourceHash?: string; // Campo padronizado Fase 3.1 (idêntico a payloadHash)
  readonly validationStatus: ValidationStatus; // PENDING_VALIDATION | VALIDATED | REJECTED | NEEDS_REVIEW | SUPERSEDED
  readonly validationVersion: string; // Versão das regras de validação (ex: "3.0.0")
  readonly schemaVersion?: string; // Versão do schema do documento (ex: "3.1.0")
  readonly validatedAt: string | null; // Data/hora ISO-8601 UTC da validação ou null
  readonly importBatchId: string; // Identificador do lote de importação
  readonly createdAt: string; // Data de criação do registro
  readonly updatedAt: string; // Data da última atualização
}

/**
 * Garante que qualquer instância de `Contest` possua simultaneamente todos os campos da Fase 3 e da Fase 3.1
 * (`numbers`, `drawnNumbers`, `sourceHash`, `payloadHash`, `importedAt`, `sourceFetchedAt`, `schemaVersion`, `validationVersion`).
 */
export function ensureUnifiedContestSchema(contest: Contest): Contest {
  const canonicalNumbers = (contest.drawnNumbers ?? contest.numbers) as SixDrawnNumbers;
  const canonicalHash = contest.payloadHash || contest.sourceHash || '';
  const canonicalFetchedAt = contest.sourceFetchedAt || contest.importedAt || contest.createdAt;
  return {
    ...contest,
    drawnNumbers: canonicalNumbers,
    numbers: canonicalNumbers,
    payloadHash: canonicalHash,
    sourceHash: canonicalHash,
    sourceFetchedAt: canonicalFetchedAt,
    importedAt: contest.importedAt || canonicalFetchedAt,
    validationVersion: contest.validationVersion || '3.0.0',
    schemaVersion: contest.schemaVersion || '3.1.0',
  };
}

/**
 * Estrutura separada de auditoria para preservar o conteúdo bruto recebido da fonte oficial (Seção 3).
 */
export interface ContestRawPayloadAudit {
  readonly contestNumber: number;
  readonly importBatchId: string;
  readonly sourceUrl: string;
  readonly sourceFetchedAt: string;
  readonly payloadHash: string;
  readonly rawPayloadJson: string;
}

/**
 * Registro de lote de importação (/import_batches/{batchId})
 */
export interface ImportBatchRecord {
  readonly batchId: string;
  readonly mode: 'INITIAL_FULL' | 'INCREMENTAL_SYNC' | 'SELECTIVE_REPROCESS' | 'OFFICIAL_FILE_IMPORT';
  readonly source: string;
  readonly sourceUrl: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly status: 'IN_PROGRESS' | 'COMPLETED' | 'PARTIAL_WITH_FAILURES' | 'FAILED';
  readonly startContestNumber: number;
  readonly endContestNumber: number;
  readonly totalIdentified: number;
  readonly importedValidatedCount: number;
  readonly skippedIdempotentCount: number;
  readonly rejectedCount: number;
  readonly needsReviewCount: number;
  readonly pendingCount: number;
  readonly failedNetworkCount: number;
}

/**
 * Registro de auditoria de importação e correção oficial (/import_audit_logs/{logId}) (Seção 7)
 */
export interface ImportAuditLogRecord {
  readonly logId: string;
  readonly batchId: string;
  readonly contestNumber: number;
  readonly eventType:
    | 'IMPORTED_VALIDATED'
    | 'SKIPPED_IDEMPOTENT'
    | 'REJECTED_INVALID'
    | 'FLAGGED_NEEDS_REVIEW'
    | 'SUPERSEDED_BY_OFFICIAL_CORRECTION'
    | 'NETWORK_OR_HTTP_FAILURE';
  readonly previousValue: Partial<Contest> | null;
  readonly newValue: Partial<Contest> | null;
  readonly correctionSource: string | null;
  readonly correctedAt: string | null;
  readonly operatorId: string;
  readonly reason: string;
  readonly previousHash: string | null;
  readonly newHash: string | null;
  readonly createdAt: string;
}

/**
 * Documento de configuração e metadados do sistema (/system_config/lottery_data) (Seções 8, 10 e 12)
 */
export interface SystemLotteryDataConfig {
  readonly id: 'lottery_data';
  readonly firstValidatedContestNumber: number | null;
  readonly lastValidatedContestNumber: number | null;
  readonly lastValidatedDrawDate: string | null;
  readonly totalValidatedContests: number;
  readonly totalRejectedContests: number;
  readonly totalNeedsReviewContests: number;
  readonly totalPendingContests: number;
  readonly missingContestGaps: readonly number[];
  readonly lastSyncAt: string | null;
  readonly lastSyncBatchId: string | null;
  readonly lastSyncSourceUrl: string | null;
  readonly unitBetPriceCents: number; // R$ 6,00 = 600 centavos
  readonly unitBetPriceSource: string;
  readonly unitBetPriceReferenceDate: string;
  readonly defaultContestBudgetCents: number; // R$ 30,00 = 3000 centavos
  readonly updatedAt: string;
}

/**
 * Interface legada da Fase 1 mantida para retrocompatibilidade integral com testes da Fase 1.
 */
export interface Concurso {
  readonly contestId: number;
  readonly contestDate: string; // ISO-8601 YYYY-MM-DD
  readonly numbers: SixDrawnNumbers;
  readonly source: string;
  readonly importedAt: string; // ISO-8601 timestamp
  readonly validatedAt: string | null; // ISO-8601 timestamp ou null enquanto pendente
  readonly validationStatus: ValidationStatus;
  readonly sourceHash: string; // SHA-256 hex (64 chars)
}

/**
 * Conversores puros entre `Contest` (Fase 3) e `Concurso` (Fase 1).
 */
export function contestToLegacyConcurso(contest: Contest): Concurso {
  return {
    contestId: contest.contestNumber,
    contestDate: contest.drawDate,
    numbers: contest.drawnNumbers,
    source: contest.source,
    importedAt: contest.sourceFetchedAt,
    validatedAt: contest.validatedAt,
    validationStatus: contest.validationStatus,
    sourceHash: contest.payloadHash,
  };
}

export interface StatisticalSnapshot {
  readonly id: string;
  readonly contestCutoff: number;
  readonly analysisWindow: AnalysisWindow;
  readonly frequencyByNumber: Readonly<Record<number, number>>;
  readonly currentDelayByNumber: Readonly<Record<number, number>>;
  readonly categoryByNumber: Readonly<Record<number, NumberCategory>>;
  readonly calculatedAt: string;
  readonly algorithmVersion: string;
}

export interface GenerationParameters {
  readonly hotCount: number;
  readonly intermediateCount: number;
  readonly coldCount: number;
  readonly analysisWindow: AnalysisWindow;
  readonly snapshotReferenceId: string;
}

export interface GeneratedGame {
  readonly id: string;
  readonly contestTarget: number;
  readonly numbers: SixDrawnNumbers;
  readonly strategy: StrategyType;
  readonly generationParameters: GenerationParameters;
  readonly generatedAt: string;
  readonly budgetReference: number; // Em centavos inteiros
}

export interface BettingSession {
  readonly id: string;
  readonly contestId: number;
  readonly budgetLimit: number; // Em centavos inteiros
  readonly unitPrice: number; // Em centavos inteiros
  readonly games: readonly GeneratedGame[];
  readonly totalCost: number; // Em centavos inteiros
  readonly actualResult: readonly number[] | null;
  readonly prizeResult: number; // Em centavos inteiros
  readonly createdAt: string;
}
