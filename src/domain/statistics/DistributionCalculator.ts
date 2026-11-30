/**
 * MÓDULO 3: DOMAIN / STATISTICS — Calculadora de DistribuiçõesEstruturais (Seções 7, 8, 9 e 10 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Contempla:
 * - Seção 7: Distribuição de Pares e Ímpares (6P/0I a 0P/6I) + Probabilidade Hipergeométrica Exata
 * - Seção 8: Distribuição por Faixas Numéricas (01-10 a 51-60)
 * - Seção 9: Soma das Dezenas (mínimo, máximo, média, mediana, variância, desvio-padrão, faixas e evolução)
 * - Seção 10: Sequências Consecutivas e Proximidade Numérica (distâncias ordenadas e corridas consecutivas)
 */

import { Contest } from '../models/Entities';
import {
  BandDistributionPatternItem,
  ContestSumPoint,
  DistanceDistributionItem,
  DistributionsAnalysisResult,
  MaxConsecutiveRunDistributionItem,
  NumericBandItem,
  NumericBandLabel,
  ParityConfigurationItem,
  SequencesAnalysisResult,
  StatisticalWindowParam,
  SumAnalysisResult,
  SumIntervalBin,
} from './StatisticalModels';
import {
  binomialCoefficient,
  computeDescriptiveStatistics,
  roundDeterministic,
} from './StatisticalValidator';

export class DistributionCalculator {
  public static readonly TOTAL_COMBINATIONS_60_6 = binomialCoefficient(60, 6); // 50.063.860

  /**
   * Seção 7 & 8: Calcula distribuição de Pares/Ímpares e Faixas Numéricas (01–10 a 51–60)
   */
  public static calculateDistributions(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam
  ): DistributionsAnalysisResult {
    const N = windowedContestsAsc.length;
    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;

    // 7 configurações de paridade: evenCount = 6, 5, 4, 3, 2, 1, 0
    const evenCountsMap = new Array<number>(7).fill(0);

    // 6 faixas numéricas: 01-10, 11-20, 21-30, 31-40, 41-50, 51-60
    const bandCounts = new Array<number>(6).fill(0);
    const patternFrequencyMap = new Map<string, number>();

    for (const contest of windowedContestsAsc) {
      const nums = contest.numbers ?? contest.drawnNumbers;
      let evens = 0;
      const perContestBands = [0, 0, 0, 0, 0, 0];

      for (const n of nums) {
        if (n % 2 === 0) {
          evens++;
        }
        const bandIndex = Math.min(5, Math.max(0, Math.floor((n - 1) / 10)));
        bandCounts[bandIndex]++;
        perContestBands[bandIndex]++;
      }

      if (evens >= 0 && evens <= 6) {
        evenCountsMap[evens]++;
      }

      // Assinatura ordenada decrescente de ocupação das 6 faixas (ex.: "2-1-1-1-1-0")
      const sortedPartition = [...perContestBands].sort((a, b) => b - a).join('-');
      patternFrequencyMap.set(
        sortedPartition,
        (patternFrequencyMap.get(sortedPartition) ?? 0) + 1
      );
    }

    // Construção das 7 configurações de paridade (6 pares / 0 ímpares até 0 pares / 6 ímpares)
    const parityDistribution: ParityConfigurationItem[] = [];
    for (let evenCount = 6; evenCount >= 0; evenCount--) {
      const oddCount = 6 - evenCount;
      const observedContestsCount = evenCountsMap[evenCount];
      const observedPercentage =
        N > 0 ? roundDeterministic((observedContestsCount / N) * 100, 4) : 0;

      const ways = binomialCoefficient(30, evenCount) * binomialCoefficient(30, oddCount);
      const theoreticalProb =
        (ways / DistributionCalculator.TOTAL_COMBINATIONS_60_6) * 100;
      const expectedContestsCount = roundDeterministic(
        N * (ways / DistributionCalculator.TOTAL_COMBINATIONS_60_6),
        4
      );
      const differenceObservedExpected = roundDeterministic(
        observedContestsCount - expectedContestsCount,
        4
      );

      const evenPct = roundDeterministic((evenCount / 6) * 100, 1);
      const oddPct = roundDeterministic((oddCount / 6) * 100, 1);

      parityDistribution.push({
        evenCount,
        oddCount,
        label: `${evenCount} ${evenCount === 1 ? 'par' : 'pares'} / ${oddCount} ${oddCount === 1 ? 'ímpar' : 'ímpares'}`,
        proportionLabel: `${evenPct}% pares / ${oddPct}% ímpares`,
        observedContestsCount,
        observedPercentage,
        theoreticalProbabilityPercent: roundDeterministic(theoreticalProb, 4),
        expectedContestsCount,
        differenceObservedExpected,
      });
    }

    // Construção das 6 faixas numéricas (01–10 a 51–60)
    const bandLabels: readonly NumericBandLabel[] = [
      '01-10',
      '11-20',
      '21-30',
      '31-40',
      '41-50',
      '51-60',
    ];
    const totalNumbersDrawn = N * 6;
    const numericBands: NumericBandItem[] = bandLabels.map((label, idx) => {
      const minNumber = idx * 10 + 1;
      const maxNumber = (idx + 1) * 10;
      const totalOccurrences = bandCounts[idx];
      const historicalSharePercent =
        totalNumbersDrawn > 0
          ? roundDeterministic((totalOccurrences / totalNumbersDrawn) * 100, 4)
          : 0;
      const averagePerContest = N > 0 ? roundDeterministic(totalOccurrences / N, 4) : 0;
      const expectedOccurrences = roundDeterministic(N * 1.0, 4); // 6 * (10/60) = 1.0 dezena/concurso
      const differenceObservedExpected = roundDeterministic(
        totalOccurrences - expectedOccurrences,
        4
      );

      return {
        bandId: idx + 1,
        bandLabel: label,
        minNumber,
        maxNumber,
        totalOccurrences,
        historicalSharePercent,
        averagePerContest,
        expectedOccurrences,
        differenceObservedExpected,
      };
    });

    const patternDescriptions: Record<string, string> = {
      '2-1-1-1-1-0': '1 faixa com 2 dezenas, 4 faixas com 1 dezena e 1 faixa vazia',
      '2-2-1-1-0-0': '2 faixas com 2 dezenas, 2 faixas com 1 dezena e 2 faixas vazias',
      '3-1-1-1-0-0': '1 faixa com 3 dezenas, 3 faixas com 1 dezena e 2 faixas vazias',
      '1-1-1-1-1-1': '1 dezena exatamente em cada uma das 6 faixas (distribuição uniforme)',
      '3-2-1-0-0-0': '1 faixa com 3 dezenas, 1 faixa com 2, 1 faixa com 1 e 3 vazias',
      '2-2-2-0-0-0': '3 faixas com 2 dezenas cada e 3 faixas vazias',
      '4-1-1-0-0-0': '1 faixa com 4 dezenas, 2 faixas com 1 dezena e 3 faixas vazias',
    };

    const topBandOccupancyPatterns: BandDistributionPatternItem[] = Array.from(
      patternFrequencyMap.entries()
    )
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([sig, count]) => ({
        patternSignature: sig,
        description:
          patternDescriptions[sig] ?? `Configuração de ocupação entre as 6 dezenas: ${sig}`,
        observedContestsCount: count,
        observedPercentage: N > 0 ? roundDeterministic((count / N) * 100, 4) : 0,
      }));

    return {
      window,
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      parityDistribution,
      numericBands,
      topBandOccupancyPatterns,
      scientificSeparation: {
        observedFact:
          N > 0
            ? `Em N = ${N} concursos, as configurações de paridade mais frequentes foram 3P/3I (${parityDistribution.find((p) => p.evenCount === 3)?.observedPercentage.toFixed(2)}%), 4P/2I (${parityDistribution.find((p) => p.evenCount === 4)?.observedPercentage.toFixed(2)}%) e 2P/4I (${parityDistribution.find((p) => p.evenCount === 2)?.observedPercentage.toFixed(2)}%).`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator:
          'Probabilidades teóricas hipergeométricas exatas C(30,k)*C(30,6-k)/C(60,6): 3P/3I = 32,9251%, 4P/2I = 23,8119%, 2P/4I = 23,8119%, 5P/1I = 8,5395%, 1P/5I = 8,5395%, 6P/0I = 1,1860%, 0P/6I = 1,1860% (soma = 100,0000%).',
        interpretation:
          'Configurações equilibradas de paridade e faixas ocorrem com maior frequência agregada exclusivamente porque existem mais combinações matemáticas com 2 a 4 pares do que combinações com 6 pares ou 6 ímpares.',
        hypothesis:
          'Qualquer combinação individual específica (por exemplo, 02-04-06-08-10-12 versus 05-14-23-38-41-56) possui individualmente a mesma probabilidade exata de 1 / 50.063.860.',
        limitation:
          'A maior probabilidade de uma classe agregada (como 3 pares e 3 ímpares) refere-se ao tamanho do subconjunto combinatório e não aumenta a chance individual de um bilhete único.',
      },
    };
  }

  /**
   * Seção 9: Soma das Dezenas de cada Concurso
   */
  public static calculateSums(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam
  ): SumAnalysisResult {
    const N = windowedContestsAsc.length;
    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;

    const sums: number[] = [];
    const evolutionPoints: ContestSumPoint[] = [];

    const binDefs: Array<{ label: string; minSum: number; maxSum: number; count: number }> = [
      { label: '21 a 100 (Muito Baixa)', minSum: 21, maxSum: 100, count: 0 },
      { label: '101 a 140 (Baixa)', minSum: 101, maxSum: 140, count: 0 },
      { label: '141 a 180 (Centro-Baixa)', minSum: 141, maxSum: 180, count: 0 },
      { label: '181 a 220 (Centro-Alta)', minSum: 181, maxSum: 220, count: 0 },
      { label: '221 a 260 (Alta)', minSum: 221, maxSum: 260, count: 0 },
      { label: '261 a 345 (Muito Alta)', minSum: 261, maxSum: 345, count: 0 },
    ];

    for (const contest of windowedContestsAsc) {
      const nums = contest.numbers ?? contest.drawnNumbers;
      const sum = nums.reduce((acc, val) => acc + val, 0);
      sums.push(sum);
      evolutionPoints.push({
        contestNumber: contest.contestNumber,
        drawDate: contest.drawDate,
        sum,
      });

      for (const bin of binDefs) {
        if (sum >= bin.minSum && sum <= bin.maxSum) {
          bin.count++;
          break;
        }
      }
    }

    const descriptiveStats = computeDescriptiveStatistics(sums);
    const intervalBins: SumIntervalBin[] = binDefs.map((b) => ({
      label: b.label,
      minSum: b.minSum,
      maxSum: b.maxSum,
      observedContestsCount: b.count,
      observedPercentage: N > 0 ? roundDeterministic((b.count / N) * 100, 4) : 0,
    }));

    // Série histórica para gráfico: preserva até os últimos 200 pontos da janela de forma determinística
    const recentEvolutionSeries =
      evolutionPoints.length > 200
        ? evolutionPoints.slice(evolutionPoints.length - 200)
        : evolutionPoints;

    return {
      window,
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      theoreticalMinSum: 21,
      theoreticalMaxSum: 345,
      theoreticalMeanSum: 183,
      descriptiveStats,
      intervalBins,
      recentEvolutionSeries,
      scientificSeparation: {
        observedFact:
          N > 0
            ? `Nos N = ${N} concursos analisados, a soma das 6 dezenas variou entre ${descriptiveStats.min} e ${descriptiveStats.max}, com média observada de ${descriptiveStats.mean.toFixed(2)} e mediana de ${descriptiveStats.median.toFixed(2)}.`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator:
          N > 0
            ? `Esperança matemática teórica E[S] = 6 * (61 / 2) = 183,00; desvio-padrão observado = ${descriptiveStats.standardDeviation.toFixed(2)} (variância = ${descriptiveStats.variance.toFixed(2)}).`
            : 'Indicadores indisponíveis para janela vazia.',
        interpretation:
          'Pelo Teorema Central do Limite para amostragem finita sem reposição, a soma das 6 dezenas concentra-se simetricamente em torno de 183 (faixas 141–220 concentram a maior densidade combinatória).',
        hypothesis:
          'A proximidade entre a média observada e 183,00 é uma verificação macroscópica de simetria do histórico oficial.',
        limitation:
          'Apostar em um jogo cuja soma está entre 141 e 220 significa apenas escolher dentro da faixa com maior número de combinações possíveis, não alterando a probabilidade individual de 1 / 50.063.860.',
      },
    };
  }

  /**
   * Seção 10: Sequências Consecutivas e Proximidade Numérica
   * Fórmulas exatas:
   * - Em cada concurso ordenado n_1 < n_2 < n_3 < n_4 < n_5 < n_6:
   *   - Distâncias adjacentes: d_j = n_{j+1} - n_j para j = 1..5 (5 distâncias por concurso).
   *   - Um par consecutivo ocorre quando d_j == 1.
   *   - Comprimento máximo de corrida consecutiva (maxRunLength): maior quantidade de números consecutivos adjacentes (mínimo 1 quando todos d_j >= 2).
   *   - Probabilidade teórica de um concurso NÃO conter nenhuma sequência consecutiva:
   *     C(60 - 6 + 1, 6) / C(60, 6) = C(55, 6) / C(60, 6) = 28.989.675 / 50.063.860 ≈ 57,9054%.
   */
  public static calculateSequences(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam
  ): SequencesAnalysisResult {
    const N = windowedContestsAsc.length;
    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;

    let contestsWithoutConsecutivesCount = 0;
    let contestsWithConsecutivesCount = 0;
    let totalConsecutivePairsObserved = 0;
    let maxConsecutiveRunObserved = 0;

    const maxRunCounts = new Map<number, number>();
    const distanceCounts = new Map<number, number>();
    const allDistances: number[] = [];

    for (const contest of windowedContestsAsc) {
      const sorted = [...(contest.numbers ?? contest.drawnNumbers)].sort((a, b) => a - b);
      let currentRun = 1;
      let contestMaxRun = 1;
      let contestConsecutivePairs = 0;

      for (let i = 0; i < sorted.length - 1; i++) {
        const dist = sorted[i + 1] - sorted[i];
        allDistances.push(dist);
        distanceCounts.set(dist, (distanceCounts.get(dist) ?? 0) + 1);

        if (dist === 1) {
          contestConsecutivePairs++;
          currentRun++;
          if (currentRun > contestMaxRun) {
            contestMaxRun = currentRun;
          }
        } else {
          currentRun = 1;
        }
      }

      totalConsecutivePairsObserved += contestConsecutivePairs;
      if (contestMaxRun > maxConsecutiveRunObserved) {
        maxConsecutiveRunObserved = contestMaxRun;
      }

      if (contestConsecutivePairs === 0) {
        contestsWithoutConsecutivesCount++;
      } else {
        contestsWithConsecutivesCount++;
      }

      maxRunCounts.set(contestMaxRun, (maxRunCounts.get(contestMaxRun) ?? 0) + 1);
    }

    const theoreticalNoConsecutivePercent = roundDeterministic(
      (binomialCoefficient(55, 6) / DistributionCalculator.TOTAL_COMBINATIONS_60_6) * 100,
      4
    ); // 57.9054%

    const runLabels: Record<number, string> = {
      1: 'Sem dezenas consecutivas (corrida máxima = 1)',
      2: 'Par consecutivo (ex.: 14-15)',
      3: 'Trinca consecutiva (ex.: 21-22-23)',
      4: 'Quadra consecutiva (4 números seguidos)',
      5: 'Quina consecutiva (5 números seguidos)',
      6: 'Sena consecutiva (6 números seguidos)',
    };

    const maxRunDistribution: MaxConsecutiveRunDistributionItem[] = [];
    for (let r = 1; r <= 6; r++) {
      const count = maxRunCounts.get(r) ?? 0;
      if (count > 0 || r <= 3) {
        maxRunDistribution.push({
          maxRunLength: r,
          label: runLabels[r] ?? `Sequência de ${r} números consecutivos`,
          contestsCount: count,
          percentageOfContests: N > 0 ? roundDeterministic((count / N) * 100, 4) : 0,
        });
      }
    }

    const totalGaps = allDistances.length; // 5 * N
    const distanceDistribution: DistanceDistributionItem[] = Array.from(distanceCounts.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([distance, occurrencesCount]) => ({
        distance,
        occurrencesCount,
        percentageOfAllGaps:
          totalGaps > 0 ? roundDeterministic((occurrencesCount / totalGaps) * 100, 4) : 0,
      }));

    const orderedDistanceStats = computeDescriptiveStatistics(allDistances);

    return {
      window,
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      contestsWithoutConsecutivesCount,
      contestsWithoutConsecutivesPercent:
        N > 0 ? roundDeterministic((contestsWithoutConsecutivesCount / N) * 100, 4) : 0,
      contestsWithConsecutivesCount,
      contestsWithConsecutivesPercent:
        N > 0 ? roundDeterministic((contestsWithConsecutivesCount / N) * 100, 4) : 0,
      theoreticalNoConsecutivePercent,
      totalConsecutivePairsObserved,
      maxConsecutiveRunObserved,
      maxRunDistribution,
      orderedDistanceStats,
      distanceDistribution,
      scientificSeparation: {
        observedFact:
          N > 0
            ? `Em N = ${N} concursos, ${contestsWithoutConsecutivesCount} (${((contestsWithoutConsecutivesCount / N) * 100).toFixed(2)}%) não apresentaram dezenas consecutivas, enquanto ${contestsWithConsecutivesCount} (${((contestsWithConsecutivesCount / N) * 100).toFixed(2)}%) tiveram ao menos um par consecutivo.`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator: `Proporção combinatória exata sem consecutivas = C(55,6)/C(60,6) = 57,9054% (com ao menos um par consecutivo = 42,0946%). Distância média entre dezenas ordenadas adjacentes = ${orderedDistanceStats.mean.toFixed(2)} (esperada teórica = 61/7 ≈ 8,71).`,
        interpretation:
          'Mais de 42% de todas as combinações possíveis da Mega-Sena possuem ao menos duas dezenas consecutivas (d = 1 é a distância individual mais frequente entre dezenas ordenadas).',
        hypothesis:
          'A ocorrência de pares consecutivos em cerca de 42% dos sorteios está em conformidade com o modelo combinatório uniforme.',
        limitation:
          'Evitar ou incluir dezenas consecutivas apenas restringe o subconjunto de combinações escolhido, sem alterar a probabilidade individual de cada aposta.',
      },
    };
  }
}
