/**
 * MÓDULO 3: DOMAIN / STATISTICS — Calculadora de Coocorrência de Pares e Trincas (Seção 11 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Fórmulas Combinatórias Exatas (Seção 11):
 * 1. Pares de dezenas (i, j) com 1 <= i < j <= 60:
 *    - Total de pares possíveis: C(60, 2) = (60 * 59) / 2 = 1.770 pares.
 *    - Em cada concurso de 6 dezenas, são formados C(6, 2) = 15 pares.
 *    - Probabilidade exata de um par específico (i, j) ocorrer em um concurso:
 *      P(par) = C(58, 4) / C(60, 6) = 424.270 / 50.063.860 = (6 * 5) / (60 * 59) = 1 / 118 ≈ 0,00847458 (0,8475%).
 *    - Frequência esperada em N concursos: E(par) = N * (30 / 3540) = N / 118.
 *
 * 2. Trincas de dezenas (i, j, k) com 1 <= i < j < k <= 60:
 *    - Total de trincas possíveis: C(60, 3) = (60 * 59 * 58) / 6 = 34.220 trincas.
 *    - Em cada concurso de 6 dezenas, são formadas C(6, 3) = 20 trincas.
 *    - Probabilidade exata de uma trinca específica (i, j, k) ocorrer em um concurso:
 *      P(trinca) = C(57, 3) / C(60, 6) = 29.260 / 50.063.860 = (6 * 5 * 4) / (60 * 59 * 58) = 1 / 1.711 ≈ 0,00058445 (0,0584%).
 *    - Frequência esperada em N concursos: E(trinca) = N * (20 / 34.220) = N / 1.711.
 */

import { Contest } from '../models/Entities';
import {
  CoOccurrenceAnalysisResult,
  CoOccurrenceCombinationItem,
  StatisticalWindowParam,
} from './StatisticalModels';
import { binomialCoefficient, roundDeterministic } from './StatisticalValidator';

export interface CoOccurrenceQueryOptions {
  readonly tupleType: 'pair' | 'triplet';
  readonly page?: number;
  readonly pageSize?: number;
  readonly containsNumberFilter?: number | null;
}

export class CoOccurrenceCalculator {
  public static readonly TOTAL_PAIRS_C60_2 = binomialCoefficient(60, 2); // 1.770
  public static readonly TOTAL_TRIPLETS_C60_3 = binomialCoefficient(60, 3); // 34.220
  public static readonly PAIR_PROBABILITY_DECIMAL =
    binomialCoefficient(58, 4) / binomialCoefficient(60, 6); // 424.270 / 50.063.860 = 1 / 118
  public static readonly TRIPLET_PROBABILITY_DECIMAL =
    binomialCoefficient(57, 3) / binomialCoefficient(60, 6); // 29.260 / 50.063.860 = 1 / 1.711

  /**
   * Calcula a coocorrência completa de pares (1.770) ou trincas (34.220) com suporte a filtro por dezena e paginação determinística.
   */
  public static calculateCoOccurrences(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam,
    options: CoOccurrenceQueryOptions
  ): CoOccurrenceAnalysisResult {
    const N = windowedContestsAsc.length;
    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;

    const tupleType = options.tupleType;
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Math.floor(options.pageSize ?? 25)));
    const containsNumber =
      options.containsNumberFilter &&
      options.containsNumberFilter >= 1 &&
      options.containsNumberFilter <= 60
        ? Math.floor(options.containsNumberFilter)
        : null;

    if (tupleType === 'pair') {
      return CoOccurrenceCalculator.computePairs(
        windowedContestsAsc,
        window,
        N,
        firstContestNumber,
        lastContestNumber,
        page,
        pageSize,
        containsNumber
      );
    }

    return CoOccurrenceCalculator.computeTriplets(
      windowedContestsAsc,
      window,
      N,
      firstContestNumber,
      lastContestNumber,
      page,
      pageSize,
      containsNumber
    );
  }

  private static computePairs(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam,
    N: number,
    firstContestNumber: number | null,
    lastContestNumber: number | null,
    page: number,
    pageSize: number,
    containsNumber: number | null
  ): CoOccurrenceAnalysisResult {
    // Matriz 61x61 para contagem O(N * 15) ultra-rápida e determinística
    const pairCounts = new Uint32Array(61 * 61);

    for (const contest of windowedContestsAsc) {
      const sorted = [...(contest.numbers ?? contest.drawnNumbers)].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          pairCounts[a * 61 + b]++;
        }
      }
    }

    const expectedOccurrences = roundDeterministic(
      N * CoOccurrenceCalculator.PAIR_PROBABILITY_DECIMAL,
      4
    );

    const allMatching: CoOccurrenceCombinationItem[] = [];
    for (let a = 1; a <= 59; a++) {
      for (let b = a + 1; b <= 60; b++) {
        if (containsNumber !== null && a !== containsNumber && b !== containsNumber) {
          continue;
        }
        const occ = pairCounts[a * 61 + b];
        allMatching.push({
          tupleType: 'pair',
          numbers: [a, b],
          label: `${String(a).padStart(2, '0')} - ${String(b).padStart(2, '0')}`,
          occurrences: occ,
          percentageOfContests: N > 0 ? roundDeterministic((occ / N) * 100, 4) : 0,
          analyzedContestsCount: N,
          expectedOccurrences,
          differenceObservedExpected: roundDeterministic(occ - expectedOccurrences, 4),
        });
      }
    }

    // Ordenação determinística: maior número de ocorrências primeiro; desempate lexicográfico pelas dezenas
    allMatching.sort((x, y) => {
      if (y.occurrences !== x.occurrences) {
        return y.occurrences - x.occurrences;
      }
      if (x.numbers[0] !== y.numbers[0]) {
        return x.numbers[0] - y.numbers[0];
      }
      return x.numbers[1] - y.numbers[1];
    });

    const totalMatchingCombinations = allMatching.length;
    const totalPages = Math.max(1, Math.ceil(totalMatchingCombinations / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const items = allMatching.slice(startIdx, startIdx + pageSize);

    return {
      window,
      tupleType: 'pair',
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      totalPossibleCombinations: CoOccurrenceCalculator.TOTAL_PAIRS_C60_2,
      singleCombinationProbabilityExactFraction: '424.270 / 50.063.860 (1 / 118 ≈ 0,8475%)',
      singleCombinationProbabilityDecimal: roundDeterministic(
        CoOccurrenceCalculator.PAIR_PROBABILITY_DECIMAL,
        8
      ),
      expectedOccurrencesPerCombination: expectedOccurrences,
      page: safePage,
      pageSize,
      totalMatchingCombinations,
      totalPages,
      containsNumberFilter: containsNumber,
      items,
      scientificSeparation: {
        observedFact:
          N > 0 && allMatching.length > 0
            ? `Entre os ${totalMatchingCombinations} pares analisados em N = ${N} concursos, o par mais frequente foi [${allMatching[0].label}] com ${allMatching[0].occurrences} ocorrências (${allMatching[0].percentageOfContests.toFixed(2)}%).`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator: `Existem exatamente C(60,2) = 1.770 pares possíveis. A probabilidade teórica de qualquer par específico em um concurso é C(58,4)/C(60,6) = 1/118 ≈ 0,8475% (esperança E = ${expectedOccurrences.toFixed(2)} ocorrências em ${N} concursos).`,
        interpretation:
          'Como 1.770 pares competem simultaneamente, o valor máximo observado entre 1.770 variáveis aleatórias correlacionadas naturalmente supera a média individual E = N/118 por efeito de extremo amostral.',
        hypothesis:
          'No próximo concurso, qualquer par específico de dezenas possui exatamente 1/118 ≈ 0,8475% de probabilidade de ser sorteado junto.',
        limitation:
          'Pares que coocorreram mais vezes no passado não possuem afinidade física nem maior probabilidade conjunta futura.',
      },
    };
  }

  private static computeTriplets(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam,
    N: number,
    firstContestNumber: number | null,
    lastContestNumber: number | null,
    page: number,
    pageSize: number,
    containsNumber: number | null
  ): CoOccurrenceAnalysisResult {
    // Array linearizado 61*61*61 = 226.981 posições para contagem O(N * 20) sem alocação de strings no loop
    const tripletCounts = new Uint16Array(61 * 61 * 61);

    for (const contest of windowedContestsAsc) {
      const sorted = [...(contest.numbers ?? contest.drawnNumbers)].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        const aOffset = a * 3721; // 61 * 61
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          const abOffset = aOffset + b * 61;
          for (let k = j + 1; k < sorted.length; k++) {
            const c = sorted[k];
            tripletCounts[abOffset + c]++;
          }
        }
      }
    }

    const expectedOccurrences = roundDeterministic(
      N * CoOccurrenceCalculator.TRIPLET_PROBABILITY_DECIMAL,
      4
    );

    const allMatching: CoOccurrenceCombinationItem[] = [];
    for (let a = 1; a <= 58; a++) {
      const aOffset = a * 3721;
      for (let b = a + 1; b <= 59; b++) {
        const abOffset = aOffset + b * 61;
        for (let c = b + 1; c <= 60; c++) {
          if (
            containsNumber !== null &&
            a !== containsNumber &&
            b !== containsNumber &&
            c !== containsNumber
          ) {
            continue;
          }
          const occ = tripletCounts[abOffset + c];
          allMatching.push({
            tupleType: 'triplet',
            numbers: [a, b, c],
            label: `${String(a).padStart(2, '0')} - ${String(b).padStart(2, '0')} - ${String(c).padStart(2, '0')}`,
            occurrences: occ,
            percentageOfContests: N > 0 ? roundDeterministic((occ / N) * 100, 4) : 0,
            analyzedContestsCount: N,
            expectedOccurrences,
            differenceObservedExpected: roundDeterministic(occ - expectedOccurrences, 4),
          });
        }
      }
    }

    allMatching.sort((x, y) => {
      if (y.occurrences !== x.occurrences) {
        return y.occurrences - x.occurrences;
      }
      if (x.numbers[0] !== y.numbers[0]) {
        return x.numbers[0] - y.numbers[0];
      }
      if (x.numbers[1] !== y.numbers[1]) {
        return x.numbers[1] - y.numbers[1];
      }
      return x.numbers[2] - y.numbers[2];
    });

    const totalMatchingCombinations = allMatching.length;
    const totalPages = Math.max(1, Math.ceil(totalMatchingCombinations / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const items = allMatching.slice(startIdx, startIdx + pageSize);

    return {
      window,
      tupleType: 'triplet',
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      totalPossibleCombinations: CoOccurrenceCalculator.TOTAL_TRIPLETS_C60_3,
      singleCombinationProbabilityExactFraction: '29.260 / 50.063.860 (1 / 1.711 ≈ 0,0584%)',
      singleCombinationProbabilityDecimal: roundDeterministic(
        CoOccurrenceCalculator.TRIPLET_PROBABILITY_DECIMAL,
        8
      ),
      expectedOccurrencesPerCombination: expectedOccurrences,
      page: safePage,
      pageSize,
      totalMatchingCombinations,
      totalPages,
      containsNumberFilter: containsNumber,
      items,
      scientificSeparation: {
        observedFact:
          N > 0 && allMatching.length > 0
            ? `Entre as ${totalMatchingCombinations} trincas analisadas em N = ${N} concursos, a trinca mais frequente foi [${allMatching[0].label}] com ${allMatching[0].occurrences} ocorrências (${allMatching[0].percentageOfContests.toFixed(2)}%).`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator: `Existem exatamente C(60,3) = 34.220 trincas possíveis. A probabilidade teórica de qualquer trinca específica em um concurso é C(57,3)/C(60,6) = 1/1.711 ≈ 0,0584% (esperança E = ${expectedOccurrences.toFixed(2)} ocorrências em ${N} concursos).`,
        interpretation:
          'Em N ≈ 3.080 concursos, a média esperada por trinca é de apenas ~1,80 ocorrências. Observar trincas com 8 a 11 ocorrências entre 34.220 candidatos é esperado pela distribuição de extremos Poisson/Binomial.',
        hypothesis:
          'Cada uma das 34.220 trincas possíveis mantém probabilidade exata de 1 / 1.711 em qualquer sorteio futuro.',
        limitation:
          'A baixa frequência esperada por trinca (~1,80 em 3.080 sorteios) torna a contagem de trincas altamente sensível ao ruído amostral.',
      },
    };
  }
}
