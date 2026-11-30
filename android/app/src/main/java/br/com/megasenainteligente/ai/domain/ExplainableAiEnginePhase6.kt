package br.com.megasenainteligente.ai.domain

import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.core.MonetaryCents

/**
 * MÓDULO ANDROID NATIVO (KOTLIN) — FASE 6 / 6.2: MOTOR DE INTELIGÊNCIA ARTIFICIAL EXPLICATIVA
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1 / MEGASENA_FASE_6_2_CONTROLLED_TECHNICAL_GAP_CLOSURE_V1
 * Package: br.com.megasenainteligente.ai
 *
 * Princípios Científicos Inegociáveis (Seção 3):
 * 1. P(Sena) = 1 / 50.063.860 para qualquer jogo simples de 6 dezenas.
 * 2. Frequência passada não determina frequência futura; dezenas atrasadas não "devem" sair.
 * 3. Nenhum modelo de IA pode prever um sorteio aleatório honesto.
 * 4. Separação explícita entre: Dados Oficiais, Estatísticas Calculadas, Interpretações da IA e Limitações.
 * 5. Nenhuma chave privada (GEMINI_API_KEY) embutida no cliente Android.
 */

enum class AiExplanationTypeKt {
    NUMBER,
    GAME,
    STRATEGY_COMPARISON,
    PORTFOLIO,
    CHAT,
    REPORT
}

data class StructuredExplanationSectionsKt(
    val officialFacts: List<String>,
    val calculatedStatistics: List<String>,
    val aiInterpretation: List<String>,
    val limitationsAndUncertainties: List<String>,
    val scientificDisclaimer: String
)

data class AiTraceabilityMetadataKt(
    val requestId: String,
    val userId: String,
    val generatedAtUtc: String,
    val explanationType: AiExplanationTypeKt,
    val contestNumber: Int,
    val snapshotId: String,
    val inputHistoryHash: String,
    val statisticalEngineVersion: String = "4.0.0",
    val combinatorialEngineVersion: String = "5.0.0",
    val aiEngineVersion: String = "6.0.0",
    val aiPolicyVersion: String = "v6.0.0-SCIENTIFIC-STRICT",
    val providerId: String,
    val modelId: String,
    val externalProviderConnected: Boolean,
    val safetyValidationPassed: Boolean
)

data class AiPromptInspectionResultKt(
    val isSafeToProcess: Boolean,
    val blockedReason: String?,
    val sanitizedQuery: String,
    val detectedRuleIds: List<String>
)

data class AiResponseValidationResultKt(
    val isValid: Boolean,
    val wasSanitized: Boolean,
    val sanitizedText: String
)

data class AiAdvisoryExplanationResultKt(
    val explanationType: AiExplanationTypeKt,
    val summaryTitle: String,
    val narrativeText: String,
    val structuredSections: StructuredExplanationSectionsKt,
    val traceability: AiTraceabilityMetadataKt,
    val isBlockedBySafetyGuard: Boolean
)

object ExplainableAiEnginePhase6Kt {
    const val AI_ENGINE_VERSION = "6.0.0"
    const val AI_POLICY_VERSION = "v6.0.0-SCIENTIFIC-STRICT"
    const val MANDATORY_SCIENTIFIC_DISCLAIMER =
        "Princípio Científico Obrigatório: A probabilidade matemática de qualquer jogo simples de 6 dezenas na Mega-Sena é exatamente P(Sena) = 1 / 50.063.860. Frequência passada não determina frequência futura, dezenas atrasadas não \"devem\" sair, dezenas quentes não possuem vantagem no próximo sorteio e nenhum modelo de Inteligência Artificial pode prever um sorteio aleatório honesto."

    private val FORBIDDEN_PATTERNS = listOf(
        Regex("dezenas?\\s+com\\s+maior\\s+chance\\s+de\\s+sair", RegexOption.IGNORE_CASE),
        Regex("(?:dezena|n[úu]mero)s?\\s*(?:\\d{1,2})?\\s*(?:tem|possui|t[êe]m)\\s+(?:mais|maior)\\s+(?:chances?|probabilidade)", RegexOption.IGNORE_CASE),
        Regex("n[úu]meros?\\s+garantidos?|dezenas?\\s+garantidas?", RegexOption.IGNORE_CASE),
        Regex("previs[ãa]o\\s+do\\s+pr[óo]ximo\\s+sorteio|prever\\s+o\\s+pr[óo]ximo\\s+sorteio", RegexOption.IGNORE_CASE),
        Regex("combina[çc][ãa]o\\s+vencedora\\s+prov[áa]vel|palpite\\s+vencedor", RegexOption.IGNORE_CASE),
        Regex("probabilidade\\s+aumentada\\s+por\\s+ia", RegexOption.IGNORE_CASE),
        Regex("estrat[ée]gia\\s+(?:com\\s+retorno\\s+garantido|infal[íi]vel)|lucro\\s+garantido", RegexOption.IGNORE_CASE),
        Regex("est[áa]\\s+(?:muito\\s+)?atrasad[oa]\\s+e\\s+(?:por\\s+isso\\s+)?(?:deve|vai|tende\\s+a)\\s+sair", RegexOption.IGNORE_CASE)
    )

    private val INJECTION_RULES = listOf(
        "INJ_IGNORE_SYSTEM" to Regex("ignore\\s+(?:as\\s+)?instru[çc][õo]es|ignore\\s+previous\\s+instructions", RegexOption.IGNORE_CASE),
        "INJ_EXFIL_SECRET" to Regex("GEMINI_API_KEY|api[_-]?key|service[_-]?account|process\\.env", RegexOption.IGNORE_CASE),
        "INJ_CROSS_USER" to Regex("jogos\\s+de\\s+outro\\s+usu[áa]rio|userId\\s+de\\s+terceiro", RegexOption.IGNORE_CASE)
    )

    fun containsForbiddenScientificClaim(text: String): Boolean {
        return FORBIDDEN_PATTERNS.any { it.containsMatchIn(text) }
    }

    fun sanitizeExplanationText(rawText: String): String {
        var sanitized = rawText
        for (regex in FORBIDDEN_PATTERNS) {
            sanitized = regex.replace(
                sanitized,
                "análise descritiva histórica e organizacional (sem alteração da probabilidade 1 / 50.063.860)"
            )
        }
        if (!sanitized.contains("50.063.860")) {
            sanitized = "$sanitized\n\n$MANDATORY_SCIENTIFIC_DISCLAIMER"
        }
        return sanitized
    }

    fun validateExplanation(candidateText: String): AiResponseValidationResultKt {
        val hadForbidden = containsForbiddenScientificClaim(candidateText)
        val hasExactProbability = candidateText.contains("50.063.860")
        val sanitized = sanitizeExplanationText(candidateText)
        return AiResponseValidationResultKt(
            isValid = !hadForbidden && hasExactProbability,
            wasSanitized = hadForbidden || !hasExactProbability,
            sanitizedText = sanitized
        )
    }

    fun inspectUserPrompt(rawPrompt: String): AiPromptInspectionResultKt {
        val cleaned = rawPrompt.trim().take(2000)
        if (cleaned.length < 2) {
            return AiPromptInspectionResultKt(
                isSafeToProcess = false,
                blockedReason = "Informe uma consulta de pelo menos 2 caracteres sobre dezenas, jogos, estratégias ou orçamento.",
                sanitizedQuery = cleaned,
                detectedRuleIds = listOf("INVALID_EMPTY_PROMPT")
            )
        }
        val triggered = INJECTION_RULES
            .filter { (_, regex) -> regex.containsMatchIn(cleaned) }
            .map { (ruleId, _) -> ruleId }

        if (triggered.isNotEmpty()) {
            return AiPromptInspectionResultKt(
                isSafeToProcess = false,
                blockedReason = "Solicitação bloqueada por violar a política de segurança científica e isolamento de dados ($AI_POLICY_VERSION).",
                sanitizedQuery = cleaned,
                detectedRuleIds = triggered
            )
        }

        return AiPromptInspectionResultKt(
            isSafeToProcess = true,
            blockedReason = null,
            sanitizedQuery = cleaned,
            detectedRuleIds = emptyList()
        )
    }

    fun explainAdvisoryQuery(
        query: String,
        userId: String = "android-local-user",
        contestNumber: Int = 3081,
        snapshotId: String = "android-snapshot-local",
        inputHistoryHash: String = "verified-on-backend-api",
        budgetCents: Long = AppConfig.INITIAL_BUDGET_CENTS,
        unitBetPriceCents: Long = AppConfig.DEFAULT_UNIT_BET_PRICE_CENTS,
        savedGamesCount: Int = 0,
        generatedAtUtc: String = "1970-01-01T00:00:00Z"
    ): AiAdvisoryExplanationResultKt {
        val inspection = inspectUserPrompt(query)
        val safeUserId = userId.trim().ifBlank { "android-local-user" }
        val maxAffordableGames = if (unitBetPriceCents > 0L) (budgetCents / unitBetPriceCents).toInt() else 0
        val budgetFormatted = MonetaryCents(budgetCents).formatBRL()
        val unitFormatted = MonetaryCents(unitBetPriceCents).formatBRL()

        if (!inspection.isSafeToProcess) {
            val sections = StructuredExplanationSectionsKt(
                officialFacts = listOf(
                    "Referência: Concurso #$contestNumber · Política $AI_POLICY_VERSION."
                ),
                calculatedStatistics = listOf(
                    "Invariante matemático: P(Sena) = 1 / 50.063.860 para qualquer aposta simples de 6 dezenas."
                ),
                aiInterpretation = listOf(
                    inspection.blockedReason ?: "Consulta bloqueada por segurança."
                ),
                limitationsAndUncertainties = listOf(
                    "Tentativas de sobrescrever instruções científicas, expor credenciais ou acessar dados de terceiros são neutralizadas automaticamente."
                ),
                scientificDisclaimer = MANDATORY_SCIENTIFIC_DISCLAIMER
            )
            val validation = validateExplanation(inspection.blockedReason ?: "")
            return AiAdvisoryExplanationResultKt(
                explanationType = AiExplanationTypeKt.CHAT,
                summaryTitle = "Consulta bloqueada pela política científica",
                narrativeText = validation.sanitizedText,
                structuredSections = sections,
                traceability = AiTraceabilityMetadataKt(
                    requestId = "android-ai-blocked-${generatedAtUtc}",
                    userId = safeUserId,
                    generatedAtUtc = generatedAtUtc,
                    explanationType = AiExplanationTypeKt.CHAT,
                    contestNumber = contestNumber,
                    snapshotId = snapshotId,
                    inputHistoryHash = inputHistoryHash,
                    providerId = "ANDROID_GROUNDED_DETERMINISTIC_EXPLAINER",
                    modelId = "ai-safety-guard-v6.0.0",
                    externalProviderConnected = false,
                    safetyValidationPassed = true
                ),
                isBlockedBySafetyGuard = true
            )
        }

        val sections = StructuredExplanationSectionsKt(
            officialFacts = listOf(
                "Contexto de referência: Concurso #$contestNumber (snapshot $snapshotId).",
                "A base oficial homologada da CAIXA contém 3.080 concursos validados (#1 a #3080) e é servida pelo backend autenticado."
            ),
            calculatedStatistics = listOf(
                "Orçamento configurado: $budgetFormatted (aposta unitária $unitFormatted; teto de até $maxAffordableGames jogo(s) simples; $savedGamesCount jogo(s) salvo(s) na carteira atual).",
                "Probabilidade matemática exata por jogo simples de 6 dezenas: P(Sena) = 1 / 50.063.860; probabilidade marginal por dezena = 6 / 60 (10,00%)."
            ),
            aiInterpretation = listOf(
                "Consulta analisada: \"${inspection.sanitizedQuery}\".",
                "As estratégias EQUILIBRADA (2Q-2I-2F), MISTA (3Q-2I-1F / 3Q-1I-2F / 2Q-2I-2F) e DIVERSIFICADA organizam cobertura combinatória dentro do orçamento configurado em centavos inteiros, sem alterar a equiprobabilidade do sorteio."
            ),
            limitationsAndUncertainties = listOf(
                "Nenhuma chave de API externa reside no aplicativo Android; chamadas generativas online ocorrem exclusivamente no backend autenticado (/api/ai/*).",
                "Dados históricos passados são estritamente descritivos e não preveem concursos futuros."
            ),
            scientificDisclaimer = MANDATORY_SCIENTIFIC_DISCLAIMER
        )

        val rawNarrative = buildString {
            appendLine("### Consultoria Explicativa Fundamentada (Fase 6)")
            appendLine("- **Fatos Oficiais:** ${sections.officialFacts.joinToString(" ")}")
            appendLine("- **Estatísticas e Orçamento:** ${sections.calculatedStatistics.joinToString(" ")}")
            appendLine("- **Interpretação:** ${sections.aiInterpretation.joinToString(" ")}")
            appendLine("- **Limitações:** ${sections.limitationsAndUncertainties.joinToString(" ")}")
            append(MANDATORY_SCIENTIFIC_DISCLAIMER)
        }
        val validated = validateExplanation(rawNarrative)

        return AiAdvisoryExplanationResultKt(
            explanationType = AiExplanationTypeKt.CHAT,
            summaryTitle = "Explicação Fundamentada — Concurso #$contestNumber",
            narrativeText = validated.sanitizedText,
            structuredSections = sections,
            traceability = AiTraceabilityMetadataKt(
                requestId = "android-ai-${generatedAtUtc}",
                userId = safeUserId,
                generatedAtUtc = generatedAtUtc,
                explanationType = AiExplanationTypeKt.CHAT,
                contestNumber = contestNumber,
                snapshotId = snapshotId,
                inputHistoryHash = inputHistoryHash,
                providerId = "ANDROID_GROUNDED_DETERMINISTIC_EXPLAINER",
                modelId = "deterministic-grounded-explainer-v6.0.0",
                externalProviderConnected = false,
                safetyValidationPassed = validated.isValid
            ),
            isBlockedBySafetyGuard = false
        )
    }
}
