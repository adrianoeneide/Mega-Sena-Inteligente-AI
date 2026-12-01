/**
 * MÓDULO 4: APPLICATION / COMBINATORIAL — Serviço de Geração Inteligente e Gestão de Jogos (Seções 10, 11 e 13 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Responsabilidades:
 * - Validar com Zod todos os parâmetros recebidos nas rotas `/api/combinatorial/*`.
 * - Integrar com o Motor Estatístico da Fase 4 (`GetStatisticalAnalysis`) garantindo que toda geração
 *   consuma o snapshot oficial validado e registre `snapshotId`, `inputHistoryHash`, `classifierVersion` e `parameterHash`.
 * - Orquestrar geração, consulta, seleção manual, salvamento em "Meus Jogos", atualização de orçamento e remoção.
 * - Garantir isolamento de usuário (`userId`) e proibição de campos de apostas/pagamentos automáticos.
 */

import { z } from 'zod';
import { StrategyType } from '../../core/AppConfig';
import { CombinatorialPersistenceRepository } from '../../data/combinatorial/CombinatorialPersistenceRepository';
import {
  ManualDrawPersistenceRepository,
  SavedManualDrawRecord,
} from '../../data/combinatorial/ManualDrawPersistenceRepository';
import { CombinatorialGameEngine } from '../../domain/combinatorial/CombinatorialGameEngine';
import {
  CategoryCompositionRule,
  CombinatorialFilterCriteria,
  ContestBudgetConfig,
  GameGenerationResult,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
  PHASE5_ENGINE_VERSION,
  PHASE5_SCIENTIFIC_DISCLAIMER,
  SavedUserGameRecord,
} from '../../domain/combinatorial/CombinatorialModels';
import { GameBudgetValidator } from '../../domain/combinatorial/GameBudgetValidator';
import { GameCompositionValidator } from '../../domain/combinatorial/GameCompositionValidator';
import {
  evaluateSavedTicket,
  OfficialContestRecord,
  TicketCheckEvaluation,
} from '../../domain/combinatorial/TicketResultChecker';
import { GetStatisticalAnalysis } from '../statistics/GetStatisticalAnalysis';

const ForbiddenCombinatorialFields = [
  'contests',
  'rawHistory',
  'overrideHistory',
  'paymentCard',
  'creditCard',
  'pixKey',
  'autoBet',
  'placeRealBet',
  'targetUserId',
] as const;

export const CategoryCompositionSchema = z
  .object({
    hotCount: z.number().int().min(0).max(6),
    intermediateCount: z.number().int().min(0).max(6),
    coldCount: z.number().int().min(0).max(6),
  })
  .strict()
  .refine((val) => val.hotCount + val.intermediateCount + val.coldCount === 6, {
    message: 'A soma de hotCount + intermediateCount + coldCount deve ser exatamente 6.',
  });

export const CombinatorialFiltersSchema = z
  .object({
    allowedEvenCounts: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    minOccupiedBands: z.number().int().min(1).max(6).optional(),
    maxNumbersPerBand: z.number().int().min(1).max(6).optional(),
    minSum: z.number().int().min(21).max(345).optional(),
    maxSum: z.number().int().min(21).max(345).optional(),
    maxConsecutiveRun: z.number().int().min(1).max(6).optional(),
    maxConsecutivePairs: z.number().int().min(0).max(5).optional(),
    maxSharedNumbersBetweenGames: z.number().int().min(0).max(5).optional(),
  })
  .strict();

export const GenerateGamesBodySchema = z
  .object({
    contestNumber: z.number().int().min(1).max(999999).optional(),
    strategy: z
      .enum([
        StrategyType.EQUILIBRADA,
        StrategyType.MISTA,
        StrategyType.DIVERSIFICADA,
      ])
      .default(StrategyType.EQUILIBRADA),
    requestedGamesCount: z.number().int().min(1).max(50).optional(),
    budgetCents: z.number().int().min(600).max(10_000_000).optional(),
    unitBetPriceCents: z.number().int().min(100).max(1_000_000).optional(),
    customCategoryComposition: CategoryCompositionSchema.optional(),
    filters: CombinatorialFiltersSchema.optional(),
    generationSeed: z.string().trim().min(1).max(128).optional(),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
    ignoreSavedGamesBalance: z.boolean().optional().default(false),
  })
  .strict();

export const UpdateBudgetConfigBodySchema = z
  .object({
    contestNumber: z.number().int().min(1).max(999999).optional(),
    budgetCents: z.number().int().min(600).max(10_000_000),
    unitBetPriceCents: z.number().int().min(100).max(1_000_000).optional(),
  })
  .strict();

export const SaveGamesBodySchema = z
  .object({
    generationId: z.string().trim().min(3).max(128),
    selectedGameIndices: z.array(z.number().int().min(1).max(50)).min(1).max(50).optional(),
    selectedCanonicalKeys: z.array(z.string().trim().min(17).max(20)).min(1).max(50).optional(),
    status: z.enum(['SELECTED_DRAFT', 'CONFIRMED_SAVED']).optional().default('CONFIRMED_SAVED'),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const UpdateSavedGameBodySchema = z
  .object({
    isManuallySelected: z.boolean().optional(),
    status: z.enum(['SELECTED_DRAFT', 'CONFIRMED_SAVED']).optional(),
  })
  .strict();

export const ManualDrawInputBodySchema = z
  .object({
    contestNumber: z.number().int().min(1).max(999999),
    drawnNumbers: z
      .array(z.number().int().min(1).max(60))
      .length(6, 'Informe exatamente 6 dezenas entre 01 e 60.')
      .refine((arr) => new Set(arr).size === 6, {
        message: 'Não são permitidas dezenas duplicadas no resultado informado.',
      }),
    drawDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data do sorteio deve estar no formato YYYY-MM-DD.')
      .optional(),
  })
  .strict();

export interface CheckedSavedUserGameRecord extends SavedUserGameRecord {
  readonly checkResult: TicketCheckEvaluation;
}

export interface PortfolioCheckSummary {
  readonly evaluatedContestNumber: number;
  readonly isHistoricalSimulation: boolean;
  readonly evaluatedCount: number;
  readonly pendingCount: number;
  readonly senaCount: number;
  readonly quinaCount: number;
  readonly quadraCount: number;
  readonly noPrizeCount: number;
  readonly totalHits: number;
  readonly activeDrawSource: 'OFFICIAL_CAIXA_VERIFIED' | 'UNOFFICIAL_MANUAL_USER_INPUT' | null;
  readonly activeDrawSourceLabel: string;
  readonly activeDrawnNumbers: readonly [number, number, number, number, number, number] | null;
  readonly activeDrawDate: string | null;
}

export interface OfficialContestsRangeInfo {
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly totalOfficialContests: number;
}

export interface CombinatorialConfigSummaryResponse {
  readonly engineVersion: typeof PHASE5_ENGINE_VERSION;
  readonly userId: string;
  readonly budgetConfig: ContestBudgetConfig;
  readonly contestCommitment: {
    readonly savedGamesCount: number;
    readonly committedCents: number;
    readonly remainingBalanceCents: number;
    readonly maxAdditionalGamesAllowed: number;
    readonly savedCanonicalKeys: readonly string[];
  };
  readonly availableStrategies: ReadonlyArray<{
    readonly strategy: StrategyType;
    readonly title: string;
    readonly defaultComposition: CategoryCompositionRule;
    readonly description: string;
  }>;
  readonly phase4SnapshotMetadata: {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly classifierVersion: string;
    readonly algorithmId: string;
    readonly parameterHash: string;
    readonly totalContestsAnalyzed: number;
    readonly lastContestNumber: number | null;
    readonly hotNumbers: readonly number[];
    readonly intermediateNumbers: readonly number[];
    readonly coldNumbers: readonly number[];
  };
  readonly mathematicalInvariants: {
    readonly totalCombinationsC60_6: typeof MEGA_SENA_TOTAL_COMBINATIONS;
    readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
  };
  readonly scientificDisclaimer: string;
}

export class GameGenerationService {
  private readonly statisticalService: GetStatisticalAnalysis;
  private readonly repository: CombinatorialPersistenceRepository;
  private readonly officialContestsProvider?: () => readonly OfficialContestRecord[];
  private manualDrawRepository: ManualDrawPersistenceRepository | null;

  public constructor(
    statisticalService: GetStatisticalAnalysis,
    repository?: CombinatorialPersistenceRepository,
    officialContestsProvider?: () => readonly OfficialContestRecord[],
    manualDrawRepository?: ManualDrawPersistenceRepository
  ) {
    this.statisticalService = statisticalService;
    this.repository = repository ?? new CombinatorialPersistenceRepository(3081);
    this.officialContestsProvider = officialContestsProvider;
    this.manualDrawRepository = manualDrawRepository ?? null;
  }

  public getRepository(): CombinatorialPersistenceRepository {
    return this.repository;
  }

  private getOrCreateManualDrawRepository(): ManualDrawPersistenceRepository {
    if (!this.manualDrawRepository) {
      this.manualDrawRepository = new ManualDrawPersistenceRepository();
    }
    return this.manualDrawRepository;
  }

  private getOfficialContestsSnapshot(): readonly OfficialContestRecord[] {
    if (!this.officialContestsProvider) {
      return [];
    }
    return this.officialContestsProvider();
  }

  public getOfficialContestsRange(): OfficialContestsRangeInfo {
    const contests = this.getOfficialContestsSnapshot();
    if (contests.length === 0) {
      return {
        firstContestNumber: null,
        lastContestNumber: null,
        totalOfficialContests: 0,
      };
    }
    let minNum = contests[0].contestNumber;
    let maxNum = contests[0].contestNumber;
    for (const c of contests) {
      if (c.contestNumber < minNum) minNum = c.contestNumber;
      if (c.contestNumber > maxNum) maxNum = c.contestNumber;
    }
    return {
      firstContestNumber: minNum,
      lastContestNumber: maxNum,
      totalOfficialContests: contests.length,
    };
  }

  public static assertNoForbiddenPayloadFields(rawPayload: Record<string, unknown>): void {
    for (const field of ForbiddenCombinatorialFields) {
      if (Object.prototype.hasOwnProperty.call(rawPayload, field)) {
        throw new Error(
          `SECURITY_FORBIDDEN_FIELD: O campo '${field}' é proibido. O motor combinatório não aceita histórico externo, dados financeiros de pagamento nem apostas automáticas.`
        );
      }
    }
  }

  public static sanitizeUserId(rawUserId: unknown): string {
    if (typeof rawUserId !== 'string') {
      throw new Error(
        'INVALID_USER_ID: Identificador de usuário autenticado ausente ou inválido.'
      );
    }
    const trimmed = rawUserId.trim();
    if (
      trimmed.length === 0 ||
      trimmed === 'local-default-user' ||
      !/^[a-zA-Z0-9._:@-]{1,128}$/.test(trimmed)
    ) {
      throw new Error(
        'INVALID_USER_ID: O identificador de usuário autenticado é obrigatório e deve conter apenas caracteres alfanuméricos seguros (1..128 chars).'
      );
    }
    return trimmed;
  }

  private resolveDefaultNextContestNumber(): number {
    const snapshot = this.statisticalService.getOrGenerateSnapshot('all', null);
    return (snapshot.lastContestNumber ?? 3080) + 1;
  }

  /**
   * 1. GET /api/combinatorial/config
   */
  public getConfigSummary(
    rawUserId: unknown,
    rawContestNumber?: unknown
  ): CombinatorialConfigSummaryResponse {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const defaultNextContest = this.resolveDefaultNextContestNumber();
    const contestNumber =
      typeof rawContestNumber === 'number' && Number.isInteger(rawContestNumber) && rawContestNumber > 0
        ? rawContestNumber
        : typeof rawContestNumber === 'string' && /^\d+$/.test(rawContestNumber.trim())
        ? Number.parseInt(rawContestNumber.trim(), 10)
        : defaultNextContest;

    const budgetConfig = this.repository.getContestBudgetConfig(userId, contestNumber);
    const commitment = this.repository.getContestCommitmentSummary(userId, contestNumber);
    const budgetEval = GameBudgetValidator.validateGenerationBudget({
      config: budgetConfig,
      requestedGamesCount: 1,
      alreadyCommittedCents: commitment.committedCents,
    });

    const snapshot = this.statisticalService.getOrGenerateSnapshot('all', null);

    return {
      engineVersion: PHASE5_ENGINE_VERSION,
      userId,
      budgetConfig,
      contestCommitment: {
        savedGamesCount: commitment.savedGamesCount,
        committedCents: commitment.committedCents,
        remainingBalanceCents: budgetEval.availableBalanceBeforeGenerationCents,
        maxAdditionalGamesAllowed: budgetEval.maxAdditionalGamesAllowed,
        savedCanonicalKeys: commitment.canonicalKeys,
      },
      availableStrategies: [
        {
          strategy: StrategyType.EQUILIBRADA,
          title: 'Equilibrada (2Q + 2I + 2F)',
          defaultComposition: { hotCount: 2, intermediateCount: 2, coldCount: 2 },
          description:
            'Distribuição simétrica: 2 dezenas Quentes, 2 Intermediárias e 2 Frias, com equilíbrio de paridade, faixas numéricas e soma.',
        },
        {
          strategy: StrategyType.MISTA,
          title: 'Mista Configurável (Padrão 3Q + 2I + 1F)',
          defaultComposition: { hotCount: 3, intermediateCount: 2, coldCount: 1 },
          description:
            'Combina presença nas 3 categorias da Fase 4 com proporção ajustável (soma igual a 6), mantendo cobertura das dezenas frias.',
        },
        {
          strategy: StrategyType.DIVERSIFICADA,
          title: 'Diversificada (Máxima Cobertura e Baixa Interseção)',
          defaultComposition: { hotCount: 2, intermediateCount: 2, coldCount: 2 },
          description:
            'Rotaciona composições entre categorias e prioriza dezenas ainda não utilizadas na carteira, minimizando interseções I(A, B) entre jogos.',
        },
      ],
      phase4SnapshotMetadata: {
        snapshotId: snapshot.snapshotId,
        inputHistoryHash: snapshot.inputHistoryHash,
        classifierVersion: snapshot.parameters.classifierVersion,
        algorithmId: snapshot.parameters.algorithmId,
        parameterHash: snapshot.parameters.parameterHash,
        totalContestsAnalyzed: snapshot.totalContestsAnalyzed,
        lastContestNumber: snapshot.lastContestNumber,
        hotNumbers: snapshot.classification.hotNumbers,
        intermediateNumbers: snapshot.classification.intermediateNumbers,
        coldNumbers: snapshot.classification.coldNumbers,
      },
      mathematicalInvariants: {
        totalCombinationsC60_6: MEGA_SENA_TOTAL_COMBINATIONS,
        singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
      },
      scientificDisclaimer: PHASE5_SCIENTIFIC_DISCLAIMER,
    };
  }

  /**
   * 2. POST /api/combinatorial/config
   */
  public updateBudgetConfig(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): CombinatorialConfigSummaryResponse {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    GameGenerationService.assertNoForbiddenPayloadFields(rawBody);
    const parsed = UpdateBudgetConfigBodySchema.parse(rawBody);
    const contestNumber = parsed.contestNumber ?? this.resolveDefaultNextContestNumber();

    this.repository.setContestBudgetConfig(userId, {
      contestNumber,
      budgetCents: parsed.budgetCents,
      unitBetPriceCents: parsed.unitBetPriceCents,
    });

    return this.getConfigSummary(userId, contestNumber);
  }

  /**
   * 3. POST /api/combinatorial/generate
   */
  public generateGames(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): GameGenerationResult {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    GameGenerationService.assertNoForbiddenPayloadFields(rawBody);
    const parsed = GenerateGamesBodySchema.parse(rawBody);

    const contestNumber = parsed.contestNumber ?? this.resolveDefaultNextContestNumber();

    // Se o usuário enviou budgetCents ou unitBetPriceCents na chamada, atualiza a configuração do concurso para o usuário
    let budgetConfig = this.repository.getContestBudgetConfig(userId, contestNumber);
    if (parsed.budgetCents !== undefined || parsed.unitBetPriceCents !== undefined) {
      budgetConfig = this.repository.setContestBudgetConfig(userId, {
        contestNumber,
        budgetCents: parsed.budgetCents ?? budgetConfig.budgetCents,
        unitBetPriceCents: parsed.unitBetPriceCents ?? budgetConfig.unitBetPriceCents,
      });
    }

    const commitment = this.repository.getContestCommitmentSummary(userId, contestNumber);
    const alreadyCommittedCents = parsed.ignoreSavedGamesBalance ? 0 : commitment.committedCents;

    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);

    const filters: Partial<CombinatorialFilterCriteria> | undefined = parsed.filters
      ? GameCompositionValidator.normalizeAndValidateFilterCriteria(parsed.filters)
      : undefined;

    const generationResult = CombinatorialGameEngine.generateGames({
      snapshot,
      budgetConfig,
      request: {
        contestNumber,
        strategy: parsed.strategy,
        requestedGamesCount: parsed.requestedGamesCount,
        customCategoryComposition: parsed.customCategoryComposition,
        filters,
        generationSeed: parsed.generationSeed,
        statisticalWindow: parsed.window,
        existingCanonicalKeysForContest: commitment.canonicalKeys,
        alreadyCommittedCentsForContest: alreadyCommittedCents,
        expectedInputHistoryHash: snapshot.inputHistoryHash,
      },
    });

    this.repository.saveGenerationBatch(userId, generationResult);
    return generationResult;
  }

  /**
   * 4. GET /api/combinatorial/generations/:id
   */
  public getGenerationById(
    rawUserId: unknown,
    generationId: string
  ): GameGenerationResult {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    if (!generationId || typeof generationId !== 'string' || generationId.trim().length === 0) {
      throw new Error('INVALID_GENERATION_ID: O parâmetro generationId é obrigatório.');
    }
    const found = this.repository.getGenerationBatchById(userId, generationId.trim());
    if (!found) {
      throw new Error(`GENERATION_NOT_FOUND: Lote de geração '${generationId}' não encontrado.`);
    }
    return found;
  }

  /**
   * 5. GET /api/combinatorial/games, /api/combinatorial/my-games e /api/combinatorial/my-games/check
   */
  public listSavedGames(
    rawUserId: unknown,
    rawContestNumber?: unknown,
    rawCheckAgainstContestNumber?: unknown
  ): {
    readonly userId: string;
    readonly contestNumber: number;
    readonly budgetConfig: ContestBudgetConfig;
    readonly totalSavedGames: number;
    readonly totalCommittedCents: number;
    readonly remainingBalanceCents: number;
    readonly items: readonly CheckedSavedUserGameRecord[];
    readonly checkSummary: PortfolioCheckSummary;
    readonly manualDraws: readonly SavedManualDrawRecord[];
    readonly officialContestsRange: OfficialContestsRangeInfo;
    readonly scientificDisclaimer: string;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const defaultNextContest = this.resolveDefaultNextContestNumber();
    const explicitContestNumber =
      typeof rawContestNumber === 'number' && Number.isInteger(rawContestNumber) && rawContestNumber > 0
        ? rawContestNumber
        : typeof rawContestNumber === 'string' && /^\d+$/.test(rawContestNumber.trim())
        ? Number.parseInt(rawContestNumber.trim(), 10)
        : null;

    let contestNumber = explicitContestNumber ?? defaultNextContest;
    if (explicitContestNumber === null) {
      const upcomingItems = this.repository.listSavedGamesForUser(userId, defaultNextContest);
      if (upcomingItems.length === 0) {
        const allUserSaved = this.repository.listSavedGamesForUser(userId);
        if (allUserSaved.length > 0) {
          contestNumber = allUserSaved[0].contestNumber;
        }
      }
    }

    let checkAgainstContestNumber: number | null = null;
    if (
      rawCheckAgainstContestNumber !== undefined &&
      rawCheckAgainstContestNumber !== null &&
      rawCheckAgainstContestNumber !== ''
    ) {
      if (
        typeof rawCheckAgainstContestNumber === 'number' &&
        Number.isSafeInteger(rawCheckAgainstContestNumber) &&
        rawCheckAgainstContestNumber >= 1
      ) {
        checkAgainstContestNumber = rawCheckAgainstContestNumber;
      } else if (
        typeof rawCheckAgainstContestNumber === 'string' &&
        /^\d+$/.test(rawCheckAgainstContestNumber.trim())
      ) {
        const parsed = Number.parseInt(rawCheckAgainstContestNumber.trim(), 10);
        if (Number.isSafeInteger(parsed) && parsed >= 1) {
          checkAgainstContestNumber = parsed;
        }
      } else {
        throw new Error(
          'INVALID_CONTEST_NUMBER: Parâmetro checkAgainstContestNumber deve ser um número inteiro positivo.'
        );
      }
    }

    const budgetConfig = this.repository.getContestBudgetConfig(userId, contestNumber);
    const rawItems = this.repository.listSavedGamesForUser(userId, contestNumber);
    const totalCommittedCents = rawItems.reduce((acc, g) => acc + g.unitCostCents, 0);
    const remainingBalanceCents = Math.max(0, budgetConfig.budgetCents - totalCommittedCents);

    const officialContests = this.getOfficialContestsSnapshot();
    const officialContestsRange = this.getOfficialContestsRange();
    const manualDraws = this.manualDrawRepository
      ? this.manualDrawRepository.listManualDrawsByUser(userId)
      : [];
    const manualDrawsByContest = new Map<number, SavedManualDrawRecord>();
    for (const md of manualDraws) {
      manualDrawsByContest.set(md.contestNumber, md);
    }

    const evaluatedContestNumber = checkAgainstContestNumber ?? contestNumber;
    const isHistoricalSimulation = evaluatedContestNumber !== contestNumber;

    const checkedItems: CheckedSavedUserGameRecord[] = rawItems.map((record) => {
      const targetForEval = checkAgainstContestNumber ?? record.contestNumber;
      const manualDrawForTarget = manualDrawsByContest.get(targetForEval) ?? null;
      const checkResult = evaluateSavedTicket(
        record.game.numbers,
        targetForEval,
        officialContests,
        manualDrawForTarget,
        { originalTicketContestNumber: record.contestNumber }
      );
      return {
        ...record,
        checkResult,
      };
    });

    // Descobre resultado de referência para o concurso avaliado (mesmo quando não há jogos salvos)
    const officialForActive = officialContests.find(
      (c) => c.contestNumber === evaluatedContestNumber
    );
    const manualForActive = manualDrawsByContest.get(evaluatedContestNumber) ?? null;

    let activeDrawSource: 'OFFICIAL_CAIXA_VERIFIED' | 'UNOFFICIAL_MANUAL_USER_INPUT' | null = null;
    let activeDrawSourceLabel = 'Aguardando sorteio';
    let activeDrawnNumbers: readonly [number, number, number, number, number, number] | null = null;
    let activeDrawDate: string | null = null;

    if (officialForActive && officialForActive.drawnNumbers.length === 6) {
      const sorted = [...officialForActive.drawnNumbers].sort((a, b) => a - b);
      activeDrawSource = 'OFFICIAL_CAIXA_VERIFIED';
      activeDrawSourceLabel = 'Base Oficial CAIXA';
      activeDrawnNumbers = [
        sorted[0],
        sorted[1],
        sorted[2],
        sorted[3],
        sorted[4],
        sorted[5],
      ];
      activeDrawDate = officialForActive.drawDate ?? null;
    } else if (manualForActive) {
      activeDrawSource = 'UNOFFICIAL_MANUAL_USER_INPUT';
      activeDrawSourceLabel = 'Conferência Manual (Não Oficial)';
      activeDrawnNumbers = manualForActive.drawnNumbers;
      activeDrawDate = manualForActive.drawDate;
    }

    let evaluatedCount = 0;
    let pendingCount = 0;
    let senaCount = 0;
    let quinaCount = 0;
    let quadraCount = 0;
    let noPrizeCount = 0;
    let totalHits = 0;

    for (const item of checkedItems) {
      if (item.checkResult.status === 'PENDING_DRAW') {
        pendingCount += 1;
      } else {
        evaluatedCount += 1;
        totalHits += item.checkResult.hitsCount;
        switch (item.checkResult.prizeTier) {
          case 'SENA':
            senaCount += 1;
            break;
          case 'QUINA':
            quinaCount += 1;
            break;
          case 'QUADRA':
            quadraCount += 1;
            break;
          default:
            noPrizeCount += 1;
            break;
        }
      }
    }

    return {
      userId,
      contestNumber,
      budgetConfig,
      totalSavedGames: checkedItems.length,
      totalCommittedCents,
      remainingBalanceCents,
      items: checkedItems,
      checkSummary: {
        evaluatedContestNumber,
        isHistoricalSimulation,
        evaluatedCount,
        pendingCount,
        senaCount,
        quinaCount,
        quadraCount,
        noPrizeCount,
        totalHits,
        activeDrawSource,
        activeDrawSourceLabel,
        activeDrawnNumbers,
        activeDrawDate,
      },
      manualDraws,
      officialContestsRange,
      scientificDisclaimer: PHASE5_SCIENTIFIC_DISCLAIMER,
    };
  }

  /**
   * 9. POST /api/combinatorial/manual-draws
   * Registra um resultado recente informado manualmente pelo usuário (estritamente > último concurso oficial),
   * isolado por `userId` e assinado com HMAC-SHA256, sem nunca alterar a base oficial CAIXA.
   */
  public saveManualDraw(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): {
    readonly manualDraw: SavedManualDrawRecord;
    readonly updatedPortfolio: ReturnType<GameGenerationService['listSavedGames']>;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    GameGenerationService.assertNoForbiddenPayloadFields(rawBody);
    const parsed = ManualDrawInputBodySchema.parse(rawBody);

    const range = this.getOfficialContestsRange();
    const minAllowedManualContest =
      range.lastContestNumber !== null ? range.lastContestNumber + 1 : 3081;

    if (parsed.contestNumber < minAllowedManualContest) {
      throw new Error(
        `MANUAL_DRAW_OFFICIAL_CONTEST_PROTECTED: O concurso #${parsed.contestNumber} pertence à base oficial homologada CAIXA (#1 a #${minAllowedManualContest - 1}) e não pode ser sobrescrito manualmente. Informe um concurso igual ou superior a #${minAllowedManualContest}.`
      );
    }

    const repo = this.getOrCreateManualDrawRepository();
    const manualDraw = repo.saveManualDraw({
      userId,
      contestNumber: parsed.contestNumber,
      drawnNumbers: parsed.drawnNumbers,
      drawDate: parsed.drawDate ?? null,
    });

    return {
      manualDraw,
      updatedPortfolio: this.listSavedGames(userId, parsed.contestNumber),
    };
  }

  /**
   * 10. GET /api/combinatorial/manual-draws
   */
  public listManualDraws(rawUserId: unknown): {
    readonly userId: string;
    readonly items: readonly SavedManualDrawRecord[];
    readonly officialContestsRange: OfficialContestsRangeInfo;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const items = this.manualDrawRepository
      ? this.manualDrawRepository.listManualDrawsByUser(userId)
      : [];
    return {
      userId,
      items,
      officialContestsRange: this.getOfficialContestsRange(),
    };
  }

  /**
   * 11. DELETE /api/combinatorial/manual-draws/:contestNumber
   */
  public deleteManualDraw(
    rawUserId: unknown,
    rawContestNumber: unknown
  ): {
    readonly deleted: boolean;
    readonly contestNumber: number;
    readonly updatedPortfolio: ReturnType<GameGenerationService['listSavedGames']>;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const parsedContest =
      typeof rawContestNumber === 'number' && Number.isSafeInteger(rawContestNumber)
        ? rawContestNumber
        : typeof rawContestNumber === 'string' && /^\d+$/.test(rawContestNumber.trim())
        ? Number.parseInt(rawContestNumber.trim(), 10)
        : NaN;

    if (!Number.isSafeInteger(parsedContest) || parsedContest < 1) {
      throw new Error(
        'INVALID_CONTEST_NUMBER: Informe um número de concurso válido para remover a conferência manual.'
      );
    }

    const repo = this.getOrCreateManualDrawRepository();
    const deleted = repo.deleteManualDraw(userId, parsedContest);
    if (!deleted) {
      throw new Error(
        `MANUAL_DRAW_NOT_FOUND: Nenhuma conferência manual encontrada para o concurso #${parsedContest} nesta conta.`
      );
    }

    return {
      deleted: true,
      contestNumber: parsedContest,
      updatedPortfolio: this.listSavedGames(userId, parsedContest),
    };
  }

  /**
   * 6. POST /api/combinatorial/games
   */
  public saveGamesFromGeneration(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): {
    readonly savedCount: number;
    readonly savedRecords: readonly SavedUserGameRecord[];
    readonly idempotentReplay: boolean;
    readonly updatedPortfolio: ReturnType<GameGenerationService['listSavedGames']>;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    GameGenerationService.assertNoForbiddenPayloadFields(rawBody);
    const parsed = SaveGamesBodySchema.parse(rawBody);

    const generation = this.getGenerationById(userId, parsed.generationId);

    let gamesToSave = [...generation.games];
    if (parsed.selectedGameIndices && parsed.selectedGameIndices.length > 0) {
      const idxSet = new Set<number>(parsed.selectedGameIndices);
      gamesToSave = gamesToSave.filter((g) => idxSet.has(g.gameIndex));
    } else if (parsed.selectedCanonicalKeys && parsed.selectedCanonicalKeys.length > 0) {
      const keySet = new Set<string>(parsed.selectedCanonicalKeys);
      gamesToSave = gamesToSave.filter((g) => keySet.has(g.canonicalKey));
    }

    if (gamesToSave.length === 0) {
      throw new Error(
        'SAVE_SELECTION_NOT_FOUND: Nenhum jogo correspondente aos índices/chaves selecionados foi encontrado no lote.'
      );
    }

    const idempotentReplay = this.repository.hasIdempotencyRecord(userId, parsed.idempotencyKey);

    const savedRecords = this.repository.saveSelectedGames({
      userId,
      contestNumber: generation.contestNumber,
      generationId: generation.generationId,
      snapshotId: generation.snapshotId,
      inputHistoryHash: generation.inputHistoryHash,
      classifierVersion: generation.classifierVersion,
      parameterHash: generation.parameterHash,
      generationSeed: generation.generationSeed,
      unitCostCents: generation.unitBetPriceCents,
      gamesToSave,
      status: parsed.status,
      idempotencyKey: parsed.idempotencyKey,
    });

    return {
      savedCount: savedRecords.length,
      savedRecords,
      idempotentReplay,
      updatedPortfolio: this.listSavedGames(userId, generation.contestNumber),
    };
  }

  /**
   * 7. PATCH /api/combinatorial/games/:id
   */
  public updateSavedGame(
    rawUserId: unknown,
    gameId: string,
    rawBody: Record<string, unknown>
  ): SavedUserGameRecord {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    GameGenerationService.assertNoForbiddenPayloadFields(rawBody);
    const parsed = UpdateSavedGameBodySchema.parse(rawBody);

    return this.repository.updateSavedGame({
      userId,
      gameId,
      isManuallySelected: parsed.isManuallySelected,
      status: parsed.status,
    });
  }

  /**
   * 8. DELETE /api/combinatorial/games/:id
   */
  public deleteSavedGame(
    rawUserId: unknown,
    gameId: string
  ): {
    readonly deletedGame: SavedUserGameRecord;
    readonly updatedPortfolio: ReturnType<GameGenerationService['listSavedGames']>;
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const deletedGame = this.repository.deleteSavedGame(userId, gameId);
    return {
      deletedGame,
      updatedPortfolio: this.listSavedGames(userId, deletedGame.contestNumber),
    };
  }
}
