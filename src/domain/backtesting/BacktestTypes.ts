/**
 * MÓDULO 3: DOMAIN / BACKTESTING — Tipos, Contratos e Constantes da Fase 7
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Princípios Matemáticos e de Causalidade:
 * - Zero Data Leakage: para avaliar o concurso t, apenas concursos oficiais k < t são visíveis.
 * - Precisão Financeira Estrita: todos os valores monetários em centavos inteiros (sem Float/Double).
 * - Rigor Científico: simulações retrospectivas avaliam comportamento histórico passado e NÃO
 *   aumentam nem garantem probabilidade futura (P(Sena) = 1 / 50.063.860 para jogo simples de 6 dezenas).
 */

import { StrategyType } from '../../core/AppConfig';
import {
  CombinatorialFilterCriteria,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
} from '../combinatorial/CombinatorialModels';

export const PHASE7_BACKTEST_ENGINE_VERSION = '7.0.0' as const;
export const BACKTEST_MIN_CONTEST_NUMBER = 2 as const;
export const BACKTEST_MAX_CONTEST_NUMBER = 3080 as const;
export const BACKTEST_MAX_CONTESTS_PER_RUN = 500 as const;
export const BACKTEST_MIN_ROLLING_WINDOW = 30 as const;
export const BACKTEST_MAX_GAMES_PER_CONTEST = 50 as const;
export const BACKTEST_NUMBERS_PER_GAME = 6 as const;
export const BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS = 600 as const; // R$ 6,00
export const BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS = 100_000 as const; // R$ 1.000,00 / concurso
export const BACKTEST_MAX_TOTAL_SIMULATION_BUDGET_CENTS = 5_000_000 as const; // R$ 50.000,00 / simulação

export const PHASE7_SCIENTIFIC_DISCLAIMER =
  'Aviso de Rigor Científico (Fase 7 — Backtesting Causal): Simulações retrospectivas walk-forward avaliam exclusivamente o comportamento histórico passado sem vazamento temporal (Zero Data Leakage). Resultados passados NÃO preveem, NÃO garantem e NÃO aumentam a probabilidade futura de acerto. Na Mega-Sena, qualquer jogo simples de 6 dezenas possui probabilidade matemática exatamente igual a P(Sena) = 1 / 50.063.860 em cada sorteio independente.' as const;

export type BacktestWindowMode = 'EXPANDING' | 'ROLLING';

/**
 * Tabela determinística e configurável de prêmios simulados por faixa (em centavos inteiros).
 * Os prêmios oficiais da CAIXA variam por concurso conforme arrecadação e número de acertadores;
 * esta tabela serve exclusivamente como referência determinística configurável de simulação.
 */
export interface SimulatedPrizeTableCents {
  readonly quadraCents: number; // 4 acertos
  readonly quinaCents: number; // 5 acertos
  readonly senaCents: number; // 6 acertos
}

export const DEFAULT_SIMULATED_PRIZE_TABLE_CENTS: SimulatedPrizeTableCents = Object.freeze({
  quadraCents: 100_000, // R$ 1.000,00 (referência simulada configurável)
  quinaCents: 5_000_000, // R$ 50.000,00 (referência simulada configurável)
  senaCents: 3_500_000_000, // R$ 35.000.000,00 (referência simulada configurável)
});

export interface BacktestConfigInput {
  readonly startContest: number;
  readonly endContest: number;
  readonly windowMode: BacktestWindowMode;
  readonly rollingWindowSize?: number;
  readonly strategy: StrategyType;
  readonly gamesPerContest: number;
  readonly numbersPerGame?: number;
  readonly budgetPerContestCents: number;
  readonly unitBetPriceCents?: number;
  readonly seed: string;
  readonly filters?: Partial<CombinatorialFilterCriteria>;
  readonly prizeTableCents?: Partial<SimulatedPrizeTableCents>;
}

export interface NormalizedBacktestConfig {
  readonly startContest: number;
  readonly endContest: number;
  readonly windowMode: BacktestWindowMode;
  readonly rollingWindowSize: number | null;
  readonly strategy: StrategyType;
  readonly gamesPerContest: number;
  readonly numbersPerGame: 6;
  readonly budgetPerContestCents: number;
  readonly unitBetPriceCents: number;
  readonly seed: string;
  readonly filters: CombinatorialFilterCriteria;
  readonly prizeTableCents: SimulatedPrizeTableCents;
}

export interface HitsDistribution {
  readonly hits0: number;
  readonly hits1: number;
  readonly hits2: number;
  readonly hits3: number;
  readonly hits4: number;
  readonly hits5: number;
  readonly hits6: number;
}

export interface HitRatesPercent {
  readonly hits0: number;
  readonly hits1: number;
  readonly hits2: number;
  readonly hits3: number;
  readonly hits4: number;
  readonly hits5: number;
  readonly hits6: number;
}

export interface BacktestGameEvaluation {
  readonly gameIndex: number;
  readonly numbers: readonly number[];
  readonly canonicalKey: string;
  readonly hitCount: number;
  readonly matchedNumbers: readonly number[];
  readonly costCents: number;
  readonly prizeCents: number;
}

export interface BacktestContestStepResult {
  readonly contestNumber: number;
  readonly drawDate: string;
  readonly officialNumbers: readonly number[];
  readonly cutoffContestNumber: number;
  readonly trainingWindowStartContest: number;
  readonly trainingWindowEndContest: number;
  readonly trainingContestsCount: number;
  readonly causalWindowSha256: string;
  readonly strategySnapshotId: string;
  readonly strategySeedUsed: string;
  readonly baselineSeedUsed: string;
  readonly strategyGames: readonly BacktestGameEvaluation[];
  readonly baselineGames: readonly BacktestGameEvaluation[];
  readonly strategyStepCostCents: number;
  readonly strategyStepPrizeCents: number;
  readonly strategyStepNetCents: number;
  readonly strategyCumulativeNetCents: number;
  readonly baselineStepCostCents: number;
  readonly baselineStepPrizeCents: number;
  readonly baselineStepNetCents: number;
  readonly baselineCumulativeNetCents: number;
  readonly strategyHitsDistribution: HitsDistribution;
  readonly baselineHitsDistribution: HitsDistribution;
  readonly temporalIntegrityVerified: true;
}

export interface BacktestArmSummary {
  readonly label: string;
  readonly totalContestsSimulated: number;
  readonly totalGamesGenerated: number;
  readonly totalCostCents: number;
  readonly totalGrossReturnCents: number;
  readonly netBalanceCents: number;
  readonly roiPercent: number;
  readonly roiPercentFormatted: string;
  readonly maxDrawdownCents: number;
  readonly hitsDistribution: HitsDistribution;
  readonly hitRatesPercent: HitRatesPercent;
  readonly quadraCount: number;
  readonly quinaCount: number;
  readonly senaCount: number;
  readonly totalPrizeWinningGames: number;
  readonly averageHitsPerGame: number;
}

export interface BacktestZeroDataLeakageProof {
  readonly verified: true;
  readonly invariantDescription: string;
  readonly firstCutoffContestNumber: number;
  readonly lastCutoffContestNumber: number;
  readonly stepsVerifiedCount: number;
  readonly causalChainSha256: string;
}

export interface BacktestDeltaComparison {
  readonly netBalanceDiffCents: number;
  readonly roiDiffPercent: number;
  readonly quadraDiff: number;
  readonly quinaDiff: number;
  readonly senaDiff: number;
  readonly averageHitsDiff: number;
  readonly interpretationNote: string;
}

export interface BacktestReport {
  readonly simulationId: string;
  readonly userId?: string;
  readonly engineVersion: typeof PHASE7_BACKTEST_ENGINE_VERSION;
  readonly generatedAtUtc: string;
  readonly config: NormalizedBacktestConfig;
  readonly zeroDataLeakageProof: BacktestZeroDataLeakageProof;
  readonly strategySummary: BacktestArmSummary;
  readonly baselineSummary: BacktestArmSummary;
  readonly deltaComparison: BacktestDeltaComparison;
  readonly steps: readonly BacktestContestStepResult[];
  readonly mathematicalInvariants: {
    readonly totalCombinationsC60_6: typeof MEGA_SENA_TOTAL_COMBINATIONS;
    readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
  };
  readonly scientificDisclaimer: typeof PHASE7_SCIENTIFIC_DISCLAIMER;
  readonly reportSha256: string;
}

export interface BacktestHistorySummaryItem {
  readonly simulationId: string;
  readonly userId: string;
  readonly createdAtUtc: string;
  readonly startContest: number;
  readonly endContest: number;
  readonly totalContestsSimulated: number;
  readonly windowMode: BacktestWindowMode;
  readonly rollingWindowSize: number | null;
  readonly strategy: StrategyType;
  readonly gamesPerContest: number;
  readonly seed: string;
  readonly strategyTotalCostCents: number;
  readonly strategyNetBalanceCents: number;
  readonly strategyRoiPercent: number;
  readonly baselineNetBalanceCents: number;
  readonly baselineRoiPercent: number;
  readonly strategyQuadraCount: number;
  readonly strategyQuinaCount: number;
  readonly strategySenaCount: number;
  readonly reportSha256: string;
  readonly causalChainSha256: string;
}
