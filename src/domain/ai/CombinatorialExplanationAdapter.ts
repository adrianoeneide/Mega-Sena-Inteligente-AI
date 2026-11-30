/**
 * MÓDULO 3: DOMAIN / AI — Adaptador de Explicação Combinatória e de Carteira (Seções 6.2 e 6.4 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Explicar jogos individuais (gerados ou informados pelo usuário): composição por categoria (Q/I/F),
 *   paridade, distribuição por faixas, soma das dezenas, sequências consecutivas, score descritivo,
 *   critérios atendidos/não atendidos e relação com a estratégia selecionada, sem sugerir vantagem probabilística (Seção 6.2).
 * - Explicar a carteira do usuário ("Meus Jogos"): quantidade de jogos, dezenas distintas, dezenas repetidas,
 *   cobertura separada de dezenas (60), pares (1.770) e trincas (34.220), interseções I(A,B), distribuição
 *   por categorias, custo total e saldo disponível (Seção 6.4).
 */

import { NumberCategory, StrategyType } from '../../core/AppConfig';
import { GameCandidateGenerator } from '../combinatorial/GameCandidateGenerator';
import { GameDiversityEvaluator } from '../combinatorial/GameDiversityEvaluator';
import {
  CategoryCompositionRule,
  CombinatorialFilterCriteria,
  ContestBudgetConfig,
  DEFAULT_COMBINATORIAL_FILTERS,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
  SavedUserGameRecord,
} from '../combinatorial/CombinatorialModels';
import { GameCompositionValidator } from '../combinatorial/GameCompositionValidator';
import { StatisticalAnalysisSnapshot } from '../statistics/StatisticalModels';
import {
  GameCriterionEvaluationItem,
  GameExplanationFactSheet,
  PortfolioExplanationFactSheet,
  PHASE6_SCIENTIFIC_DISCLAIMER,
  StructuredExplanationSections,
} from './ExplainableAiModels';
import { StatisticalExplanationAdapter } from './StatisticalExplanationAdapter';

export class CombinatorialExplanationAdapter {
  /**
   * Seção 6.2: Analisa e explica um jogo de 6 dezenas frente ao snapshot da Fase 4 e aos critérios da Fase 5.
   */
  public static buildGameStructuredExplanation(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly numbers: readonly number[];
    readonly strategy?: StrategyType;
    readonly customTargetComposition?: CategoryCompositionRule;
    readonly filters?: Partial<CombinatorialFilterCriteria>;
  }): {
    readonly factSheet: GameExplanationFactSheet;
    readonly summaryTitle: string;
    readonly narrativeText: string;
    readonly structuredSections: StructuredExplanationSections;
  } {
    const { snapshot, numbers } = params;
    const strategy = params.strategy ?? StrategyType.EQUILIBRADA;
    const appliedFilters: CombinatorialFilterCriteria =
      GameCompositionValidator.normalizeAndValidateFilterCriteria(
        params.filters ?? DEFAULT_COMBINATORIAL_FILTERS
      );

    const structure = GameCompositionValidator.analyzeGameStructure(numbers);
    if (!structure.isValidStructure) {
      throw new Error(
        `INVALID_GAME_NUMBERS: Jogo inválido para explicação: ${structure.structuralErrors.join(' | ')}`
      );
    }

    const targetCategoryComposition: CategoryCompositionRule =
      GameCandidateGenerator.resolveTargetCategoryComposition(
        strategy,
        params.customTargetComposition
      );

    const classByNumber = new Map(
      snapshot.classification.items.map((item) => [item.number, item])
    );
    const delayByNumber = new Map(snapshot.delays.items.map((item) => [item.number, item]));

    let hotCount = 0;
    let intermediateCount = 0;
    let coldCount = 0;
    let scoreSum = 0;
    let rankSum = 0;

    const numberDetails = structure.sortedNumbers.map((num) => {
      const cls = classByNumber.get(num);
      const dly = delayByNumber.get(num);
      const category = cls?.category ?? NumberCategory.INTERMEDIARIA;
      if (category === NumberCategory.QUENTE) hotCount++;
      else if (category === NumberCategory.INTERMEDIARIA) intermediateCount++;
      else coldCount++;

      const compositeScore = cls?.compositeScore ?? 0;
      const rankPosition = cls?.rankPosition ?? 30;
      scoreSum += compositeScore;
      rankSum += rankPosition;

      return {
        number: num,
        formattedNumber: String(num).padStart(2, '0'),
        category,
        rankPosition,
        compositeScore,
        frequencyAll: cls?.justification.frequencyAll ?? 0,
        currentDelayContests: dly?.currentDelayContests ?? 0,
        bandLabel: StatisticalExplanationAdapter.resolveNumericBand(num),
        isEven: num % 2 === 0,
      };
    });

    const categoryComposition: CategoryCompositionRule = {
      hotCount,
      intermediateCount,
      coldCount,
    };

    const matchesStrategyTargetComposition =
      strategy === StrategyType.DIVERSIFICADA
        ? hotCount >= 1 && intermediateCount >= 1 && coldCount >= 1
        : hotCount === targetCategoryComposition.hotCount &&
          intermediateCount === targetCategoryComposition.intermediateCount &&
          coldCount === targetCategoryComposition.coldCount;

    const historicalMeanSum = Number(snapshot.sums.descriptiveStats.mean.toFixed(2));
    const sumDifferenceFromMean = Number((structure.sumOfNumbers - historicalMeanSum).toFixed(2));
    const p25 = snapshot.sums.descriptiveStats.percentile25;
    const p75 = snapshot.sums.descriptiveStats.percentile75;
    const sumHistoricalPositionLabel =
      structure.sumOfNumbers >= p25 && structure.sumOfNumbers <= p75
        ? `Dentro do intervalo interquartil histórico (${p25}–${p75})`
        : structure.sumOfNumbers >= appliedFilters.minSum &&
          structure.sumOfNumbers <= appliedFilters.maxSum
        ? `Dentro da faixa configurada (${appliedFilters.minSum}–${appliedFilters.maxSum})`
        : `Fora da faixa habitual (${appliedFilters.minSum}–${appliedFilters.maxSum})`;

    const parityMet = appliedFilters.allowedEvenCounts.includes(structure.evenCount);
    const occupiedBandsMet = structure.occupiedBandsCount >= appliedFilters.minOccupiedBands;
    const maxPerBandMet = structure.maxInSingleBand <= appliedFilters.maxNumbersPerBand;
    const sumMet =
      structure.sumOfNumbers >= appliedFilters.minSum &&
      structure.sumOfNumbers <= appliedFilters.maxSum;
    const consecutiveRunMet = structure.maxConsecutiveRun <= appliedFilters.maxConsecutiveRun;
    const consecutivePairsMet =
      structure.consecutivePairsCount <= appliedFilters.maxConsecutivePairs;

    const criteriaEvaluations: GameCriterionEvaluationItem[] = [
      {
        criterionKey: 'CATEGORY_COMPOSITION',
        criterionLabel: `Composição por Categoria (${strategy})`,
        observedValue: `${hotCount}Q / ${intermediateCount}I / ${coldCount}F`,
        targetRangeOrRule:
          strategy === StrategyType.DIVERSIFICADA
            ? 'Rotação multi-tercil (presença em Q, I e F)'
            : `${targetCategoryComposition.hotCount}Q / ${targetCategoryComposition.intermediateCount}I / ${targetCategoryComposition.coldCount}F`,
        met: matchesStrategyTargetComposition,
        explanation: matchesStrategyTargetComposition
          ? `A distribuição ${hotCount}Q/${intermediateCount}I/${coldCount}F atende exatamente à regra organizacional da estratégia ${strategy}.`
          : `A distribuição observada (${hotCount}Q/${intermediateCount}I/${coldCount}F) diverge do alvo padrão (${targetCategoryComposition.hotCount}Q/${targetCategoryComposition.intermediateCount}I/${targetCategoryComposition.coldCount}F) da estratégia ${strategy}.`,
      },
      {
        criterionKey: 'PARITY_BALANCE',
        criterionLabel: 'Equilíbrio de Paridade (Pares / Ímpares)',
        observedValue: structure.parityLabel,
        targetRangeOrRule: `Pares permitidos: [${appliedFilters.allowedEvenCounts.join(', ')}]`,
        met: parityMet,
        explanation: parityMet
          ? `Configuração ${structure.parityLabel} está dentro do filtro configurado.`
          : `Configuração ${structure.parityLabel} está fora da lista de quantidades de pares permitidas.`,
      },
      {
        criterionKey: 'BAND_OCCUPANCY',
        criterionLabel: 'Cobertura de Faixas Numéricas (01–10 a 51–60)',
        observedValue: `${structure.occupiedBandsCount} faixas ocupadas (assinatura ${structure.bandSignature})`,
        targetRangeOrRule: `Mínimo ${appliedFilters.minOccupiedBands} faixas ocupadas`,
        met: occupiedBandsMet,
        explanation: occupiedBandsMet
          ? `O jogo espalha suas dezenas por ${structure.occupiedBandsCount} das 6 faixas decenais.`
          : `O jogo ocupa apenas ${structure.occupiedBandsCount} faixas (abaixo do mínimo configurado de ${appliedFilters.minOccupiedBands}).`,
      },
      {
        criterionKey: 'BAND_CONCENTRATION',
        criterionLabel: 'Concentração Máxima por Faixa',
        observedValue: `Máximo de ${structure.maxInSingleBand} dezena(s) na mesma faixa`,
        targetRangeOrRule: `Máximo permitido: ${appliedFilters.maxNumbersPerBand} por faixa`,
        met: maxPerBandMet,
        explanation: maxPerBandMet
          ? `Nenhuma faixa decenal possui concentração excessiva.`
          : `Há pelo menos uma faixa com ${structure.maxInSingleBand} dezenas, acima do limite de ${appliedFilters.maxNumbersPerBand}.`,
      },
      {
        criterionKey: 'SUM_OF_NUMBERS',
        criterionLabel: 'Soma das 6 Dezenas',
        observedValue: `Soma = ${structure.sumOfNumbers}`,
        targetRangeOrRule: `Intervalo configurado: ${appliedFilters.minSum} a ${appliedFilters.maxSum} (média histórica: ${historicalMeanSum})`,
        met: sumMet,
        explanation: `${sumHistoricalPositionLabel}. Diferença em relação à média histórica: ${sumDifferenceFromMean >= 0 ? '+' : ''}${sumDifferenceFromMean}.`,
      },
      {
        criterionKey: 'CONSECUTIVE_SEQUENCES',
        criterionLabel: 'Sequências Consecutivas',
        observedValue: `Maior sequência = ${structure.maxConsecutiveRun} (${structure.consecutivePairsCount} par(es) adjacente(s))`,
        targetRangeOrRule: `Máximo consecutivo: ${appliedFilters.maxConsecutiveRun} (máx. ${appliedFilters.maxConsecutivePairs} adjacências)`,
        met: consecutiveRunMet && consecutivePairsMet,
        explanation:
          consecutiveRunMet && consecutivePairsMet
            ? `Controle de adjacências atendido (sem sequências longas atípicas).`
            : `O jogo contém sequência consecutiva maior que o limite configurado.`,
      },
    ];

    const criteriaMetCount = criteriaEvaluations.filter((c) => c.met).length;
    const criteriaUnmetCount = criteriaEvaluations.length - criteriaMetCount;
    const descriptiveCompositeScoreAverage = Number((scoreSum / 6).toFixed(6));
    const descriptiveRankAverage = Number((rankSum / 6).toFixed(2));

    const factSheet: GameExplanationFactSheet = {
      numbers: structure.sortedNumbers,
      formattedNumbers: structure.formattedNumbers,
      canonicalKey: structure.canonicalKey,
      strategy,
      categoryComposition,
      targetCategoryComposition,
      matchesStrategyTargetComposition,
      numberDetails,
      evenCount: structure.evenCount,
      oddCount: structure.oddCount,
      parityLabel: structure.parityLabel,
      bandCounts: structure.bandCounts,
      bandSignature: structure.bandSignature,
      occupiedBandsCount: structure.occupiedBandsCount,
      maxInSingleBand: structure.maxInSingleBand,
      sumOfNumbers: structure.sumOfNumbers,
      historicalMeanSum,
      sumDifferenceFromMean,
      sumHistoricalPositionLabel,
      maxConsecutiveRun: structure.maxConsecutiveRun,
      consecutivePairsCount: structure.consecutivePairsCount,
      descriptiveCompositeScoreAverage,
      descriptiveRankAverage,
      criteriaEvaluations,
      criteriaMetCount,
      criteriaUnmetCount,
      singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
    };

    const officialFacts: string[] = [
      `Jogo analisado: [${structure.canonicalKey}] avaliado sobre o snapshot oficial ${snapshot.snapshotId} (${snapshot.totalContestsAnalyzed} concursos validados, até #${snapshot.lastContestNumber ?? 3080}).`,
      `Detalhamento individual das 6 dezenas: ${numberDetails
        .map(
          (d) =>
            `${d.formattedNumber} (${d.category}, rank #${d.rankPosition}, freq=${d.frequencyAll}, atraso=${d.currentDelayContests})`
        )
        .join('; ')}.`,
    ];

    const calculatedStatistics: string[] = [
      `Composição por Categoria: ${hotCount} Quente(s), ${intermediateCount} Intermediária(s) e ${coldCount} Fria(s).`,
      `Paridade e Faixas: ${structure.parityLabel} | ${structure.occupiedBandsCount}/6 faixas ocupadas (assinatura ${structure.bandSignature}).`,
      `Soma e Adjacências: soma = ${structure.sumOfNumbers} (${sumHistoricalPositionLabel}) | maior sequência consecutiva = ${structure.maxConsecutiveRun}.`,
      `Indicadores médios descritivos do jogo: score composto médio = ${descriptiveCompositeScoreAverage >= 0 ? '+' : ''}${descriptiveCompositeScoreAverage.toFixed(4)} | ranking médio = ${descriptiveRankAverage.toFixed(1)}/60.`,
      `Critérios combinatórios atendidos: ${criteriaMetCount} de ${criteriaEvaluations.length} (${criteriaUnmetCount} não atendido(s)).`,
    ];

    const aiInterpretation: string[] = [
      matchesStrategyTargetComposition
        ? `O jogo [${structure.canonicalKey}] está estruturalmente alinhado à estratégia ${strategy}, equilibrando dezenas dos tercis estatísticos conforme o perfil selecionado.`
        : `O jogo [${structure.canonicalKey}] apresenta composição ${hotCount}Q/${intermediateCount}I/${coldCount}F diferente do alvo padrão da estratégia ${strategy}, o que ocorre quando o usuário personaliza dezenas ou prioriza filtros específicos.`,
      criteriaUnmetCount === 0
        ? `Todos os 6 critérios organizacionais (categorias, paridade, cobertura de faixas, concentração por faixa, soma e sequências) foram integralmente cumpridos.`
        : `Critérios que divergem da configuração padrão: ${criteriaEvaluations
            .filter((c) => !c.met)
            .map((c) => `${c.criterionLabel} (${c.observedValue})`)
            .join('; ')}.`,
    ];

    const limitationsAndUncertainties: string[] = [
      `Invariância Probabilística: o jogo [${structure.canonicalKey}] possui probabilidade exata de acerto da Sena igual a P(Sena) = 1 / 50.063.860, exatamente igual a qualquer outra combinação simples de 6 dezenas.`,
      `O cumprimento de ${criteriaMetCount}/${criteriaEvaluations.length} critérios combinatórios evita concentrações extremas na carteira do usuário, mas não altera a equiprobabilidade física das 60 bolas no globo da CAIXA.`,
    ];

    const summaryTitle = `Explicação Estrutural do Jogo [${structure.canonicalKey}] — Estratégia ${strategy}`;
    const narrativeText = [
      `### ${summaryTitle}`,
      ``,
      `**1. Dados Oficiais das Dezenas (Fase 3 / Fase 4):**`,
      ...officialFacts.map((l) => `- ${l}`),
      ``,
      `**2. Estatísticas e Critérios Combinatórios Calculados (Fase 5):**`,
      ...calculatedStatistics.map((l) => `- ${l}`),
      ``,
      `**3. Interpretação Descritiva da IA (Fase 6):**`,
      ...aiInterpretation.map((l) => `- ${l}`),
      ``,
      `**4. Limitações Probabilísticas:**`,
      ...limitationsAndUncertainties.map((l) => `- ${l}`),
    ].join('\n');

    return {
      factSheet,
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

  /**
   * Seção 6.4: Constrói a ficha técnica e a explicação completa da carteira de jogos salvos do usuário.
   */
  public static buildPortfolioStructuredExplanation(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly userId: string;
    readonly contestNumber: number;
    readonly budgetConfig: ContestBudgetConfig;
    readonly savedGames: readonly SavedUserGameRecord[];
  }): {
    readonly factSheet: PortfolioExplanationFactSheet;
    readonly summaryTitle: string;
    readonly narrativeText: string;
    readonly structuredSections: StructuredExplanationSections;
  } {
    const { snapshot, userId, contestNumber, budgetConfig, savedGames } = params;
    const allGameNumberArrays = savedGames.map((s) => s.game.numbers);
    const totalSavedGames = savedGames.length;
    const totalCommittedCents = savedGames.reduce((acc, g) => acc + g.unitCostCents, 0);
    const remainingBalanceCents = Math.max(0, budgetConfig.budgetCents - totalCommittedCents);

    const coverage = GameDiversityEvaluator.computePortfolioCoverageMetrics(allGameNumberArrays);
    const diversity = GameDiversityEvaluator.summarizeBatchDiversity(
      allGameNumberArrays,
      DEFAULT_COMBINATORIAL_FILTERS.maxSharedNumbersBetweenGames,
      null
    );

    const numberOccurrences = new Map<number, number>();
    let hotSlotsCount = 0;
    let intermediateSlotsCount = 0;
    let coldSlotsCount = 0;
    const strategiesSet = new Set<StrategyType>();

    const classByNumber = new Map(
      snapshot.classification.items.map((item) => [item.number, item.category])
    );

    for (const saved of savedGames) {
      strategiesSet.add(saved.game.strategy);
      for (const n of saved.game.numbers) {
        numberOccurrences.set(n, (numberOccurrences.get(n) ?? 0) + 1);
        const cat = classByNumber.get(n) ?? NumberCategory.INTERMEDIARIA;
        if (cat === NumberCategory.QUENTE) hotSlotsCount++;
        else if (cat === NumberCategory.INTERMEDIARIA) intermediateSlotsCount++;
        else coldSlotsCount++;
      }
    }

    const distinctNumbers = [...numberOccurrences.keys()].sort((a, b) => a - b);
    const repeatedNumbersAcrossGames = [...numberOccurrences.entries()]
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([num, count]) => ({
        number: num,
        formattedNumber: String(num).padStart(2, '0'),
        category: classByNumber.get(num) ?? NumberCategory.INTERMEDIARIA,
        occurrencesInPortfolio: count,
      }));

    const totalNumbersSelectedSlots = totalSavedGames * 6;
    const hotSharePercent =
      totalNumbersSelectedSlots > 0
        ? Number(((hotSlotsCount / totalNumbersSelectedSlots) * 100).toFixed(2))
        : 0;
    const intermediateSharePercent =
      totalNumbersSelectedSlots > 0
        ? Number(((intermediateSlotsCount / totalNumbersSelectedSlots) * 100).toFixed(2))
        : 0;
    const coldSharePercent =
      totalNumbersSelectedSlots > 0
        ? Number(((coldSlotsCount / totalNumbersSelectedSlots) * 100).toFixed(2))
        : 0;

    const factSheet: PortfolioExplanationFactSheet = {
      userId,
      contestNumber,
      totalSavedGames,
      budgetCents: budgetConfig.budgetCents,
      unitBetPriceCents: budgetConfig.unitBetPriceCents,
      totalCommittedCents,
      remainingBalanceCents,
      distinctNumbers,
      distinctNumbersCount: coverage.distinctNumbersCount,
      numberCoveragePercent: coverage.numberCoveragePercent,
      repeatedNumbersAcrossGames,
      distinctPairsCount: coverage.distinctPairsCount,
      totalPossiblePairsC60_2: 1770,
      pairCoveragePercent: coverage.pairCoveragePercent,
      distinctTripletsCount: coverage.distinctTripletsCount,
      totalPossibleTripletsC60_3: 34220,
      tripletCoveragePercent: coverage.tripletCoveragePercent,
      maxSharedBetweenGames: diversity.maxSharedObserved,
      meanSharedBetweenGames: diversity.meanSharedObserved,
      totalNumbersSelectedSlots,
      categoryDistributionInPortfolio: {
        hotSlotsCount,
        intermediateSlotsCount,
        coldSlotsCount,
        hotSharePercent,
        intermediateSharePercent,
        coldSharePercent,
      },
      strategiesUsed: [...strategiesSet],
      canonicalKeys: savedGames.map((s) => s.game.canonicalKey),
      singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
      totalCombinationsC60_6: MEGA_SENA_TOTAL_COMBINATIONS,
    };

    const formatBrl = (cents: number) =>
      `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;

    const officialFacts: string[] = [
      `Carteira autenticada do usuário (${userId}) para o concurso alvo #${contestNumber}, vinculada ao snapshot oficial ${snapshot.snapshotId}.`,
      `Quantidade de jogos salvos: ${totalSavedGames} jogo(s) | Orçamento configurado: ${formatBrl(budgetConfig.budgetCents)} | Custo unitário: ${formatBrl(budgetConfig.unitBetPriceCents)} | Custo total comprometido: ${formatBrl(totalCommittedCents)} | Saldo remanescente: ${formatBrl(remainingBalanceCents)}.`,
      totalSavedGames > 0
        ? `Combinações salvas na carteira: ${factSheet.canonicalKeys.map((k) => `[${k}]`).join(', ')}.`
        : `Nenhum jogo salvo até o momento para o concurso #${contestNumber}.`,
    ];

    const calculatedStatistics: string[] = [
      `Cobertura de Dezenas Individuais: ${coverage.distinctNumbersCount} de 60 dezenas do universo (${coverage.numberCoveragePercent.toFixed(2)}%).`,
      `Cobertura de Pares (C(60,2) = 1.770): ${coverage.distinctPairsCount} pares distintos cobertos (${coverage.pairCoveragePercent.toFixed(2)}%).`,
      `Cobertura de Trincas (C(60,3) = 34.220): ${coverage.distinctTripletsCount} trincas distintas cobertas (${coverage.tripletCoveragePercent.toFixed(4)}%).`,
      `Interseção entre jogos I(A,B): sobreposição máxima observada = ${diversity.maxSharedObserved} dezena(s) em comum | média entre pares de jogos = ${diversity.meanSharedObserved.toFixed(2)}.`,
      `Distribuição por categorias nas ${totalNumbersSelectedSlots} posições preenchidas: ${hotSlotsCount} Quentes (${hotSharePercent}%), ${intermediateSlotsCount} Intermediárias (${intermediateSharePercent}%) e ${coldSlotsCount} Frias (${coldSharePercent}%).`,
    ];

    const aiInterpretation: string[] =
      totalSavedGames === 0
        ? [
            `A carteira do concurso #${contestNumber} está vazia. Com o orçamento configurado de ${formatBrl(budgetConfig.budgetCents)} e custo unitário de ${formatBrl(budgetConfig.unitBetPriceCents)}, você pode organizar até ${budgetConfig.maxGames} jogos simples sem exceder seu limite financeiro.`,
          ]
        : [
            repeatedNumbersAcrossGames.length === 0
              ? `Sua carteira apresenta dispersão máxima: todas as ${coverage.distinctNumbersCount} dezenas escolhidas são distintas, sem nenhuma repetição entre os ${totalSavedGames} jogo(s) (interseção máxima I(A,B) = 0).`
              : `Sua carteira utiliza ${coverage.distinctNumbersCount} dezenas distintas e apresenta ${repeatedNumbersAcrossGames.length} dezena(s) repetida(s) entre jogos (${repeatedNumbersAcrossGames
                  .slice(0, 6)
                  .map((r) => `${r.formattedNumber}: ${r.occurrencesInPortfolio}x`)
                  .join(', ')}), mantendo interseção máxima de ${diversity.maxSharedObserved} dezena(s).`,
            `O controle financeiro está íntegro: foram utilizados ${formatBrl(totalCommittedCents)} de ${formatBrl(budgetConfig.budgetCents)}, restando ${formatBrl(remainingBalanceCents)} disponíveis.`,
          ];

    const limitationsAndUncertainties: string[] = [
      `Probabilidade Matemática Real: cada um dos ${totalSavedGames} jogo(s) simples possui probabilidade individual exata de 1 / 50.063.860. Como os jogos da carteira são distintos, a cobertura no espaço amostral total de 6 dezenas é de ${totalSavedGames} / 50.063.860.`,
      `Distinção Obrigatória de Cobertura: cobrir ${coverage.numberCoveragePercent.toFixed(2)}% das 60 dezenas individuais NÃO significa cobrir ${coverage.numberCoveragePercent.toFixed(2)}% das combinações vencedoras da Sena.`,
    ];

    const summaryTitle = `Diagnóstico Explicativo da Carteira — Concurso #${contestNumber} (${totalSavedGames} jogo(s))`;
    const narrativeText = [
      `### ${summaryTitle}`,
      ``,
      `**1. Dados Oficiais e Orçamentários da Carteira:**`,
      ...officialFacts.map((l) => `- ${l}`),
      ``,
      `**2. Métricas Combinatórias e de Cobertura Calculadas:**`,
      ...calculatedStatistics.map((l) => `- ${l}`),
      ``,
      `**3. Interpretação Descritiva da IA:**`,
      ...aiInterpretation.map((l) => `- ${l}`),
      ``,
      `**4. Limitações Matemáticas e Probabilísticas:**`,
      ...limitationsAndUncertainties.map((l) => `- ${l}`),
    ].join('\n');

    return {
      factSheet,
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
