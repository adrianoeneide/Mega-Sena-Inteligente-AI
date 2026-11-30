/**
 * MÓDULO 4: APPLICATION / AI — Serviço de Aplicação da IA Explicativa e Validação de Contratos API (Seção 11 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Endpoints suportados:
 * 1. POST "/api/ai/explain/number"
 * 2. POST "/api/ai/explain/game"
 * 3. POST "/api/ai/explain/strategy"
 * 4. POST "/api/ai/explain/portfolio"
 * 5. POST "/api/ai/explain/report"
 * 6. POST "/api/ai/chat"
 * 7. GET "/api/ai/conversations"
 * 8. GET "/api/ai/conversations/:id"
 * 9. DELETE "/api/ai/conversations/:id"
 * 10. GET "/api/ai/health"
 */

import { z } from 'zod';
import { StrategyType } from '../../core/AppConfig';
import { AiAuditRepository } from '../../data/ai/AiAuditRepository';
import {
  AiAuditStorePort,
  AiPaginationOptions,
  FirestoreAiAuditRepository,
} from '../../data/ai/FirestoreAiAuditRepository';
import { AiProviderAdapter } from '../../data/ai/AiProviderAdapter';
import {
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
  PHASE5_ENGINE_VERSION,
} from '../../domain/combinatorial/CombinatorialModels';
import { Contest } from '../../domain/models/Entities';
import { STATISTICAL_ENGINE_VERSION } from '../../domain/statistics/StatisticalModels';
import { ExplainableAiEngine } from '../../domain/ai/ExplainableAiEngine';
import {
  AiChatResponse,
  AiConversationThread,
  AiHealthStatusResponse,
  AiReportResponse,
  GameExplanationResponse,
  NumberExplanationResponse,
  PHASE6_AI_ENGINE_VERSION,
  PHASE6_AI_POLICY_VERSION,
  PHASE6_SCIENTIFIC_DISCLAIMER,
  PortfolioExplanationResponse,
  StrategyComparisonExplanationResponse,
} from '../../domain/ai/ExplainableAiModels';
import {
  CategoryCompositionSchema,
  CombinatorialFiltersSchema,
  GameGenerationService,
} from '../combinatorial/GameGenerationService';
import { GetStatisticalAnalysis } from '../statistics/GetStatisticalAnalysis';

const ForbiddenAiPayloadFields = [
  'apiKey',
  'geminiApiKey',
  'clientSecret',
  'overrideSystemPrompt',
  'disableSafetyGuard',
  'targetUserId',
  'rawHistory',
  'overrideHistory',
  'placeRealBet',
  'autoBet',
] as const;

export const ExplainNumberBodySchema = z
  .object({
    number: z.number().int().min(1).max(60),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
    contestNumber: z.number().int().min(1).max(999999).optional(),
  })
  .strict();

export const ExplainGameBodySchema = z
  .object({
    numbers: z.array(z.number().int().min(1).max(60)).length(6).optional(),
    generationId: z.string().trim().min(3).max(128).optional(),
    gameIndex: z.number().int().min(1).max(50).optional(),
    savedGameId: z.string().trim().min(3).max(128).optional(),
    strategy: z
      .enum([
        StrategyType.EQUILIBRADA,
        StrategyType.MISTA,
        StrategyType.DIVERSIFICADA,
      ])
      .optional(),
    customCategoryComposition: CategoryCompositionSchema.optional(),
    filters: CombinatorialFiltersSchema.optional(),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
    contestNumber: z.number().int().min(1).max(999999).optional(),
  })
  .strict()
  .refine(
    (val) =>
      (Array.isArray(val.numbers) && val.numbers.length === 6) ||
      Boolean(val.savedGameId) ||
      Boolean(val.generationId),
    {
      message:
        'Informe as 6 dezenas em "numbers", um "savedGameId" ou um "generationId" para explicar o jogo.',
    }
  );

export const ExplainStrategyBodySchema = z
  .object({
    contestNumber: z.number().int().min(1).max(999999).optional(),
    gamesCountPerStrategy: z.number().int().min(1).max(20).optional().default(5),
    unitBetPriceCents: z.number().int().min(100).max(1_000_000).optional(),
    strategies: z
      .array(
        z.enum([
          StrategyType.EQUILIBRADA,
          StrategyType.MISTA,
          StrategyType.DIVERSIFICADA,
        ])
      )
      .min(1)
      .max(3)
      .optional(),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
  })
  .strict();

export const ExplainPortfolioBodySchema = z
  .object({
    contestNumber: z.number().int().min(1).max(999999).optional(),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
  })
  .strict();

export const AiChatBodySchema = z
  .object({
    message: z.string().trim().min(2).max(2000),
    conversationId: z.string().trim().min(3).max(128).optional(),
    contestNumber: z.number().int().min(1).max(999999).optional(),
    allowPrivatePortfolioContext: z.boolean().optional().default(true),
    window: z.enum(['all', '50', '100', '200']).optional().default('all'),
  })
  .strict();

export class AiExplanationService {
  private readonly statisticalService: GetStatisticalAnalysis;
  private readonly combinatorialService: GameGenerationService;
  private readonly engine: ExplainableAiEngine;
  private readonly lookupValidatedContestByNumber?: (contestNum: number) => Contest | null;

  public constructor(params: {
    readonly statisticalService: GetStatisticalAnalysis;
    readonly combinatorialService: GameGenerationService;
    readonly engine?: ExplainableAiEngine;
    readonly providerAdapter?: AiProviderAdapter;
    readonly auditRepository?: AiAuditStorePort;
    readonly lookupValidatedContestByNumber?: (contestNum: number) => Contest | null;
  }) {
    this.statisticalService = params.statisticalService;
    this.combinatorialService = params.combinatorialService;
    this.engine =
      params.engine ??
      new ExplainableAiEngine(params.providerAdapter, params.auditRepository);
    this.lookupValidatedContestByNumber = params.lookupValidatedContestByNumber;
  }

  public getEngine(): ExplainableAiEngine {
    return this.engine;
  }

  public static assertNoForbiddenAiPayloadFields(rawBody: Record<string, unknown>): void {
    for (const field of ForbiddenAiPayloadFields) {
      if (Object.prototype.hasOwnProperty.call(rawBody, field)) {
        throw new Error(
          `SECURITY_FORBIDDEN_AI_FIELD: O campo '${field}' é proibido. Credenciais, sobrescrita de regras científicas, histórico externo ou identificadores de outros usuários não são aceitos no payload.`
        );
      }
    }
  }

  private resolveDefaultNextContestNumber(): number {
    const snapshot = this.statisticalService.getOrGenerateSnapshot('all', null);
    return (snapshot.lastContestNumber ?? 3080) + 1;
  }

  /**
   * 1. POST /api/ai/explain/number
   */
  public async explainNumber(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<NumberExplanationResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = ExplainNumberBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);

    return this.engine.explainNumber({
      snapshot,
      authenticatedUserId: userId,
      numberToExplain: parsed.number,
      contestNumber: parsed.contestNumber ?? (snapshot.lastContestNumber ?? 3080) + 1,
    });
  }

  /**
   * 2. POST /api/ai/explain/game
   */
  public async explainGame(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<GameExplanationResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = ExplainGameBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);

    let numbersToExplain: readonly number[] | undefined = parsed.numbers;
    let resolvedStrategy: StrategyType | undefined = parsed.strategy;

    if (!numbersToExplain && parsed.savedGameId) {
      const portfolio = this.combinatorialService.listSavedGames(userId);
      const foundSaved = portfolio.items.find((g) => g.id === parsed.savedGameId);
      if (!foundSaved) {
        throw new Error(
          `SAVED_GAME_NOT_FOUND: Jogo salvo '${parsed.savedGameId}' não encontrado na carteira do usuário.`
        );
      }
      numbersToExplain = foundSaved.game.numbers;
      resolvedStrategy = resolvedStrategy ?? foundSaved.game.strategy;
    } else if (!numbersToExplain && parsed.generationId) {
      const gen = this.combinatorialService.getGenerationById(userId, parsed.generationId);
      const targetIndex = parsed.gameIndex ?? 1;
      const foundGenGame =
        gen.games.find((g) => g.gameIndex === targetIndex) ?? gen.games[0];
      if (!foundGenGame) {
        throw new Error(
          `GENERATION_GAME_NOT_FOUND: Jogo de índice ${targetIndex} não encontrado no lote '${parsed.generationId}'.`
        );
      }
      numbersToExplain = foundGenGame.numbers;
      resolvedStrategy = resolvedStrategy ?? foundGenGame.strategy;
    }

    if (!numbersToExplain || numbersToExplain.length !== 6) {
      throw new Error('INVALID_GAME_NUMBERS: Forneça 6 dezenas válidas para explicação.');
    }

    return this.engine.explainGame({
      snapshot,
      authenticatedUserId: userId,
      numbers: numbersToExplain,
      strategy: resolvedStrategy,
      customTargetComposition: parsed.customCategoryComposition,
      filters: parsed.filters,
      contestNumber: parsed.contestNumber ?? (snapshot.lastContestNumber ?? 3080) + 1,
    });
  }

  /**
   * 3. POST /api/ai/explain/strategy
   */
  public async explainStrategyComparison(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<StrategyComparisonExplanationResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = ExplainStrategyBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);

    return this.engine.explainStrategyComparison({
      snapshot,
      authenticatedUserId: userId,
      contestNumber: parsed.contestNumber ?? (snapshot.lastContestNumber ?? 3080) + 1,
      gamesCountPerStrategy: parsed.gamesCountPerStrategy,
      unitBetPriceCents: parsed.unitBetPriceCents,
      strategies: parsed.strategies,
    });
  }

  /**
   * 4. POST /api/ai/explain/portfolio
   */
  public async explainPortfolio(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<PortfolioExplanationResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = ExplainPortfolioBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);
    const contestNumber = parsed.contestNumber ?? this.resolveDefaultNextContestNumber();
    const portfolio = this.combinatorialService.listSavedGames(userId, contestNumber);

    return this.engine.explainPortfolio({
      snapshot,
      authenticatedUserId: userId,
      contestNumber,
      budgetConfig: portfolio.budgetConfig,
      savedGames: portfolio.items,
    });
  }

  /**
   * 5. POST /api/ai/explain/report
   */
  public async generateReport(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<AiReportResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = ExplainPortfolioBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);
    const contestNumber = parsed.contestNumber ?? this.resolveDefaultNextContestNumber();
    const portfolio = this.combinatorialService.listSavedGames(userId, contestNumber);

    return this.engine.generateFullReport({
      snapshot,
      authenticatedUserId: userId,
      contestNumber,
      budgetConfig: portfolio.budgetConfig,
      savedGames: portfolio.items,
    });
  }

  /**
   * 6. POST /api/ai/chat
   */
  public async chat(
    rawUserId: unknown,
    rawBody: Record<string, unknown>
  ): Promise<AiChatResponse> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    AiExplanationService.assertNoForbiddenAiPayloadFields(rawBody);
    const parsed = AiChatBodySchema.parse(rawBody);
    const snapshot = this.statisticalService.getOrGenerateSnapshot(parsed.window, null);
    const contestNumber = parsed.contestNumber ?? this.resolveDefaultNextContestNumber();
    const portfolio = this.combinatorialService.listSavedGames(userId, contestNumber);

    return this.engine.answerChatQuery({
      snapshot,
      authenticatedUserId: userId,
      message: parsed.message,
      conversationId: parsed.conversationId,
      contestNumber,
      allowPrivatePortfolioContext: parsed.allowPrivatePortfolioContext,
      budgetConfig: portfolio.budgetConfig,
      savedGames: portfolio.items,
      lookupValidatedContestByNumber: this.lookupValidatedContestByNumber,
    });
  }

  /**
   * 7. GET /api/ai/conversations
   */
  public listConversations(rawUserId: unknown) {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const items = this.engine.getAuditRepository().listConversationsForUser(userId);
    return {
      userId,
      totalConversations: items.length,
      items,
    };
  }

  /**
   * 7B. Versão assíncrona paginada compatível com Firestore multi-instância (Fase 6.2)
   */
  public async listConversationsAsync(
    rawUserId: unknown,
    options: AiPaginationOptions = {}
  ) {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const store = this.engine.getAuditStore();
    if (
      store instanceof FirestoreAiAuditRepository ||
      store instanceof AiAuditRepository
    ) {
      const page = await store.listConversationsPaginatedForUser(userId, options);
      return {
        userId,
        totalConversations: page.items.length,
        items: page.items,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        limitApplied: page.limitApplied,
      };
    }
    const items = await store.listConversationsForUser(userId);
    return {
      userId,
      totalConversations: items.length,
      items,
      nextCursor: null,
      hasMore: false,
      limitApplied: items.length,
    };
  }

  /**
   * 8. GET /api/ai/conversations/:id
   */
  public getConversationById(
    rawUserId: unknown,
    conversationId: string
  ): AiConversationThread {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
      throw new Error('INVALID_CONVERSATION_ID: O parâmetro conversationId é obrigatório.');
    }
    return this.engine
      .getAuditRepository()
      .getConversationByIdForUser(userId, conversationId.trim());
  }

  public async getConversationByIdAsync(
    rawUserId: unknown,
    conversationId: string
  ): Promise<AiConversationThread> {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
      throw new Error('INVALID_CONVERSATION_ID: O parâmetro conversationId é obrigatório.');
    }
    return await this.engine
      .getAuditStore()
      .getConversationByIdForUser(userId, conversationId.trim());
  }

  /**
   * 9. DELETE /api/ai/conversations/:id
   */
  public deleteConversation(rawUserId: unknown, conversationId: string) {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
      throw new Error('INVALID_CONVERSATION_ID: O parâmetro conversationId é obrigatório.');
    }
    return this.engine
      .getAuditRepository()
      .deleteConversationByIdForUser(userId, conversationId.trim());
  }

  public async deleteConversationAsync(rawUserId: unknown, conversationId: string) {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
      throw new Error('INVALID_CONVERSATION_ID: O parâmetro conversationId é obrigatório.');
    }
    return await this.engine
      .getAuditStore()
      .deleteConversationByIdForUser(userId, conversationId.trim());
  }

  public async listAuditRecordsAsync(
    rawUserId: unknown,
    options: AiPaginationOptions = {}
  ) {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const store = this.engine.getAuditStore();
    if (
      store instanceof FirestoreAiAuditRepository ||
      store instanceof AiAuditRepository
    ) {
      return await store.listAuditRecordsPaginatedForUser(userId, options);
    }
    const items = await store.listAuditRecordsForUser(userId);
    return {
      items,
      nextCursor: null,
      hasMore: false,
      limitApplied: items.length,
    };
  }

  /**
   * 10. GET /api/ai/health
   */
  public getHealth(): AiHealthStatusResponse {
    const snapshot = this.statisticalService.getOrGenerateSnapshot('all', null);
    const adapter = this.engine.getProviderAdapter();
    const diag = adapter.getDiagnostics();
    const isFirestoreStore = this.engine.getAuditStore() instanceof FirestoreAiAuditRepository;

    return {
      status: 'OPERATIONAL',
      aiEngineVersion: PHASE6_AI_ENGINE_VERSION,
      aiPolicyVersion: PHASE6_AI_POLICY_VERSION,
      statisticalEngineVersion: STATISTICAL_ENGINE_VERSION,
      combinatorialEngineVersion: PHASE5_ENGINE_VERSION,
      providerStatus: diag.providerStatus,
      externalProviderConnected: diag.externalProviderConnected,
      configuredProviderId: diag.configuredProviderId,
      configuredModelId: diag.configuredModelId,
      providerDisclosure: diag.providerDisclosure,
      persistenceBackend: isFirestoreStore
        ? 'CLOUD_FIRESTORE_MULTI_INSTANCE'
        : 'LOCAL_HMAC_ATOMIC_STORE',
      geminiReadiness: adapter.getIntegrationReadinessReport(),
      snapshotMetadata: {
        snapshotId: snapshot.snapshotId,
        inputHistoryHash: snapshot.inputHistoryHash,
        totalContestsAnalyzed: snapshot.totalContestsAnalyzed,
        firstContestNumber: snapshot.firstContestNumber,
        lastContestNumber: snapshot.lastContestNumber,
        classifierVersion: snapshot.parameters.classifierVersion,
        parameterHash: snapshot.parameters.parameterHash,
      },
      costAndRateControl: diag.costAndRateControl,
      mathematicalInvariants: {
        totalCombinationsC60_6: MEGA_SENA_TOTAL_COMBINATIONS,
        singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
      },
      scientificDisclaimer: PHASE6_SCIENTIFIC_DISCLAIMER,
    };
  }
}
