/**
 * MÓDULO 3: DOMAIN / STATISTICS — Modelos Matemáticos e Contratos do Motor Estatístico (Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Princípio Científico Obrigatório (Seção 16):
 * - Sob o modelo uniforme de sorteio de 6 dezenas distintas entre 60, cada dezena possui probabilidade
 *   marginal exata de 6/60 = 10% por concurso, e cada combinação de 6 dezenas possui probabilidade
 *   exata de 1 / C(60,6) = 1 / 50.063.860.
 * - O motor separa rigorosamente: (1) Fato observado, (2) Indicador estatístico, (3) Interpretação,
 *   (4) Hipótese e (5) Limitação.
 */

import { NumberCategory } from '../../core/AppConfig';

export const STATISTICAL_ENGINE_VERSION = '4.0.0' as const;
export const CLASSIFIER_VERSION = '4.0.0' as const;
export const CLASSIFIER_ALGORITHM_ID = 'WEIGHTED_MULTI_WINDOW_BINOMIAL_Z_TERTILES_V4' as const;

export type StatisticalWindowParam = 'all' | '50' | '100' | '200';

export type StatisticalInputIntegrityState =
  | 'READY_COMPLETE'
  | 'READY_PARTIAL_HISTORY'
  | 'EMPTY_HISTORY'
  | 'INVALID_INPUT';

/**
 * Separação Científica Obrigatória (Seção 16)
 */
export interface ScientificStatementStructure {
  readonly observedFact: string;
  readonly statisticalIndicator: string;
  readonly interpretation: string;
  readonly hypothesis: string;
  readonly limitation: string;
}

/**
 * Documentação de Teste Estatístico e Múltiplas Comparações (Seção 12)
 */
export interface StatisticalHypothesisMetadata {
  readonly nullHypothesisH0: string;
  readonly alternativeHypothesisH1: string;
  readonly testStatisticUsed: string;
  readonly sampleSizeContests: number;
  readonly nominalSignificanceLevelAlpha: number;
  readonly bonferroniCorrectedAlpha60Numbers: number;
  readonly chiSquareGoodnessOfFitStat: number;
  readonly degreesOfFreedom: number;
  readonly multipleComparisonsWarning: string;
  readonly correctInterpretation: string;
  readonly limitations: readonly string[];
}

/**
 * Estatísticas Descritivas Gerais (Seção 12)
 */
export interface DescriptiveStatisticsSummary {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  readonly median: number;
  readonly variance: number;
  readonly standardDeviation: number;
  readonly percentile25: number;
  readonly percentile75: number;
}

/**
 * Seção 4: Frequência Absoluta, Relativa, Esperada e Diferença por Dezena (01 a 60)
 */
export interface NumberFrequencyItem {
  readonly number: number; // 1..60
  readonly formattedNumber: string; // "01".."60"
  readonly occurrences: number; // F_i
  readonly percentageFrequency: number; // P_i = (F_i / N) * 100
  readonly analyzedContestsCount: number; // N
  readonly periodLabel: string;
  readonly firstContestInWindow: number | null;
  readonly lastContestInWindow: number | null;
  readonly expectedOccurrences: number; // E_i = N * (6 / 60)
  readonly differenceObservedExpected: number; // D_i = F_i - E_i
  readonly standardizedResidualZ: number; // (F_i - E_i) / sqrt(N * 0.1 * 0.9)
}

export interface MultiWindowNumberFrequencyComparison {
  readonly number: number;
  readonly formattedNumber: string;
  readonly allHistory: NumberFrequencyItem;
  readonly last50: NumberFrequencyItem;
  readonly last100: NumberFrequencyItem;
  readonly last200: NumberFrequencyItem;
}

export interface FrequencyAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly periodLabel: string;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly expectedOccurrencesPerNumber: number;
  readonly expectedPercentagePerNumber: number; // 10%
  readonly items: readonly NumberFrequencyItem[]; // Exatamente 60 dezenas (1..60)
  readonly descriptiveStats: DescriptiveStatisticsSummary;
  readonly hypothesisMetadata: StatisticalHypothesisMetadata;
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 5: Classificação Estatística (QUENTE, INTERMEDIÁRIA, FRIA)
 */
export interface NumberClassificationJustification {
  readonly frequencyAll: number;
  readonly expectedAll: number;
  readonly diffAll: number;
  readonly zScoreAll: number;
  readonly frequencyLast200: number;
  readonly diffLast200: number;
  readonly zScoreLast200: number;
  readonly frequencyLast100: number;
  readonly diffLast100: number;
  readonly zScoreLast100: number;
  readonly frequencyLast50: number;
  readonly diffLast50: number;
  readonly zScoreLast50: number;
  readonly compositeWeightedScore: number;
  readonly rankPosition: number; // 1..60 (1 = maior escore composto)
}

export interface NumberClassificationItem {
  readonly number: number;
  readonly formattedNumber: string;
  readonly category: NumberCategory; // QUENTE | INTERMEDIARIA | FRIA
  readonly compositeScore: number;
  readonly rankPosition: number;
  readonly excludedFromUniverse: false; // Regra Seção 5: Não excluir definitivamente nenhuma dezena
  readonly justification: NumberClassificationJustification;
  readonly explanationText: string;
}

export interface ClassificationMethodologyMetadata {
  readonly methodologyName: string;
  readonly classifierVersion: string;
  readonly algorithmId: string;
  readonly parameterHash: string;
  readonly formulaDescription: string;
  readonly normalizationFormula: string;
  readonly weights: {
    readonly allHistory: number;
    readonly last200: number;
    readonly last100: number;
    readonly last50: number;
  };
  readonly tertileCutoffs: {
    readonly hotRanks: '1..20';
    readonly intermediateRanks: '21..40';
    readonly coldRanks: '41..60';
  };
  readonly tieBreakerCriteria: readonly string[];
  readonly antiDominanceRule: string;
  readonly scientificDisclaimer: string;
}

export interface ClassificationAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly totalContestsInHistory: number;
  readonly lastContestNumber: number | null;
  readonly methodology: ClassificationMethodologyMetadata;
  readonly items: readonly NumberClassificationItem[]; // 60 itens ordenados por dezena 1..60
  readonly hotNumbers: readonly number[];
  readonly intermediateNumbers: readonly number[];
  readonly coldNumbers: readonly number[];
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 6: Análise de Atrasos e Intervalos (01 a 60)
 */
export interface NumberDelayItem {
  readonly number: number;
  readonly formattedNumber: string;
  readonly occurrencesInWindow: number;
  readonly lastOccurrenceContestNumber: number | null;
  readonly lastOccurrenceDrawDate: string | null;
  readonly currentDelayContests: number; // Concursos decorridos desde a última ocorrência até o fim da janela
  readonly maxHistoricalGapContests: number; // Maior intervalo sem ocorrência na janela
  readonly minHistoricalGapContests: number | null; // Menor intervalo entre ocorrências consecutivas (null se < 2 ocorrências)
  readonly meanGapContests: number | null; // Média dos intervalos observados (null se 0 ocorrências)
  readonly medianGapContests: number | null; // Mediana dos intervalos observados (null se 0 ocorrências)
  readonly hasOccurrencesInWindow: boolean;
  readonly statusNote: string;
}

export interface DelayAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly intervalDefinitionNote: string;
  readonly items: readonly NumberDelayItem[]; // 60 dezenas (1..60)
  readonly descriptiveCurrentDelay: DescriptiveStatisticsSummary;
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 7: Distribuição de Pares e Ímpares
 */
export interface ParityConfigurationItem {
  readonly evenCount: number; // 0..6
  readonly oddCount: number; // 6..0
  readonly label: string; // Ex.: "3 pares / 3 ímpares"
  readonly proportionLabel: string; // Ex.: "50,0% pares / 50,0% ímpares"
  readonly observedContestsCount: number;
  readonly observedPercentage: number;
  readonly theoreticalProbabilityPercent: number; // C(30,even)*C(30,odd)/C(60,6) * 100
  readonly expectedContestsCount: number;
  readonly differenceObservedExpected: number;
}

/**
 * Seção 8: Distribuição por Faixas Numéricas (01–10 a 51–60)
 */
export type NumericBandLabel = '01-10' | '11-20' | '21-30' | '31-40' | '41-50' | '51-60';

export interface NumericBandItem {
  readonly bandId: number; // 1..6
  readonly bandLabel: NumericBandLabel;
  readonly minNumber: number;
  readonly maxNumber: number;
  readonly totalOccurrences: number;
  readonly historicalSharePercent: number; // % sobre (6 * N) dezenas sorteadas
  readonly averagePerContest: number; // Média de dezenas dessa faixa por concurso (esperado = 1.0)
  readonly expectedOccurrences: number; // N * 1.0
  readonly differenceObservedExpected: number;
}

export interface BandDistributionPatternItem {
  readonly patternSignature: string; // Ex.: "1-1-1-1-1-1" ou "2-1-1-1-1-0 (ordenado)"
  readonly description: string; // Ex.: "1 dezena em cada uma das 6 faixas"
  readonly observedContestsCount: number;
  readonly observedPercentage: number;
}

export interface DistributionsAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly parityDistribution: readonly ParityConfigurationItem[]; // Todas as 7 configurações (6P/0I .. 0P/6I)
  readonly numericBands: readonly NumericBandItem[]; // Todas as 6 faixas (01-10 .. 51-60)
  readonly topBandOccupancyPatterns: readonly BandDistributionPatternItem[];
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 9: Soma das Dezenas
 */
export interface SumIntervalBin {
  readonly label: string; // Ex.: "141 a 180"
  readonly minSum: number;
  readonly maxSum: number;
  readonly observedContestsCount: number;
  readonly observedPercentage: number;
}

export interface ContestSumPoint {
  readonly contestNumber: number;
  readonly drawDate: string;
  readonly sum: number;
}

export interface SumAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly theoreticalMinSum: 21; // 1+2+3+4+5+6
  readonly theoreticalMaxSum: 345; // 55+56+57+58+59+60
  readonly theoreticalMeanSum: 183; // 6 * 30.5
  readonly descriptiveStats: DescriptiveStatisticsSummary;
  readonly intervalBins: readonly SumIntervalBin[];
  readonly recentEvolutionSeries: readonly ContestSumPoint[]; // Evolução histórica (amostra ordenada dos concursos da janela)
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 10: Sequências Consecutivas e Proximidade Numérica
 */
export interface DistanceDistributionItem {
  readonly distance: number; // d = n_{k+1} - n_k (1..55)
  readonly occurrencesCount: number;
  readonly percentageOfAllGaps: number; // % sobre (5 * N) distâncias adjacentes
}

export interface MaxConsecutiveRunDistributionItem {
  readonly maxRunLength: number; // 1 (sem consecutivas), 2 (par consecutivo), 3 (trinca consecutiva), ...
  readonly label: string;
  readonly contestsCount: number;
  readonly percentageOfContests: number;
}

export interface SequencesAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly contestsWithoutConsecutivesCount: number;
  readonly contestsWithoutConsecutivesPercent: number;
  readonly contestsWithConsecutivesCount: number;
  readonly contestsWithConsecutivesPercent: number;
  readonly theoreticalNoConsecutivePercent: number; // C(55,6)/C(60,6) * 100 ≈ 57.9088%
  readonly totalConsecutivePairsObserved: number; // Quantidade total de adjacências n_{k+1} - n_k == 1
  readonly maxConsecutiveRunObserved: number; // Maior sequência consecutiva observada na janela
  readonly maxRunDistribution: readonly MaxConsecutiveRunDistributionItem[];
  readonly orderedDistanceStats: DescriptiveStatisticsSummary;
  readonly distanceDistribution: readonly DistanceDistributionItem[];
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 11: Coocorrência de Pares e Trincas
 */
export interface CoOccurrenceCombinationItem {
  readonly tupleType: 'pair' | 'triplet';
  readonly numbers: readonly number[]; // 2 ou 3 dezenas em ordem crescente
  readonly label: string; // Ex.: "05 - 10" ou "04 - 05 - 30"
  readonly occurrences: number;
  readonly percentageOfContests: number;
  readonly analyzedContestsCount: number;
  readonly expectedOccurrences: number;
  readonly differenceObservedExpected: number;
}

export interface CoOccurrenceAnalysisResult {
  readonly window: StatisticalWindowParam;
  readonly tupleType: 'pair' | 'triplet';
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly totalPossibleCombinations: number; // C(60,2)=1770 para pares; C(60,3)=34220 para trincas
  readonly singleCombinationProbabilityExactFraction: string; // "407.253 / 50.063.860 (1 / 123)" ou "29.260 / 50.063.860 (1 / 1.711)"
  readonly singleCombinationProbabilityDecimal: number;
  readonly expectedOccurrencesPerCombination: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalMatchingCombinations: number;
  readonly totalPages: number;
  readonly containsNumberFilter: number | null;
  readonly items: readonly CoOccurrenceCombinationItem[];
  readonly scientificSeparation: ScientificStatementStructure;
}

/**
 * Seção 14: Snapshot Estatístico Reproduzível
 */
export interface StatisticalAnalysisSnapshot {
  readonly snapshotId: string;
  readonly engineVersion: typeof STATISTICAL_ENGINE_VERSION;
  readonly calculatedAtUtc: string;
  readonly integrityState: StatisticalInputIntegrityState;
  readonly isCompleteHistory: boolean;
  readonly window: StatisticalWindowParam;
  readonly totalContestsAvailable: number;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly firstDrawDate: string | null;
  readonly lastDrawDate: string | null;
  readonly inputHistoryHash: string; // SHA-256 determinístico dos concursos de entrada
  readonly parameters: {
    readonly window: StatisticalWindowParam;
    readonly contestCutoff: number | null;
    readonly classifierVersion: string;
    readonly algorithmId: string;
    readonly parameterHash: string;
  };
  readonly frequencies: FrequencyAnalysisResult;
  readonly multiWindowComparison: readonly MultiWindowNumberFrequencyComparison[];
  readonly classification: ClassificationAnalysisResult;
  readonly delays: DelayAnalysisResult;
  readonly distributions: DistributionsAnalysisResult;
  readonly sums: SumAnalysisResult;
  readonly sequences: SequencesAnalysisResult;
  readonly topPairsPreview: CoOccurrenceAnalysisResult;
  readonly topTripletsPreview: CoOccurrenceAnalysisResult;
  readonly mathematicalInvariants: {
    readonly totalCombinationsC60_6: 50063860;
    readonly singleGameProbabilityFraction: '1 / 50.063.860';
    readonly singleNumberMarginalProbabilityFraction: '6 / 60 (10,00%)';
    readonly pairProbabilityFraction: '424.270 / 50.063.860 (1 / 118 ≈ 0,8475%)';
    readonly tripletProbabilityFraction: '29.260 / 50.063.860 (1 / 1.711 ≈ 0,0584%)';
  };
}
