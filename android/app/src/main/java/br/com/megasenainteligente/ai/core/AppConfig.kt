package br.com.megasenainteligente.ai.core

import br.com.megasenainteligente.ai.BuildConfig

/**
 * MÓDULO 1: CORE — Configuração Inicial e Controle Monetário em Centavos Inteiros (Long)
 * Proibido uso de Double ou Float para valores financeiros.
 *
 * Atualizado na Fase 3/10:
 * - Estados de validação: PENDING_VALIDATION, VALIDATED, REJECTED, NEEDS_REVIEW, SUPERSEDED
 * - Orçamento por concurso preservado: R$ 30,00 (3000 centavos)
 * - Preço da aposta simples de 6 dezenas conforme tabela oficial da CAIXA: R$ 6,00 (600 centavos)
 */
enum class StrategyType { MISTA }
enum class NumberCategory { QUENTE, INTERMEDIARIA, FRIA }
enum class ValidationStatus {
    PENDING_VALIDATION,
    VALIDATED,
    REJECTED,
    NEEDS_REVIEW,
    SUPERSEDED
}
enum class AnalysisWindow { ALL_HISTORY, LAST_50, LAST_100, LAST_200 }

object AppConfig {
    const val APP_NAME = "MEGA SENA INTELIGENTE AI"
    val BACKEND_BASE_URL: String = BuildConfig.BACKEND_BASE_URL
    const val LOCALE = "pt-BR"
    const val CURRENCY = "BRL"
    const val INITIAL_BUDGET_CENTS: Long = 3000L // R$ 30,00 em centavos inteiros por concurso
    const val DEFAULT_UNIT_BET_PRICE_CENTS: Long = 600L // R$ 6,00 conforme tabela oficial CAIXA
    const val UNIT_BET_PRICE_SOURCE = "CAIXA ECONÔMICA FEDERAL — Tabela Oficial Mega-Sena"
    const val UNIT_BET_PRICE_REFERENCE_DATE = "2026-10-31"
    const val NUMBERS_PER_GAME: Int = 6
    const val MIN_VALID_NUMBER: Int = 1
    const val MAX_VALID_NUMBER: Int = 60
    const val TOTAL_COMBINATIONS: Long = 50_063_860L
    const val SYNC_AWAITING_MESSAGE = "AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS"
    const val STATISTICAL_INTEGRITY_DISCLAIMER =
        "Resultados históricos descrevem sorteios anteriores. Frequências e atrasos não alteram a probabilidade matemática de uma combinação válida ser sorteada."
}

@JvmInline
value class MonetaryCents(val cents: Long) {
    init {
        require(cents >= 0L) { "Valor monetário em centavos não pode ser negativo: $cents" }
    }

    fun formatBRL(): String {
        val reais = cents / 100L
        val centavos = cents % 100L
        return "R$ %d,%02d".format(reais, centavos)
    }

    companion object {
        fun maxAffordableGames(budgetCents: Long, unitPriceCents: Long): Int {
            require(budgetCents > 0L && unitPriceCents > 0L) { "Orçamento e preço unitário devem ser positivos." }
            return (budgetCents / unitPriceCents).toInt()
        }
    }
}
