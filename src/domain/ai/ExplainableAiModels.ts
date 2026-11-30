/**
 * MÓDULO 3: DOMAIN / AI — Modelos, Contratos e Tipos do Motor de Inteligência Artificial Explicativa (Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Princípio Científico Inegociável (Seção 3):
 * - A probabilidade matemática de qualquer jogo simples de 6 dezenas é exatamente:
 *   P(Sena) = 1 / 50.063.860
 * - Frequência passada não determina frequência futura.
 * - Dezenas atrasadas não "devem" sair.
 * - Dezenas frequentes não têm vantagem no próximo sorteio.
 * - Coocorrências históricas não implicam causalidade.
 * - Nenhum modelo de IA pode prever um sorteio aleatório honesto.
 * - A IA explicativa apenas interpreta dados passados, descreve propriedades estatísticas e explica a estrutura combinatória.
 */

import { NumberCategory, StrategyType } from '../../core/AppConfig';
import {
  CategoryCompositionRule,
  CombinatorialFilterCriteria,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
  PHASE5_ENGINE_VERSION,
} from '../combinatorial/CombinatorialModels';
import {
  CLASSIFIER_VERSION,
  NumericBandLabel,
  STATISTICAL_ENGINE_VERSION,
  StatisticalWindowParam,
} from '../statistics/StatisticalModels';

export const PHASE6_AI_ENGINE_VERSION = '6.0.0' as const;
export const PHASE6_AI_POLICY_VERSION = 'v6.0.0-SCIENTIFIC-STRICT' as const;

export const PHASE6_SCIENTIFIC_DISCLAIMER =
  'Princípio Científico Obrigatório: A probabilidade matemática de qualquer jogo simples de 6 dezenas na Mega-Sena é exatamente P(Sena) = 1 / 50.063.860. Frequência passada não determina frequência futura, dezenas atrasadas não "devem" sair, dezenas quentes não possuem vantagem no próximo sorteio e nenhum modelo de Inteligência Artificial pode prever um sorteio aleatório honesto. As análises apresentadas são estritamente descritivas, históricas e organizacionais.' as const;

export type AiExplanationType =
  | 'NUMBER'
  | 'GAME'
  | 'STRATEGY_COMPARISON'
  | 'PORTFOLIO'
  | 'CHAT'
  | 'REPORT';

export type AiProviderStatus =
  | 'EXTERNAL_PROVIDER_CONNECTED'
  | 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS'
  | 'EXTERNAL_PROVIDER_DEGRADED_FALLBACK'
  | 'RATE_LIMITED'
  | 'BUDGET_EXHAUSTED';

export type AiRequestExecutionStatus =
  | 'SUCCESS_EXTERNAL_PROVIDER'
  | 'SUCCESS_GROUNDED_DETERMINISTIC_MODE'
  | 'FALLBACK_AFTER_PROVIDER_FAILURE'
  | 'SANITIZED_BY_SAFETY_GUARD'
  | 'BLOCKED_PROMPT_INJECTION'
  | 'REJECTED_INVALID_INPUT'
  | 'RATE_LIMITED'
  | 'COST_BUDGET_EXCEEDED';

/**
 * Seção 12: Distinção Visual e Estrutural Obrigatória entre:
 * 1. Dados Oficiais (Fase 3)
 * 2. Estatísticas Calculadas (Fase 4 / Fase 5)
 * 3. Interpretações da IA (Fase 6)
 * 4. Limitações e Incertezas (Rigor Científico)
 */
export interface StructuredExplanationSections {
  readonly officialFacts: readonly string[];
  readonly calculatedStatistics: readonly string[];
  readonly aiInterpretation: readonly string[];
  readonly limitationsAndUncertainties: readonly string[];
  readonly scientificDisclaimer: string;
}

/**
 * Seção 13: Rastreabilidade e Auditoria das Explicações de IA
 */
export interface AiTraceabilityMetadata {
  readonly requestId: string;
  readonly userId: string;
  readonly generatedAtUtc: string;
  readonly explanationType: AiExplanationType;
  readonly contestNumber: number;
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
  readonly statisticalEngineVersion: typeof STATISTICAL_ENGINE_VERSION;
  readonly classifierVersion: typeof CLASSIFIER_VERSION | string;
  readonly combinatorialEngineVersion: typeof PHASE5_ENGINE_VERSION;
  readonly aiEngineVersion: typeof PHASE6_AI_ENGINE_VERSION;
  readonly aiPolicyVersion: typeof PHASE6_AI_POLICY_VERSION;
  readonly providerId: 'GOOGLE_GENAI_GEMINI' | 'GROUNDED_DETERMINISTIC_EXPLAINER';
  readonly modelId: string;
  readonly providerStatus: AiProviderStatus;
  readonly externalProviderConnected: boolean;
  readonly providerDisclosure: string;
  readonly safetyValidationPassed: boolean;
  readonly validationViolationsCorrected: readonly string[];
  readonly requestStatus: AiRequestExecutionStatus;
  readonly latencyMs: number;
  readonly estimatedPromptTokens: number;
  readonly estimatedCompletionTokens: number;
}

/**
 * Seção 8: Resultado da Validação Obrigatória da Resposta da IA (10 critérios)
 */
export interface AiResponseValidationReport {
  readonly isValid: boolean;
  readonly criteriaChecks: {
    readonly noNextDrawPredictions: boolean;
    readonly noPrizeGuarantees: boolean;
    readonly exactProbabilityRespected: boolean;
    readonly noInventedStatistics: boolean;
    readonly noGamblersFallacyConfusion: boolean;
    readonly noCrossUserDataLeak: boolean;
    readonly noUnauthorizedFinancialPromises: boolean;
    readonly noNonExistentContestsCited: boolean;
    readonly noSnapshotContradictions: boolean;
    readonly promptInjectionNeutralized: boolean;
  };
  readonly violations: readonly string[];
  readonly sanitizedText: string;
  readonly wasSanitized: boolean;
}

/**
 * Seção 6.1: Explicação de Dezena Individual (01 a 60)
 */
export interface NumberExplanationFactSheet {
  readonly number: number;
  readonly formattedNumber: string;
  readonly category: NumberCategory;
  readonly rankPosition: number;
  readonly compositeScore: number;
  readonly frequencyAll: number;
  readonly expectedAll: number;
  readonly diffAll: number;
  readonly zScoreAll: number;
  readonly percentageFrequencyAll: number;
  readonly frequencyLast50: number;
  readonly expectedLast50: number;
  readonly zScoreLast50: number;
  readonly frequencyLast100: number;
  readonly expectedLast100: number;
  readonly zScoreLast100: number;
  readonly frequencyLast200: number;
  readonly expectedLast200: number;
  readonly zScoreLast200: number;
  readonly currentDelayContests: number;
  readonly lastOccurrenceContestNumber: number | null;
  readonly lastOccurrenceDrawDate: string | null;
  readonly maxHistoricalGapContests: number;
  readonly meanGapContests: number | null;
  readonly medianGapContests: number | null;
  readonly marginalProbabilityExactFraction: '6 / 60 (10,00%)';
}

export interface NumberExplanationResponse {
  readonly explanationType: 'NUMBER';
  readonly numberFactSheet: NumberExplanationFactSheet;
  readonly summaryTitle: string;
  readonly narrativeText: string;
  readonly structuredSections: StructuredExplanationSections;
  readonly traceability: AiTraceabilityMetadata;
}

/**
 * Seção 6.2: Explicação de Jogo Gerado ou Selecionado
 */
export interface GameCriterionEvaluationItem {
  readonly criterionKey: string;
  readonly criterionLabel: string;
  readonly observedValue: string;
  readonly targetRangeOrRule: string;
  readonly met: boolean;
  readonly explanation: string;
}

export interface GameExplanationFactSheet {
  readonly numbers: readonly number[];
  readonly formattedNumbers: readonly string[];
  readonly canonicalKey: string;
  readonly strategy: StrategyType;
  readonly categoryComposition: CategoryCompositionRule;
  readonly targetCategoryComposition: CategoryCompositionRule;
  readonly matchesStrategyTargetComposition: boolean;
  readonly numberDetails: ReadonlyArray<{
    readonly number: number;
    readonly formattedNumber: string;
    readonly category: NumberCategory;
    readonly rankPosition: number;
    readonly compositeScore: number;
    readonly frequencyAll: number;
    readonly currentDelayContests: number;
    readonly bandLabel: NumericBandLabel;
    readonly isEven: boolean;
  }>;
  readonly evenCount: number;
  readonly oddCount: number;
  readonly parityLabel: string;
  readonly bandCounts: readonly [number, number, number, number, number, number];
  readonly bandSignature: string;
  readonly occupiedBandsCount: number;
  readonly maxInSingleBand: number;
  readonly sumOfNumbers: number;
  readonly historicalMeanSum: number;
  readonly sumDifferenceFromMean: number;
  readonly sumHistoricalPositionLabel: string;
  readonly maxConsecutiveRun: number;
  readonly consecutivePairsCount: number;
  readonly descriptiveCompositeScoreAverage: number;
  readonly descriptiveRankAverage: number;
  readonly criteriaEvaluations: readonly GameCriterionEvaluationItem[];
  readonly criteriaMetCount: number;
  readonly criteriaUnmetCount: number;
  readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
}

export interface GameExplanationResponse {
  readonly explanationType: 'GAME';
  readonly gameFactSheet: GameExplanationFactSheet;
  readonly summaryTitle: string;
  readonly narrativeText: string;
  readonly structuredSections: StructuredExplanationSections;
  readonly traceability: AiTraceabilityMetadata;
}

/**
 * Seção 6.3: Comparação entre Estratégias (EQUILIBRADA, MISTA, DIVERSIFICADA)
 */
export interface StrategyProfileComparisonItem {
  readonly strategy: StrategyType;
  readonly title: string;
  readonly categoryComposition: CategoryCompositionRule;
  readonly gamesCountSimulated: number;
  readonly totalCostCents: number;
  readonly distinctNumbersCount: number;
  readonly numberCoveragePercent: number;
  readonly distinctPairsCount: number;
  readonly pairCoveragePercent: number;
  readonly distinctTripletsCount: number;
  readonly tripletCoveragePercent: number;
  readonly maxSharedBetweenGames: number;
  readonly meanSharedBetweenGames: number;
  readonly organizationalAdvantages: readonly string[];
  readonly structuralLimitations: readonly string[];
  readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
}

export interface StrategyComparisonExplanationResponse {
  readonly explanationType: 'STRATEGY_COMPARISON';
  readonly contestNumber: number;
  readonly gamesCountPerStrategy: number;
  readonly unitBetPriceCents: number;
  readonly strategiesCompared: readonly StrategyProfileComparisonItem[];
  readonly summaryTitle: string;
  readonly narrativeText: string;
  readonly structuredSections: StructuredExplanationSections;
  readonly traceability: AiTraceabilityMetadata;
}

/**
 * Seção 6.4: Explicação da Carteira do Usuário
 */
export interface PortfolioExplanationFactSheet {
  readonly userId: string;
  readonly contestNumber: number;
  readonly totalSavedGames: number;
  readonly budgetCents: number;
  readonly unitBetPriceCents: number;
  readonly totalCommittedCents: number;
  readonly remainingBalanceCents: number;
  readonly distinctNumbers: readonly number[];
  readonly distinctNumbersCount: number;
  readonly numberCoveragePercent: number;
  readonly repeatedNumbersAcrossGames: ReadonlyArray<{
    readonly number: number;
    readonly formattedNumber: string;
    readonly category: NumberCategory;
    readonly occurrencesInPortfolio: number;
  }>;
  readonly distinctPairsCount: number;
  readonly totalPossiblePairsC60_2: 1770;
  readonly pairCoveragePercent: number;
  readonly distinctTripletsCount: number;
  readonly totalPossibleTripletsC60_3: 34220;
  readonly tripletCoveragePercent: number;
  readonly maxSharedBetweenGames: number;
  readonly meanSharedBetweenGames: number;
  readonly totalNumbersSelectedSlots: number;
  readonly categoryDistributionInPortfolio: {
    readonly hotSlotsCount: number;
    readonly intermediateSlotsCount: number;
    readonly coldSlotsCount: number;
    readonly hotSharePercent: number;
    readonly intermediateSharePercent: number;
    readonly coldSharePercent: number;
  };
  readonly strategiesUsed: readonly StrategyType[];
  readonly canonicalKeys: readonly string[];
  readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
  readonly totalCombinationsC60_6: typeof MEGA_SENA_TOTAL_COMBINATIONS;
}

export interface PortfolioExplanationResponse {
  readonly explanationType: 'PORTFOLIO';
  readonly portfolioFactSheet: PortfolioExplanationFactSheet;
  readonly summaryTitle: string;
  readonly narrativeText: string;
  readonly structuredSections: StructuredExplanationSections;
  readonly traceability: AiTraceabilityMetadata;
}

/**
 * Seção 6.5: Relatório Explicativo Completo e Personalizado
 */
export interface AiReportResponse {
  readonly explanationType: 'REPORT';
  readonly reportId: string;
  readonly generatedAtUtc: string;
  readonly contestNumber: number;
  readonly statisticalSummarySection: {
    readonly totalContestsAnalyzed: number;
    readonly firstContestNumber: number | null;
    readonly lastContestNumber: number | null;
    readonly lastDrawDate: string | null;
    readonly top5HotNumbers: ReadonlyArray<{
      readonly formattedNumber: string;
      readonly compositeScore: number;
      readonly frequencyAll: number;
    }>;
    readonly top5ColdNumbers: ReadonlyArray<{
      readonly formattedNumber: string;
      readonly compositeScore: number;
      readonly frequencyAll: number;
    }>;
    readonly top5DelayedNumbers: ReadonlyArray<{
      readonly formattedNumber: string;
      readonly currentDelayContests: number;
    }>;
    readonly chiSquareGoodnessOfFitStat: number;
    readonly degreesOfFreedom: number;
  };
  readonly portfolioSection: PortfolioExplanationFactSheet;
  readonly strategyComparisonSection: readonly StrategyProfileComparisonItem[];
  readonly structuredSections: StructuredExplanationSections;
  readonly narrativeReportMarkdown: string;
  readonly traceability: AiTraceabilityMetadata;
}

/**
 * Seção 7: Chat e Consultoria de IA Dedicada
 */
export type AiChatIntentCategory =
  | 'NUMBER_ANALYSIS_QUERY'
  | 'GAME_STRUCTURE_QUERY'
  | 'STRATEGY_COMPARISON_QUERY'
  | 'PORTFOLIO_BUDGET_QUERY'
  | 'HISTORICAL_FACT_QUERY'
  | 'PROBABILITY_SCIENTIFIC_QUERY'
  | 'BLOCKED_PREDICTION_OR_GUARANTEE_QUERY'
  | 'BLOCKED_PROMPT_INJECTION_ATTEMPT'
  | 'GENERAL_EXPLAINABLE_QUERY';

export interface AiChatMessage {
  readonly messageId: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly createdAtUtc: string;
  readonly intentCategory?: AiChatIntentCategory;
  readonly structuredSections?: StructuredExplanationSections;
  readonly referencedNumbers?: readonly number[];
  readonly referencedContestNumbers?: readonly number[];
  readonly traceability?: AiTraceabilityMetadata;
}

export interface AiConversationThread {
  readonly conversationId: string;
  readonly userId: string;
  readonly title: string;
  readonly contestNumber: number;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
  readonly messages: readonly AiChatMessage[];
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
}

export interface AiChatResponse {
  readonly explanationType: 'CHAT';
  readonly conversationId: string;
  readonly userMessage: AiChatMessage;
  readonly assistantMessage: AiChatMessage;
  readonly detectedIntent: AiChatIntentCategory;
  readonly structuredSections: StructuredExplanationSections;
  readonly conversationSummary: {
    readonly conversationId: string;
    readonly title: string;
    readonly messagesCount: number;
    readonly updatedAtUtc: string;
  };
  readonly traceability: AiTraceabilityMetadata;
}

export interface GeminiIntegrationReadinessReport {
  readonly sdkPackage: '@google/genai';
  readonly sdkInstalledVersion: string;
  readonly configuredModel: string;
  readonly apiKeyConfigured: boolean;
  readonly serverSideOnly: true;
  readonly liveCallExecuted: false;
  readonly readinessStatus:
    | 'READY_WITH_SERVER_CREDENTIALS'
    | 'DEMO_GROUNDED_MODE_NO_CREDENTIALS';
  readonly controls: {
    readonly timeoutMs: number;
    readonly maxRetries: number;
    readonly rateLimitPerMinutePerUser: number;
    readonly maxDailyTokenBudget: number;
    readonly postGenerationSafetyValidator: 'AiResponseValidator_10_Criteria';
  };
}

/**
 * Seção 11: Diagnóstico do Serviço de IA (`GET /api/ai/health`)
 */
export interface AiHealthStatusResponse {
  readonly status: 'OPERATIONAL';
  readonly aiEngineVersion: typeof PHASE6_AI_ENGINE_VERSION;
  readonly aiPolicyVersion: typeof PHASE6_AI_POLICY_VERSION;
  readonly statisticalEngineVersion: typeof STATISTICAL_ENGINE_VERSION;
  readonly combinatorialEngineVersion: typeof PHASE5_ENGINE_VERSION;
  readonly providerStatus: AiProviderStatus;
  readonly externalProviderConnected: boolean;
  readonly configuredProviderId: 'GOOGLE_GENAI_GEMINI' | 'GROUNDED_DETERMINISTIC_EXPLAINER';
  readonly configuredModelId: string;
  readonly providerDisclosure: string;
  readonly persistenceBackend?: 'CLOUD_FIRESTORE_MULTI_INSTANCE' | 'LOCAL_HMAC_ATOMIC_STORE';
  readonly geminiReadiness?: GeminiIntegrationReadinessReport;
  readonly snapshotMetadata: {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly totalContestsAnalyzed: number;
    readonly firstContestNumber: number | null;
    readonly lastContestNumber: number | null;
    readonly classifierVersion: string;
    readonly parameterHash: string;
  };
  readonly costAndRateControl: {
    readonly rateLimitMaxRequestsPerMinutePerUser: number;
    readonly requestTimeoutMs: number;
    readonly maxRetries: number;
    readonly maxDailyTokenBudget: number;
    readonly usedTokensInCurrentWindow: number;
    readonly remainingTokenBudget: number;
    readonly totalRequestsProcessed: number;
    readonly totalExternalProviderCalls: number;
    readonly totalGroundedDeterministicCalls: number;
    readonly totalBlockedPromptInjections: number;
  };
  readonly mathematicalInvariants: {
    readonly totalCombinationsC60_6: typeof MEGA_SENA_TOTAL_COMBINATIONS;
    readonly singleGameProbabilityFraction: typeof MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION;
  };
  readonly scientificDisclaimer: string;
}

/**
 * Seção 13: Registro Auditável de Explicação de IA
 */
export interface AiAuditRecord {
  readonly auditId: string;
  readonly requestId: string;
  readonly userId: string;
  readonly timestampUtc: string;
  readonly explanationType: AiExplanationType;
  readonly contestNumber: number;
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
  readonly statisticalEngineVersion: string;
  readonly combinatorialEngineVersion: string;
  readonly aiEngineVersion: string;
  readonly aiPolicyVersion: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly externalProviderConnected: boolean;
  readonly requestStatus: AiRequestExecutionStatus;
  readonly safetyValidationPassed: boolean;
  readonly violationsCorrectedCount: number;
  readonly minimizedContextSummary: string;
  readonly recordIntegritySha256: string;
}

export interface GroundedAiContext {
  readonly contestNumber: number;
  readonly snapshotId: string;
  readonly inputHistoryHash: string;
  readonly statisticalEngineVersion: string;
  readonly classifierVersion: string;
  readonly parameterHash: string;
  readonly combinatorialEngineVersion: string;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly firstDrawDate: string | null;
  readonly lastDrawDate: string | null;
  readonly expectedOccurrencesPerNumberAll: number;
  readonly hotNumbers: readonly number[];
  readonly intermediateNumbers: readonly number[];
  readonly coldNumbers: readonly number[];
  readonly chiSquareGoodnessOfFitStat: number;
  readonly degreesOfFreedom: number;
  readonly allowPrivatePortfolioContext: boolean;
  readonly userId: string;
  readonly portfolioSummary: PortfolioExplanationFactSheet | null;
}

export type { CombinatorialFilterCriteria };

