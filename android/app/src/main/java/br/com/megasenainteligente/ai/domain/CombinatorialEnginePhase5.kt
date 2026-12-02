package br.com.megasenainteligente.ai.domain

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL (ANDROID KOTLIN MIRROR) — Motor Combinatório Determinístico (Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Espelha no módulo Android nativo (`br.com.megasenainteligente.ai`) os contratos,
 * validadores financeiros em centavos inteiros, validadores de composição, avaliador de
 * interseção I(A, B) = |A ∩ B|, detector de duplicidades por chave canônica e gerador determinístico.
 */
private fun imul(a: Int, b: Int): Int = a * b

object CombinatorialEnginePhase5 {
    const val ENGINE_VERSION: String = "5.0.0"
    const val TOTAL_COMBINATIONS_C60_6: Long = 50_063_860L
    const val SINGLE_GAME_PROBABILITY_FRACTION: String = "1 / 50.063.860"

    enum class CombinatorialStrategy {
        EQUILIBRADA,
        MISTA,
        DIVERSIFICADA
    }

    data class ContestBudgetConfig(
        val budgetCents: Long,
        val unitBetPriceCents: Long,
        val maxGames: Int,
        val currency: String = "BRL",
        val contestNumber: Int,
        val configurationVersion: String = "v5.0.0"
    ) {
        init {
            require(budgetCents >= 0L) { "budgetCents deve ser um inteiro não negativo em centavos." }
            require(unitBetPriceCents > 0L) { "unitBetPriceCents deve ser um inteiro positivo em centavos." }
            require(contestNumber >= 1) { "contestNumber deve ser positivo." }
            require(maxGames == (budgetCents / unitBetPriceCents).toInt()) {
                "maxGames deve corresponder a floor(budgetCents / unitBetPriceCents)."
            }
        }

        companion object {
            fun createDefault(
                contestNumber: Int = 3081,
                budgetCents: Long = 3000L,
                unitBetPriceCents: Long = 600L
            ): ContestBudgetConfig {
                val maxGames = (budgetCents / unitBetPriceCents).toInt()
                return ContestBudgetConfig(
                    budgetCents = budgetCents,
                    unitBetPriceCents = unitBetPriceCents,
                    maxGames = maxGames,
                    currency = "BRL",
                    contestNumber = contestNumber,
                    configurationVersion = "v5.0.0"
                )
            }
        }
    }

    data class CategoryCompositionRule(
        val hotCount: Int,
        val intermediateCount: Int,
        val coldCount: Int
    ) {
        init {
            require(hotCount >= 0 && intermediateCount >= 0 && coldCount >= 0) {
                "Quantidades por categoria não podem ser negativas."
            }
            require(hotCount + intermediateCount + coldCount == 6) {
                "A soma de hotCount + intermediateCount + coldCount deve ser exatamente 6."
            }
        }
    }

    data class GameStructuralMetrics(
        val sortedNumbers: List<Int>,
        val canonicalKey: String,
        val evenCount: Int,
        val oddCount: Int,
        val bandCounts: List<Int>,
        val occupiedBandsCount: Int,
        val sumOfNumbers: Int,
        val maxConsecutiveRun: Int,
        val consecutivePairsCount: Int
    )

    fun toCanonicalKey(numbers: Collection<Int>): String {
        val sorted = numbers.sorted()
        require(sorted.size == 6) { "Um jogo simples deve conter exatamente 6 dezenas." }
        return sorted.joinToString("-") { n -> n.toString().padStart(2, '0') }
    }

    fun analyzeGameStructure(numbers: List<Int>): GameStructuralMetrics {
        require(numbers.size == 6) { "Um jogo simples deve conter exatamente 6 dezenas." }
        val sorted = numbers.sorted()
        val unique = sorted.toSet()
        require(unique.size == 6) { "Não são permitidas dezenas duplicadas no mesmo jogo." }
        require(sorted.all { it in 1..60 }) { "Todas as dezenas devem pertencer ao intervalo 1..60." }

        val evenCount = sorted.count { it % 2 == 0 }
        val oddCount = 6 - evenCount
        val bands = IntArray(6)
        for (n in sorted) {
            val idx = min(5, max(0, (n - 1) / 10))
            bands[idx]++
        }

        var maxRun = 1
        var currentRun = 1
        var consecutivePairs = 0
        for (i in 1 until sorted.size) {
            if (sorted[i] - sorted[i - 1] == 1) {
                consecutivePairs++
                currentRun++
                if (currentRun > maxRun) maxRun = currentRun
            } else {
                currentRun = 1
            }
        }

        return GameStructuralMetrics(
            sortedNumbers = sorted,
            canonicalKey = toCanonicalKey(sorted),
            evenCount = evenCount,
            oddCount = oddCount,
            bandCounts = bands.toList(),
            occupiedBandsCount = bands.count { it > 0 },
            sumOfNumbers = sorted.sum(),
            maxConsecutiveRun = maxRun,
            consecutivePairsCount = consecutivePairs
        )
    }

    /**
     * Calcula a interseção I(A, B) = |A ∩ B| entre dois jogos.
     */
    fun computeIntersectionSize(gameA: List<Int>, gameB: List<Int>): Int {
        val setB = gameB.toSet()
        return gameA.count { setB.contains(it) }
    }

    data class PortfolioCoverageMetrics(
        val distinctNumbersCount: Int,
        val distinctNumbersRatioPercent: Double,
        val totalUniverseNumbers: Int = 60,
        val distinctPairsCount: Int,
        val distinctPairsRatioPercent: Double,
        val totalPossiblePairs: Int = 1770,
        val distinctTripletsCount: Int,
        val distinctTripletsRatioPercent: Double,
        val totalPossibleTriplets: Int = 34220
    )

    /**
     * Calcula separadamente a cobertura de dezenas (60), pares C(60,2)=1770 e trincas C(60,3)=34220.
     */
    fun computePortfolioCoverageMetrics(gamesNumbers: List<List<Int>>): PortfolioCoverageMetrics {
        val distinctNumbers = mutableSetOf<Int>()
        val distinctPairs = mutableSetOf<String>()
        val distinctTriplets = mutableSetOf<String>()

        for (game in gamesNumbers) {
            val sorted = game.sorted()
            for (n in sorted) distinctNumbers.add(n)
            for (i in sorted.indices) {
                for (j in i + 1 until sorted.size) {
                    distinctPairs.add("${sorted[i]}-${sorted[j]}")
                    for (k in j + 1 until sorted.size) {
                        distinctTriplets.add("${sorted[i]}-${sorted[j]}-${sorted[k]}")
                    }
                }
            }
        }

        val numPct = Math.round((distinctNumbers.size.toDouble() / 60.0) * 10000.0) / 100.0
        val pairPct = Math.round((distinctPairs.size.toDouble() / 1770.0) * 10000.0) / 100.0
        val tripPct = Math.round((distinctTriplets.size.toDouble() / 34220.0) * 10000.0) / 100.0

        return PortfolioCoverageMetrics(
            distinctNumbersCount = distinctNumbers.size,
            distinctNumbersRatioPercent = numPct,
            distinctPairsCount = distinctPairs.size,
            distinctPairsRatioPercent = pairPct,
            distinctTripletsCount = distinctTriplets.size,
            distinctTripletsRatioPercent = tripPct
        )
    }

    /**
     * PRNG Determinístico 32-bit (xmur3 + mulberry32) espelhando a implementação TypeScript.
     */
    class SeededDeterministicPrng(seedText: String) {
        private var state: Int

        init {
            var h = 1779033703 xor seedText.length
            for (ch in seedText) {
                h = imul(h xor ch.code, -862048943)
                h = (h shl 13) or (h ushr 19)
            }
            h = imul(h xor (h ushr 16), -2048144789)
            h = imul(h xor (h ushr 13), -1028477387)
            state = h xor (h ushr 16)
        }

        fun nextDouble(): Double {
            state += 0x6D2B79F5
            var t = state
            t = imul(t xor (t ushr 15), t or 1)
            t = t xor (t + imul(t xor (t ushr 7), t or 61))
            val unsignedVal = (t xor (t ushr 14)).toLong() and 0xFFFFFFFFL
            return unsignedVal.toDouble() / 4294967296.0
        }
    }
}

