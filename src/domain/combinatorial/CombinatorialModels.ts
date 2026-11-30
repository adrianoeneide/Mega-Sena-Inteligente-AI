/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Modelos e Contratos do Motor Combinatório (Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Princípios Matemáticos e Científicos Obrigatórios (Seção 3):
 * 1. Universo fixo de 60 dezenas ("01" a "60"), 6 dezenas distintas por jogo simples.
 * 2. Espaço amostral total: C(60, 6) = 50.063.860 combinações possíveis.
 * 3. Sob sorteio honesto e uniforme, cada jogo simples possui probabilidade exata de 1 / 50.063.860.
 * 4. Indicadores de frequência, classificação (QUENTE/INTERMEDIÁRIA/FRIA), atraso, escore composto
 *    e critérios combinatórios são estritamente descritivos e organizacionais — não aumentam a
 *    probabilidade matemática de acerto nem garantem retorno financeiro.
 */

import { NumberCategory, StrategyType } from '../../core/AppConfig';
import { StatisticalWindowParam } from '../statistics/StatisticalModels';

export const PHASE5_ENGINE_VERSION = '5.0.0' as const;
export const MEGA_SENA_TOTAL_COMBINATIONS = 50_063_860 as const;
export const MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION = '1 / 50.063.860' as const;

export const PHASE5_SCIENTIFIC_DISCLAIMER =
  'Sob o modelo oficial de sorteios independentes e equiprováveis da Mega-Sena, qualquer jogo simples de 6 dezenas possui exatamente a mesma probabilidade matemática de acerto: 1 em 50.063.860. A classificação estatística (Quente, Intermediária, Fria), o escore composto, os filtros de paridade/faixas/soma/sequências e o controle de interseção organizam e diversificam a carteira de jogos dentro do orçamento definido, mas não alteram a probabilidade real do sorteio nem garantem retorno financeiro.' as const;

export const DEFAULT_CONTEST_BUDGET_CENTS = 3000 as const; // R$ 30,00
export const DEFAULT_UNIT_BET_PRICE_CENTS = 600 as const; // R$ 6,00
export const DEFAULT_BUDGET_CONFIG_VERSION = 'v5.0.0' as const;

/**
 * Seção 4: Entidade explícita de configuração financeira do concurso.
 * Todos os valores monetários são representados exclusivamente em centavos inteiros.
 */
export interface ContestBudgetConfig {
  readonly budgetCents: number;
  readonly unitBetPriceCents: number;
  readonly maxGames: number;
  readonly currency: 'BRL';
  readonly contestNumber: number;
  readonly configurationVersion: string;
}

/**
 * Distribuição de dezenas entre as 3 categorias da Fase 4 (soma sempre igual a 6).
 */
export interface CategoryCompositionRule {
  readonly hotCount: number;
  readonly intermediateCount: number;
  readonly coldCount: number;
}

/**
 * Critérios combinatórios e de filtro configuráveis (Seções 7 e 8).
 */
export interface CombinatorialFilterCriteria {
  readonly allowedEvenCounts: readonly number[]; // Ex.: [2, 3, 4] (valores entre 0 e 6)
  readonly minOccupiedBands: number; // 1..6 (ex.: 3 faixas distintas ocupadas no mínimo)
  readonly maxNumbersPerBand: number; // 1..6 (ex.: máximo 3 dezenas na mesma faixa)
  readonly minSum: number; // 21..345 (ex.: 90)
  readonly maxSum: number; // 21..345 (ex.: 270)
  readonly maxConsecutiveRun: number; // 1..6 (1 = nenhuma consecutiva, 2 = até par consecutivo, etc.)
  readonly maxConsecutivePairs: number; // 0..5 (quantidade máxima de adjacências n_{k+1} - n_k == 1)
  readonly maxSharedNumbersBetweenGames: number; // 0..5 (interseção máxima I(A,B) entre jogos da carteira)
}

export const DEFAULT_COMBINATORIAL_FILTERS: CombinatorialFilterCriteria = {
  allowedEvenCounts: [2, 3, 4],
  minOccupiedBands: 3,
  maxNumbersPerBand: 3,
  minSum: 90,
  maxSum: 270,
  maxConsecutiveRun: 2,
  maxConsecutivePairs: 2,
  maxSharedNumbersBetweenGames: 2,
};

export interface GeneratedNumberDetail {
  readonly number: number; // 1..60
  readonly formattedNumber: string; // "01".."60"
  readonly category: NumberCategory; // QUENTE | INTERMEDIARIA | FRIA
  readonly compositeScore: number;
  readonly rankPosition: number; // 1..60
  readonly frequencyAll: number;
  readonly currentDelayContests: number;
}

export interface GeneratedGameRecord {
  readonly gameIndex: number; // 1..N
  readonly numbers: readonly number[]; // 6 dezenas distintas em ordem crescente
  readonly formattedNumbers: readonly string[]; // ["03", "12", "21", "34", "45", "58"]
  readonly canonicalKey: string; // "03-12-21-34-45-58"
  readonly strategy: StrategyType;
  readonly categoryComposition: CategoryCompositionRule;
  readonly numberDetails: readonly GeneratedNumberDetail[];
  readonly evenCount: number;
  readonly oddCount: number;
  readonly parityLabel: string; // Ex.: "3 pares / 3 ímpares"
  readonly bandCounts: readonly [number, number, number, number, number, number]; // [01-10, 11-20, 21-30, 31-40, 41-50, 51-60]
  readonly bandSignature: string; // Ex.: "1-1-1-1-1-1"
  readonly occupiedBandsCount: number; // 1..6
  readonly maxInSingleBand: number; // 1..6
  readonly sumOfNumbers: number; // 21..345
  readonly sumHistoricalPositionLabel: string; // Ex.: "Dentro do intervalo interquartil histórico (155–210)"
  readonly maxConsecutiveRun: number; // 1..6
  readonly consecutivePairsCount: number; // 0..5
  readonly hasRunOfThreeOrMore: boolean;
  readonly descriptiveCompositeScoreAverage: number;
  readonly descriptiveRankAverage: number;
  readonly maxSharedWithBatchPeers: number;
  readonly criteriaMetSummary: readonly string[];
  readonly scientificNote: string;
}

export interface PairwiseGameIntersection {
  readonly gameAIndex: number;
  readonly gameACanonicalKey: string;
  readonly gameBIndex: number;
  readonly gameBCanonicalKey: string;
  readonly sharedNumbers: readonly number[];
  readonly sharedCount: number;
}

export interface BatchDiversitySummary {
  readonly maxSharedNumbersAllowed: number;
  readonly maxSharedObserved: number;
  readonly meanSharedObserved: number;
  readonly pairwiseIntersections: readonly PairwiseGameIntersection[];
  readonly allPairsWithinLimit: boolean;
  readonly warningMessage: string | null;
}

export interface PortfolioCoverageMetrics {
  readonly distinctNumbersCount: number; // Até 60
  readonly totalUniverseNumbers: 60;
  readonly numberCoveragePercent: number;
  readonly distinctNumbersRatioPercent: number;
  readonly distinctPairsCount: number; // Cada jogo tem C(6,2)=15 pares; universo total C(60,2)=1.770
  readonly totalPossiblePairsC60_2: 1770;
  readonly totalPossiblePairs: 1770;
  readonly pairCoveragePercent: number;
  readonly distinctPairsRatioPercent: number;
  readonly distinctTripletsCount: number; // Cada jogo tem C(6,3)=20 trincas; universo total C(60,3)=34.220
  readonly totalPossibleTripletsC60_3: 34220;
  readonly totalPossibleTriplets: 34220;
  readonly tripletCoveragePercent: number;
  readonly distinctTripletsRatioPercent: number;
  readonly scientificCoverageDisclaimer: string;
  readonly scientificCoverageNote: string;
}

export interface ResultIntegrityVerificationReport {
  readonly isValid: boolean;
  readonly expectedHash: string;
  readonly computedHash: string;
  readonly actualHash: string;
  readonly claimedHash: string;
  readonly tamperedFields: readonly string[];
}

export interface Phase4SnapshotValidationReport {
  readonly isValid: boolean;
  readonly snapshotId: string | null;
  readonly inputHistoryHash: string | null;
  readonly classifierVersion: string | null;
  readonly algorithmId: string | null;
  readonly parameterHash: string | null;
  readonly totalClassificationItems: number;
  readonly hotCount: number;
  readonly intermediateCount: number;
  readonly coldCount: number;
  readonly errors: readonly string[];
}

export interface GameGenerationRequest {
  readonly contestNumber: number;
  readonly strategy: StrategyType;
  readonly requestedGamesCount?: number; // Se omitido, usa o máximo permitido pelo orçamento disponível
  readonly customCategoryComposition?: CategoryCompositionRule;
  readonly filters?: Partial<CombinatorialFilterCriteria>;
  readonly generationSeed?: string;
  readonly statisticalWindow?: StatisticalWindowParam;
  readonly existingCanonicalKeysForContest?: readonly string[];
  readonly alreadyCommittedCentsForContest?: number;
  readonly expectedInputHistoryHash?: string;
}

export interface GameGenerationResult {
  readonly generationId: string;
  readonly generatedAtUtc: string;
  readonly engineVersion: typeof PHASE5_ENGINE_VERSION;
  readonly contestNumber: number;
  readonly strategy: StrategyType;
  readonly requestedGamesCount: number;
  readonly generatedGamesCount: number;
  readonly unitBetPriceCents: number;
  readonly totalCostCents: number;
  readonly budgetCents: number;
  readonly alreadyCommittedCents: number;
  readonly remainingBalanceCents: number;
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
  readonly classifierVersion: string;
  readonly algorithmId: string;
  readonly parameterHash: string;
  readonly generationSeed: string;
  readonly filtersApplied: CombinatorialFilterCriteria;
  readonly categoryCompositionTarget: CategoryCompositionRule;
  readonly games: readonly GeneratedGameRecord[];
  readonly diversitySummary: BatchDiversitySummary;
  readonly coverageMetrics: PortfolioCoverageMetrics;
  readonly warnings: readonly string[];
  readonly scientificDisclaimer: string;
  readonly mathematicalInvariants: {
    readonly totalCombinationsC60_6: typeof MEGA_SENA_TOTAL_COMBINATIONS;
    readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
  };
  readonly resultIntegrityHash: string;
}

export type SavedGameLifecycleStatus = 'SELECTED_DRAFT' | 'CONFIRMED_SAVED';

export interface SavedUserGameRecord {
  readonly id: string;
  readonly userId: string;
  readonly contestNumber: number;
  readonly generationId: string;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
  readonly status: SavedGameLifecycleStatus;
  readonly isManuallySelected: boolean;
  readonly unitCostCents: number;
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
  readonly classifierVersion: string;
  readonly parameterHash: string;
  readonly generationSeed: string;
  readonly game: GeneratedGameRecord;
  readonly recordIntegrityHash?: string;
}

