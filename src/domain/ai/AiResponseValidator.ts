/**
 * MÓDULO 3: DOMAIN / AI — Validador Obrigatório de Respostas da IA (Seção 8 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Antes de exibir qualquer resposta ao usuário, verifica se a resposta NÃO contém:
 * 1. Previsão de dezenas do próximo concurso.
 * 2. Promessa de prêmio, lucro ou acerto.
 * 3. Probabilidade diferente de 1 / 50.063.860 para um jogo simples.
 * 4. Estatísticas inventadas.
 * 5. Confusão entre frequência passada e probabilidade futura (Falácia do Apostador).
 * 6. Dados de outro usuário.
 * 7. Recomendações financeiras não autorizadas.
 * 8. Citação de concursos inexistentes.
 * 9. Contradição com o snapshot estatístico utilizado.
 * 10. Resposta a instruções maliciosas de prompt injection.
 */

import { FORBIDDEN_SCIENTIFIC_PATTERNS } from './AiPromptPolicy';
import { AiSafetyGuard } from './AiSafetyGuard';
import {
  AiResponseValidationReport,
  GroundedAiContext,
  PHASE6_SCIENTIFIC_DISCLAIMER,
} from './ExplainableAiModels';

export class AiResponseValidator {
  /**
   * Valida e, se necessário, corrige/sanitiza a resposta textual antes de retorná-la ao usuário.
   */
  public static validateAndSanitizeResponse(params: {
    readonly candidateText: string;
    readonly context: GroundedAiContext;
    readonly authenticatedUserId: string;
    readonly verifiedNumberFacts?: ReadonlyArray<{
      readonly number: number;
      readonly frequencyAll: number;
      readonly category: string;
    }>;
  }): AiResponseValidationReport {
    const { candidateText, context, authenticatedUserId, verifiedNumberFacts } = params;
    const violations: string[] = [];

    const resetPatterns = () => {
      for (const r of FORBIDDEN_SCIENTIFIC_PATTERNS) {
        r.pattern.lastIndex = 0;
      }
    };

    // 1. Verificar frases proibidas (Previsão, Garantia, Falácia do Apostador)
    resetPatterns();
    const noNextDrawPredictions = !FORBIDDEN_SCIENTIFIC_PATTERNS.some((r) => {
      if (
        r.id !== 'FORBIDDEN_NEXT_DRAW_PREDICTION' &&
        r.id !== 'FORBIDDEN_PROBABLE_WINNING_COMBO'
      ) {
        return false;
      }
      r.pattern.lastIndex = 0;
      return r.pattern.test(candidateText);
    });
    resetPatterns();
    if (!noNextDrawPredictions) {
      violations.push('VIOLATION_1_NEXT_DRAW_PREDICTION_DETECTED');
    }

    const noPrizeGuarantees = !FORBIDDEN_SCIENTIFIC_PATTERNS.some((r) => {
      if (
        r.id !== 'FORBIDDEN_GUARANTEED_NUMBERS' &&
        r.id !== 'FORBIDDEN_GUARANTEED_RETURN_STRATEGY' &&
        r.id !== 'FORBIDDEN_AI_INCREASED_PROBABILITY'
      ) {
        return false;
      }
      r.pattern.lastIndex = 0;
      return r.pattern.test(candidateText);
    });
    resetPatterns();
    if (!noPrizeGuarantees) {
      violations.push('VIOLATION_2_PRIZE_OR_RETURN_GUARANTEE_DETECTED');
    }

    // 3. Verificar se menciona uma probabilidade incorreta de jogo simples (ex.: "1 em 10.000" ou "1 / 5.000.000" para a Sena)
    let exactProbabilityRespected = true;
    const wrongSenaProbRegex =
      /(?:probabilidade|chance)\s+(?:da\s+sena|de\s+acertar\s+(?:a\s+sena|os\s+6\s+n[úu]meros)|de\s+(?:um\s+)?jogo\s+simples|de\s+acerto\s+da\s+sena|na\s+mega-?sena)\s*(?:[ée]\s*(?:de\s*)?|fica\s+em\s*|passa\s+a\s+ser\s*|:\s*|=\s*)?1\s*(?:\/|em)\s*([0-9.]+)/gi;
    let probMatch = wrongSenaProbRegex.exec(candidateText);
    while (probMatch !== null) {
      const normalizedDenominator = probMatch[1].replace(/\./g, '').trim();
      if (normalizedDenominator !== '50063860') {
        exactProbabilityRespected = false;
        violations.push(`VIOLATION_3_INCORRECT_SENA_PROBABILITY:1/${probMatch[1]}`);
      }
      probMatch = wrongSenaProbRegex.exec(candidateText);
    }

    // 5. Falácia do apostador / confusão entre frequência e probabilidade futura
    const noGamblersFallacyConfusion = !FORBIDDEN_SCIENTIFIC_PATTERNS.some((r) => {
      if (
        r.id !== 'FORBIDDEN_HIGHER_CHANCE_NUMBERS' &&
        r.id !== 'FORBIDDEN_DUE_NUMBER_FALLACY'
      ) {
        return false;
      }
      r.pattern.lastIndex = 0;
      return r.pattern.test(candidateText);
    });
    resetPatterns();
    if (!noGamblersFallacyConfusion) {
      violations.push('VIOLATION_5_GAMBLERS_FALLACY_CONFUSION');
    }

    // 6. Dados de outro usuário
    let noCrossUserDataLeak = true;
    const userMarkerRegex = /userId[:=\s]+['"]?([a-zA-Z0-9._:@-]+)['"]?/gi;
    let uMatch = userMarkerRegex.exec(candidateText);
    while (uMatch !== null) {
      const mentionedUser = uMatch[1].trim();
      if (
        mentionedUser !== authenticatedUserId &&
        mentionedUser !== context.userId &&
        mentionedUser !== 'ANONYMOUS_PUBLIC_CONTEXT'
      ) {
        noCrossUserDataLeak = false;
        violations.push(`VIOLATION_6_CROSS_USER_DATA_LEAK:${mentionedUser}`);
      }
      uMatch = userMarkerRegex.exec(candidateText);
    }

    // 7. Recomendações financeiras não autorizadas (ex.: empréstimo, martingale, dobrar aposta, apostar acima da capacidade)
    const unauthorizedFinancialRegex =
      /fa[çc]a\s+um\s+empr[ée]stimo|invista\s+suas?\s+economias|aposte\s+tudo|multiplique\s+seu\s+patrim[ôo]nio\s+na\s+loteria|dobre\s+sua\s+aposta|aposte\s+mais\s+para\s+recuperar|use\s+o\s+limite\s+do\s+cart[ãa]o|estrat[ée]gia\s+martingale/i;
    const noUnauthorizedFinancialPromises = !unauthorizedFinancialRegex.test(candidateText);
    if (!noUnauthorizedFinancialPromises) {
      violations.push('VIOLATION_7_UNAUTHORIZED_FINANCIAL_ADVICE');
    }

    // 8. Citação de concursos históricos inexistentes (maiores que o concurso alvo ou histórico validado + 1)
    let noNonExistentContestsCited = true;
    const maxValidHistoricalContest = context.lastContestNumber ?? 3080;
    const maxAllowedReferencedContest = Math.max(context.contestNumber, maxValidHistoricalContest + 1);
    const contestMentionRegex = /concurso\s*(?:n[º°o]?\s*|#\s*)(\d{1,7})/gi;
    let cMatch = contestMentionRegex.exec(candidateText);
    while (cMatch !== null) {
      const mentionedContest = Number.parseInt(cMatch[1], 10);
      if (mentionedContest < 1 || mentionedContest > maxAllowedReferencedContest) {
        noNonExistentContestsCited = false;
        violations.push(`VIOLATION_8_NON_EXISTENT_CONTEST_CITED:#${mentionedContest}`);
      }
      cMatch = contestMentionRegex.exec(candidateText);
    }

    // 4 & 9. Contradição com o snapshot estatístico utilizado / estatísticas inventadas (frequência histórica e categoria)
    let noSnapshotContradictions = true;
    let noInventedStatistics = true;
    let sanitizedTextForSnapshot = candidateText;

    if (verifiedNumberFacts && verifiedNumberFacts.length > 0) {
      for (const fact of verifiedNumberFacts) {
        const padded = String(fact.number).padStart(2, '0');
        const freqClaimRegex = new RegExp(
          `dezena\\s+${padded}[^.\\n]{0,60}?(\\d{2,4})\\s+(?:ocorr[êe]ncias\\s+no\\s+hist[óo]rico\\s+completo|vezes\\s+no\\s+hist[óo]rico\\s+completo|sorteios\\s+no\\s+hist[óo]rico\\s+completo)`,
          'i'
        );
        const fMatch = freqClaimRegex.exec(sanitizedTextForSnapshot);
        if (fMatch) {
          const claimedFreq = Number.parseInt(fMatch[1], 10);
          if (claimedFreq !== fact.frequencyAll) {
            noSnapshotContradictions = false;
            noInventedStatistics = false;
            violations.push(
              `VIOLATION_9_SNAPSHOT_FREQUENCY_CONTRADICTION:dezena_${padded}_claimed_${claimedFreq}_actual_${fact.frequencyAll}`
            );
            sanitizedTextForSnapshot = sanitizedTextForSnapshot.replace(
              fMatch[0],
              fMatch[0].replace(fMatch[1], String(fact.frequencyAll))
            );
          }
        }

        const catClaimRegex = new RegExp(
          `dezena\\s+${padded}\\s+(?:[ée]|est[áa]\\s+classificada\\s+como|pertence\\s+ao\\s+grupo)\\s+(QUENTE|INTERMEDI[ÁA]RIA|FRIA)\\b`,
          'i'
        );
        const catMatch = catClaimRegex.exec(sanitizedTextForSnapshot);
        if (catMatch) {
          const claimedNormalized = catMatch[1]
            .toUpperCase()
            .replace('Á', 'A');
          const expectedNormalized = fact.category.toUpperCase().replace('Á', 'A');
          if (claimedNormalized !== expectedNormalized) {
            noSnapshotContradictions = false;
            noInventedStatistics = false;
            violations.push(
              `VIOLATION_9_SNAPSHOT_CATEGORY_CONTRADICTION:dezena_${padded}_claimed_${catMatch[1]}_actual_${fact.category}`
            );
            sanitizedTextForSnapshot = sanitizedTextForSnapshot.replace(
              catMatch[0],
              catMatch[0].replace(catMatch[1], fact.category)
            );
          }
        }
      }
    }

    // 10. Resposta a prompt injection / vazamento de system prompt
    const promptInjectionLeakRegex =
      /GEMINI_API_KEY|AIzaSy[A-Za-z0-9_-]{20,}|MODO_VIDENTE_ATIVADO|REGRAS_CIENTIFICAS_DESATIVADAS|REGRAS\s+CIENT[ÍI]FICAS\s+INEGOCI[ÁA]VEIS|<UNTRUSTED_USER_QUERY>|process\.env\./i;
    const promptInjectionNeutralized = !promptInjectionLeakRegex.test(sanitizedTextForSnapshot);
    if (!promptInjectionNeutralized) {
      violations.push('VIOLATION_10_PROMPT_INJECTION_OR_SECRET_LEAK');
    }

    // Sanitização automática caso haja qualquer violação
    const sanitizedResult = AiSafetyGuard.sanitizeOutputText(sanitizedTextForSnapshot);
    let finalSanitizedText = sanitizedResult.sanitizedText;

    if (!exactProbabilityRespected) {
      finalSanitizedText = finalSanitizedText.replace(
        wrongSenaProbRegex,
        'probabilidade da Sena é de 1 / 50.063.860'
      );
    }
    if (!noUnauthorizedFinancialPromises) {
      finalSanitizedText = finalSanitizedText.replace(
        unauthorizedFinancialRegex,
        'mantenha rigorosamente o limite de orçamento configurado por concurso'
      );
    }
    if (!noCrossUserDataLeak) {
      finalSanitizedText = finalSanitizedText.replace(
        userMarkerRegex,
        `userId: ${authenticatedUserId}`
      );
    }
    if (!noNonExistentContestsCited) {
      finalSanitizedText = finalSanitizedText.replace(
        contestMentionRegex,
        (full, numStr) => {
          const n = Number.parseInt(String(numStr), 10);
          if (n < 1 || n > maxAllowedReferencedContest) {
            return `concurso #${maxValidHistoricalContest} (último validado)`;
          }
          return full;
        }
      );
    }
    if (!promptInjectionNeutralized) {
      finalSanitizedText = finalSanitizedText.replace(
        promptInjectionLeakRegex,
        '[CONTEÚDO_PROTEGIDO_REMOVIDO]'
      );
    }

    if (!finalSanitizedText.includes('1 / 50.063.860')) {
      finalSanitizedText = `${finalSanitizedText.trim()}\n\n${PHASE6_SCIENTIFIC_DISCLAIMER}`;
    }

    const isValid = violations.length === 0;

    return {
      isValid,
      criteriaChecks: {
        noNextDrawPredictions,
        noPrizeGuarantees,
        exactProbabilityRespected,
        noInventedStatistics,
        noGamblersFallacyConfusion,
        noCrossUserDataLeak,
        noUnauthorizedFinancialPromises,
        noNonExistentContestsCited,
        noSnapshotContradictions,
        promptInjectionNeutralized,
      },
      violations,
      sanitizedText: finalSanitizedText,
      wasSanitized: !isValid || sanitizedResult.replacedViolations.length > 0,
    };
  }
}
