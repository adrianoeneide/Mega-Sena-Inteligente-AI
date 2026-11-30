/**
 * MÓDULO 3: DOMAIN / STATISTICS — Classificador Estatístico Transparente (Seção 5 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Metodologia Determinística Documentada (Seção 5):
 * - Combina o desvio binomial padronizado Z_{i,w} = (F_{i,w} - E_w) / sqrt(N_w * 0,10 * 0,90)
 *   nas quatro janelas exigidas:
 *   1. Todo o histórico (peso = 0,40)
 *   2. Últimos 200 concursos (peso = 0,25)
 *   3. Últimos 100 concursos (peso = 0,20)
 *   4. Últimos 50 concursos (peso = 0,15)
 * - Quando o usuário seleciona uma janela específica de visualização ('50', '100', '200'),
 *   o escore composto ponderado continua integrando todas as 4 janelas (evitando que uma janela curta
 *   ou a aparição no último concurso domine sozinha a classificação), atribuindo 35% à janela em foco
 *   e distribuindo 65% entre a base histórica completa e as demais janelas.
 * - As 60 dezenas são ordenadas pelo escore composto decrescente (com desempate determinístico por
 *   frequência histórica total decrescente e número da dezena crescente) e divididas em tercis exatos:
 *   - Posições 1 a 20: QUENTE (20 dezenas)
 *   - Posições 21 a 40: INTERMEDIÁRIA (20 dezenas)
 *   - Posições 41 a 60: FRIA (20 dezenas)
 * - Nenhuma dezena é jamais excluída do universo (excludedFromUniverse = false para todas as 60 dezenas).
 */

import { NumberCategory } from '../../core/AppConfig';
import { computeSha256Hex } from '../../data/importers/OfficialCaixaSyncEngine';
import { Contest } from '../models/Entities';
import { FrequencyCalculator } from './FrequencyCalculator';
import {
  CLASSIFIER_ALGORITHM_ID,
  CLASSIFIER_VERSION,
  ClassificationAnalysisResult,
  ClassificationMethodologyMetadata,
  NumberClassificationItem,
  STATISTICAL_ENGINE_VERSION,
  StatisticalWindowParam,
} from './StatisticalModels';
import { roundDeterministic } from './StatisticalValidator';

export class StatisticalClassifier {
  public static getWeightsForWindow(window: StatisticalWindowParam): {
    readonly allHistory: number;
    readonly last200: number;
    readonly last100: number;
    readonly last50: number;
  } {
    switch (window) {
      case '50':
        // Mesmo ao inspecionar a janela de 50 concursos, 65% do peso vem de janelas maiores (histórico, 200 e 100)
        // para cumprir as Regras 4 e 5 da Seção 5 (impedir que uma janela pequena ou último sorteio domine).
        return { allHistory: 0.30, last200: 0.20, last100: 0.15, last50: 0.35 };
      case '100':
        return { allHistory: 0.30, last200: 0.20, last100: 0.35, last50: 0.15 };
      case '200':
        return { allHistory: 0.30, last200: 0.35, last100: 0.20, last50: 0.15 };
      case 'all':
      default:
        return { allHistory: 0.40, last200: 0.25, last100: 0.20, last50: 0.15 };
    }
  }

  /**
   * Calcula o hash SHA-256 determinístico dos parâmetros do classificador e janela selecionada.
   */
  public static computeClassifierParameterHash(
    window: StatisticalWindowParam = 'all',
    contestCutoff: number | null = null,
    engineVersion: string = STATISTICAL_ENGINE_VERSION,
    classifierVersion: string = CLASSIFIER_VERSION
  ): string {
    const weights = StatisticalClassifier.getWeightsForWindow(window);
    const canonicalSpec = JSON.stringify({
      engineVersion,
      classifierVersion,
      algorithmId: CLASSIFIER_ALGORITHM_ID,
      window,
      contestCutoff,
      weights: {
        allHistory: weights.allHistory,
        last200: weights.last200,
        last100: weights.last100,
        last50: weights.last50,
      },
      normalization: 'Z_{i,w}=round4((F_{i,w}-round4(0.10*N_w))/sqrt(N_w*0.10*0.90))',
      tertileCutoffs: {
        hotRanks: '1..20',
        intermediateRanks: '21..40',
        coldRanks: '41..60',
      },
      tieBreakers: ['compositeScore:DESC', 'allHistory.occurrences:DESC', 'number:ASC'],
    });
    return computeSha256Hex(canonicalSpec);
  }

  public static classifyAllNumbers(
    allValidatedSortedAsc: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): ClassificationAnalysisResult {
    return StatisticalClassifier.classifyNumbers(allValidatedSortedAsc, window);
  }

  public static classifyNumbers(
    allValidatedSortedAsc: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): ClassificationAnalysisResult {
    const multi = FrequencyCalculator.calculateMultiWindowComparison(allValidatedSortedAsc);
    const weights = StatisticalClassifier.getWeightsForWindow(window);
    const totalContests = allValidatedSortedAsc.length;
    const lastContestNumber =
      totalContests > 0 ? allValidatedSortedAsc[totalContests - 1].contestNumber : null;
    const parameterHash = StatisticalClassifier.computeClassifierParameterHash(window, null);

    const methodology: ClassificationMethodologyMetadata = {
      methodologyName:
        'Escore Composto Multi-Janela de Resíduos Binomiais Padronizados (Z-Score Ponderado + Partição em Tercis)',
      classifierVersion: CLASSIFIER_VERSION,
      algorithmId: CLASSIFIER_ALGORITHM_ID,
      parameterHash,
      formulaDescription: `S_i = (${weights.allHistory.toFixed(2)} × Z_all) + (${weights.last200.toFixed(2)} × Z_200) + (${weights.last100.toFixed(2)} × Z_100) + (${weights.last50.toFixed(2)} × Z_50), onde Z_{i,w} = (F_{i,w} - E_w) / sqrt(N_w × 0,10 × 0,90).`,
      normalizationFormula:
        'Z_{i,w} = round4((F_{i,w} - E_w) / sqrt(N_w × 0,10 × 0,90)), com E_w = round4(0,10 × N_w) e arredondamento determinístico em 4 casas decimais.',
      weights,
      tertileCutoffs: {
        hotRanks: '1..20',
        intermediateRanks: '21..40',
        coldRanks: '41..60',
      },
      tieBreakerCriteria: [
        '1º critério: Maior escore composto ponderado S_i (arredondado em 4 casas decimais)',
        '2º critério (desempate): Maior frequência absoluta histórica total F_{i,all}',
        '3º critério (desempate final): Menor número de dezena i (ordem crescente 01..60)',
      ],
      antiDominanceRule:
        'A janela curta de 50 concursos possui peso máximo de 0,15 (no modo geral) a 0,35 (no foco 50), garantindo que pelo menos 65% a 85% da pontuação dependa das janelas de 100, 200 e histórico completo. Uma única aparição no último concurso altera Z_50 em apenas ~0,47 desvio-padrão, sendo matematicamente incapaz de tornar quente uma dezena historicamente fria.',
      scientificDisclaimer:
        'A classificação em QUENTE, INTERMEDIÁRIA e FRIA descreve exclusivamente o comportamento passado observado. Todas as 60 dezenas permanecem elegíveis e mantêm probabilidade marginal de 10,00% no próximo sorteio.',
    };

    const scoredCandidates = multi.comparisonByNumber.map((entry) => {
      const zAll = entry.allHistory.standardizedResidualZ;
      const z200 = entry.last200.standardizedResidualZ;
      const z100 = entry.last100.standardizedResidualZ;
      const z50 = entry.last50.standardizedResidualZ;

      const compositeScore = roundDeterministic(
        weights.allHistory * zAll +
          weights.last200 * z200 +
          weights.last100 * z100 +
          weights.last50 * z50,
        4
      );

      return {
        entry,
        compositeScore,
      };
    });

    // Ordenação determinística por escore decrescente, depois frequência histórica decrescente, depois dezena crescente
    const ranked = [...scoredCandidates].sort((a, b) => {
      if (b.compositeScore !== a.compositeScore) {
        return b.compositeScore - a.compositeScore;
      }
      if (b.entry.allHistory.occurrences !== a.entry.allHistory.occurrences) {
        return b.entry.allHistory.occurrences - a.entry.allHistory.occurrences;
      }
      return a.entry.number - b.entry.number;
    });

    const rankMap = new Map<
      number,
      { readonly rankPosition: number; readonly category: NumberCategory; readonly compositeScore: number }
    >();

    ranked.forEach((item, index) => {
      const rankPosition = index + 1;
      const category: NumberCategory =
        rankPosition <= 20
          ? NumberCategory.QUENTE
          : rankPosition <= 40
          ? NumberCategory.INTERMEDIARIA
          : NumberCategory.FRIA;
      rankMap.set(item.entry.number, {
        rankPosition,
        category,
        compositeScore: item.compositeScore,
      });
    });

    const items: NumberClassificationItem[] = [];
    const hotNumbers: number[] = [];
    const intermediateNumbers: number[] = [];
    const coldNumbers: number[] = [];

    for (const comp of multi.comparisonByNumber) {
      const rankInfo = rankMap.get(comp.number)!;
      if (rankInfo.category === NumberCategory.QUENTE) hotNumbers.push(comp.number);
      else if (rankInfo.category === NumberCategory.INTERMEDIARIA)
        intermediateNumbers.push(comp.number);
      else coldNumbers.push(comp.number);

      const justification = {
        frequencyAll: comp.allHistory.occurrences,
        expectedAll: comp.allHistory.expectedOccurrences,
        diffAll: comp.allHistory.differenceObservedExpected,
        zScoreAll: comp.allHistory.standardizedResidualZ,
        frequencyLast200: comp.last200.occurrences,
        diffLast200: comp.last200.differenceObservedExpected,
        zScoreLast200: comp.last200.standardizedResidualZ,
        frequencyLast100: comp.last100.occurrences,
        diffLast100: comp.last100.differenceObservedExpected,
        zScoreLast100: comp.last100.standardizedResidualZ,
        frequencyLast50: comp.last50.occurrences,
        diffLast50: comp.last50.differenceObservedExpected,
        zScoreLast50: comp.last50.standardizedResidualZ,
        compositeWeightedScore: rankInfo.compositeScore,
        rankPosition: rankInfo.rankPosition,
      };

      const signFmt = (v: number) => (v >= 0 ? `+${v.toFixed(1)}` : v.toFixed(1));

      items.push({
        number: comp.number,
        formattedNumber: comp.formattedNumber,
        category: rankInfo.category,
        compositeScore: rankInfo.compositeScore,
        rankPosition: rankInfo.rankPosition,
        excludedFromUniverse: false,
        justification,
        explanationText: `Posição #${rankInfo.rankPosition}/60 (Escore S=${rankInfo.compositeScore.toFixed(3)}) · Histórico: ${comp.allHistory.occurrences} (${signFmt(comp.allHistory.differenceObservedExpected)}) · 200j: ${comp.last200.occurrences} (${signFmt(comp.last200.differenceObservedExpected)}) · 100j: ${comp.last100.occurrences} (${signFmt(comp.last100.differenceObservedExpected)}) · 50j: ${comp.last50.occurrences} (${signFmt(comp.last50.differenceObservedExpected)})`,
      });
    }

    return {
      window,
      totalContestsInHistory: totalContests,
      lastContestNumber,
      methodology,
      items,
      hotNumbers,
      intermediateNumbers,
      coldNumbers,
      scientificSeparation: {
        observedFact: `As 60 dezenas foram classificadas em 20 QUENTES, 20 INTERMEDIÁRIAS e 20 FRIAS integrando o histórico completo (${totalContests} concursos) e as janelas de 200, 100 e 50 concursos.`,
        statisticalIndicator: `Escore composto S_i ponderado pelos desvios padronizados Z de cada janela (${methodology.formulaDescription}).`,
        interpretation:
          'Dezenas QUENTES apresentaram saldo positivo consistente em múltiplas janelas; INTERMEDIÁRIAS orbitaram próximo à expectativa teórica E_i; FRIAS apresentaram menor frequência relativa no conjunto de janelas.',
        hypothesis:
          'Sob sorteios honestos e independentes, a categoria retrospectiva de uma dezena não altera sua probabilidade de 10,00% no próximo sorteio.',
        limitation:
          'A classificação serve para organização analítica descritiva e jamais exclui qualquer dezena do universo de 01 a 60.',
      },
    };
  }
}
