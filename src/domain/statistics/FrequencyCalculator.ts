/**
 * MÓDULO 3: DOMAIN / STATISTICS — Motor de Frequência das Dezenas 01 a 60 (Seção 4 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Fórmulas Exatas Implementadas (Seção 4):
 * Para uma janela com N concursos:
 * - Ocorrências da dezena i: F_i = \sum_{c=1}^{N} I(i \in c)
 * - Frequência percentual: P_i = (F_i / N) * 100
 * - Frequência esperada sob modelo uniforme: E_i = N * (6 / 60) = 0,10 * N
 * - Diferença observada e esperada: D_i = F_i - E_i
 * - Resíduo padronizado: Z_i = (F_i - E_i) / \sqrt{N * (6/60) * (54/60)}
 */

import { Contest } from '../models/Entities';
import {
  FrequencyAnalysisResult,
  MultiWindowNumberFrequencyComparison,
  NumberFrequencyItem,
  StatisticalHypothesisMetadata,
  StatisticalWindowParam,
} from './StatisticalModels';
import { computeDescriptiveStatistics, roundDeterministic } from './StatisticalValidator';

export class FrequencyCalculator {
  public static readonly TOTAL_NUMBERS = 60;
  public static readonly NUMBERS_DRAWN_PER_CONTEST = 6;
  public static readonly MARGINAL_PROBABILITY_P =
    FrequencyCalculator.NUMBERS_DRAWN_PER_CONTEST / FrequencyCalculator.TOTAL_NUMBERS; // 6/60 = 0.10

  /**
   * Calcula a tabela completa de frequências para as 60 dezenas (01 a 60) na janela fornecida.
   */
  public static calculateWindowFrequencies(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam,
    periodLabel: string
  ): FrequencyAnalysisResult {
    const N = windowedContestsAsc.length;
    const counts = new Array<number>(61).fill(0);

    for (const contest of windowedContestsAsc) {
      const nums = contest.numbers ?? contest.drawnNumbers;
      for (const n of nums) {
        if (n >= 1 && n <= 60) {
          counts[n]++;
        }
      }
    }

    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;
    const expectedOccurrences = roundDeterministic(
      N * FrequencyCalculator.MARGINAL_PROBABILITY_P,
      4
    );
    const binomialStdDev =
      N > 0
        ? Math.sqrt(
            N *
              FrequencyCalculator.MARGINAL_PROBABILITY_P *
              (1 - FrequencyCalculator.MARGINAL_PROBABILITY_P)
          )
        : 0;

    const items: NumberFrequencyItem[] = [];
    const rawOccurrencesList: number[] = [];
    let chiSquareStat = 0;

    for (let num = 1; num <= 60; num++) {
      const Fi = counts[num];
      rawOccurrencesList.push(Fi);

      const Pi = N > 0 ? roundDeterministic((Fi / N) * 100, 4) : 0;
      const Di = roundDeterministic(Fi - expectedOccurrences, 4);
      const Zi =
        binomialStdDev > 0 ? roundDeterministic((Fi - expectedOccurrences) / binomialStdDev, 4) : 0;

      if (expectedOccurrences > 0) {
        chiSquareStat += ((Fi - expectedOccurrences) ** 2) / expectedOccurrences;
      }

      items.push({
        number: num,
        formattedNumber: String(num).padStart(2, '0'),
        occurrences: Fi,
        percentageFrequency: Pi,
        analyzedContestsCount: N,
        periodLabel,
        firstContestInWindow: firstContestNumber,
        lastContestInWindow: lastContestNumber,
        expectedOccurrences,
        differenceObservedExpected: Di,
        standardizedResidualZ: Zi,
      });
    }

    const descriptiveStats = computeDescriptiveStatistics(rawOccurrencesList);

    const hypothesisMetadata: StatisticalHypothesisMetadata = {
      nullHypothesisH0:
        'H0: Todas as 60 dezenas possuem igual probabilidade marginal p = 6/60 = 10,00% de inclusão em cada concurso independente.',
      alternativeHypothesisH1:
        'H1: Ao menos uma dezena apresenta desvio de frequência diferente do esperado sob o modelo hipergeométrico uniforme.',
      testStatisticUsed:
        'Resíduo Binomial Padronizado Z_i = (F_i - E_i) / sqrt(N * 0,10 * 0,90) e estatística descritiva de aderência Qui-Quadrado.',
      sampleSizeContests: N,
      nominalSignificanceLevelAlpha: 0.05,
      bonferroniCorrectedAlpha60Numbers: roundDeterministic(0.05 / 60, 6), // ~0.000833 (|Z| > 3.34)
      chiSquareGoodnessOfFitStat: roundDeterministic(chiSquareStat, 4),
      degreesOfFreedom: 59,
      multipleComparisonsWarning:
        'Ao avaliar simultaneamente 60 dezenas em múltiplas janelas temporais, espera-se por puro acaso que cerca de 3 dezenas apresentem |Z| > 1,96 (alfa nominal 5%). A correção de Bonferroni exige alfa = 0,05/60 ≈ 0,000833 (|Z| >= 3,34). Desvios históricos observados refletem flutuação amostral natural e não capacidade preditiva.',
      correctInterpretation:
        'A frequência percentual mede em quantos por cento dos concursos passados a dezena esteve presente (média esperada = 10,00%). Ela não altera a probabilidade futura de 10,00% no próximo sorteio.',
      limitations: [
        'As 6 dezenas sorteadas em um mesmo concurso não são independentes entre si (amostragem sem reposição dentro do mesmo sorteio: soma das ocorrências = 6N).',
        'Flutuações em janelas curtas (50 ou 100 concursos) possuem alta variância amostral relativa.',
      ],
    };

    return {
      window,
      periodLabel,
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      expectedOccurrencesPerNumber: expectedOccurrences,
      expectedPercentagePerNumber: 10,
      items,
      descriptiveStats,
      hypothesisMetadata,
      scientificSeparation: {
        observedFact:
          N > 0
            ? `Em N = ${N} concursos analisados (#${firstContestNumber} a #${lastContestNumber}), as ocorrências individuais variaram de ${descriptiveStats.min} a ${descriptiveStats.max}.`
            : 'Nenhum concurso disponível na janela selecionada.',
        statisticalIndicator:
          N > 0
            ? `Frequência média esperada E_i = ${expectedOccurrences.toFixed(2)} ocorrências (10,00% dos concursos), com desvio-padrão amostral observado de ${descriptiveStats.standardDeviation.toFixed(2)}.`
            : 'Indicadores aguardando concursos validados.',
        interpretation:
          'Diferenças D_i = F_i - E_i quantificam o saldo retrospectivo de aparições de cada dezena frente à média uniforme de 10% por sorteio.',
        hypothesis:
          'Sob a hipótese nula H0 de equiprobabilidade e independência entre sorteios, a probabilidade marginal no próximo concurso permanece exatamente 6/60 = 10,00% para cada dezena.',
        limitation:
          'Frequência percentual histórica não é probabilidade futura e não deve ser utilizada como promessa de retorno.',
      },
    };
  }

  /**
   * Calcula simultaneamente as 4 janelas (all, 50, 100, 200) e monta a matriz comparativa das 60 dezenas.
   */
  public static calculateMultiWindowComparison(
    allValidatedSortedAsc: readonly Contest[]
  ): {
    readonly all: FrequencyAnalysisResult;
    readonly last50: FrequencyAnalysisResult;
    readonly last100: FrequencyAnalysisResult;
    readonly last200: FrequencyAnalysisResult;
    readonly comparisonByNumber: readonly MultiWindowNumberFrequencyComparison[];
  } {
    const total = allValidatedSortedAsc.length;
    const sliceWindow = (size: number) =>
      total > size ? allValidatedSortedAsc.slice(total - size) : allValidatedSortedAsc;

    const c50 = sliceWindow(50);
    const c100 = sliceWindow(100);
    const c200 = sliceWindow(200);

    const allLabel =
      total > 0
        ? `Todo o histórico (#${allValidatedSortedAsc[0].contestNumber} a #${allValidatedSortedAsc[total - 1].contestNumber})`
        : 'Histórico vazio';
    const label50 =
      c50.length > 0
        ? `Últimos ${c50.length} concursos (#${c50[0].contestNumber} a #${c50[c50.length - 1].contestNumber})`
        : 'Histórico vazio';
    const label100 =
      c100.length > 0
        ? `Últimos ${c100.length} concursos (#${c100[0].contestNumber} a #${c100[c100.length - 1].contestNumber})`
        : 'Histórico vazio';
    const label200 =
      c200.length > 0
        ? `Últimos ${c200.length} concursos (#${c200[0].contestNumber} a #${c200[c200.length - 1].contestNumber})`
        : 'Histórico vazio';

    const all = FrequencyCalculator.calculateWindowFrequencies(allValidatedSortedAsc, 'all', allLabel);
    const last50 = FrequencyCalculator.calculateWindowFrequencies(c50, '50', label50);
    const last100 = FrequencyCalculator.calculateWindowFrequencies(c100, '100', label100);
    const last200 = FrequencyCalculator.calculateWindowFrequencies(c200, '200', label200);

    const comparisonByNumber: MultiWindowNumberFrequencyComparison[] = [];
    for (let i = 0; i < 60; i++) {
      comparisonByNumber.push({
        number: i + 1,
        formattedNumber: String(i + 1).padStart(2, '0'),
        allHistory: all.items[i],
        last50: last50.items[i],
        last100: last100.items[i],
        last200: last200.items[i],
      });
    }

    return {
      all,
      last50,
      last100,
      last200,
      comparisonByNumber,
    };
  }
}
