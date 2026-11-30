/**
 * MÓDULO 6: ANALYTICS — Contrato do Motor Estatístico Determinístico (Regras de Integridade)
 *
 * Especifica todas as análises futuras exigidas pela seção 6 da especificação:
 * 1. Frequência histórica acumulada
 * 2. Frequência nos últimos 50 concursos
 * 3. Frequência nos últimos 100 concursos
 * 4. Frequência nos últimos 200 concursos
 * 5. Atraso atual (separado estritamente da frequência histórica)
 * 6. Média e distribuição dos atrasos
 * 7. Frequência de pares e ímpares
 * 8. Distribuição por faixas de dezenas (01-10, 11-20, 21-30, 31-40, 41-50, 51-60)
 * 9. Soma das seis dezenas
 * 10. Sequências consecutivas
 * 11. Pares e trincas recorrentes
 *
 * Invariantes Matemáticas Obrigatórias:
 * - Todas as C(60,6) = 50.063.860 combinações possuem exatamente a mesma probabilidade individual (1 / 50.063.860).
 * - Atraso atual NUNCA é tratado como maior probabilidade de ocorrência futura (prevenção da Falácia do Apostador).
 * - Proibido o uso de informações de concursos futuros durante análises retrospectivas (Zero Data Leakage).
 * - Todo resultado estatístico deve declarar explicitamente a janela temporal analisada e a data/hora de atualização.
 */

import { AnalysisWindow, NumberCategory } from '../core/AppConfig';
import { Concurso, StatisticalSnapshot } from '../domain/models/Entities';

export interface DelayDistributionMetrics {
  readonly number: number;
  readonly currentDelayContests: number;
  readonly meanDelayContests: number;
  readonly maxObservedDelayContests: number;
  readonly standardDeviationDelay: number;
}

export interface ParityDistributionMetrics {
  readonly evenCount: number; // 0..6
  readonly oddCount: number; // 6..0
  readonly observedOccurrences: number;
  readonly relativeFrequencyPercent: number;
}

export interface DecadeBandDistribution {
  readonly bandLabel: '01-10' | '11-20' | '21-30' | '31-40' | '41-50' | '51-60';
  readonly totalDrawnInWindow: number;
  readonly relativeSharePercent: number;
}

export interface SumStatisticsMetrics {
  readonly minTheoreticalSum: 21; // 1+2+3+4+5+6
  readonly maxTheoreticalSum: 345; // 55+56+57+58+59+60
  readonly meanObservedSum: number;
  readonly medianObservedSum: number;
  readonly interQuartileRange: readonly [number, number];
}

export interface ConsecutiveSequenceMetrics {
  readonly consecutivePairsCount: number;
  readonly consecutiveTripletsCount: number;
  readonly contestsWithoutConsecutivesCount: number;
}

export interface RecurringTupleMetric {
  readonly numbers: readonly number[]; // Par (2) ou Trinca (3)
  readonly occurrencesCount: number;
}

export interface ComprehensiveDeterministicReport {
  readonly analysisWindow: AnalysisWindow;
  readonly contestCutoff: number;
  readonly totalContestsEvaluated: number;
  readonly updatedAtIso: string;
  readonly mathematicalEqualProbabilityStatement: string;
  readonly frequencyAllHistory: Readonly<Record<number, number>>;
  readonly frequencyLast50: Readonly<Record<number, number>>;
  readonly frequencyLast100: Readonly<Record<number, number>>;
  readonly frequencyLast200: Readonly<Record<number, number>>;
  readonly delayMetricsByNumber: Readonly<Record<number, DelayDistributionMetrics>>;
  readonly categoryByNumber: Readonly<Record<number, NumberCategory>>;
  readonly parityDistribution: readonly ParityDistributionMetrics[];
  readonly decadeBandDistribution: readonly DecadeBandDistribution[];
  readonly sumMetrics: SumStatisticsMetrics;
  readonly consecutiveMetrics: ConsecutiveSequenceMetrics;
  readonly topRecurringPairs: readonly RecurringTupleMetric[];
  readonly topRecurringTriplets: readonly RecurringTupleMetric[];
}

export interface DeterministicStatisticalEngineContract {
  /**
   * Calcula um StatisticalSnapshot determinístico respeitando estritamente o contestCutoff
   * (nenhum concurso com contestId > contestCutoff pode ser lido).
   */
  computeSnapshot(
    validatedContests: readonly Concurso[],
    window: AnalysisWindow,
    contestCutoff: number
  ): StatisticalSnapshot;

  /**
   * Gera o relatório estatístico completo informando janela temporal e data de atualização.
   */
  computeComprehensiveReport(
    validatedContests: readonly Concurso[],
    window: AnalysisWindow,
    contestCutoff: number
  ): ComprehensiveDeterministicReport;
}

export const MATHEMATICAL_INTEGRITY_RULES = Object.freeze({
  totalCombinations: 50063860,
  singleGameExactProbabilityFraction: '1 / 50.063.860',
  singleGameProbabilityDecimal: 1 / 50063860,
  antiGamblerFallacyStatement:
    'Sorteios da Mega-Sena são eventos estocásticos independentes com reposição entre concursos. O atraso atual mede apenas há quantos concursos uma dezena não é sorteada e não altera sua probabilidade matemática no próximo sorteio.',
  antiDataLeakageRule:
    'Em qualquer análise retrospectiva no concurso T, o motor estatístico filtra estritamente concursos com contestId <= T.',
});
