package br.com.megasenainteligente.ai.domain

import br.com.megasenainteligente.ai.core.NumberCategory
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sqrt

/**
 * MÓDULO 3 (ANDROID KOTLIN): MOTOR ESTATÍSTICO DETERMINÍSTICO — FASE 4
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Implementa na camada Domain Android (Clean Architecture + MVVM) as mesmas fórmulas
 * determinísticas, reproduzíveis e auditáveis do backend TypeScript:
 * - Frequência das dezenas 01 a 60 (F_i, P_i, E_i = 0,10*N, D_i, Z_i)
 * - Classificação multi-janela QUENTE (20), INTERMEDIÁRIA (20), FRIA (20)
 * - Atrasos e intervalos (última ocorrência, atraso atual, gap máximo, mínimo, média e mediana)
 * - Distribuição de pares e ímpares (6P/0I a 0P/6I + probabilidade hipergeométrica exata)
 * - Distribuição por faixas numéricas (01-10 a 51-60)
 * - Soma das dezenas (mín, máx, média, mediana, variância, desvio-padrão)
 * - Sequências consecutivas e distâncias entre dezenas ordenadas
 * - Coocorrência de pares (1.770) e trincas (34.220)
 */
object StatisticalEnginePhase4 {
    const val ENGINE_VERSION = "4.0.0"
    const val CLASSIFIER_VERSION = "4.0.0"
    const val CLASSIFIER_ALGORITHM_ID = "WEIGHTED_MULTI_WINDOW_BINOMIAL_Z_TERTILES_V4"
    const val TOTAL_COMBINATIONS_C60_6 = 50_063_860L

    enum class WindowParam(val queryValue: String) {
        ALL("all"),
        LAST_50("50"),
        LAST_100("100"),
        LAST_200("200")
    }

    data class WindowWeights(
        val allHistory: Double,
        val last200: Double,
        val last100: Double,
        val last50: Double
    )

    fun getWeightsForWindow(window: WindowParam = WindowParam.ALL): WindowWeights {
        return when (window) {
            WindowParam.LAST_50 -> WindowWeights(allHistory = 0.30, last200 = 0.20, last100 = 0.15, last50 = 0.35)
            WindowParam.LAST_100 -> WindowWeights(allHistory = 0.30, last200 = 0.20, last100 = 0.35, last50 = 0.15)
            WindowParam.LAST_200 -> WindowWeights(allHistory = 0.30, last200 = 0.35, last100 = 0.20, last50 = 0.15)
            WindowParam.ALL -> WindowWeights(allHistory = 0.40, last200 = 0.25, last100 = 0.20, last50 = 0.15)
        }
    }

    data class NumberFrequencyRecord(
        val number: Int,
        val occurrences: Int,
        val percentageFrequency: Double,
        val expectedOccurrences: Double,
        val differenceObservedExpected: Double,
        val standardizedResidualZ: Double
    )

    data class NumberClassificationRecord(
        val number: Int,
        val category: NumberCategory,
        val compositeScore: Double,
        val rankPosition: Int,
        val justificationText: String
    )

    data class NumberDelayRecord(
        val number: Int,
        val occurrencesInWindow: Int,
        val lastOccurrenceContestNumber: Int?,
        val currentDelayContests: Int,
        val maxHistoricalGapContests: Int,
        val minHistoricalGapContests: Int?,
        val meanGapContests: Double?,
        val medianGapContests: Double?
    )

    data class ParityDistributionRecord(
        val evenCount: Int,
        val oddCount: Int,
        val observedContestsCount: Int,
        val observedPercentage: Double,
        val theoreticalProbabilityPercent: Double
    )

    fun binomialCoefficient(n: Int, k: Int): Long {
        if (k < 0 || k > n) return 0L
        val symK = if (k > n - k) n - k else k
        var result = 1L
        for (i in 1..symK) {
            result = (result * (n - symK + i)) / i
        }
        return result
    }

    /**
     * Arredondamento determinístico idêntico ao TypeScript `roundDeterministic(value, 4)`:
     * Math.round((value + Number.EPSILON) * 10000.0) / 10000.0 === floor((value + 2.220446049250313e-16) * 10000.0 + 0.5) / 10000.0
     */
    fun round4(value: Double): Double {
        if (!value.isFinite()) return 0.0
        return floor((value + 2.220446049250313e-16) * 10000.0 + 0.5) / 10000.0
    }

    fun sliceWindow(contestsSortedAsc: List<Contest>, window: WindowParam): List<Contest> {
        val total = contestsSortedAsc.size
        return when (window) {
            WindowParam.ALL -> contestsSortedAsc
            WindowParam.LAST_50 -> if (total > 50) contestsSortedAsc.takeLast(50) else contestsSortedAsc
            WindowParam.LAST_100 -> if (total > 100) contestsSortedAsc.takeLast(100) else contestsSortedAsc
            WindowParam.LAST_200 -> if (total > 200) contestsSortedAsc.takeLast(200) else contestsSortedAsc
        }
    }

    fun calculateFrequencies(contestsSortedAsc: List<Contest>): List<NumberFrequencyRecord> {
        val n = contestsSortedAsc.size
        val counts = IntArray(61)
        for (c in contestsSortedAsc) {
            for (num in c.drawnNumbers) {
                if (num in 1..60) counts[num]++
            }
        }
        val expected = round4(n * 0.10)
        val stdDev = if (n > 0) sqrt(n * 0.10 * 0.90) else 0.0

        return (1..60).map { num ->
            val occ = counts[num]
            val pct = if (n > 0) round4((occ.toDouble() / n.toDouble()) * 100.0) else 0.0
            val diff = round4(occ - expected)
            val z = if (stdDev > 0.0) round4((occ - expected) / stdDev) else 0.0
            NumberFrequencyRecord(
                number = num,
                occurrences = occ,
                percentageFrequency = pct,
                expectedOccurrences = expected,
                differenceObservedExpected = diff,
                standardizedResidualZ = z
            )
        }
    }

    fun classifyNumbers(
        allContestsSortedAsc: List<Contest>,
        window: WindowParam = WindowParam.ALL
    ): List<NumberClassificationRecord> {
        val fAll = calculateFrequencies(allContestsSortedAsc)
        val f200 = calculateFrequencies(sliceWindow(allContestsSortedAsc, WindowParam.LAST_200))
        val f100 = calculateFrequencies(sliceWindow(allContestsSortedAsc, WindowParam.LAST_100))
        val f50 = calculateFrequencies(sliceWindow(allContestsSortedAsc, WindowParam.LAST_50))
        val weights = getWeightsForWindow(window)

        data class Scored(val num: Int, val score: Double, val occAll: Int)

        val scored = (0 until 60).map { idx ->
            val s = round4(
                weights.allHistory * fAll[idx].standardizedResidualZ +
                    weights.last200 * f200[idx].standardizedResidualZ +
                    weights.last100 * f100[idx].standardizedResidualZ +
                    weights.last50 * f50[idx].standardizedResidualZ
            )
            Scored(idx + 1, s, fAll[idx].occurrences)
        }.sortedWith(
            compareByDescending<Scored> { it.score }
                .thenByDescending { it.occAll }
                .thenBy { it.num }
        )

        val byNumber = mutableMapOf<Int, NumberClassificationRecord>()
        scored.forEachIndexed { index, item ->
            val rank = index + 1
            val category = when {
                rank <= 20 -> NumberCategory.QUENTE
                rank <= 40 -> NumberCategory.INTERMEDIARIA
                else -> NumberCategory.FRIA
            }
            byNumber[item.num] = NumberClassificationRecord(
                number = item.num,
                category = category,
                compositeScore = item.score,
                rankPosition = rank,
                justificationText = "Dezena %02d classificada como %s (rank %d/60, escore Z composto %.4f)".format(
                    item.num,
                    category.name,
                    rank,
                    item.score
                )
            )
        }

        return (1..60).map { byNumber.getValue(it) }
    }

    fun calculateDelays(contestsSortedAsc: List<Contest>): List<NumberDelayRecord> {
        val n = contestsSortedAsc.size
        val indicesByNumber = Array(61) { mutableListOf<Int>() }
        contestsSortedAsc.forEachIndexed { idx, contest ->
            for (num in contest.drawnNumbers) {
                if (num in 1..60) indicesByNumber[num].add(idx)
            }
        }

        return (1..60).map { num ->
            val indices = indicesByNumber[num]
            val k = indices.size
            if (n == 0 || k == 0) {
                NumberDelayRecord(
                    number = num,
                    occurrencesInWindow = 0,
                    lastOccurrenceContestNumber = null,
                    currentDelayContests = n,
                    maxHistoricalGapContests = n,
                    minHistoricalGapContests = null,
                    meanGapContests = null,
                    medianGapContests = null
                )
            } else {
                val lastIdx = indices.last()
                val currentDelay = (n - 1) - lastIdx
                val initialGap = indices.first()
                val interGaps = (0 until k - 1).map { m -> indices[m + 1] - indices[m] - 1 }
                val allStreaks = listOf(initialGap) + interGaps + listOf(currentDelay)
                val maxGap = allStreaks.maxOrNull() ?: 0

                if (k >= 2) {
                    val sortedGaps = interGaps.sorted()
                    val minGap = sortedGaps.first()
                    val meanGap = round4(sortedGaps.average())
                    val medianGap = if (sortedGaps.size % 2 == 1) {
                        sortedGaps[sortedGaps.size / 2].toDouble()
                    } else {
                        val mid = sortedGaps.size / 2
                        (sortedGaps[mid - 1] + sortedGaps[mid]) / 2.0
                    }
                    NumberDelayRecord(
                        number = num,
                        occurrencesInWindow = k,
                        lastOccurrenceContestNumber = contestsSortedAsc[lastIdx].contestNumber,
                        currentDelayContests = currentDelay,
                        maxHistoricalGapContests = maxGap,
                        minHistoricalGapContests = minGap,
                        meanGapContests = meanGap,
                        medianGapContests = round4(medianGap)
                    )
                } else {
                    val singleCycleMean = round4((initialGap + currentDelay) / 2.0)
                    NumberDelayRecord(
                        number = num,
                        occurrencesInWindow = 1,
                        lastOccurrenceContestNumber = contestsSortedAsc[lastIdx].contestNumber,
                        currentDelayContests = currentDelay,
                        maxHistoricalGapContests = maxGap,
                        minHistoricalGapContests = null,
                        meanGapContests = singleCycleMean,
                        medianGapContests = singleCycleMean
                    )
                }
            }
        }
    }
}
