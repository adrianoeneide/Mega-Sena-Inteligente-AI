/**
 * MÓDULO 3: DOMAIN / AI — Serviço de Comparação Explicativa entre Estratégias (Seção 6.3 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Comparar de forma determinística e auditável as três estratégias homologadas da Fase 5:
 *   1. EQUILIBRADA (2Q + 2I + 2F)
 *   2. MISTA (3Q + 2I + 1F)
 *   3. DIVERSIFICADA (rotação multi-tercil com penalização de repetição)
 * - Explicar distribuição por categorias, nível de diversidade, cobertura separada de dezenas/pares/trincas,
 *   interseção entre jogos, custo e vantagens/limitações organizacionais.
 */

import { StrategyType } from '../../core/AppConfig';
import { CombinatorialGameEngine } from '../combinatorial/CombinatorialGameEngine';
import {
  DEFAULT_CONTEST_BUDGET_CENTS,
  DEFAULT_UNIT_BET_PRICE_CENTS,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
} from '../combinatorial/CombinatorialModels';
import { GameBudgetValidator } from '../combinatorial/GameBudgetValidator';
import { StatisticalAnalysisSnapshot } from '../statistics/StatisticalModels';
import {
  PHASE6_SCIENTIFIC_DISCLAIMER,
  StrategyProfileComparisonItem,
  StructuredExplanationSections,
} from './ExplainableAiModels';

export class GameComparisonExplanationService {
  /**
   * Simula de maneira determinística as estratégias solicitadas sobre o mesmo snapshot oficial
   * e mesmo número de jogos, produzindo a comparação estruturada da Seção 6.3.
   */
  public static compareStrategies(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly contestNumber?: number;
    readonly gamesCountPerStrategy?: number;
    readonly unitBetPriceCents?: number;
    readonly strategies?: readonly StrategyType[];
  }): {
    readonly contestNumber: number;
    readonly gamesCountPerStrategy: number;
    readonly unitBetPriceCents: number;
    readonly strategiesCompared: readonly StrategyProfileComparisonItem[];
    readonly summaryTitle: string;
    readonly narrativeText: string;
    readonly structuredSections: StructuredExplanationSections;
  } {
    const { snapshot } = params;
    const contestNumber = params.contestNumber ?? (snapshot.lastContestNumber ?? 3080) + 1;
    const gamesCountPerStrategy = Math.max(1, Math.min(20, params.gamesCountPerStrategy ?? 5));
    const unitBetPriceCents = params.unitBetPriceCents ?? DEFAULT_UNIT_BET_PRICE_CENTS;
    const budgetCents = Math.max(
      DEFAULT_CONTEST_BUDGET_CENTS,
      gamesCountPerStrategy * unitBetPriceCents
    );

    const budgetConfig = GameBudgetValidator.createContestBudgetConfig({
      budgetCents,
      unitBetPriceCents,
      contestNumber,
    });

    const targetStrategies: readonly StrategyType[] =
      params.strategies && params.strategies.length > 0
        ? params.strategies
        : [
            StrategyType.EQUILIBRADA,
            StrategyType.MISTA,
            StrategyType.DIVERSIFICADA,
          ];

    const strategiesCompared: StrategyProfileComparisonItem[] = targetStrategies.map(
      (strategy) => {
        const simResult = CombinatorialGameEngine.generateGames({
          snapshot,
          budgetConfig,
          request: {
            contestNumber,
            strategy,
            requestedGamesCount: gamesCountPerStrategy,
            generationSeed: `phase6-strategy-comparison-${contestNumber}`,
          },
        });

        const title =
          strategy === StrategyType.EQUILIBRADA
            ? 'Equilibrada (2 Quentes + 2 Intermediárias + 2 Frias)'
            : strategy === StrategyType.MISTA
            ? 'Mista Configurável (Padrão 3 Quentes + 2 Intermediárias + 1 Fria)'
            : 'Diversificada (Máxima Cobertura e Mínima Interseção)';

        const organizationalAdvantages =
          strategy === StrategyType.EQUILIBRADA
            ? [
                'Simetria estrita entre os três tercis estatísticos da Fase 4 (2Q + 2I + 2F em cada jogo).',
                'Evita viés de concentração em dezenas apenas quentes ou apenas frias.',
              ]
            : strategy === StrategyType.MISTA
            ? [
                'Prioriza maior presença relativa do 1º tercil (3Q + 2I + 1F) sem excluir dezenas frias do universo.',
                'Permite ajuste configurável das proporções mantendo soma igual a 6.',
              ]
            : [
                'Maximiza a quantidade de dezenas distintas na carteira ao penalizar fortemente dezenas já utilizadas.',
                'Minimiza a interseção I(A,B) entre pares de jogos, reduzindo redundância estrutural.',
              ];

        const structuralLimitations = [
          'A probabilidade de cada jogo simples permanece invariante em 1 / 50.063.860.',
          strategy === StrategyType.DIVERSIFICADA
            ? 'Ao forçar espalhamento máximo de dezenas, reduz o número de jogos que compartilham um mesmo núcleo de dezenas.'
            : 'Pode apresentar interseção de até 2 dezenas entre jogos distintos da mesma carteira quando o lote é maior.',
        ];

        return {
          strategy,
          title,
          categoryComposition: simResult.categoryCompositionTarget,
          gamesCountSimulated: simResult.generatedGamesCount,
          totalCostCents: simResult.totalCostCents,
          distinctNumbersCount: simResult.coverageMetrics.distinctNumbersCount,
          numberCoveragePercent: simResult.coverageMetrics.numberCoveragePercent,
          distinctPairsCount: simResult.coverageMetrics.distinctPairsCount,
          pairCoveragePercent: simResult.coverageMetrics.pairCoveragePercent,
          distinctTripletsCount: simResult.coverageMetrics.distinctTripletsCount,
          tripletCoveragePercent: simResult.coverageMetrics.tripletCoveragePercent,
          maxSharedBetweenGames: simResult.diversitySummary.maxSharedObserved,
          meanSharedBetweenGames: simResult.diversitySummary.meanSharedObserved,
          organizationalAdvantages,
          structuralLimitations,
          singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
        };
      }
    );

    const formatBrl = (cents: number) =>
      `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;

    const officialFacts: string[] = [
      `Comparação determinística executada sobre o snapshot homologado ${snapshot.snapshotId} (${snapshot.totalContestsAnalyzed} concursos oficiais da CAIXA, hash ${snapshot.inputHistoryHash.slice(0, 16)}...).`,
      `Parâmetros padronizados de comparação: ${gamesCountPerStrategy} jogo(s) por estratégia no concurso alvo #${contestNumber}, custo de ${formatBrl(gamesCountPerStrategy * unitBetPriceCents)} por lote (${formatBrl(unitBetPriceCents)} por jogo simples).`,
    ];

    const calculatedStatistics: string[] = strategiesCompared.map(
      (s) =>
        `${s.strategy} (${s.categoryComposition.hotCount}Q/${s.categoryComposition.intermediateCount}I/${s.categoryComposition.coldCount}F): ${s.distinctNumbersCount}/60 dezenas distintas (${s.numberCoveragePercent.toFixed(2)}%), ${s.distinctPairsCount}/1.770 pares (${s.pairCoveragePercent.toFixed(2)}%), ${s.distinctTripletsCount}/34.220 trincas (${s.tripletCoveragePercent.toFixed(4)}%), interseção máx I(A,B)=${s.maxSharedBetweenGames} (média ${s.meanSharedBetweenGames.toFixed(2)}).`
    );

    const bestCoverageStrategy = [...strategiesCompared].sort(
      (a, b) =>
        b.distinctNumbersCount - a.distinctNumbersCount ||
        a.meanSharedBetweenGames - b.meanSharedBetweenGames
    )[0];

    const aiInterpretation: string[] = [
      `Entre os perfis analisados para ${gamesCountPerStrategy} jogos, a estratégia ${bestCoverageStrategy.strategy} apresentou o maior espalhamento de dezenas distintas (${bestCoverageStrategy.distinctNumbersCount}/60 dezenas, ${bestCoverageStrategy.numberCoveragePercent.toFixed(2)}%) e interseção média de ${bestCoverageStrategy.meanSharedBetweenGames.toFixed(2)}.`,
      `A estratégia EQUILIBRADA mantém simetria fixa (2Q+2I+2F), a MISTA concentra 50% de cada jogo no 1º tercil (3Q+2I+1F) preservando representação das frias, e a DIVERSIFICADA rotaciona composições para evitar sobreposição entre jogos.`,
    ];

    const limitationsAndUncertainties: string[] = [
      `Equivalência Probabilística Estrita: para uma mesma quantidade de ${gamesCountPerStrategy} jogos simples distintos, todas as três estratégias cobrem exatamente ${gamesCountPerStrategy} combinações de 6 dezenas dentre as 50.063.860 possíveis.`,
      `A escolha entre EQUILIBRADA, MISTA e DIVERSIFICADA é uma decisão de organização da carteira (simetria de tercis vs. concentração em frequentes vs. espalhamento máximo de dezenas), e nenhuma delas altera a probabilidade matemática do sorteio.`,
    ];

    const summaryTitle = `Comparação Explicativa entre Estratégias (${targetStrategies.join(' vs ')}) — ${gamesCountPerStrategy} Jogos`;
    const narrativeText = [
      `### ${summaryTitle}`,
      ``,
      `**1. Base Oficial e Parâmetros de Simulação:**`,
      ...officialFacts.map((l) => `- ${l}`),
      ``,
      `**2. Indicadores Comparativos Calculados (Fase 5):**`,
      ...calculatedStatistics.map((l) => `- ${l}`),
      ``,
      `**3. Interpretação Organizacional da IA (Fase 6):**`,
      ...aiInterpretation.map((l) => `- ${l}`),
      ``,
      `**4. Limitações Científicas e Probabilísticas:**`,
      ...limitationsAndUncertainties.map((l) => `- ${l}`),
    ].join('\n');

    return {
      contestNumber,
      gamesCountPerStrategy,
      unitBetPriceCents,
      strategiesCompared,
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
