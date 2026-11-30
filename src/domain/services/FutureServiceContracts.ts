/**
 * MÓDULO 2: DOMAIN — Contratos das Interfaces dos Serviços Futuros (Fases 2 a 10)
 *
 * IMPORTANTE (Restrição da Fase 1):
 * Estes contratos definem a interface tipada e as invariantes dos serviços futuros
 * sem implementar geração real de apostas, classificação real ou integração externa nesta Fase 1.
 */

import { AnalysisWindow, StrategyType } from '../../core/AppConfig';
import {
  BettingSession,
  Concurso,
  GeneratedGame,
  StatisticalSnapshot,
} from '../models/Entities';

/**
 * Contrato para o serviço futuro de importação idempotente de resultados oficiais da CAIXA (Fase 2).
 */
export interface RawContestImportPayload {
  readonly contestId: number;
  readonly contestDate: string;
  readonly numbers: readonly number[];
  readonly sourceUrlOrIdentifier: string;
  readonly rawPayloadHash: string;
}

export interface ImportBatchReport {
  readonly totalReceived: number;
  readonly importedValidatedCount: number;
  readonly markedPendingValidationCount: number;
  readonly skippedDuplicateCount: number;
  readonly rejectedInvalidCount: number;
  readonly auditErrors: readonly string[];
}

export interface OfficialResultImporterServiceContract {
  /**
   * Valida e importa de forma idempotente um lote estruturado de concursos.
   * Resultados cuja origem oficial ainda não foi verificada e validada são marcados como PENDING_VALIDATION.
   */
  validateAndStageImport(
    payloads: readonly RawContestImportPayload[],
    existingContests: readonly Concurso[],
    sourceVerified: boolean
  ): Promise<ImportBatchReport>;
}

/**
 * Contrato para o Motor Combinatório de Estratégia Mista (Fases 4–5).
 * Nunca atribui maior probabilidade matemática a uma combinação individual.
 */
export interface CombinatorialGeneratorServiceContract {
  generateExperimentalGames(params: {
    readonly contestTarget: number;
    readonly snapshot: StatisticalSnapshot;
    readonly strategy: StrategyType;
    readonly budgetLimitCents: number;
    readonly unitBetPriceCents: number;
  }): Promise<readonly GeneratedGame[]>;
}

/**
 * Contrato para o Simulador e Avaliador Retrospectivo Sem Vazamento de Dados (Fases 6–7).
 */
export interface RetrospectiveSimulationServiceContract {
  simulateSessionAgainstOfficialContest(params: {
    readonly session: BettingSession;
    readonly officialContest: Concurso;
    readonly snapshotUsed: StatisticalSnapshot;
  }): Promise<{
    readonly hitsPerGame: readonly number[];
    readonly quadraCount: number;
    readonly quinaCount: number;
    readonly senaCount: number;
    readonly temporalIntegrityVerified: boolean;
  }>;
}

/**
 * Contrato para integração futura com Firebase AI Logic / Gemini (Fase 8).
 * Exclusivamente para explicação estatística descritiva e interpretação de métricas,
 * sendo estritamente proibido prometer previsão de sorteios futuros.
 */
export interface StatisticalAdvisoryAIServiceContract {
  explainSnapshotMetrics(params: {
    readonly snapshot: StatisticalSnapshot;
    readonly analysisWindow: AnalysisWindow;
  }): Promise<{
    readonly descriptiveSummaryPtBr: string;
    readonly mathematicalDisclaimerIncluded: boolean;
  }>;
}
