/**
 * MÓDULO 3: DOMAIN / AI — Adaptador de Explicação Estatística (Seção 6.1 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Transformar dados verificados da Fase 4 (`StatisticalAnalysisSnapshot`) em fichas técnicas
 *   e explicações estruturadas em Português do Brasil para qualquer dezena de 01 a 60.
 * - Apresentar frequência histórica, frequência em janelas (50, 100, 200), classificação (QUENTE/INTERMEDIÁRIA/FRIA),
 *   ranking, score composto, atraso atual, comparação com a média esperada, interpretação descritiva e limitação probabilística.
 */

import { NumberCategory } from '../../core/AppConfig';
import {
  NumericBandLabel,
  StatisticalAnalysisSnapshot,
} from '../statistics/StatisticalModels';
import {
  NumberExplanationFactSheet,
  PHASE6_SCIENTIFIC_DISCLAIMER,
  StructuredExplanationSections,
} from './ExplainableAiModels';

export class StatisticalExplanationAdapter {
  public static resolveNumericBand(n: number): NumericBandLabel {
    if (n <= 10) return '01-10';
    if (n <= 20) return '11-20';
    if (n <= 30) return '21-30';
    if (n <= 40) return '31-40';
    if (n <= 50) return '41-50';
    return '51-60';
  }

  public static formatCategoryLabelPt(category: NumberCategory): string {
    switch (category) {
      case NumberCategory.QUENTE:
        return 'QUENTE (1º tercil — Ranks 1 a 20)';
      case NumberCategory.INTERMEDIARIA:
        return 'INTERMEDIÁRIA (2º tercil — Ranks 21 a 40)';
      case NumberCategory.FRIA:
        return 'FRIA (3º tercil — Ranks 41 a 60)';
    }
  }

  /**
   * Extrai a ficha técnica exata de uma dezena (1 a 60) a partir do snapshot homologado da Fase 4.
   */
  public static buildNumberFactSheet(
    snapshot: StatisticalAnalysisSnapshot,
    numberToExplain: number
  ): NumberExplanationFactSheet {
    if (!Number.isInteger(numberToExplain) || numberToExplain < 1 || numberToExplain > 60) {
      throw new Error(
        `INVALID_MEGA_SENA_NUMBER: A dezena informada (${numberToExplain}) deve ser um inteiro entre 1 e 60.`
      );
    }

    const freqItem = snapshot.frequencies.items.find((i) => i.number === numberToExplain);
    const classItem = snapshot.classification.items.find((i) => i.number === numberToExplain);
    const delayItem = snapshot.delays.items.find((i) => i.number === numberToExplain);
    const multiWindow = snapshot.multiWindowComparison.find((i) => i.number === numberToExplain);

    if (!freqItem || !classItem || !delayItem || !multiWindow) {
      throw new Error(
        `SNAPSHOT_INCOMPLETE_FOR_NUMBER: Dados estatísticos da dezena ${numberToExplain} ausentes no snapshot ${snapshot.snapshotId}.`
      );
    }

    return {
      number: numberToExplain,
      formattedNumber: freqItem.formattedNumber,
      category: classItem.category,
      rankPosition: classItem.rankPosition,
      compositeScore: classItem.compositeScore,
      frequencyAll: freqItem.occurrences,
      expectedAll: freqItem.expectedOccurrences,
      diffAll: freqItem.differenceObservedExpected,
      zScoreAll: freqItem.standardizedResidualZ,
      percentageFrequencyAll: freqItem.percentageFrequency,
      frequencyLast50: multiWindow.last50.occurrences,
      expectedLast50: multiWindow.last50.expectedOccurrences,
      zScoreLast50: multiWindow.last50.standardizedResidualZ,
      frequencyLast100: multiWindow.last100.occurrences,
      expectedLast100: multiWindow.last100.expectedOccurrences,
      zScoreLast100: multiWindow.last100.standardizedResidualZ,
      frequencyLast200: multiWindow.last200.occurrences,
      expectedLast200: multiWindow.last200.expectedOccurrences,
      zScoreLast200: multiWindow.last200.standardizedResidualZ,
      currentDelayContests: delayItem.currentDelayContests,
      lastOccurrenceContestNumber: delayItem.lastOccurrenceContestNumber,
      lastOccurrenceDrawDate: delayItem.lastOccurrenceDrawDate,
      maxHistoricalGapContests: delayItem.maxHistoricalGapContests,
      meanGapContests: delayItem.meanGapContests,
      medianGapContests: delayItem.medianGapContests,
      marginalProbabilityExactFraction: '6 / 60 (10,00%)',
    };
  }

  /**
   * Constrói as seções estruturadas e a narrativa explicativa verificável para uma dezena (Seção 6.1).
   */
  public static buildNumberStructuredExplanation(
    snapshot: StatisticalAnalysisSnapshot,
    numberToExplain: number
  ): {
    readonly factSheet: NumberExplanationFactSheet;
    readonly summaryTitle: string;
    readonly narrativeText: string;
    readonly structuredSections: StructuredExplanationSections;
  } {
    const fact = StatisticalExplanationAdapter.buildNumberFactSheet(snapshot, numberToExplain);
    const categoryLabel = StatisticalExplanationAdapter.formatCategoryLabelPt(fact.category);
    const bandLabel = StatisticalExplanationAdapter.resolveNumericBand(fact.number);
    const parityWord = fact.number % 2 === 0 ? 'par' : 'ímpar';
    const diffSignAll = fact.diffAll >= 0 ? `+${fact.diffAll.toFixed(1)}` : fact.diffAll.toFixed(1);

    const officialFacts: string[] = [
      `Base Histórica Oficial (CAIXA): ${snapshot.totalContestsAnalyzed} concursos validados (#${snapshot.firstContestNumber ?? 1} a #${snapshot.lastContestNumber ?? 3080}), hash SHA-256 ${snapshot.inputHistoryHash.slice(0, 16)}...`,
      `Dezena ${fact.formattedNumber} (${parityWord}, faixa ${bandLabel}): sorteada ${fact.frequencyAll} vezes no histórico completo (${fact.percentageFrequencyAll.toFixed(2)}% dos concursos).`,
      `Última aparição oficial registrada: concurso #${fact.lastOccurrenceContestNumber ?? 'N/A'} (${fact.lastOccurrenceDrawDate ?? 'N/A'}), acumulando atraso atual de ${fact.currentDelayContests} concurso(s).`,
      `Recortes temporais recentes: ${fact.frequencyLast50} aparições nos últimos 50 concursos (esperado: ${fact.expectedLast50.toFixed(1)}), ${fact.frequencyLast100} nos últimos 100 (esperado: ${fact.expectedLast100.toFixed(1)}) e ${fact.frequencyLast200} nos últimos 200 (esperado: ${fact.expectedLast200.toFixed(1)}).`,
    ];

    const calculatedStatistics: string[] = [
      `Classificação Estatística Homologada (Fase 4 v${snapshot.parameters.classifierVersion}): ${categoryLabel}, posição #${fact.rankPosition} de 60.`,
      `Score Composto Multijanela (S_i): ${fact.compositeScore >= 0 ? '+' : ''}${fact.compositeScore.toFixed(6)} (calculado com pesos 0,40 histórico total + 0,25 janela 200 + 0,20 janela 100 + 0,15 janela 50).`,
      `Comparação com a média esperada teórica: E_all = ${fact.expectedAll.toFixed(1)} ocorrências; desvio observado D_i = ${diffSignAll} ocorrências (Z_all = ${fact.zScoreAll >= 0 ? '+' : ''}${fact.zScoreAll.toFixed(4)}).`,
      `Indicadores de intervalo entre sorteios: atraso médio histórico de ${fact.meanGapContests?.toFixed(2) ?? 'N/A'} concursos, mediana de ${fact.medianGapContests?.toFixed(1) ?? 'N/A'} e hiato máximo histórico de ${fact.maxHistoricalGapContests} concursos sem sair.`,
    ];

    const aiInterpretation: string[] = [
      fact.category === NumberCategory.QUENTE
        ? `A dezena ${fact.formattedNumber} encontra-se no tercil superior (QUENTE) porque seu escore ponderado multijanela (${fact.compositeScore.toFixed(4)}) combina desempenho histórico (${fact.frequencyAll} vs ${fact.expectedAll.toFixed(1)}) e janelas recentes acima do limiar do 20º posto.`
        : fact.category === NumberCategory.INTERMEDIARIA
        ? `A dezena ${fact.formattedNumber} ocupa o tercil central (INTERMEDIÁRIA, rank #${fact.rankPosition}), refletindo equilíbrio entre sua frequência acumulada (${fact.frequencyAll}) e o comportamento nas janelas móveis de 50, 100 e 200 concursos.`
        : `A dezena ${fact.formattedNumber} situa-se no tercil inferior (FRIA, rank #${fact.rankPosition}), indicando menor frequência ponderada relativa (${fact.frequencyAll} ocorrências totais; score ${fact.compositeScore.toFixed(4)}) em comparação às demais dezenas do globo.`,
      fact.currentDelayContests > (fact.meanGapContests ?? 10)
        ? `O atraso atual de ${fact.currentDelayContests} concursos está acima do intervalo médio histórico da dezena (${fact.meanGapContests?.toFixed(1) ?? '10,0'} concursos), mas permanece dentro do teto histórico observado (${fact.maxHistoricalGapContests} concursos).`
        : `O atraso atual de ${fact.currentDelayContests} concurso(s) está abaixo ou próximo do intervalo médio histórico de ${fact.meanGapContests?.toFixed(1) ?? '10,0'} concursos entre aparições.`,
      `No motor combinatório da Fase 5, a dezena ${fact.formattedNumber} é utilizada no grupo ${fact.category} para compor carteiras segundo a proporção da estratégia escolhida (Equilibrada, Mista ou Diversificada).`,
    ];

    const limitationsAndUncertainties: string[] = [
      `Limitação Probabilística Fundamental: sob sorteio uniforme e sem memória, a probabilidade marginal da dezena ${fact.formattedNumber} ser sorteada no próximo concurso (#${(snapshot.lastContestNumber ?? 3080) + 1}) é exatamente 6 / 60 = 10,00%, idêntica à de qualquer outra dezena.`,
      `Ausência de Compensação ("Falácia do Apostador"): o atraso atual de ${fact.currentDelayContests} concurso(s) e a frequência histórica de ${fact.frequencyAll} ocorrências são fatos passados e não criam "dívida" nem vantagem para sorteios futuros.`,
      `Qualquer jogo simples de 6 dezenas contendo a dezena ${fact.formattedNumber} possui probabilidade invariante de acerto da Sena igual a P(Sena) = 1 / 50.063.860.`,
    ];

    const summaryTitle = `Análise Explicativa da Dezena ${fact.formattedNumber} — ${fact.category} (Rank #${fact.rankPosition}/60)`;

    const narrativeText = [
      `### ${summaryTitle}`,
      ``,
      `**1. Dados Oficiais Observados (Fase 3):**`,
      ...officialFacts.map((line) => `- ${line}`),
      ``,
      `**2. Estatísticas Calculadas (Fase 4):**`,
      ...calculatedStatistics.map((line) => `- ${line}`),
      ``,
      `**3. Interpretação Descritiva da IA (Fase 6):**`,
      ...aiInterpretation.map((line) => `- ${line}`),
      ``,
      `**4. Limitações Probabilísticas e Rigor Científico:**`,
      ...limitationsAndUncertainties.map((line) => `- ${line}`),
    ].join('\n');

    return {
      factSheet: fact,
      summaryTitle,
      narrativeText,
      structuredSections: {
        officialFacts,
        calculatedStatistics,
        aiInterpretation,
        limitationsAndUncertainties,
        scientificDisclaimer: PHASE6_SCIENTIFIC_DISCLAIMER,
      },
    };
  }
}
