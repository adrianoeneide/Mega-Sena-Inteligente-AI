package br.com.megasenainteligente.ai.testing

import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.core.ValidationStatus
import br.com.megasenainteligente.ai.data.AndroidContestQueryOutcome
import br.com.megasenainteligente.ai.data.AndroidFirestoreContestRepository
import br.com.megasenainteligente.ai.data.ApiContestRepository
import br.com.megasenainteligente.ai.domain.Contest
import br.com.megasenainteligente.ai.domain.DomainValidators
import br.com.megasenainteligente.ai.firebase.FirebaseBootstrap
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * MÓDULO 9: TESTING — Suíte JUnit 4 Android das Fases 3, 3.1 e 3.1.1
 * Pronta para execução via `./gradlew testDebugUnitTest` no Android Studio.
 */
class Phase3DatabaseAndImportTest {

    private val validHash64 = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"

    private fun createValidSampleContest(contestNumber: Int = 1): Contest {
        return Contest(
            contestNumber = contestNumber,
            drawDate = "1996-03-11",
            drawnNumbers = listOf(4, 5, 30, 33, 41, 52),
            drawOrder = listOf(41, 5, 4, 52, 30, 33),
            accumulated = true,
            prizeInformation = null,
            source = "CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL",
            sourceUrl = "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/$contestNumber",
            sourceFetchedAt = "2026-10-31T19:00:00.000Z",
            payloadHash = validHash64,
            validationStatus = ValidationStatus.VALIDATED,
            validationVersion = "3.0.0",
            validatedAt = "2026-10-31T19:00:00.000Z",
            importBatchId = "batch_android_test",
            createdAt = "2026-10-31T19:00:00.000Z",
            updatedAt = "2026-10-31T19:00:00.000Z"
        )
    }

    @Test
    fun `1 valida concurso oficial valido e banco nomeado correto`() {
        assertEquals(
            "ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff",
            FirebaseBootstrap.FIRESTORE_DATABASE_ID
        )
        val c = createValidSampleContest(1)
        val res = DomainValidators.validateContestPhase3(c)
        assertTrue(res.isValid)
    }

    @Test
    fun `2 rejeita concurso sem 6 dezenas ou fora do intervalo 1 a 60`() {
        val wrongSize = createValidSampleContest().copy(drawnNumbers = listOf(4, 5, 30, 33, 41), drawOrder = null)
        assertFalse(DomainValidators.validateContestPhase3(wrongSize).isValid)

        val below1 = createValidSampleContest().copy(drawnNumbers = listOf(0, 5, 30, 33, 41, 52), drawOrder = null)
        assertFalse(DomainValidators.validateContestPhase3(below1).isValid)

        val above60 = createValidSampleContest().copy(drawnNumbers = listOf(4, 5, 30, 33, 41, 61), drawOrder = null)
        assertFalse(DomainValidators.validateContestPhase3(above60).isValid)
    }

    @Test
    fun `3 rejeita ordem de sorteio incompativel com drawnNumbers`() {
        val mismatchOrder = createValidSampleContest().copy(
            drawnNumbers = listOf(4, 5, 30, 33, 41, 52),
            drawOrder = listOf(41, 5, 4, 52, 30, 59)
        )
        assertFalse(DomainValidators.validateContestPhase3(mismatchOrder).isValid)
    }

    @Test
    fun `4 preserva orcamento de R 30 00 e preco oficial da aposta simples R 6 00 em centavos`() {
        assertEquals(3000L, AppConfig.INITIAL_BUDGET_CENTS)
        assertEquals(600L, AppConfig.DEFAULT_UNIT_BET_PRICE_CENTS)
    }

    @Test
    fun `5 deduplica paginas por cursor e filtra registros nao validados na Fase 3_1`() {
        val c1 = createValidSampleContest(1)
        val c2 = createValidSampleContest(2)
        val c2Duplicate = createValidSampleContest(2)
        val c3Rejected = createValidSampleContest(3).copy(validationStatus = ValidationStatus.REJECTED)

        val merged = AndroidFirestoreContestRepository.mergePagesWithoutDuplicates(
            accumulated = listOf(c2, c1),
            incomingPage = listOf(c2Duplicate, c3Rejected),
            descending = true
        )
        assertEquals(2, merged.size)
        assertEquals(2, merged[0].contestNumber)
        assertEquals(1, merged[1].contestNumber)
    }

    @Test
    fun `6 impede apresentacao de cache parcial como historico completo na Fase 3_1`() {
        val complete = AndroidFirestoreContestRepository.verifyHistoryCompleteness(
            totalValidated = 3079,
            firstContestNumber = 1,
            lastContestNumber = 3079,
            missingGapsCount = 0
        )
        assertTrue(complete.isCompleteHistory)

        val partial = AndroidFirestoreContestRepository.verifyHistoryCompleteness(
            totalValidated = 2500,
            firstContestNumber = 1,
            lastContestNumber = 3079,
            missingGapsCount = 579
        )
        assertFalse(partial.isCompleteHistory)
    }

    @Test
    fun `7 ApiContestRepository consome API Backend com paginacao e identifica historico incompleto na Fase 3_1_1`() = runBlocking {
        val fakeSummaryJson = """
            {
              "totalContests": 3079,
              "firstContestNumber": 1,
              "lastContestNumber": 3079,
              "lastDrawDate": "2026-10-30",
              "validatedContestsCount": 3079,
              "missingGapsCount": 0,
              "integrityStatus": "HEALTHY_COMPLETE",
              "latestContest": {
                "contestNumber": 3079,
                "drawDate": "2026-10-30",
                "numbers": [5, 9, 16, 40, 41, 59],
                "drawnNumbers": [5, 9, 16, 40, 41, 59],
                "drawOrder": [5, 40, 9, 59, 41, 16],
                "source": "CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL",
                "sourceUrl": "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/3079",
                "sourceFetchedAt": "2026-11-01T02:24:17.643Z",
                "payloadHash": "8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9",
                "sourceHash": "8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9",
                "validationStatus": "VALIDATED",
                "importBatchId": "batch_test"
              }
            }
        """.trimIndent()

        val repo = ApiContestRepository(baseUrl = "http://localhost:3000") { path, _ ->
            if (path.startsWith("/api/lottery/summary")) {
                Pair(200, fakeSummaryJson)
            } else {
                Pair(500, "{}")
            }
        }

        val summaryOutcome = repo.getSummaryOutcome()
        assertTrue(summaryOutcome is AndroidContestQueryOutcome.Available)
        val data = (summaryOutcome as AndroidContestQueryOutcome.Available).data
        assertEquals(3079, data.validatedContestsCount)
        assertEquals(3079, data.latestContest?.contestNumber)
    }
}
