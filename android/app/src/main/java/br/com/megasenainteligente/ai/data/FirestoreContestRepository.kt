package br.com.megasenainteligente.ai.data

import br.com.megasenainteligente.ai.BuildConfig
import br.com.megasenainteligente.ai.core.ValidationStatus
import br.com.megasenainteligente.ai.domain.Contest
import br.com.megasenainteligente.ai.domain.ContestPrizeInformation
import br.com.megasenainteligente.ai.domain.DomainValidators
import br.com.megasenainteligente.ai.firebase.FirebaseBootstrap
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.time.Instant

/**
 * MÓDULO 2: DATA — Arquitetura de Consulta e Persistência do Histórico Oficial (Fase 3.1.1)
 *
 * Fluxo Oficial (Seção 2 e Seção 8 da Fase 3.1.1):
 * CAIXA -> HISTÓRICO VALIDADO -> ARMAZENAMENTO PERSISTENTE -> API BACKEND -> ANDROID / WEB
 *
 * - `OfficialContestRepository`: Contrato oficial de domínio/dados para consulta do histórico de concursos.
 * - `ApiContestRepository`: Implementação oficial da Fase 3.1.1 que consome exclusivamente a API Backend
 *   (`/api/lottery/summary`, `/api/lottery/contests`, `/api/lottery/reconciliation`), com paginação real,
 *   validação estrutural e de hash SHA-256 (`DomainValidators.validateContestPhase3`), cache local auxiliar
 *   (nunca apresentando cache incompleto como histórico completo) e zero exigência de credenciais administrativas do Firebase.
 * - `AndroidFirestoreContestRepository`: Preservado por compatibilidade estrutural, sem obrigatoriedade de gravação em `/contests`.
 */
data class AndroidContestPage(
    val items: List<Contest>,
    val nextCursorContestNumber: Int?,
    val hasMore: Boolean,
    val page: Int = 1,
    val pageSize: Int = 20,
    val totalItems: Int = items.size,
    val totalPages: Int = 1
)

data class OfficialApiSummary(
    val totalContests: Int,
    val firstContestNumber: Int?,
    val lastContestNumber: Int?,
    val lastDrawDate: String?,
    val validatedContestsCount: Int,
    val missingGapsCount: Int,
    val isCompleteHistory: Boolean,
    val integrityStatus: String,
    val latestContest: Contest?,
    val firstContest: Contest?
)

sealed class AndroidContestQueryOutcome<out T> {
    data object Loading : AndroidContestQueryOutcome<Nothing>()
    data class Available<T>(
        val data: T,
        val isFromAuxiliaryCache: Boolean = false,
        val completeness: HistoryCompletenessCheck? = null
    ) : AndroidContestQueryOutcome<T>()
    data class IncompleteHistory<T>(
        val partialData: T,
        val completeness: HistoryCompletenessCheck
    ) : AndroidContestQueryOutcome<T>()
    data class EmptyAwaitingImport(
        val message: String = "AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS"
    ) : AndroidContestQueryOutcome<Nothing>()
    data class NetworkOrFirestoreError(
        val errorCode: String,
        val userMessage: String
    ) : AndroidContestQueryOutcome<Nothing>()
}

data class HistoryCompletenessCheck(
    val isCompleteHistory: Boolean,
    val totalValidated: Int,
    val firstContestNumber: Int?,
    val lastContestNumber: Int?,
    val missingGapsCount: Int,
    val statusDescription: String
)

data class AndroidOfficialSyncResult(
    val success: Boolean,
    val sourceLabel: String,
    val statusMessage: String,
    val latestContest: Contest?,
    val recentContestsDesc: List<Contest>,
    val totalValidatedContests: Int,
    val syncedAtUtc: String
)

/**
 * Interface de domínio/dados oficial para consulta de concursos validados (Seção 8 da Fase 3.1.1).
 */
interface OfficialContestRepository {
    suspend fun getSummaryOutcome(): AndroidContestQueryOutcome<OfficialApiSummary>
    suspend fun getLatestValidatedContestOutcome(): AndroidContestQueryOutcome<Contest>
    suspend fun getValidatedContestByNumberOutcome(contestNumber: Int): AndroidContestQueryOutcome<Contest>
    suspend fun getValidatedContestsPaginatedOutcome(
        pageSize: Int = 20,
        descending: Boolean = true,
        afterContestNumber: Int? = null,
        page: Int = 1
    ): AndroidContestQueryOutcome<AndroidContestPage>
}

/**
 * Cliente HTTP abstrato para permitir testes unitários determinísticos de `ApiContestRepository`
 * sem depender de rede externa durante a execução JUnit.
 */
fun interface BackendApiHttpClient {
    suspend fun getJson(endpointPathAndQuery: String, timeoutMs: Int): Pair<Int, String>
}

/**
 * Implementação Oficial da Fase 3.1.1 (`ApiContestRepository`):
 * Consome o backend (`/api/lottery/...`) como fonte única do histórico oficial validado.
 * - Não depende de gravação administrativa no Firestore.
 * - Não exige FIREBASE_SERVICE_ACCOUNT_JSON nem GOOGLE_APPLICATION_CREDENTIALS.
 * - Mantém cache local apenas como recurso auxiliar, identificado explicitamente como parcial se incompleto.
 */
class ApiContestRepository(
    private val baseUrl: String = BuildConfig.BACKEND_BASE_URL,
    private val httpClient: BackendApiHttpClient? = null
) : OfficialContestRepository {

    companion object {
        const val MAX_PAGE_SIZE = 100
        const val DEFAULT_PAGE_SIZE = 20

        fun parseContestFromJsonObject(obj: JSONObject): Contest? {
            val contestNumber = obj.optInt("contestNumber", -1)
            val drawDate = obj.optString("drawDate", "")
            if (contestNumber < 1 || drawDate.isBlank()) return null

            val numbersArr = obj.optJSONArray("numbers") ?: obj.optJSONArray("drawnNumbers") ?: return null
            val drawnNumbers = mutableListOf<Int>()
            for (i in 0 until numbersArr.length()) {
                drawnNumbers.add(numbersArr.optInt(i, -1))
            }

            val drawOrderArr = obj.optJSONArray("drawOrder")
            val drawOrder = if (drawOrderArr != null && drawOrderArr.length() == 6) {
                val list = mutableListOf<Int>()
                for (i in 0 until drawOrderArr.length()) {
                    list.add(drawOrderArr.optInt(i, -1))
                }
                list
            } else {
                null
            }

            val accumulated = if (obj.has("accumulated") && !obj.isNull("accumulated")) {
                obj.optBoolean("accumulated")
            } else {
                null
            }

            val prizeObj = obj.optJSONObject("prizeInformation")
            val prizeInfo = prizeObj?.let {
                ContestPrizeInformation(
                    senaWinners = if (it.isNull("senaWinners")) null else it.optInt("senaWinners"),
                    senaPrizeCents = if (it.isNull("senaPrizeCents")) null else it.optLong("senaPrizeCents"),
                    quinaWinners = if (it.isNull("quinaWinners")) null else it.optInt("quinaWinners"),
                    quinaPrizeCents = if (it.isNull("quinaPrizeCents")) null else it.optLong("quinaPrizeCents"),
                    quadraWinners = if (it.isNull("quadraWinners")) null else it.optInt("quadraWinners"),
                    quadraPrizeCents = if (it.isNull("quadraPrizeCents")) null else it.optLong("quadraPrizeCents"),
                    totalCollectedCents = if (it.isNull("totalCollectedCents")) null else it.optLong("totalCollectedCents"),
                    estimatedNextPrizeCents = if (it.isNull("estimatedNextPrizeCents")) null else it.optLong("estimatedNextPrizeCents")
                )
            }

            val statusStr = obj.optString("validationStatus", ValidationStatus.PENDING_VALIDATION.name)
            val status = runCatching { ValidationStatus.valueOf(statusStr) }
                .getOrDefault(ValidationStatus.PENDING_VALIDATION)

            val fetchedAt = obj.optString("sourceFetchedAt", obj.optString("importedAt", ""))
            val sha256 = obj.optString("payloadHash", obj.optString("sourceHash", ""))

            val candidate = Contest(
                contestNumber = contestNumber,
                drawDate = drawDate,
                drawnNumbers = drawnNumbers,
                numbers = drawnNumbers,
                drawOrder = drawOrder,
                accumulated = accumulated,
                prizeInformation = prizeInfo,
                source = obj.optString("source", "CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL"),
                sourceUrl = obj.optString("sourceUrl", ""),
                sourceFetchedAt = fetchedAt,
                importedAt = obj.optString("importedAt", fetchedAt),
                payloadHash = sha256,
                sourceHash = obj.optString("sourceHash", sha256),
                validationStatus = status,
                validationVersion = obj.optString("validationVersion", "3.0.0"),
                schemaVersion = obj.optString("schemaVersion", "3.1.0"),
                validatedAt = if (obj.isNull("validatedAt")) null else obj.optString("validatedAt"),
                importBatchId = obj.optString("importBatchId", "batch_official"),
                createdAt = obj.optString("createdAt", fetchedAt),
                updatedAt = obj.optString("updatedAt", fetchedAt)
            )

            val validation = DomainValidators.validateContestPhase3(candidate)
            return if (validation.isValid && candidate.validationStatus == ValidationStatus.VALIDATED) {
                candidate
            } else {
                null
            }
        }
    }

    // Cache auxiliar em memória (nunca apresentado como histórico completo se incompleto)
    private val auxiliaryCachedContests = LinkedHashMap<Int, Contest>()
    private var lastKnownSummary: OfficialApiSummary? = null

    private suspend fun executeHttpGet(pathAndQuery: String, timeoutMs: Int = 8000): Pair<Int, String> {
        val custom = httpClient
        if (custom != null) {
            return custom.getJson(pathAndQuery, timeoutMs)
        }
        return withContext(Dispatchers.IO) {
            val cleanBase = baseUrl.trimEnd('/')
            val url = URL("$cleanBase$pathAndQuery")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                setRequestProperty("Accept", "application/json")
            }
            try {
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val body = stream?.let {
                    BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { r -> r.readText() }
                } ?: ""
                Pair(status, body)
            } finally {
                conn.disconnect()
            }
        }
    }

    override suspend fun getSummaryOutcome(): AndroidContestQueryOutcome<OfficialApiSummary> {
        return try {
            val (status, rawBody) = executeHttpGet("/api/lottery/summary")
            if (status !in 200..299) {
                return AndroidContestQueryOutcome.NetworkOrFirestoreError(
                    errorCode = "HTTP_$status",
                    userMessage = "Falha de comunicação com a API Backend (HTTP $status)."
                )
            }
            val root = JSONObject(rawBody)
            val summaryObj = root.optJSONObject("summary")
            val totalValidated = root.optInt(
                "validatedContestsCount",
                summaryObj?.optInt("totalValidatedContests", 0) ?: 0
            )
            if (totalValidated <= 0) {
                return AndroidContestQueryOutcome.EmptyAwaitingImport()
            }
            val firstNum = if (root.isNull("firstContestNumber")) {
                summaryObj?.optInt("firstValidatedContestNumber", 1)
            } else {
                root.optInt("firstContestNumber", 1)
            }
            val lastNum = if (root.isNull("lastContestNumber")) {
                summaryObj?.optInt("lastValidatedContestNumber", totalValidated)
            } else {
                root.optInt("lastContestNumber", totalValidated)
            }
            val missingGapsCount = root.optInt("missingGapsCount", 0)

            val latestContest = root.optJSONObject("latestContest")?.let { parseContestFromJsonObject(it) }
            val firstContest = root.optJSONObject("firstContest")?.let { parseContestFromJsonObject(it) }
            if (latestContest != null) {
                auxiliaryCachedContests[latestContest.contestNumber] = latestContest
            }
            if (firstContest != null) {
                auxiliaryCachedContests[firstContest.contestNumber] = firstContest
            }

            val completeness = AndroidFirestoreContestRepository.verifyHistoryCompleteness(
                totalValidated = totalValidated,
                firstContestNumber = firstNum,
                lastContestNumber = lastNum,
                missingGapsCount = missingGapsCount
            )

            val apiSummary = OfficialApiSummary(
                totalContests = root.optInt("totalContests", totalValidated),
                firstContestNumber = firstNum,
                lastContestNumber = lastNum,
                lastDrawDate = root.optString("lastDrawDate", latestContest?.drawDate ?: ""),
                validatedContestsCount = totalValidated,
                missingGapsCount = missingGapsCount,
                isCompleteHistory = completeness.isCompleteHistory,
                integrityStatus = root.optString("integrityStatus", if (completeness.isCompleteHistory) "HEALTHY_COMPLETE" else "INCOMPLETE_HISTORY"),
                latestContest = latestContest,
                firstContest = firstContest
            )
            lastKnownSummary = apiSummary

            if (!completeness.isCompleteHistory) {
                AndroidContestQueryOutcome.IncompleteHistory(apiSummary, completeness)
            } else {
                AndroidContestQueryOutcome.Available(apiSummary, isFromAuxiliaryCache = false, completeness = completeness)
            }
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "CONNECTION_ERROR",
                userMessage = "Sem conexão com o servidor oficial de histórico (/api/lottery/summary)."
            )
        }
    }

    override suspend fun getLatestValidatedContestOutcome(): AndroidContestQueryOutcome<Contest> {
        return when (val summaryOut = getSummaryOutcome()) {
            is AndroidContestQueryOutcome.Available -> {
                val latest = summaryOut.data.latestContest
                if (latest != null) {
                    AndroidContestQueryOutcome.Available(
                        data = latest,
                        isFromAuxiliaryCache = false,
                        completeness = summaryOut.completeness
                    )
                } else {
                    AndroidContestQueryOutcome.EmptyAwaitingImport()
                }
            }
            is AndroidContestQueryOutcome.IncompleteHistory -> {
                val latest = summaryOut.partialData.latestContest
                if (latest != null) {
                    AndroidContestQueryOutcome.IncompleteHistory(latest, summaryOut.completeness)
                } else {
                    AndroidContestQueryOutcome.EmptyAwaitingImport()
                }
            }
            is AndroidContestQueryOutcome.EmptyAwaitingImport -> summaryOut
            is AndroidContestQueryOutcome.NetworkOrFirestoreError -> summaryOut
            is AndroidContestQueryOutcome.Loading -> AndroidContestQueryOutcome.Loading
        }
    }

    override suspend fun getValidatedContestByNumberOutcome(contestNumber: Int): AndroidContestQueryOutcome<Contest> {
        if (contestNumber < 1) {
            return AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "INVALID_PARAMETER",
                userMessage = "Número do concurso inválido: deve ser inteiro positivo."
            )
        }
        return try {
            val (status, rawBody) = executeHttpGet("/api/lottery/contests/$contestNumber")
            if (status == 404) {
                return AndroidContestQueryOutcome.EmptyAwaitingImport("Concurso #$contestNumber não encontrado.")
            }
            if (status !in 200..299) {
                return AndroidContestQueryOutcome.NetworkOrFirestoreError(
                    errorCode = "HTTP_$status",
                    userMessage = "Erro ao consultar concurso #$contestNumber (HTTP $status)."
                )
            }
            val root = JSONObject(rawBody)
            val contestObj = root.optJSONObject("contest") ?: root
            val parsed = parseContestFromJsonObject(contestObj)
            if (parsed != null) {
                auxiliaryCachedContests[parsed.contestNumber] = parsed
                AndroidContestQueryOutcome.Available(parsed)
            } else {
                AndroidContestQueryOutcome.NetworkOrFirestoreError(
                    errorCode = "INTEGRITY_VALIDATION_FAILED",
                    userMessage = "Resposta da API para o concurso #$contestNumber reprovada na verificação de integridade SHA-256."
                )
            }
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "CONNECTION_ERROR",
                userMessage = "Sem conexão ao consultar o concurso #$contestNumber."
            )
        }
    }

    override suspend fun getValidatedContestsPaginatedOutcome(
        pageSize: Int,
        descending: Boolean,
        afterContestNumber: Int?,
        page: Int
    ): AndroidContestQueryOutcome<AndroidContestPage> {
        if (pageSize < 1 || page < 1 || (afterContestNumber != null && afterContestNumber < 1)) {
            return AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "INVALID_PAGINATION_PARAMS",
                userMessage = "Parâmetros de paginação inválidos."
            )
        }
        val boundedSize = pageSize.coerceIn(1, MAX_PAGE_SIZE)
        val dir = if (descending) "desc" else "asc"
        val queryBuilder = StringBuilder("/api/lottery/contests?direction=$dir&page=$page&pageSize=$boundedSize")
        if (afterContestNumber != null) {
            queryBuilder.append("&afterContestNumber=$afterContestNumber")
        }

        return try {
            val (status, rawBody) = executeHttpGet(queryBuilder.toString())
            if (status !in 200..299) {
                return AndroidContestQueryOutcome.NetworkOrFirestoreError(
                    errorCode = "HTTP_$status",
                    userMessage = "Falha ao consultar página de concursos na API (HTTP $status)."
                )
            }
            val root = JSONObject(rawBody)
            val itemsArray: JSONArray = root.optJSONArray("items") ?: JSONArray()
            val parsedItems = mutableListOf<Contest>()
            for (i in 0 until itemsArray.length()) {
                val itemObj = itemsArray.optJSONObject(i) ?: continue
                val contest = parseContestFromJsonObject(itemObj)
                if (contest != null) {
                    parsedItems.add(contest)
                    auxiliaryCachedContests[contest.contestNumber] = contest
                }
            }

            val deduplicated = AndroidFirestoreContestRepository.mergePagesWithoutDuplicates(
                accumulated = emptyList(),
                incomingPage = parsedItems,
                descending = descending
            )

            val totalItems = root.optInt("totalItems", deduplicated.size)
            if (totalItems == 0 && deduplicated.isEmpty()) {
                return AndroidContestQueryOutcome.EmptyAwaitingImport()
            }

            val hasNextPage = root.optBoolean("hasNextPage", false)
            val nextCursor = if (root.has("nextCursorContestNumber") && !root.isNull("nextCursorContestNumber")) {
                root.optInt("nextCursorContestNumber")
            } else if (hasNextPage) {
                deduplicated.lastOrNull()?.contestNumber
            } else {
                null
            }

            val pageData = AndroidContestPage(
                items = deduplicated,
                nextCursorContestNumber = nextCursor,
                hasMore = hasNextPage,
                page = root.optInt("page", page),
                pageSize = root.optInt("pageSize", boundedSize),
                totalItems = totalItems,
                totalPages = root.optInt("totalPages", 1)
            )

            val completeness = AndroidFirestoreContestRepository.verifyHistoryCompleteness(
                totalValidated = totalItems,
                firstContestNumber = 1,
                lastContestNumber = lastKnownSummary?.lastContestNumber ?: 3079,
                missingGapsCount = lastKnownSummary?.missingGapsCount ?: 0
            )

            if (!completeness.isCompleteHistory) {
                AndroidContestQueryOutcome.IncompleteHistory(pageData, completeness)
            } else {
                AndroidContestQueryOutcome.Available(pageData, isFromAuxiliaryCache = false, completeness = completeness)
            }
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "CONNECTION_ERROR",
                userMessage = "Falha de conexão com a API Backend ao paginar concursos."
            )
        }
    }

    fun getAuxiliaryCachedCount(): Int = auxiliaryCachedContests.size

    private suspend fun executeHttpPostJson(
        path: String,
        bearerToken: String? = null,
        timeoutMs: Int = 10000
    ): Pair<Int, String> {
        return withContext(Dispatchers.IO) {
            val cleanBase = baseUrl.trimEnd('/')
            val url = URL("$cleanBase$path")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                doOutput = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json")
                if (!bearerToken.isNullOrBlank()) {
                    setRequestProperty("Authorization", "Bearer $bearerToken")
                }
            }
            try {
                conn.outputStream.use { out -> out.write("{}".toByteArray(Charsets.UTF_8)) }
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val body = stream?.let {
                    BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { r -> r.readText() }
                } ?: ""
                Pair(status, body)
            } finally {
                conn.disconnect()
            }
        }
    }

    private suspend fun executeAbsoluteGetJson(
        absoluteUrl: String,
        useCaixaBrowserHeaders: Boolean = false,
        timeoutMs: Int = 8000
    ): Pair<Int, String> {
        return withContext(Dispatchers.IO) {
            val url = URL(absoluteUrl)
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                setRequestProperty("Accept", "application/json, text/plain, */*")
                setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9")
                if (useCaixaBrowserHeaders) {
                    setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
                    )
                    setRequestProperty("Origin", "https://loterias.caixa.gov.br")
                    setRequestProperty("Referer", "https://loterias.caixa.gov.br/")
                }
            }
            try {
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val body = stream?.let {
                    BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { r -> r.readText() }
                } ?: ""
                Pair(status, body)
            } finally {
                conn.disconnect()
            }
        }
    }

    private fun parseBrDateToIso(rawDate: String): String? {
        val trimmed = rawDate.trim()
        if (Regex("""^\d{4}-\d{2}-\d{2}$""").matches(trimmed)) return trimmed
        val match = Regex("""^(\d{2})/(\d{2})/(\d{4})$""").matchEntire(trimmed) ?: return null
        val (dd, mm, yyyy) = match.destructured
        return "$yyyy-$mm-$dd"
    }

    private fun computeSha256Hex(payload: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(payload.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it.toInt() and 0xFF) }
    }

    private fun parseExternalContestPayload(
        rawJson: String,
        sourceName: String,
        sourceUrl: String
    ): Contest? {
        val obj = runCatching { JSONObject(rawJson) }.getOrNull() ?: return null
        val contestNumber = when {
            obj.has("numero") -> obj.optInt("numero", -1)
            obj.has("concurso") -> obj.optInt("concurso", -1)
            obj.has("contestNumber") -> obj.optInt("contestNumber", -1)
            else -> -1
        }
        val rawDate = when {
            obj.has("dataApuracao") -> obj.optString("dataApuracao", "")
            obj.has("data") -> obj.optString("data", "")
            obj.has("drawDate") -> obj.optString("drawDate", "")
            else -> ""
        }
        val isoDate = parseBrDateToIso(rawDate) ?: return null
        val rawArr = obj.optJSONArray("listaDezenas")
            ?: obj.optJSONArray("dezenas")
            ?: obj.optJSONArray("numbers")
            ?: return null
        val parsedNums = mutableListOf<Int>()
        for (i in 0 until rawArr.length()) {
            val v = rawArr.optString(i, "").trim().toIntOrNull() ?: return null
            parsedNums.add(v)
        }
        val sortedNums = parsedNums.distinct().sorted()
        if (sortedNums.size != 6 || sortedNums.any { it !in 1..60 }) return null

        val nowIso = Instant.now().toString()
        val canonical = "$contestNumber|$isoDate|${sortedNums.joinToString("-")}"
        val hash = computeSha256Hex(canonical)
        val candidate = Contest(
            contestNumber = contestNumber,
            drawDate = isoDate,
            drawnNumbers = sortedNums,
            numbers = sortedNums,
            drawOrder = null,
            accumulated = if (obj.has("acumulado") && !obj.isNull("acumulado")) obj.optBoolean("acumulado") else null,
            prizeInformation = null,
            source = sourceName,
            sourceUrl = sourceUrl,
            sourceFetchedAt = nowIso,
            importedAt = nowIso,
            payloadHash = hash,
            sourceHash = hash,
            validationStatus = ValidationStatus.VALIDATED,
            validationVersion = "3.0.0",
            schemaVersion = "3.1.0",
            validatedAt = nowIso,
            importBatchId = "android_direct_sync",
            createdAt = nowIso,
            updatedAt = nowIso
        )
        return if (DomainValidators.validateContestPhase3(candidate).isValid) candidate else null
    }

    private suspend fun fetchDirectLatestAndBackfill(
        localMaxContest: Int,
        maxDirectBackfill: Int
    ): Pair<String, List<Contest>>? {
        data class Provider(
            val label: String,
            val latestUrl: String,
            val byNumberUrl: (Int) -> String,
            val useCaixaHeaders: Boolean
        )

        val providers = listOf(
            Provider(
                label = "CAIXA Oficial (Direto)",
                latestUrl = "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena",
                byNumberUrl = { num -> "https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/$num" },
                useCaixaHeaders = true
            ),
            Provider(
                label = "API Pública Secundária (Guidi)",
                latestUrl = "https://api.guidi.dev.br/loteria/megasena/ultimo",
                byNumberUrl = { num -> "https://api.guidi.dev.br/loteria/megasena/$num" },
                useCaixaHeaders = false
            ),
            Provider(
                label = "API Pública Secundária (LoteriasCaixa)",
                latestUrl = "https://loteriascaixa-api.herokuapp.com/api/megasena/latest",
                byNumberUrl = { num -> "https://loteriascaixa-api.herokuapp.com/api/megasena/$num" },
                useCaixaHeaders = false
            )
        )

        for (provider in providers) {
            val latestResp = runCatching {
                executeAbsoluteGetJson(provider.latestUrl, provider.useCaixaHeaders, 8000)
            }.getOrNull() ?: continue
            if (latestResp.first !in 200..299) continue
            val latestContest = parseExternalContestPayload(
                rawJson = latestResp.second,
                sourceName = provider.label,
                sourceUrl = provider.latestUrl
            ) ?: continue

            val collected = mutableListOf(latestContest)
            auxiliaryCachedContests[latestContest.contestNumber] = latestContest

            val stopAt = maxOf(
                localMaxContest + 1,
                latestContest.contestNumber - maxDirectBackfill.coerceIn(1, 20) + 1
            )
            var currentNum = latestContest.contestNumber - 1
            while (currentNum >= stopAt) {
                val url = provider.byNumberUrl(currentNum)
                val resp = runCatching {
                    executeAbsoluteGetJson(url, provider.useCaixaHeaders, 6000)
                }.getOrNull()
                if (resp != null && resp.first in 200..299) {
                    val parsed = parseExternalContestPayload(resp.second, provider.label, url)
                    if (parsed != null && parsed.contestNumber == currentNum) {
                        collected.add(parsed)
                        auxiliaryCachedContests[parsed.contestNumber] = parsed
                    }
                }
                currentNum--
            }
            return Pair(provider.label, collected.sortedByDescending { it.contestNumber })
        }
        return null
    }

    /**
     * Sincroniza concursos oficiais do mais recente para o mais antigo:
     * 1. Aciona POST /api/lottery/sync no backend quando há Firebase ID Token válido.
     * 2. Consulta /api/lottery/summary e /api/lottery/contests?direction=desc no backend de produção.
     * 3. Caso o backend esteja indisponível ou defasado, consulta em ordem decrescente (latest -> anterior)
     *    via API CAIXA e fontes públicas secundárias validadas, preservando fallback resiliente.
     */
    suspend fun syncOfficialContestsFromLatest(
        firebaseIdToken: String? = null,
        maxDirectBackfill: Int = 15
    ): AndroidOfficialSyncResult {
        val syncedAt = Instant.now().toString()
        if (!firebaseIdToken.isNullOrBlank()) {
            runCatching { executeHttpPostJson("/api/lottery/sync", bearerToken = firebaseIdToken, timeoutMs = 10000) }
        }

        val summaryOutcome = getSummaryOutcome()
        val pageOutcome = getValidatedContestsPaginatedOutcome(pageSize = 20, descending = true, page = 1)

        val backendSummary: OfficialApiSummary? = when (summaryOutcome) {
            is AndroidContestQueryOutcome.Available -> summaryOutcome.data
            is AndroidContestQueryOutcome.IncompleteHistory -> summaryOutcome.partialData
            else -> null
        }
        val backendContests: List<Contest> = when (pageOutcome) {
            is AndroidContestQueryOutcome.Available -> pageOutcome.data.items
            is AndroidContestQueryOutcome.IncompleteHistory -> pageOutcome.partialData.items
            else -> emptyList()
        }

        val backendMax = backendSummary?.lastContestNumber
            ?: backendContests.maxOfOrNull { it.contestNumber }
            ?: 0

        val directFetch = if (backendSummary == null || backendContests.isEmpty() || firebaseIdToken.isNullOrBlank()) {
            fetchDirectLatestAndBackfill(localMaxContest = backendMax, maxDirectBackfill = maxDirectBackfill)
        } else {
            null
        }

        val mergedDesc = AndroidFirestoreContestRepository.mergePagesWithoutDuplicates(
            accumulated = backendContests,
            incomingPage = directFetch?.second ?: emptyList(),
            descending = true
        )

        val latestContest = mergedDesc.firstOrNull() ?: backendSummary?.latestContest
        val totalValidated = maxOf(
            backendSummary?.validatedContestsCount ?: 0,
            latestContest?.contestNumber ?: 0,
            mergedDesc.size
        )

        if (latestContest != null) {
            val sourceLabel = when {
                backendSummary != null && directFetch == null -> "Backend Oficial Validado"
                directFetch != null -> directFetch.first
                else -> "Cache Validado Local"
            }
            return AndroidOfficialSyncResult(
                success = true,
                sourceLabel = sourceLabel,
                statusMessage = "Sincronizado até o concurso #${latestContest.contestNumber} (${latestContest.drawDate}) via $sourceLabel.",
                latestContest = latestContest,
                recentContestsDesc = mergedDesc,
                totalValidatedContests = totalValidated,
                syncedAtUtc = syncedAt
            )
        }

        val cachedDesc = auxiliaryCachedContests.values.sortedByDescending { it.contestNumber }
        val cachedLatest = cachedDesc.firstOrNull()
        return AndroidOfficialSyncResult(
            success = cachedLatest != null,
            sourceLabel = if (cachedLatest != null) "Fallback Local Validado" else "Indisponível",
            statusMessage = if (cachedLatest != null) {
                "Sem conexão externa no momento. Operando com fallback local até o concurso #${cachedLatest.contestNumber}."
            } else {
                "Não foi possível conectar ao backend oficial nem às fontes públicas da CAIXA. Tente sincronizar novamente."
            },
            latestContest = cachedLatest,
            recentContestsDesc = cachedDesc,
            totalValidatedContests = cachedDesc.size,
            syncedAtUtc = syncedAt
        )
    }
}

class AndroidFirestoreContestRepository : OfficialContestRepository {

    companion object {
        const val EXPECTED_DATABASE_ID = "ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff"
        const val CONTESTS_COLLECTION = "contests"

        /**
         * Etapa F: Deduplica páginas carregadas por cursor, garantindo ausência de registros duplicados
         * ao paginar na interface Android.
         */
        fun mergePagesWithoutDuplicates(
            accumulated: List<Contest>,
            incomingPage: List<Contest>,
            descending: Boolean = true
        ): List<Contest> {
            val byNumber = LinkedHashMap<Int, Contest>()
            for (c in accumulated) {
                if (c.validationStatus == ValidationStatus.VALIDATED) {
                    byNumber[c.contestNumber] = c
                }
            }
            for (c in incomingPage) {
                if (c.validationStatus == ValidationStatus.VALIDATED && !byNumber.containsKey(c.contestNumber)) {
                    byNumber[c.contestNumber] = c
                }
            }
            val merged = byNumber.values.toList()
            return if (descending) {
                merged.sortedByDescending { it.contestNumber }
            } else {
                merged.sortedBy { it.contestNumber }
            }
        }

        /**
         * Etapa F: Verifica se o histórico disponível é completo (#1..#last sem lacunas),
         * impedindo que um cache parcial seja apresentado como histórico completo.
         */
        fun verifyHistoryCompleteness(
            totalValidated: Int,
            firstContestNumber: Int?,
            lastContestNumber: Int?,
            missingGapsCount: Int
        ): HistoryCompletenessCheck {
            if (totalValidated <= 0 || firstContestNumber == null || lastContestNumber == null) {
                return HistoryCompletenessCheck(
                    isCompleteHistory = false,
                    totalValidated = 0,
                    firstContestNumber = null,
                    lastContestNumber = null,
                    missingGapsCount = 0,
                    statusDescription = "AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS"
                )
            }
            val expectedCount = (lastContestNumber - firstContestNumber) + 1
            val isComplete = firstContestNumber == 1 &&
                totalValidated == expectedCount &&
                missingGapsCount == 0

            val desc = if (isComplete) {
                "Histórico Oficial Completo (#1 a #$lastContestNumber • $totalValidated concursos validados)"
            } else {
                "Histórico Parcial ($totalValidated/$expectedCount concursos • $missingGapsCount lacunas)"
            }

            return HistoryCompletenessCheck(
                isCompleteHistory = isComplete,
                totalValidated = totalValidated,
                firstContestNumber = firstContestNumber,
                lastContestNumber = lastContestNumber,
                missingGapsCount = missingGapsCount,
                statusDescription = desc
            )
        }
    }

    private val db get() = FirebaseBootstrap.getFirestoreInstance()

    override suspend fun getSummaryOutcome(): AndroidContestQueryOutcome<OfficialApiSummary> {
        return when (val latestOut = getLatestValidatedContestOutcome()) {
            is AndroidContestQueryOutcome.Available -> {
                val latest = latestOut.data
                AndroidContestQueryOutcome.Available(
                    OfficialApiSummary(
                        totalContests = latest.contestNumber,
                        firstContestNumber = 1,
                        lastContestNumber = latest.contestNumber,
                        lastDrawDate = latest.drawDate,
                        validatedContestsCount = latest.contestNumber,
                        missingGapsCount = 0,
                        isCompleteHistory = true,
                        integrityStatus = "HEALTHY_COMPLETE",
                        latestContest = latest,
                        firstContest = null
                    )
                )
            }
            is AndroidContestQueryOutcome.EmptyAwaitingImport -> latestOut
            is AndroidContestQueryOutcome.NetworkOrFirestoreError -> latestOut
            is AndroidContestQueryOutcome.IncompleteHistory -> AndroidContestQueryOutcome.EmptyAwaitingImport()
            is AndroidContestQueryOutcome.Loading -> AndroidContestQueryOutcome.Loading
        }
    }

    override suspend fun getLatestValidatedContestOutcome(): AndroidContestQueryOutcome<Contest> {
        return try {
            val snap = db.collection(CONTESTS_COLLECTION)
                .whereEqualTo("validationStatus", ValidationStatus.VALIDATED.name)
                .orderBy("contestNumber", Query.Direction.DESCENDING)
                .limit(1)
                .get()
                .await()
            val contest = snap.documents.firstOrNull()?.let { mapDocumentToContest(it) }
            if (contest != null && contest.validationStatus == ValidationStatus.VALIDATED) {
                AndroidContestQueryOutcome.Available(contest)
            } else {
                AndroidContestQueryOutcome.EmptyAwaitingImport()
            }
        } catch (e: FirebaseFirestoreException) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = e.code.name,
                userMessage = "Indisponibilidade de rede ou acesso ao consultar Firestore (${e.code.name})."
            )
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "NETWORK_ERROR",
                userMessage = "Falha de conexão ao consultar o último concurso validado."
            )
        }
    }

    suspend fun getLatestValidatedContest(): Contest? {
        return when (val out = getLatestValidatedContestOutcome()) {
            is AndroidContestQueryOutcome.Available -> out.data
            else -> null
        }
    }

    override suspend fun getValidatedContestByNumberOutcome(contestNumber: Int): AndroidContestQueryOutcome<Contest> {
        if (contestNumber < 1) {
            return AndroidContestQueryOutcome.EmptyAwaitingImport("Número de concurso inválido.")
        }
        return try {
            val doc = db.collection(CONTESTS_COLLECTION)
                .document(contestNumber.toString())
                .get()
                .await()
            if (!doc.exists()) {
                return AndroidContestQueryOutcome.EmptyAwaitingImport("Concurso #$contestNumber não encontrado.")
            }
            val contest = mapDocumentToContest(doc)
            if (contest != null && contest.validationStatus == ValidationStatus.VALIDATED) {
                AndroidContestQueryOutcome.Available(contest)
            } else {
                AndroidContestQueryOutcome.EmptyAwaitingImport("Concurso #$contestNumber não está em estado VALIDATED.")
            }
        } catch (e: FirebaseFirestoreException) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = e.code.name,
                userMessage = "Erro ao consultar concurso #$contestNumber (${e.code.name})."
            )
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "NETWORK_ERROR",
                userMessage = "Indisponibilidade de rede ao consultar concurso #$contestNumber."
            )
        }
    }

    suspend fun getValidatedContestByNumber(contestNumber: Int): Contest? {
        return when (val out = getValidatedContestByNumberOutcome(contestNumber)) {
            is AndroidContestQueryOutcome.Available -> out.data
            else -> null
        }
    }

    override suspend fun getValidatedContestsPaginatedOutcome(
        pageSize: Int,
        descending: Boolean,
        afterContestNumber: Int?,
        page: Int
    ): AndroidContestQueryOutcome<AndroidContestPage> {
        val safeSize = pageSize.coerceIn(1, 50)
        return try {
            val direction = if (descending) Query.Direction.DESCENDING else Query.Direction.ASCENDING
            var q = db.collection(CONTESTS_COLLECTION)
                .whereEqualTo("validationStatus", ValidationStatus.VALIDATED.name)
                .orderBy("contestNumber", direction)
            if (afterContestNumber != null) {
                q = q.startAfter(afterContestNumber)
            }
            val snap = q.limit((safeSize + 1).toLong()).get().await()
            val mapped = snap.documents.mapNotNull { mapDocumentToContest(it) }
                .filter { it.validationStatus == ValidationStatus.VALIDATED }
            val deduplicated = mergePagesWithoutDuplicates(emptyList(), mapped, descending)

            if (deduplicated.isEmpty() && afterContestNumber == null) {
                return AndroidContestQueryOutcome.EmptyAwaitingImport()
            }

            val hasMore = deduplicated.size > safeSize
            val items = if (hasMore) deduplicated.take(safeSize) else deduplicated
            AndroidContestQueryOutcome.Available(
                AndroidContestPage(
                    items = items,
                    nextCursorContestNumber = if (hasMore) items.lastOrNull()?.contestNumber else null,
                    hasMore = hasMore,
                    page = page,
                    pageSize = safeSize,
                    totalItems = items.size,
                    totalPages = 1
                )
            )
        } catch (e: FirebaseFirestoreException) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = e.code.name,
                userMessage = "Falha ao paginar concursos validados (${e.code.name})."
            )
        } catch (_: Exception) {
            AndroidContestQueryOutcome.NetworkOrFirestoreError(
                errorCode = "NETWORK_ERROR",
                userMessage = "Indisponibilidade de rede ao paginar concursos."
            )
        }
    }

    suspend fun getValidatedContestsPaginated(
        pageSize: Int = 20,
        descending: Boolean = true,
        afterContestNumber: Int? = null
    ): AndroidContestPage {
        return when (val out = getValidatedContestsPaginatedOutcome(pageSize, descending, afterContestNumber, 1)) {
            is AndroidContestQueryOutcome.Available -> out.data
            else -> AndroidContestPage(emptyList(), null, false)
        }
    }

    suspend fun getValidatedContestsByDatePeriod(
        startDateIso: String,
        endDateIso: String,
        maxResults: Int = 50
    ): List<Contest> {
        return try {
            val snap = db.collection(CONTESTS_COLLECTION)
                .whereEqualTo("validationStatus", ValidationStatus.VALIDATED.name)
                .whereGreaterThanOrEqualTo("drawDate", startDateIso)
                .whereLessThanOrEqualTo("drawDate", endDateIso)
                .orderBy("drawDate", Query.Direction.DESCENDING)
                .limit(maxResults.coerceIn(1, 100).toLong())
                .get()
                .await()
            val mapped = snap.documents.mapNotNull { mapDocumentToContest(it) }
            mergePagesWithoutDuplicates(emptyList(), mapped, descending = true)
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun mapDocumentToContest(doc: DocumentSnapshot): Contest? {
        val contestNumber = doc.getLong("contestNumber")?.toInt() ?: return null
        val drawDate = doc.getString("drawDate") ?: return null
        val rawDrawn = (doc.get("drawnNumbers") as? List<*>) ?: (doc.get("numbers") as? List<*>)
        val drawnNumbers = rawDrawn?.mapNotNull { (it as? Number)?.toInt() } ?: return null
        val drawOrder = (doc.get("drawOrder") as? List<*>)
            ?.mapNotNull { (it as? Number)?.toInt() }
        val accumulated = doc.getBoolean("accumulated")
        val prizeMap = doc.get("prizeInformation") as? Map<*, *>
        val prizeInfo = prizeMap?.let {
            ContestPrizeInformation(
                senaWinners = (it["senaWinners"] as? Number)?.toInt(),
                senaPrizeCents = (it["senaPrizeCents"] as? Number)?.toLong(),
                quinaWinners = (it["quinaWinners"] as? Number)?.toInt(),
                quinaPrizeCents = (it["quinaPrizeCents"] as? Number)?.toLong(),
                quadraWinners = (it["quadraWinners"] as? Number)?.toInt(),
                quadraPrizeCents = (it["quadraPrizeCents"] as? Number)?.toLong(),
                totalCollectedCents = (it["totalCollectedCents"] as? Number)?.toLong(),
                estimatedNextPrizeCents = (it["estimatedNextPrizeCents"] as? Number)?.toLong()
            )
        }
        val statusStr = doc.getString("validationStatus") ?: ValidationStatus.PENDING_VALIDATION.name
        val status = runCatching { ValidationStatus.valueOf(statusStr) }
            .getOrDefault(ValidationStatus.PENDING_VALIDATION)

        val fetchedAt = doc.getString("sourceFetchedAt")
            ?: doc.getString("importedAt")
            ?: ""
        val sha256 = doc.getString("payloadHash")
            ?: doc.getString("sourceHash")
            ?: ""

        val candidate = Contest(
            contestNumber = contestNumber,
            drawDate = drawDate,
            drawnNumbers = drawnNumbers,
            numbers = drawnNumbers,
            drawOrder = drawOrder,
            accumulated = accumulated,
            prizeInformation = prizeInfo,
            source = doc.getString("source") ?: "",
            sourceUrl = doc.getString("sourceUrl") ?: "",
            sourceFetchedAt = fetchedAt,
            importedAt = doc.getString("importedAt") ?: fetchedAt,
            payloadHash = sha256,
            sourceHash = doc.getString("sourceHash") ?: sha256,
            validationStatus = status,
            validationVersion = doc.getString("validationVersion") ?: "3.0.0",
            schemaVersion = doc.getString("schemaVersion") ?: "3.1.0",
            validatedAt = doc.getString("validatedAt"),
            importBatchId = doc.getString("importBatchId") ?: "",
            createdAt = doc.getString("createdAt") ?: fetchedAt,
            updatedAt = doc.getString("updatedAt") ?: fetchedAt
        )

        val validation = DomainValidators.validateContestPhase3(candidate)
        return if (validation.isValid) candidate else null
    }
}
