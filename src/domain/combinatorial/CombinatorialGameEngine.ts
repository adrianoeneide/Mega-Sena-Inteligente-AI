/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Motor Combinatório Determinístico e Auditável (Fases 5 e 5.1)
 * Identificador: MEGASENA_FASE_5_1_SECURITY_PERSISTENCE_AND_ANDROID_VERIFICATION
 *
 * Responsabilidades:
 * 1. Validar rigorosamente o Snapshot Estatístico da Fase 4 antes de qualquer geração (Seção 6).
 * 2. Validar o orçamento e o saldo remanescente em centavos inteiros (Seção 4).
 * 3. Orquestrar a geração determinística de candidatos para as estratégias EQUILIBRADA, MISTA e DIVERSIFICADA (Seção 5).
 * 4. Aplicar filtros de composição (paridade, faixas, soma, sequências), detector de duplicidades e avaliador de diversidade I(A, B) = |A ∩ B| (Seções 7, 8 e 9).
 * 5. Garantir NÃO RELAXAMENTO SILENCIOSO de filtros ou limites de interseção: abortar com erro explícito se restrições forem impossíveis (Fase 5.1 Seção 6).
 * 6. Emitir e verificar pacote assinado por hash criptográfico SHA-256 (`resultIntegrityHash`) (Fase 5.1 Seção 4).
 */

import { NumberCategory } from '../../core/AppConfig';
import { computeSha256Hex } from '../../data/importers/OfficialCaixaSyncEngine';
import { StatisticalAnalysisSnapshot } from '../statistics/StatisticalModels';
import {
  ContestBudgetConfig,
  GameGenerationRequest,
  GameGenerationResult,
  GeneratedGameRecord,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
  PHASE5_ENGINE_VERSION,
  PHASE5_SCIENTIFIC_DISCLAIMER,
  Phase4SnapshotValidationReport,
  ResultIntegrityVerificationReport,
} from './CombinatorialModels';
import { GameBudgetValidator } from './GameBudgetValidator';
import {
  CandidateGameProposal,
  GameCandidateGenerator,
  SeededDeterministicPrng,
} from './GameCandidateGenerator';
import { GameCompositionValidator } from './GameCompositionValidator';
import { GameDiversityEvaluator } from './GameDiversityEvaluator';
import { GameDuplicateDetector } from './GameDuplicateDetector';

export class CombinatorialGameEngine {
  /**
   * Seção 6: Validação obrigatória dos 8 invariantes do Snapshot Estatístico da Fase 4 antes de gerar jogos.
   * Se qualquer verificação falhar, a geração é abortada com erro explícito.
   */
  public static validatePhase4Snapshot(
    snapshot: StatisticalAnalysisSnapshot | null | undefined,
    expectedInputHistoryHash?: string
  ): Phase4SnapshotValidationReport {
    const errors: string[] = [];

    // 1. Snapshot existe
    if (!snapshot || typeof snapshot !== 'object') {
      return {
        isValid: false,
        snapshotId: null,
        inputHistoryHash: null,
        classifierVersion: null,
        algorithmId: null,
        parameterHash: null,
        totalClassificationItems: 0,
        hotCount: 0,
        intermediateCount: 0,
        coldCount: 0,
        errors: ['SNAPSHOT_MISSING: O snapshot estatístico da Fase 4 não existe ou é nulo.'],
      };
    }

    if (!snapshot.snapshotId || typeof snapshot.snapshotId !== 'string') {
      errors.push('SNAPSHOT_ID_MISSING: O identificador snapshotId está ausente.');
    }

    // 2. inputHistoryHash é válido e corresponde ao esperado
    if (
      typeof snapshot.inputHistoryHash !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(snapshot.inputHistoryHash)
    ) {
      errors.push(
        `SNAPSHOT_HASH_INVALID: inputHistoryHash ausente ou malformado (${String(snapshot.inputHistoryHash)}).`
      );
    } else if (
      expectedInputHistoryHash &&
      snapshot.inputHistoryHash.toLowerCase() !== expectedInputHistoryHash.toLowerCase()
    ) {
      errors.push(
        `SNAPSHOT_HASH_MISMATCH: inputHistoryHash do snapshot (${snapshot.inputHistoryHash}) diverge do hash esperado (${expectedInputHistoryHash}).`
      );
    }

    // 3, 4, 5, 6. Classificação possui exatamente 60 dezenas, sem duplicidade, em 1..60, com categorias válidas (20/20/20)
    const items = snapshot.classification?.items ?? [];
    if (!Array.isArray(items) || items.length !== 60) {
      errors.push(
        `CLASSIFICATION_COUNT_INVALID: A classificação deve conter exatamente 60 dezenas (encontrado: ${Array.isArray(items) ? items.length : 0}).`
      );
    }

    const seenNumbers = new Set<number>();
    let hotCount = 0;
    let intermediateCount = 0;
    let coldCount = 0;

    if (Array.isArray(items)) {
      for (const item of items) {
        if (
          typeof item.number !== 'number' ||
          !Number.isInteger(item.number) ||
          item.number < 1 ||
          item.number > 60
        ) {
          errors.push(
            `CLASSIFICATION_NUMBER_OUT_OF_RANGE: Dezena inválida na classificação (${String(item?.number)}).`
          );
        } else if (seenNumbers.has(item.number)) {
          errors.push(
            `CLASSIFICATION_DUPLICATE_NUMBER: Dezena duplicada na classificação (${item.number}).`
          );
        } else {
          seenNumbers.add(item.number);
        }

        if (item.category === NumberCategory.QUENTE) {
          hotCount++;
        } else if (item.category === NumberCategory.INTERMEDIARIA) {
          intermediateCount++;
        } else if (item.category === NumberCategory.FRIA) {
          coldCount++;
        } else {
          errors.push(
            `CLASSIFICATION_CATEGORY_INVALID: Categoria desconhecida (${String(item.category)}) na dezena ${item.number}.`
          );
        }
      }
    }

    const hotNumbersArr = snapshot.classification?.hotNumbers ?? [];
    const intermediateNumbersArr = snapshot.classification?.intermediateNumbers ?? [];
    const coldNumbersArr = snapshot.classification?.coldNumbers ?? [];

    if (
      hotCount !== 20 ||
      intermediateCount !== 20 ||
      coldCount !== 20 ||
      hotNumbersArr.length !== 20 ||
      intermediateNumbersArr.length !== 20 ||
      coldNumbersArr.length !== 20
    ) {
      errors.push(
        `CLASSIFICATION_TERTILE_DISTRIBUTION_INVALID: As categorias devem conter exatamente 20 QUENTES, 20 INTERMEDIÁRIAS e 20 FRIAS (encontrado: ${hotCount}/${intermediateCount}/${coldCount}).`
      );
    }

    // Verify disjointness across hotNumbers, intermediateNumbers, coldNumbers arrays
    const unionCategories = new Set<number>([
      ...hotNumbersArr,
      ...intermediateNumbersArr,
      ...coldNumbersArr,
    ]);
    if (unionCategories.size !== 60) {
      errors.push(
        `CLASSIFICATION_POOLS_OVERLAP: Os vetores hotNumbers, intermediateNumbers e coldNumbers devem formar uma partição disjunta de 60 dezenas (união atual: ${unionCategories.size}).`
      );
    }

    // 7. classifierVersion está identificado
    const classifierVersion =
      snapshot.parameters?.classifierVersion ??
      snapshot.classification?.methodology?.classifierVersion ??
      null;
    if (!classifierVersion || typeof classifierVersion !== 'string' || classifierVersion.trim().length === 0) {
      errors.push('CLASSIFIER_VERSION_MISSING: classifierVersion não está identificado no snapshot.');
    }

    // 8. Parâmetros estatísticos são rastreáveis (parameterHash e algorithmId)
    const parameterHash =
      snapshot.parameters?.parameterHash ??
      snapshot.classification?.methodology?.parameterHash ??
      null;
    const algorithmId =
      snapshot.parameters?.algorithmId ??
      snapshot.classification?.methodology?.algorithmId ??
      null;

    if (!parameterHash || typeof parameterHash !== 'string' || !/^[a-f0-9]{64}$/i.test(parameterHash)) {
      errors.push(
        `PARAMETER_HASH_INVALID: parameterHash ausente ou inválido (${String(parameterHash)}).`
      );
    }
    if (!algorithmId || typeof algorithmId !== 'string' || algorithmId.trim().length === 0) {
      errors.push('ALGORITHM_ID_MISSING: algorithmId não está identificado no snapshot.');
    }

    return {
      isValid: errors.length === 0,
      snapshotId: snapshot.snapshotId ?? null,
      inputHistoryHash: snapshot.inputHistoryHash ?? null,
      classifierVersion,
      algorithmId,
      parameterHash,
      totalClassificationItems: Array.isArray(items) ? items.length : 0,
      hotCount,
      intermediateCount,
      coldCount,
      errors,
    };
  }

  /**
   * Fase 5.1 (Seção 4): Calcula o hash criptográfico SHA-256 canônico sobre os campos protegidos do resultado.
   *
   * Especificação Canônica:
   * - Algoritmo: SHA-256 hexadecimal minúsculo (64 caracteres).
   * - Serialização: JSON determinístico sem espaços (`JSON.stringify`) com chaves em ordem fixa:
   *   `engineVersion`, `contestNumber`, `strategy`, `snapshotId`, `inputHistoryHash`,
   *   `classifierVersion`, `parameterHash`, `generationSeed`, `unitBetPriceCents`, `totalCostCents`,
   *   e array `games` ordenado por `gameIndex` crescente contendo:
   *   `gameIndex`, `canonicalKey`, `categoryComposition` (`hotCount`, `intermediateCount`, `coldCount`),
   *   `sumOfNumbers`, `parityLabel`, `bandSignature`.
   */
  public static computeCanonicalResultIntegrityHash(params: {
    readonly engineVersion: string;
    readonly contestNumber: number;
    readonly strategy: string;
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly classifierVersion: string;
    readonly parameterHash: string;
    readonly generationSeed: string;
    readonly unitBetPriceCents: number;
    readonly totalCostCents: number;
    readonly games: ReadonlyArray<{
      readonly gameIndex: number;
      readonly canonicalKey: string;
      readonly categoryComposition: {
        readonly hotCount: number;
        readonly intermediateCount: number;
        readonly coldCount: number;
      };
      readonly sumOfNumbers: number;
      readonly parityLabel: string;
      readonly bandSignature: string;
    }>;
  }): string {
    const sortedGames = [...params.games].sort((a, b) => a.gameIndex - b.gameIndex);
    const deterministicPayload = JSON.stringify({
      engineVersion: String(params.engineVersion),
      contestNumber: Math.trunc(params.contestNumber),
      strategy: String(params.strategy),
      snapshotId: String(params.snapshotId),
      inputHistoryHash: String(params.inputHistoryHash),
      classifierVersion: String(params.classifierVersion),
      parameterHash: String(params.parameterHash),
      generationSeed: String(params.generationSeed),
      unitBetPriceCents: Math.trunc(params.unitBetPriceCents),
      totalCostCents: Math.trunc(params.totalCostCents),
      games: sortedGames.map((g) => ({
        gameIndex: Math.trunc(g.gameIndex),
        canonicalKey: String(g.canonicalKey),
        categoryComposition: {
          hotCount: Math.trunc(g.categoryComposition.hotCount),
          intermediateCount: Math.trunc(g.categoryComposition.intermediateCount),
          coldCount: Math.trunc(g.categoryComposition.coldCount),
        },
        sumOfNumbers: Math.trunc(g.sumOfNumbers),
        parityLabel: String(g.parityLabel),
        bandSignature: String(g.bandSignature),
      })),
    });

    return computeSha256Hex(deterministicPayload);
  }

  /**
   * Fase 5.1 (Seção 4): Verifica a integridade completa de um `GameGenerationResult`,
   * recalculando o `resultIntegrityHash` canônico e validando a coerência estrutural
   * entre `numbers`, `canonicalKey`, métricas de cada jogo e campos financeiros protegidos.
   */
  public static verifyResultIntegrity(
    result: GameGenerationResult
  ): ResultIntegrityVerificationReport {
    const tamperedFields: string[] = [];

    // 1. Verificar consistência estrutural interna de cada jogo (ex.: se `numbers` foi alterado sem atualizar `canonicalKey` ou vice-versa)
    for (let i = 0; i < result.games.length; i++) {
      const g = result.games[i];
      const recomputedMetrics = GameCompositionValidator.analyzeGameStructure(g.numbers);
      if (!recomputedMetrics.isValidStructure) {
        tamperedFields.push(`games[${i}].numbers`);
      }
      if (recomputedMetrics.canonicalKey !== g.canonicalKey) {
        tamperedFields.push(`games[${i}].canonicalKey`);
      }
      if (recomputedMetrics.sumOfNumbers !== g.sumOfNumbers) {
        tamperedFields.push(`games[${i}].sumOfNumbers`);
      }
      if (recomputedMetrics.parityLabel !== g.parityLabel) {
        tamperedFields.push(`games[${i}].parityLabel`);
      }
      if (recomputedMetrics.bandSignature !== g.bandSignature) {
        tamperedFields.push(`games[${i}].bandSignature`);
      }
      if (g.gameIndex !== i + 1) {
        tamperedFields.push(`games[${i}].gameIndex`);
      }
    }

    // 2. Verificar invariantes financeiros do lote
    const expectedTotalCost = result.games.length * result.unitBetPriceCents;
    if (result.totalCostCents !== expectedTotalCost) {
      tamperedFields.push('totalCostCents');
    }
    const expectedRemaining =
      result.budgetCents - result.alreadyCommittedCents - result.totalCostCents;
    if (result.remainingBalanceCents !== expectedRemaining) {
      tamperedFields.push('remainingBalanceCents');
    }

    // 3. Recalcular o hash criptográfico canônico SHA-256
    const gamesForHash = result.games.map((g) => {
      const m = GameCompositionValidator.analyzeGameStructure(g.numbers);
      return {
        gameIndex: g.gameIndex,
        canonicalKey:
          m.isValidStructure && m.canonicalKey !== g.canonicalKey
            ? m.canonicalKey
            : g.canonicalKey,
        categoryComposition: g.categoryComposition,
        sumOfNumbers:
          m.isValidStructure && m.sumOfNumbers !== g.sumOfNumbers
            ? m.sumOfNumbers
            : g.sumOfNumbers,
        parityLabel:
          m.isValidStructure && m.parityLabel !== g.parityLabel ? m.parityLabel : g.parityLabel,
        bandSignature:
          m.isValidStructure && m.bandSignature !== g.bandSignature
            ? m.bandSignature
            : g.bandSignature,
      };
    });

    const expectedHash = CombinatorialGameEngine.computeCanonicalResultIntegrityHash({
      engineVersion: result.engineVersion,
      contestNumber: result.contestNumber,
      strategy: result.strategy,
      snapshotId: result.snapshotId,
      inputHistoryHash: result.inputHistoryHash,
      classifierVersion: result.classifierVersion,
      parameterHash: result.parameterHash,
      generationSeed: result.generationSeed,
      unitBetPriceCents: result.unitBetPriceCents,
      totalCostCents: result.totalCostCents,
      games: gamesForHash,
    });

    if (expectedHash !== result.resultIntegrityHash) {
      tamperedFields.push('resultIntegrityHash');
    }

    const expectedGenId = `gen-v5-c${result.contestNumber}-${expectedHash.slice(0, 12)}`;
    if (result.generationId !== expectedGenId) {
      tamperedFields.push('generationId');
    }

    return {
      isValid: tamperedFields.length === 0 && expectedHash === result.resultIntegrityHash,
      expectedHash,
      computedHash: expectedHash,
      actualHash: result.resultIntegrityHash,
      claimedHash: result.resultIntegrityHash,
      tamperedFields,
    };
  }

  /**
   * Executa a geração determinística e auditável de jogos da Mega-Sena (Fase 5 / 5.1).
   * Não relaxa silenciosamente nenhum filtro combinatório nem o limite de interseção.
   */
  public static generateGames(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly budgetConfig: ContestBudgetConfig;
    readonly request: GameGenerationRequest;
    readonly fixedTimestampUtc?: string;
  }): GameGenerationResult {
    const { snapshot, budgetConfig, request } = params;

    // 1. Validar Snapshot Estatístico da Fase 4 (Seção 6)
    const snapshotValidation = CombinatorialGameEngine.validatePhase4Snapshot(
      snapshot,
      request.expectedInputHistoryHash
    );
    if (!snapshotValidation.isValid) {
      throw new Error(
        `PHASE4_SNAPSHOT_VALIDATION_FAILED: ${snapshotValidation.errors.join(' | ')}`
      );
    }

    // 2. Validar Orçamento e Saldo do Concurso em Centavos Inteiros (Seção 4)
    const budgetValidation = GameBudgetValidator.validateGenerationBudget({
      config: budgetConfig,
      requestedGamesCount: request.requestedGamesCount,
      alreadyCommittedCents: request.alreadyCommittedCentsForContest ?? 0,
    });
    if (!budgetValidation.isValid) {
      throw new Error(`BUDGET_VALIDATION_FAILED: ${budgetValidation.errors.join(' | ')}`);
    }

    // 3. Validar Estratégia e Distribuição de Categorias (Seção 5)
    const targetCategoryComposition = GameCandidateGenerator.resolveTargetCategoryComposition(
      request.strategy,
      request.customCategoryComposition
    );

    // 4. Normalizar e Validar Filtros Combinatórios (Seção 7 e Seção 8)
    const filtersApplied = GameCompositionValidator.normalizeAndValidateFilterCriteria(
      request.filters
    );

    // 5. Preparar semente determinística reproduzível (Seção 12)
    const generationSeed =
      request.generationSeed && request.generationSeed.trim().length > 0
        ? request.generationSeed.trim()
        : `seed-v5-c${budgetConfig.contestNumber}-${request.strategy}-n${budgetValidation.requestedGamesCount}`;

    const compositeSeedMaterial = [
      PHASE5_ENGINE_VERSION,
      snapshot.inputHistoryHash,
      snapshot.parameters.parameterHash,
      String(budgetConfig.contestNumber),
      request.strategy,
      `${targetCategoryComposition.hotCount}-${targetCategoryComposition.intermediateCount}-${targetCategoryComposition.coldCount}`,
      JSON.stringify(filtersApplied),
      generationSeed,
    ].join('|');

    const prng = new SeededDeterministicPrng(compositeSeedMaterial);

    // 6. Detector de Duplicidade (no lote atual + jogos já salvos no concurso) (Seção 9)
    const duplicateDetector = new GameDuplicateDetector(
      request.existingCanonicalKeysForContest ?? []
    );

    const usageCountByNumber = new Map<number, number>();
    for (let n = 1; n <= 60; n++) {
      usageCountByNumber.set(n, 0);
    }

    const selectedProposals: CandidateGameProposal[] = [];
    const warnings: string[] = [];

    const requestedCount = budgetValidation.requestedGamesCount;
    const hasCustomCompositionOverride = Boolean(request.customCategoryComposition);

    for (let slotIdx = 0; slotIdx < requestedCount; slotIdx++) {
      const slotComposition = GameCandidateGenerator.resolveCompositionForGameSlot(
        request.strategy,
        slotIdx,
        targetCategoryComposition,
        hasCustomCompositionOverride
      );

      const candidates = GameCandidateGenerator.generateFilteredCandidatesForSlot({
        snapshot,
        strategy: request.strategy,
        categoryComposition: slotComposition,
        filters: filtersApplied,
        prng,
        usageCountByNumber,
        maxAttempts: 2000,
        desiredCandidatePoolSize: 60,
      });

      // Fase 5.1 (Seção 6): Proibido relaxamento silencioso de filtros!
      if (candidates.length === 0) {
        throw new Error(
          `COMBINATORIAL_IMPOSSIBLE_FILTERS: Nenhum candidato atendeu simultaneamente aos filtros configurados (paridade=${JSON.stringify(
            filtersApplied.allowedEvenCounts
          )}, faixasMin=${filtersApplied.minOccupiedBands}, maxPorFaixa=${
            filtersApplied.maxNumbersPerBand
          }, soma=[${filtersApplied.minSum},${filtersApplied.maxSum}], seqMax=${
            filtersApplied.maxConsecutiveRun
          }) para o jogo #${slotIdx + 1}. Nenhum filtro foi relaxado silenciosamente.`
        );
      }

      const nonDuplicateCandidates = candidates.filter(
        (c) => !duplicateDetector.checkCandidate(c.canonicalKey).isDuplicate
      );

      if (nonDuplicateCandidates.length === 0) {
        throw new Error(
          `CANDIDATE_SPACE_EXHAUSTED: Não foi possível encontrar candidato inédito válido para o jogo #${slotIdx + 1} com as restrições fornecidas.`
        );
      }

      const existingSelectedNumbers = selectedProposals.map((p) => p.numbers);

      // Procura candidato que respeite estritamente maxSharedNumbersBetweenGames (sem relaxamento silencioso!)
      let chosenCandidate: CandidateGameProposal | null = null;

      for (const cand of nonDuplicateCandidates) {
        const evalDiv = GameDiversityEvaluator.evaluateCandidateAgainstBatch(
          cand.numbers,
          existingSelectedNumbers,
          filtersApplied.maxSharedNumbersBetweenGames
        );

        if (evalDiv.passesLimit) {
          chosenCandidate = cand;
          break;
        }
      }

      if (!chosenCandidate) {
        throw new Error(
          `COMBINATORIAL_INTERSECTION_LIMIT_IMPOSSIBLE: Não foi possível selecionar o jogo #${
            slotIdx + 1
          } respeitando o limite estrito de interseção máxima I(A, B) <= ${
            filtersApplied.maxSharedNumbersBetweenGames
          } dezena(s) em comum. Nenhum limite de interseção foi relaxado silenciosamente.`
        );
      }

      duplicateDetector.registerInBatch(chosenCandidate.canonicalKey);
      selectedProposals.push(chosenCandidate);

      for (const n of chosenCandidate.numbers) {
        usageCountByNumber.set(n, (usageCountByNumber.get(n) ?? 0) + 1);
      }
    }

    const allSelectedNumbers = selectedProposals.map((p) => p.numbers);

    const diversitySummary = GameDiversityEvaluator.summarizeBatchDiversity(
      allSelectedNumbers,
      filtersApplied.maxSharedNumbersBetweenGames,
      null
    );

    const coverageMetrics =
      GameDiversityEvaluator.computePortfolioCoverageMetrics(allSelectedNumbers);

    // Construir registros finais dos jogos com todas as métricas descritivas e de interseção (Seção 11.1)
    const generatedGames: GeneratedGameRecord[] = selectedProposals.map((proposal, idx) => {
      let maxSharedWithPeers = 0;
      for (let otherIdx = 0; otherIdx < selectedProposals.length; otherIdx++) {
        if (otherIdx === idx) continue;
        const shared = GameDiversityEvaluator.computeIntersectionSize(
          proposal.numbers,
          selectedProposals[otherIdx].numbers
        );
        if (shared > maxSharedWithPeers) {
          maxSharedWithPeers = shared;
        }
      }

      const filterEval = GameCompositionValidator.evaluateGameAgainstFilters(
        proposal.metrics,
        filtersApplied
      );

      const sumPositionLabel = GameCompositionValidator.describeSumHistoricalPosition(
        proposal.metrics.sumOfNumbers,
        snapshot.sums.descriptiveStats
      );

      const criteriaMetSummary: string[] = [
        `Estratégia ${request.strategy}: ${proposal.categoryComposition.hotCount}Q / ${proposal.categoryComposition.intermediateCount}I / ${proposal.categoryComposition.coldCount}F`,
        ...filterEval.metCriteriaSummaries,
        `Interseção máxima na carteira: ${maxSharedWithPeers} dezena(s) em comum`,
      ];

      return {
        gameIndex: idx + 1,
        numbers: proposal.metrics.sortedNumbers,
        formattedNumbers: proposal.metrics.formattedNumbers,
        canonicalKey: proposal.canonicalKey,
        strategy: request.strategy,
        categoryComposition: proposal.categoryComposition,
        numberDetails: proposal.numberDetails,
        evenCount: proposal.metrics.evenCount,
        oddCount: proposal.metrics.oddCount,
        parityLabel: proposal.metrics.parityLabel,
        bandCounts: proposal.metrics.bandCounts,
        bandSignature: proposal.metrics.bandSignature,
        occupiedBandsCount: proposal.metrics.occupiedBandsCount,
        maxInSingleBand: proposal.metrics.maxInSingleBand,
        sumOfNumbers: proposal.metrics.sumOfNumbers,
        sumHistoricalPositionLabel: sumPositionLabel,
        maxConsecutiveRun: proposal.metrics.maxConsecutiveRun,
        consecutivePairsCount: proposal.metrics.consecutivePairsCount,
        hasRunOfThreeOrMore: proposal.metrics.hasRunOfThreeOrMore,
        descriptiveCompositeScoreAverage: proposal.descriptiveCompositeScoreAverage,
        descriptiveRankAverage: proposal.descriptiveRankAverage,
        maxSharedWithBatchPeers: maxSharedWithPeers,
        criteriaMetSummary,
        scientificNote:
          'Probabilidade exata desta combinação: 1 / 50.063.860. A composição organiza as dezenas segundo o histórico oficial sem alterar a equiprobabilidade do sorteio.',
      };
    });

    const resultIntegrityHash = CombinatorialGameEngine.computeCanonicalResultIntegrityHash({
      engineVersion: PHASE5_ENGINE_VERSION,
      contestNumber: budgetConfig.contestNumber,
      strategy: request.strategy,
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      classifierVersion: snapshot.parameters.classifierVersion,
      parameterHash: snapshot.parameters.parameterHash,
      generationSeed,
      unitBetPriceCents: budgetValidation.unitBetPriceCents,
      totalCostCents: budgetValidation.totalGenerationCostCents,
      games: generatedGames,
    });

    const generationId = `gen-v5-c${budgetConfig.contestNumber}-${resultIntegrityHash.slice(0, 12)}`;
    const generatedAtUtc = params.fixedTimestampUtc ?? new Date().toISOString();

    return {
      generationId,
      generatedAtUtc,
      engineVersion: PHASE5_ENGINE_VERSION,
      contestNumber: budgetConfig.contestNumber,
      strategy: request.strategy,
      requestedGamesCount: requestedCount,
      generatedGamesCount: generatedGames.length,
      unitBetPriceCents: budgetValidation.unitBetPriceCents,
      totalCostCents: budgetValidation.totalGenerationCostCents,
      budgetCents: budgetValidation.budgetCents,
      alreadyCommittedCents: budgetValidation.alreadyCommittedCents,
      remainingBalanceCents: budgetValidation.remainingBalanceAfterGenerationCents,
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      classifierVersion: snapshot.parameters.classifierVersion,
      algorithmId: snapshot.parameters.algorithmId,
      parameterHash: snapshot.parameters.parameterHash,
      generationSeed,
      filtersApplied,
      categoryCompositionTarget: targetCategoryComposition,
      games: generatedGames,
      diversitySummary,
      coverageMetrics,
      warnings,
      scientificDisclaimer: PHASE5_SCIENTIFIC_DISCLAIMER,
      mathematicalInvariants: {
        totalCombinationsC60_6: MEGA_SENA_TOTAL_COMBINATIONS,
        singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
      },
      resultIntegrityHash,
    };
  }
}
