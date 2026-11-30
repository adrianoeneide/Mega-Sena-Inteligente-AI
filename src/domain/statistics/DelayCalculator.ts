/**
 * MÓDULO 3: DOMAIN / STATISTICS — Calculadora de Atrasos e Intervalos (Seção 6 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Definição Matemática Rigorosa de Atraso e Intervalo (Seção 6):
 * Considere uma janela ordenada de N concursos indexados por t = 0, 1, ..., N - 1,
 * e seja T_i = [t_1, t_2, ..., t_k] a lista ordenada de índices (0-based) em que a dezena i ocorreu.
 *
 * 1. Última ocorrência:
 *    - Se k >= 1: concurso correspondente a t_k (número do concurso e data do sorteio).
 *    - Se k = 0: null.
 * 2. Atraso atual (currentDelayContests):
 *    - Número de concursos consecutivos ao final da janela sem a ocorrência da dezena i:
 *      - Se k >= 1: (N - 1) - t_k (0 se saiu no último concurso da janela).
 *      - Se k = 0: N (ausente em todos os N concursos da janela).
 * 3. Intervalos sem ocorrência (gaps entre sorteios):
 *    - Intervalos entre ocorrências consecutivas: g_m = (t_{m+1} - t_m - 1) para m = 1..k-1
 *      (quantidade de concursos intermediários sem ocorrência entre duas aparições consecutivas;
 *       se saiu em dois concursos seguidos, g_m = 0).
 *    - Intervalo inicial antes da primeira aparição na janela: g_init = t_1.
 *    - Intervalo atual após a última aparição: g_curr = (N - 1) - t_k.
 *    - Maior intervalo histórico sem ocorrência (maxHistoricalGapContests):
 *      - Se k >= 1: max(g_init, g_1, ..., g_{k-1}, g_curr).
 *      - Se k = 0: N.
 *    - Menor intervalo entre ocorrências consecutivas (minHistoricalGapContests):
 *      - Se k >= 2: min(g_1, ..., g_{k-1}).
 *      - Se k < 2: null (tratamento seguro sem divisão por zero ou valor fictício).
 *    - Intervalo médio (meanGapContests) e Mediana dos intervalos (medianGapContests):
 *      - Se k >= 2: calculados sobre os intervalos fechados entre aparições consecutivas [g_1, ..., g_{k-1}].
 *      - Se k = 1: calculados sobre o maior ciclo observado na janela [max(g_init, g_curr)].
 *      - Se k = 0: null (tratamento seguro sem divisão por zero).
 */

import { Contest } from '../models/Entities';
import {
  DelayAnalysisResult,
  NumberDelayItem,
  StatisticalWindowParam,
} from './StatisticalModels';
import { computeDescriptiveStatistics, roundDeterministic } from './StatisticalValidator';

export class DelayCalculator {
  public static calculateDelays(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam
  ): DelayAnalysisResult {
    const N = windowedContestsAsc.length;
    const firstContestNumber = N > 0 ? windowedContestsAsc[0].contestNumber : null;
    const lastContestNumber = N > 0 ? windowedContestsAsc[N - 1].contestNumber : null;

    // Índices 0..N-1 onde cada dezena 1..60 ocorreu
    const occurrenceIndicesByNumber: number[][] = Array.from({ length: 61 }, () => []);

    for (let idx = 0; idx < N; idx++) {
      const contest = windowedContestsAsc[idx];
      const nums = contest.numbers ?? contest.drawnNumbers;
      for (const n of nums) {
        if (n >= 1 && n <= 60) {
          occurrenceIndicesByNumber[n].push(idx);
        }
      }
    }

    const items: NumberDelayItem[] = [];
    const currentDelaysAllNumbers: number[] = [];

    for (let num = 1; num <= 60; num++) {
      const indices = occurrenceIndicesByNumber[num];
      const k = indices.length;

      if (N === 0 || k === 0) {
        const currentDelay = N;
        currentDelaysAllNumbers.push(currentDelay);
        items.push({
          number: num,
          formattedNumber: String(num).padStart(2, '0'),
          occurrencesInWindow: 0,
          lastOccurrenceContestNumber: null,
          lastOccurrenceDrawDate: null,
          currentDelayContests: currentDelay,
          maxHistoricalGapContests: N,
          minHistoricalGapContests: null,
          meanGapContests: null,
          medianGapContests: null,
          hasOccurrencesInWindow: false,
          statusNote:
            N === 0
              ? 'Janela sem concursos para análise.'
              : `Sem ocorrência nos ${N} concursos da janela selecionada.`,
        });
        continue;
      }

      const lastIdx = indices[k - 1];
      const lastContest = windowedContestsAsc[lastIdx];
      const currentDelayContests = N - 1 - lastIdx;
      currentDelaysAllNumbers.push(currentDelayContests);

      const initialGap = indices[0];
      const interOccurrenceGaps: number[] = [];
      for (let m = 0; m < k - 1; m++) {
        interOccurrenceGaps.push(indices[m + 1] - indices[m] - 1);
      }

      const allObservedNoHitStreaks = [initialGap, ...interOccurrenceGaps, currentDelayContests];
      const maxHistoricalGapContests = Math.max(...allObservedNoHitStreaks);

      let minHistoricalGapContests: number | null = null;
      let meanGapContests: number | null = null;
      let medianGapContests: number | null = null;
      let statusNote = 'Intervalos calculados sobre ocorrências verificadas na janela.';

      if (k >= 2) {
        const gapStats = computeDescriptiveStatistics(interOccurrenceGaps);
        minHistoricalGapContests = gapStats.min;
        meanGapContests = roundDeterministic(gapStats.mean, 4);
        medianGapContests = roundDeterministic(gapStats.median, 4);
      } else {
        // k === 1: apenas uma ocorrência na janela; não há par de ocorrências consecutivas para intervalo fechado
        minHistoricalGapContests = null;
        meanGapContests = roundDeterministic((initialGap + currentDelayContests) / 2, 4);
        medianGapContests = roundDeterministic((initialGap + currentDelayContests) / 2, 4);
        statusNote =
          'Apenas 1 ocorrência na janela; intervalo mínimo entre aparições requer ao menos 2 ocorrências.';
      }

      items.push({
        number: num,
        formattedNumber: String(num).padStart(2, '0'),
        occurrencesInWindow: k,
        lastOccurrenceContestNumber: lastContest.contestNumber,
        lastOccurrenceDrawDate: lastContest.drawDate,
        currentDelayContests,
        maxHistoricalGapContests,
        minHistoricalGapContests,
        meanGapContests,
        medianGapContests,
        hasOccurrencesInWindow: true,
        statusNote,
      });
    }

    const descriptiveCurrentDelay = computeDescriptiveStatistics(currentDelaysAllNumbers);

    return {
      window,
      totalContestsAnalyzed: N,
      firstContestNumber,
      lastContestNumber,
      intervalDefinitionNote:
        'Atraso (gap) representa o número de concursos consecutivos sem sorteio da dezena. Se uma dezena foi sorteada no último concurso da janela, seu atraso atual é 0; se foi sorteada em dois concursos consecutivos (#c e #c+1), o intervalo sem ocorrência entre eles é 0.',
      items,
      descriptiveCurrentDelay,
      scientificSeparation: {
        observedFact:
          N > 0
            ? `No corte até o concurso #${lastContestNumber}, o atraso atual entre as 60 dezenas varia de ${descriptiveCurrentDelay.min} a ${descriptiveCurrentDelay.max} concursos.`
            : 'Nenhum concurso disponível na janela.',
        statisticalIndicator:
          N > 0
            ? `Média de atraso atual = ${descriptiveCurrentDelay.mean.toFixed(2)} concursos (mediana = ${descriptiveCurrentDelay.median.toFixed(2)}, desvio-padrão = ${descriptiveCurrentDelay.standardDeviation.toFixed(2)}). Sob distribuição geométrica teórica (p = 0,10), a esperança de concursos sem ocorrência antes do sucesso é (1-p)/p = 9,00 concursos.`
            : 'Sem indicadores para janela vazia.',
        interpretation:
          'O atraso atual e o intervalo máximo histórico descrevem há quantos sorteios uma dezena não é observada e sua maior sequência histórica de ausência.',
        hypothesis:
          'Pela propriedade de ausência de memória da distribuição geométrica em sorteios independentes, uma dezena com atraso elevado mantém exatamente a mesma probabilidade marginal p = 6/60 = 10,00% no próximo sorteio.',
        limitation:
          'A Falácia do Apostador ( achar que uma dezena atrasada "está devendo sair" ) é cientificamente inválida em sorteios sem memória.',
      },
    };
  }
}
