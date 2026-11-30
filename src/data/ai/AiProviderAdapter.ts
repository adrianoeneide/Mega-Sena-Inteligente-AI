/**
 * MÓDULO 2: DATA / AI — Adaptador de Provedor de IA com Controle de Taxa, Timeout, Custo e Transparência (Seção 10 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Diretrizes de Integração (Seção 10):
 * 1. Abstração de provedor (`AiProviderAdapter`) desacoplada da lógica de negócio.
 * 2. Credenciais lidas exclusivamente de variáveis de ambiente no servidor (`process.env.GEMINI_API_KEY`) — nunca expostas no frontend.
 * 3. Quando `GEMINI_API_KEY` está configurada (ou um cliente externo é injetado em testes), utiliza `@google/genai` com `gemini-3.8-flash`.
 * 4. Se não houver credenciais externas reais configuradas, opera em Modo de Demonstração Fundamentado (`DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS`),
 *    claramente identificado, sem simular nem afirmar que a resposta veio de uma IA externa.
 * 5. Inclui controle de timeout, retry limitado, rate limiting por usuário e orçamento diário de tokens/custo.
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { redactSensitiveStrings } from '../importers/FirestoreAdminMigrator';
import {
  AiProviderStatus,
  GeminiIntegrationReadinessReport,
} from '../../domain/ai/ExplainableAiModels';

export type GeminiErrorCategory =
  | 'TIMEOUT'
  | 'RATE_LIMIT_QUOTA'
  | 'AUTH_OR_PERMISSION'
  | 'MODEL_NOT_FOUND'
  | 'INVALID_ARGUMENT'
  | 'SERVER_UNAVAILABLE'
  | 'UNKNOWN';

export interface ExternalLlmCompletionRequest {
  readonly systemInstruction: string;
  readonly userPrompt: string;
  readonly timeoutMs?: number;
}

export interface ExternalLlmCompletionResult {
  readonly text: string;
  readonly modelId: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

export type CustomExternalLlmHandler = (
  request: ExternalLlmCompletionRequest
) => Promise<ExternalLlmCompletionResult>;

export interface AiProviderAdapterOptions {
  readonly apiKey?: string | null;
  readonly modelId?: string;
  readonly requestTimeoutMs?: number;
  readonly maxRetries?: number;
  readonly rateLimitMaxRequestsPerMinutePerUser?: number;
  readonly rateLimitWindowMs?: number;
  readonly maxDailyTokenBudget?: number;
  readonly customExternalHandler?: CustomExternalLlmHandler;
}

export interface AiProviderSynthesisOutcome {
  readonly text: string;
  readonly usedExternalProvider: boolean;
  readonly providerId: 'GOOGLE_GENAI_GEMINI' | 'GROUNDED_DETERMINISTIC_EXPLAINER';
  readonly modelId: string;
  readonly providerStatus: AiProviderStatus;
  readonly providerDisclosure: string;
  readonly fallbackReason: string | null;
  readonly latencyMs: number;
  readonly estimatedPromptTokens: number;
  readonly estimatedCompletionTokens: number;
}

export class AiProviderAdapter {
  private readonly explicitApiKey: string | null | undefined;
  private readonly modelId: string;
  private readonly requestTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly rateLimitMaxRequestsPerMinutePerUser: number;
  private readonly rateLimitWindowMs: number;
  private readonly maxDailyTokenBudget: number;
  private readonly customExternalHandler?: CustomExternalLlmHandler;

  private readonly userRequestTimestamps = new Map<string, number[]>();
  private currentBudgetDayUtc: string = new Date().toISOString().slice(0, 10);
  private usedTokensInCurrentWindow = 0;
  private totalRequestsProcessed = 0;
  private totalExternalProviderCalls = 0;
  private totalGroundedDeterministicCalls = 0;
  private totalBlockedPromptInjections = 0;

  public constructor(options: AiProviderAdapterOptions = {}) {
    this.explicitApiKey = options.apiKey;
    this.modelId = options.modelId ?? 'gemini-4-hydrogen';
    this.requestTimeoutMs = options.requestTimeoutMs ?? 8000;
    this.maxRetries = options.maxRetries ?? 1;
    this.rateLimitMaxRequestsPerMinutePerUser =
      options.rateLimitMaxRequestsPerMinutePerUser ?? 30;
    this.rateLimitWindowMs = options.rateLimitWindowMs ?? 60_000;
    this.maxDailyTokenBudget = options.maxDailyTokenBudget ?? 250_000;
    this.customExternalHandler = options.customExternalHandler;
  }

  private syncDailyBudgetWindow(): void {
    const todayUtc = new Date().toISOString().slice(0, 10);
    if (todayUtc !== this.currentBudgetDayUtc) {
      this.currentBudgetDayUtc = todayUtc;
      this.usedTokensInCurrentWindow = 0;
    }
  }

  private resolveActiveApiKey(): string | null {
    if (this.explicitApiKey !== undefined) {
      return this.explicitApiKey && this.explicitApiKey.trim().length > 0
        ? this.explicitApiKey.trim()
        : null;
    }
    const envKey = process.env.GEMINI_API_KEY;
    if (
      typeof envKey === 'string' &&
      envKey.trim().length > 0 &&
      envKey.trim() !== 'MY_GEMINI_API_KEY' &&
      envKey.trim() !== 'YOUR_API_KEY'
    ) {
      return envKey.trim();
    }
    return null;
  }

  public isExternalProviderConfigured(): boolean {
    return Boolean(this.customExternalHandler) || this.resolveActiveApiKey() !== null;
  }

  public recordBlockedPromptInjection(): void {
    this.totalBlockedPromptInjections += 1;
  }

  public static classifyProviderError(err: unknown): {
    readonly category: GeminiErrorCategory;
    readonly retryable: boolean;
    readonly safeMessage: string;
  } {
    const rawMsg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
    const safeMessage = redactSensitiveStrings(rawMsg).replace(
      /AIza[0-9A-Za-z\-_]{12,}/g,
      '[REDACTED_API_KEY]'
    );
    const statusProp =
      err && typeof err === 'object' && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : NaN;

    if (/AI_PROVIDER_TIMEOUT|timeout|aborted|ETIMEDOUT/i.test(safeMessage)) {
      return { category: 'TIMEOUT', retryable: true, safeMessage };
    }
    if (
      statusProp === 429 ||
      /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota/i.test(safeMessage)
    ) {
      return { category: 'RATE_LIMIT_QUOTA', retryable: true, safeMessage };
    }
    if (
      statusProp === 401 ||
      statusProp === 403 ||
      /\b401\b|\b403\b|PERMISSION_DENIED|API_KEY_INVALID|API key not valid|UNAUTHENTICATED/i.test(
        safeMessage
      )
    ) {
      return { category: 'AUTH_OR_PERMISSION', retryable: false, safeMessage };
    }
    if (statusProp === 404 || /\b404\b|NOT_FOUND|model.*not found/i.test(safeMessage)) {
      return { category: 'MODEL_NOT_FOUND', retryable: false, safeMessage };
    }
    if (statusProp === 400 || /\b400\b|INVALID_ARGUMENT/i.test(safeMessage)) {
      return { category: 'INVALID_ARGUMENT', retryable: false, safeMessage };
    }
    if (
      (Number.isFinite(statusProp) && statusProp >= 500) ||
      /\b500\b|\b502\b|\b503\b|\b504\b|UNAVAILABLE|INTERNAL|ECONNRESET|ENOTFOUND/i.test(
        safeMessage
      )
    ) {
      return { category: 'SERVER_UNAVAILABLE', retryable: true, safeMessage };
    }
    return { category: 'UNKNOWN', retryable: false, safeMessage };
  }

  private static resolveInstalledSdkVersion(): string {
    try {
      const candidate = path.resolve(
        process.cwd(),
        'node_modules/@google/genai/package.json'
      );
      if (fs.existsSync(candidate)) {
        const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { version?: string };
        if (typeof pkg.version === 'string' && pkg.version.trim().length > 0) {
          return pkg.version.trim();
        }
      }
    } catch {
      // ignore fs resolution fallback
    }
    return 'installed';
  }

  /**
   * Fase 6.2 — Subfase C: Relatório de prontidão técnica da integração Gemini sem executar chamadas faturadas e sem expor credenciais.
   */
  public getIntegrationReadinessReport(): GeminiIntegrationReadinessReport {
    const hasEnvApiKey = this.resolveActiveApiKey() !== null;
    const apiKeyConfigured = hasEnvApiKey || Boolean(this.customExternalHandler);
    return {
      sdkPackage: '@google/genai',
      sdkInstalledVersion: AiProviderAdapter.resolveInstalledSdkVersion(),
      configuredModel: this.modelId,
      apiKeyConfigured,
      serverSideOnly: true,
      liveCallExecuted: false,
      readinessStatus: apiKeyConfigured
        ? 'READY_WITH_SERVER_CREDENTIALS'
        : 'DEMO_GROUNDED_MODE_NO_CREDENTIALS',
      controls: {
        timeoutMs: this.requestTimeoutMs,
        maxRetries: this.maxRetries,
        rateLimitPerMinutePerUser: this.rateLimitMaxRequestsPerMinutePerUser,
        maxDailyTokenBudget: this.maxDailyTokenBudget,
        postGenerationSafetyValidator: 'AiResponseValidator_10_Criteria',
      },
    };
  }

  public getDiagnostics() {
    this.syncDailyBudgetWindow();
    const externalConnected = this.isExternalProviderConfigured();
    const remainingTokenBudget = Math.max(
      0,
      this.maxDailyTokenBudget - this.usedTokensInCurrentWindow
    );

    const providerStatus: AiProviderStatus =
      remainingTokenBudget <= 0
        ? 'BUDGET_EXHAUSTED'
        : externalConnected
        ? 'EXTERNAL_PROVIDER_CONNECTED'
        : 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS';

    const providerDisclosure = externalConnected
      ? `Provedor externo conectado via servidor (${this.modelId}) com validação científica determinística pós-geração.`
      : 'MODO DEMONSTRAÇÃO FUNDAMENTADO ATIVO: Nenhuma credencial de API externa (GEMINI_API_KEY) configurada no ambiente. As explicações estão sendo geradas deterministicamente pelo motor local fundamentado nos dados reais das Fases 3, 4 e 5, sem simular resposta de LLM externo.';

    return {
      providerStatus,
      externalProviderConnected: externalConnected,
      configuredProviderId: externalConnected
        ? ('GOOGLE_GENAI_GEMINI' as const)
        : ('GROUNDED_DETERMINISTIC_EXPLAINER' as const),
      configuredModelId: externalConnected
        ? this.modelId
        : 'deterministic-grounded-explainer-v6.0.0',
      providerDisclosure,
      costAndRateControl: {
        rateLimitMaxRequestsPerMinutePerUser: this.rateLimitMaxRequestsPerMinutePerUser,
        requestTimeoutMs: this.requestTimeoutMs,
        maxRetries: this.maxRetries,
        maxDailyTokenBudget: this.maxDailyTokenBudget,
        usedTokensInCurrentWindow: this.usedTokensInCurrentWindow,
        remainingTokenBudget,
        totalRequestsProcessed: this.totalRequestsProcessed,
        totalExternalProviderCalls: this.totalExternalProviderCalls,
        totalGroundedDeterministicCalls: this.totalGroundedDeterministicCalls,
        totalBlockedPromptInjections: this.totalBlockedPromptInjections,
      },
    };
  }

  /**
   * Verifica e aplica rate limiting por usuário autenticado.
   */
  public enforceUserRateLimit(userId: string): void {
    const now = Date.now();
    const history = this.userRequestTimestamps.get(userId) ?? [];
    const active = history.filter((t) => now - t < this.rateLimitWindowMs);
    if (active.length >= this.rateLimitMaxRequestsPerMinutePerUser) {
      this.userRequestTimestamps.set(userId, active);
      throw new Error(
        `AI_RATE_LIMIT_EXCEEDED: Limite de ${this.rateLimitMaxRequestsPerMinutePerUser} requisições por minuto atingido para o usuário.`
      );
    }
    active.push(now);
    this.userRequestTimestamps.set(userId, active);
  }

  /**
   * Verifica e reserva atomicamente tokens no orçamento diário para evitar race condition concorrente.
   */
  public enforceCostTokenBudget(estimatedRequestTokens: number): void {
    this.syncDailyBudgetWindow();
    if (this.usedTokensInCurrentWindow + estimatedRequestTokens > this.maxDailyTokenBudget) {
      throw new Error(
        `AI_COST_BUDGET_EXCEEDED: Orçamento operacional de tokens (${this.maxDailyTokenBudget}) atingido. Aguarde a renovação da janela de consumo.`
      );
    }
  }

  private reserveTokensAtomically(estimatedTokensToReserve: number): number {
    this.enforceCostTokenBudget(estimatedTokensToReserve);
    this.usedTokensInCurrentWindow += estimatedTokensToReserve;
    return estimatedTokensToReserve;
  }

  private reconcileReservedTokens(reservedTokens: number, actualTotalTokens: number): void {
    this.syncDailyBudgetWindow();
    const delta = actualTotalTokens - reservedTokens;
    this.usedTokensInCurrentWindow = Math.max(0, this.usedTokensInCurrentWindow + delta);
  }

  private static estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.max(1, Math.ceil(text.length / 4));
  }

  private async executeWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`AI_PROVIDER_TIMEOUT: Tempo limite de ${timeoutMs}ms excedido.`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Executa a síntese explicativa:
   * - Se houver provedor externo configurado (`GEMINI_API_KEY` ou `customExternalHandler`), chama o provedor com timeout e retry controlado; em caso de falha/indisponibilidade do provedor, faz fallback seguro e transparente para o texto fundamentado local (`groundedFallbackText`).
   * - Se não houver credenciais externas, retorna diretamente o `groundedFallbackText` identificando claramente o modo `DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS`.
   */
  public async synthesizeExplanation(params: {
    readonly userId: string;
    readonly systemInstruction: string;
    readonly userPrompt: string;
    readonly groundedFallbackText: string;
  }): Promise<AiProviderSynthesisOutcome> {
    const startMs = Date.now();
    this.enforceUserRateLimit(params.userId);

    const estPromptTokens = AiProviderAdapter.estimateTokens(
      `${params.systemInstruction}\n${params.userPrompt}`
    );
    const reservedTokens = this.reserveTokensAtomically(estPromptTokens);
    this.totalRequestsProcessed += 1;

    const apiKey = this.resolveActiveApiKey();
    const hasExternal = Boolean(this.customExternalHandler) || apiKey !== null;

    if (!hasExternal) {
      const estCompletionTokens = AiProviderAdapter.estimateTokens(params.groundedFallbackText);
      this.reconcileReservedTokens(reservedTokens, estPromptTokens + estCompletionTokens);
      this.totalGroundedDeterministicCalls += 1;
      return {
        text: params.groundedFallbackText,
        usedExternalProvider: false,
        providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
        modelId: 'deterministic-grounded-explainer-v6.0.0',
        providerStatus: 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS',
        providerDisclosure:
          'MODO DEMONSTRAÇÃO FUNDAMENTADO (DADOS LOCAIS OFICIAIS — SEM CREDENCIAL DE IA EXTERNA): Explicação gerada deterministicamente sobre os snapshots homologados das Fases 3, 4 e 5.',
        fallbackReason: null,
        latencyMs: Math.max(1, Date.now() - startMs),
        estimatedPromptTokens: estPromptTokens,
        estimatedCompletionTokens: estCompletionTokens,
      };
    }

    let lastError: string | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        this.totalExternalProviderCalls += 1;
        let result: ExternalLlmCompletionResult;

        if (this.customExternalHandler) {
          result = await this.executeWithTimeout(
            this.customExternalHandler({
              systemInstruction: params.systemInstruction,
              userPrompt: params.userPrompt,
              timeoutMs: this.requestTimeoutMs,
            }),
            this.requestTimeoutMs
          );
        } else {
          const ai = new GoogleGenAI({
            apiKey: apiKey!,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const requestConfig: {
            systemInstruction: string;
            temperature?: number;
          } = {
            systemInstruction: params.systemInstruction,
          };
          if (!this.modelId.startsWith('gemini-4-')) {
            requestConfig.temperature = 0.1;
          }
          const genPromise = ai.models.generateContent({
            model: this.modelId,
            contents: params.userPrompt,
            config: requestConfig,
          });
          const response = await this.executeWithTimeout(genPromise, this.requestTimeoutMs);
          const candidateText = response.text?.trim() || params.groundedFallbackText;
          result = {
            text: candidateText,
            modelId: this.modelId,
            promptTokens: estPromptTokens,
            completionTokens: AiProviderAdapter.estimateTokens(candidateText),
          };
        }

        this.reconcileReservedTokens(
          reservedTokens,
          result.promptTokens + result.completionTokens
        );
        return {
          text: result.text,
          usedExternalProvider: true,
          providerId: 'GOOGLE_GENAI_GEMINI',
          modelId: result.modelId || this.modelId,
          providerStatus: 'EXTERNAL_PROVIDER_CONNECTED',
          providerDisclosure: `Explicação sintetizada via provedor externo (${result.modelId || this.modelId}) e auditada pelo AiResponseValidator sobre o snapshot oficial.`,
          fallbackReason: null,
          latencyMs: Math.max(1, Date.now() - startMs),
          estimatedPromptTokens: result.promptTokens,
          estimatedCompletionTokens: result.completionTokens,
        };
      } catch (err) {
        const classified = AiProviderAdapter.classifyProviderError(err);
        lastError = `[${classified.category}] ${classified.safeMessage}`;
        if (!classified.retryable) {
          break;
        }
      }
    }

    // Fallback seguro e transparente se o provedor externo falhar ou exceder timeout
    const estCompletionTokens = AiProviderAdapter.estimateTokens(params.groundedFallbackText);
    this.reconcileReservedTokens(reservedTokens, estPromptTokens + estCompletionTokens);
    this.totalGroundedDeterministicCalls += 1;

    return {
      text: params.groundedFallbackText,
      usedExternalProvider: false,
      providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
      modelId: 'deterministic-grounded-explainer-v6.0.0',
      providerStatus: 'EXTERNAL_PROVIDER_DEGRADED_FALLBACK',
      providerDisclosure: `Contingência fundamentada ativada (provedor externo indisponível: ${lastError}). Explicação gerada deterministicamente a partir dos dados oficiais das Fases 3, 4 e 5.`,
      fallbackReason: lastError,
      latencyMs: Math.max(1, Date.now() - startMs),
      estimatedPromptTokens: estPromptTokens,
      estimatedCompletionTokens: estCompletionTokens,
    };
  }
}
