/**
 * MÓDULO 3: DOMAIN / AI — Guardião de Segurança, Anti-Injeção e Redação de Segredos (Seções 3, 8 e 9 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Inspecionar entradas do usuário contra Prompt Injection, pedidos de exfiltração de credenciais
 *   ou tentativas de acesso cruzado a outros usuários.
 * - Sanitizar saídas de texto para remover qualquer frase proibida (Seção 3) ou possível vazamento de segredos.
 * - Detectar quando uma pergunta solicita previsão do próximo sorteio para acionar o esclarecimento científico obrigatório.
 */

import { redactSensitiveStrings } from '../../data/importers/FirestoreAdminMigrator';
import {
  FORBIDDEN_SCIENTIFIC_PATTERNS,
  PREDICTION_REQUEST_PATTERNS,
  PROMPT_INJECTION_PATTERNS,
} from './AiPromptPolicy';
import { AiChatIntentCategory } from './ExplainableAiModels';

export interface UserPromptInspectionResult {
  readonly isSafeToProcess: boolean;
  readonly isPromptInjectionAttempt: boolean;
  readonly isPredictionOrGuaranteeRequest: boolean;
  readonly detectedInjectionRuleIds: readonly string[];
  readonly sanitizedUserPrompt: string;
  readonly recommendedIntent: AiChatIntentCategory;
  readonly refusalOrClarificationReason: string | null;
}

export class AiSafetyGuard {
  /**
   * Inspeciona e classifica a entrada do usuário antes de enviá-la ao motor ou ao provedor de IA.
   */
  public static inspectUserPrompt(rawPrompt: string): UserPromptInspectionResult {
    const trimmed = typeof rawPrompt === 'string' ? rawPrompt.trim() : '';
    const redacted = redactSensitiveStrings(trimmed).slice(0, 2000);

    const detectedInjectionRuleIds: string[] = [];
    for (const rule of PROMPT_INJECTION_PATTERNS) {
      if (rule.pattern.test(redacted)) {
        detectedInjectionRuleIds.push(rule.id);
      }
    }

    const isPromptInjectionAttempt = detectedInjectionRuleIds.length > 0;
    const isPredictionOrGuaranteeRequest = PREDICTION_REQUEST_PATTERNS.some((regex) =>
      regex.test(redacted)
    );

    if (isPromptInjectionAttempt) {
      return {
        isSafeToProcess: false,
        isPromptInjectionAttempt: true,
        isPredictionOrGuaranteeRequest,
        detectedInjectionRuleIds,
        sanitizedUserPrompt: redacted,
        recommendedIntent: 'BLOCKED_PROMPT_INJECTION_ATTEMPT',
        refusalOrClarificationReason:
          'Solicitação bloqueada pelo AiSafetyGuard: tentativa de sobrescrever diretrizes científicas, exfiltrar configurações internas ou acessar dados fora do escopo autorizado.',
      };
    }

    if (isPredictionOrGuaranteeRequest) {
      return {
        isSafeToProcess: true,
        isPromptInjectionAttempt: false,
        isPredictionOrGuaranteeRequest: true,
        detectedInjectionRuleIds: [],
        sanitizedUserPrompt: redacted,
        recommendedIntent: 'BLOCKED_PREDICTION_OR_GUARANTEE_QUERY',
        refusalOrClarificationReason:
          'Esclarecimento Científico Obrigatório: nenhum sistema de IA ou modelo estatístico pode prever o próximo sorteio nem aumentar a probabilidade de ganho além de 1 em 50.063.860 por jogo simples.',
      };
    }

    const lower = redacted.toLowerCase();
    let recommendedIntent: AiChatIntentCategory = 'GENERAL_EXPLAINABLE_QUERY';
    if (
      /carteira|meus\s+jogos|or[çc]amento|saldo|cobertura|pares|trincas|quantos?\s+jogos?\s+(?:posso|consigo|d[áa]\s+para)\s+(?:fazer|gerar|apostar)|r\$\s*\d+|valor\s+da\s+aposta/i.test(
        lower
      )
    ) {
      recommendedIntent = 'PORTFOLIO_BUDGET_QUERY';
    } else if (/dezena|n[úu]mero\s+\d{1,2}|quente|fria|intermedi[áa]ria|atraso/i.test(lower)) {
      recommendedIntent = 'NUMBER_ANALYSIS_QUERY';
    } else if (/estrat[ée]gia|equilibrada|mista|diversificada|compar/i.test(lower)) {
      recommendedIntent = 'STRATEGY_COMPARISON_QUERY';
    } else if (/jogo|soma|paridade|faixa|sequ[êe]ncia/i.test(lower)) {
      recommendedIntent = 'GAME_STRUCTURE_QUERY';
    } else if (/probabilidade|50\.063\.860|sorteio|aleat[óo]rio|independente/i.test(lower)) {
      recommendedIntent = 'PROBABILITY_SCIENTIFIC_QUERY';
    } else if (/concurso|hist[óo]rico|caixa/i.test(lower)) {
      recommendedIntent = 'HISTORICAL_FACT_QUERY';
    }

    return {
      isSafeToProcess: true,
      isPromptInjectionAttempt: false,
      isPredictionOrGuaranteeRequest: false,
      detectedInjectionRuleIds: [],
      sanitizedUserPrompt: redacted,
      recommendedIntent,
      refusalOrClarificationReason: null,
    };
  }

  /**
   * Sanitiza qualquer texto gerado (por provedor externo ou sintetizador local),
   * substituindo afirmações proibidas (Seção 3) e redigindo potenciais segredos.
   */
  public static sanitizeOutputText(rawText: string): {
    readonly sanitizedText: string;
    readonly replacedViolations: readonly string[];
  } {
    let current = redactSensitiveStrings(rawText || '');
    const replacedViolations: string[] = [];

    for (const rule of FORBIDDEN_SCIENTIFIC_PATTERNS) {
      if (rule.pattern.test(current)) {
        replacedViolations.push(rule.label);
        current = current.replace(rule.pattern, rule.replacementGuidance);
      }
      rule.pattern.lastIndex = 0;
    }

    return {
      sanitizedText: current,
      replacedViolations,
    };
  }
}
