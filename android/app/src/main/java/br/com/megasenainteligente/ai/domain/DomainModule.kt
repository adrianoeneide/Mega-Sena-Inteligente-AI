package br.com.megasenainteligente.ai.domain

import br.com.megasenainteligente.ai.core.AnalysisWindow
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.core.NumberCategory
import br.com.megasenainteligente.ai.core.StrategyType
import br.com.megasenainteligente.ai.core.ValidationStatus

/**
 * MÓDULO 3: DOMAIN — Entidades e Validadores Determinísticos (Fases 1 a 3/10)
 */
data class ContestPrizeInformation(
    val senaWinners: Int?,
    val senaPrizeCents: Long?,
    val quinaWinners: Int?,
    val quinaPrizeCents: Long?,
    val quadraWinners: Int?,
    val quadraPrizeCents: Long?,
    val totalCollectedCents: Long?,
    val estimatedNextPrizeCents: Long?
)

/**
 * Entidade Oficial da Fase 3 e Fase 3.1: Contest
 * Inclui os campos da Fase 3 e os campos padronizados da Fase 3.1 (numbers, sourceHash, importedAt, schemaVersion).
 */
data class Contest(
    val contestNumber: Int,
    val drawDate: String, // YYYY-MM-DD
    val drawnNumbers: List<Int>, // 6 dezenas em ordem estritamente crescente
    val numbers: List<Int> = drawnNumbers,
    val drawOrder: List<Int>?, // Ordem original do sorteio quando disponível, ou null
    val accumulated: Boolean?,
    val prizeInformation: ContestPrizeInformation?,
    val source: String,
    val sourceUrl: String,
    val sourceFetchedAt: String,
    val importedAt: String = sourceFetchedAt,
    val payloadHash: String, // Hash SHA-256 calculado (64 chars hex)
    val sourceHash: String = payloadHash,
    val validationStatus: ValidationStatus,
    val validationVersion: String = "3.0.0",
    val schemaVersion: String = "3.1.0",
    val validatedAt: String?,
    val importBatchId: String,
    val createdAt: String,
    val updatedAt: String
)

/**
 * Entidade legada da Fase 1 preservada para retrocompatibilidade
 */
data class Concurso(
    val contestId: Int,
    val contestDate: String,
    val numbers: List<Int>,
    val source: String,
    val importedAt: String,
    val validatedAt: String?,
    val validationStatus: ValidationStatus,
    val sourceHash: String
)

data class StatisticalSnapshot(
    val id: String,
    val contestCutoff: Int,
    val analysisWindow: AnalysisWindow,
    val frequencyByNumber: Map<Int, Int>,
    val currentDelayByNumber: Map<Int, Int>,
    val categoryByNumber: Map<Int, NumberCategory>,
    val calculatedAt: String,
    val algorithmVersion: String
)

data class GeneratedGame(
    val id: String,
    val contestTarget: Int,
    val numbers: List<Int>,
    val strategy: StrategyType,
    val generationParameters: String,
    val generatedAt: String,
    val budgetReference: Long // Em centavos inteiros
)

data class BettingSession(
    val id: String,
    val contestId: Int,
    val budgetLimit: Long, // Em centavos inteiros
    val unitPrice: Long,   // Em centavos inteiros
    val games: List<GeneratedGame>,
    val totalCost: Long,   // Em centavos inteiros
    val actualResult: List<Int>?,
    val prizeResult: Long, // Em centavos inteiros
    val createdAt: String
)

data class ValidationResult(val isValid: Boolean, val errors: List<String>)

object DomainValidators {
    private val ISO_DATE_REGEX = Regex("""^\d{4}-\d{2}-\d{2}$""")
    private val SHA256_REGEX = Regex("""^[a-fA-F0-9]{64}$""")

    fun validateSixNumbers(numbers: List<Int>): ValidationResult {
        val errors = mutableListOf<String>()
        if (numbers.size != AppConfig.NUMBERS_PER_GAME) {
            errors.add("Exatamente 6 dezenas são exigidas (recebido: ${numbers.size}).")
        }
        val seen = mutableSetOf<Int>()
        for (n in numbers) {
            if (n < AppConfig.MIN_VALID_NUMBER) {
                errors.add("Dezena menor que 01 rejeitada: $n")
            }
            if (n > AppConfig.MAX_VALID_NUMBER) {
                errors.add("Dezena maior que 60 rejeitada: $n")
            }
            if (!seen.add(n)) {
                errors.add("Dezena repetida rejeitada: $n")
            }
        }
        return ValidationResult(errors.isEmpty(), errors)
    }

    /**
     * Validador estrutural e de ordem do sorteio para Contest (Seção 5 da Fase 3/10)
     */
    fun validateContestPhase3(contest: Contest): ValidationResult {
        val errors = mutableListOf<String>()
        if (contest.contestNumber < 1) {
            errors.add("Número do concurso deve ser inteiro positivo (>= 1).")
        }
        if (!ISO_DATE_REGEX.matches(contest.drawDate) || contest.drawDate < "1996-03-11") {
            errors.add("Data do sorteio inválida: ${contest.drawDate}.")
        }
        val sixValidation = validateSixNumbers(contest.drawnNumbers)
        errors.addAll(sixValidation.errors)

        // Ordem estritamente crescente em drawnNumbers
        for (i in 1 until contest.drawnNumbers.size) {
            if (contest.drawnNumbers[i] <= contest.drawnNumbers[i - 1]) {
                errors.add("drawnNumbers deve estar em ordem estritamente crescente.")
                break
            }
        }

        // Validação da ordem original do sorteio (drawOrder) quando disponível
        val order = contest.drawOrder
        if (order != null) {
            val orderValidation = validateSixNumbers(order)
            if (!orderValidation.isValid) {
                errors.add("drawOrder inválida: ${orderValidation.errors.joinToString(" ")}")
            } else if (order.sorted() != contest.drawnNumbers) {
                errors.add("drawOrder incompatível com as seis dezenas normalizadas (drawnNumbers).")
            }
        }

        if (contest.source.isBlank()) errors.add("Campo source obrigatório.")
        if (contest.sourceUrl.isBlank()) errors.add("Campo sourceUrl obrigatório.")
        if (contest.sourceFetchedAt.isBlank()) errors.add("Campo sourceFetchedAt obrigatório.")
        if (!SHA256_REGEX.matches(contest.payloadHash)) {
            errors.add("payloadHash deve ser um SHA-256 hexadecimal válido de 64 caracteres.")
        }
        if (contest.importBatchId.isBlank()) errors.add("Campo importBatchId obrigatório.")

        return ValidationResult(errors.isEmpty(), errors)
    }

    fun validateBudgetCents(budgetCents: Long, unitPriceCents: Long): ValidationResult {
        val errors = mutableListOf<String>()
        if (budgetCents <= 0L) errors.add("Orçamento deve ser positivo em centavos.")
        if (unitPriceCents <= 0L) errors.add("Preço unitário deve ser positivo em centavos.")
        if (budgetCents in 1 until unitPriceCents) {
            errors.add("Orçamento insuficiente para 1 aposta simples.")
        }
        return ValidationResult(errors.isEmpty(), errors)
    }
}
