package br.com.megasenainteligente.ai.presentation.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import br.com.megasenainteligente.ai.core.AnalysisWindow
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.data.ApiContestRepository
import br.com.megasenainteligente.ai.domain.DomainValidators
import br.com.megasenainteligente.ai.domain.ExplainableAiEnginePhase6Kt
import br.com.megasenainteligente.ai.presentation.state.AiAdvisoryHistoryItem
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState
import br.com.megasenainteligente.ai.presentation.state.Phase3HistoryAvailabilityState
import br.com.megasenainteligente.ai.presentation.state.SavedDemoGameItem
import br.com.megasenainteligente.ai.presentation.state.ScreenViewStateMode
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * MÓDULO 4: PRESENTATION / VIEWMODEL — Gerenciamento de Estado Imutável via StateFlow (Fase 2/10)
 *
 * Responsabilidades:
 * - Navegação entre as 5 áreas inferiores e telas superiores (Configurações, Histórico, Simulações)
 * - Pilha de retorno (BackHandler do Android)
 * - Validação da distribuição experimental MISTA (2–3 quentes, 1–2 intermediárias, 1–2 frias, soma = 6)
 * - Validação estrita de orçamento em centavos inteiros (Long) sem permitir negativos ou excesso de teto
 * - Alternância de Tema Escuro (Principal) e Tema Claro (Preparado)
 * - Controle explícito de estados de visualização (Conteúdo, Vazio, Carregamento, Erro)
 */
class MainUiViewModel(
    private val contestRepository: ApiContestRepository = ApiContestRepository()
) : ViewModel() {

    private val _uiState = MutableStateFlow(Phase2UiState())
    val uiState: StateFlow<Phase2UiState> = _uiState.asStateFlow()

    fun syncOfficialContests(firebaseIdTokenProvider: (suspend () -> String?)? = null) {
        if (_uiState.value.historyAvailabilityState == Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS) {
            return
        }
        _uiState.update {
            it.copy(
                historyAvailabilityState = Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS,
                syncStatusMessage = "Sincronizando concursos oficiais (do mais recente para o mais antigo)..."
            )
        }
        viewModelScope.launch {
            val token = runCatching { firebaseIdTokenProvider?.invoke() }.getOrNull()
            val result = contestRepository.syncOfficialContestsFromLatest(firebaseIdToken = token)
            _uiState.update { current ->
                current.copy(
                    historyAvailabilityState = if (result.success) {
                        Phase3HistoryAvailabilityState.AVAILABLE
                    } else {
                        Phase3HistoryAvailabilityState.CONNECTION_ERROR
                    },
                    latestValidatedContest = result.latestContest ?: current.latestValidatedContest,
                    totalValidatedContestsCount = if (result.totalValidatedContests > 0) {
                        result.totalValidatedContests
                    } else {
                        current.totalValidatedContestsCount
                    },
                    lastOfficialSyncTimestamp = result.syncedAtUtc,
                    syncStatusMessage = result.statusMessage,
                    syncSourceLabel = result.sourceLabel,
                    paginatedHistoryContests = if (result.recentContestsDesc.isNotEmpty()) {
                        result.recentContestsDesc
                    } else {
                        current.paginatedHistoryContests
                    }
                )
            }
        }
    }

    fun selectBottomTab(tab: MainBottomTab) {
        _uiState.update { current ->
            val updatedStack = if (current.selectedBottomTab != tab) {
                (current.navigationBackStack + tab).takeLast(10)
            } else {
                current.navigationBackStack
            }
            current.copy(
                selectedBottomTab = tab,
                navigationBackStack = updatedStack,
                activeOverlay = SecondaryOverlayRoute.NONE,
                generationBannerNotice = null,
                statusFeedbackBanner = null
            )
        }
    }

    fun openOverlay(overlay: SecondaryOverlayRoute) {
        _uiState.update { current ->
            current.copy(
                activeOverlay = overlay,
                statusFeedbackBanner = null
            )
        }
    }

    /**
     * Suporte ao botão Voltar do Android:
     * 1. Fecha diálogo ou modal de detalhe se aberto.
     * 2. Fecha tela sobreposta (Configurações / Histórico / Simulações) se aberta.
     * 3. Desempilha a aba anterior ou retorna para Início.
     * Retorna true se consumiu o evento de voltar, ou false se já está na raiz (Início).
     */
    fun handleBackPress(): Boolean {
        val current = _uiState.value
        if (current.selectedGameForDetail != null) {
            _uiState.update { it.copy(selectedGameForDetail = null) }
            return true
        }
        if (current.isLogoutDialogVisible) {
            _uiState.update { it.copy(isLogoutDialogVisible = false) }
            return true
        }
        if (current.activeOverlay != SecondaryOverlayRoute.NONE) {
            _uiState.update { it.copy(activeOverlay = SecondaryOverlayRoute.NONE) }
            return true
        }
        if (current.navigationBackStack.size > 1) {
            val newStack = current.navigationBackStack.dropLast(1)
            val previousTab = newStack.last()
            _uiState.update {
                it.copy(
                    selectedBottomTab = previousTab,
                    navigationBackStack = newStack
                )
            }
            return true
        }
        if (current.selectedBottomTab != MainBottomTab.INICIO) {
            _uiState.update {
                it.copy(
                    selectedBottomTab = MainBottomTab.INICIO,
                    navigationBackStack = listOf(MainBottomTab.INICIO)
                )
            }
            return true
        }
        return false
    }

    fun toggleDarkTheme(enabled: Boolean) {
        _uiState.update { it.copy(isDarkTheme = enabled) }
    }

    fun setViewStateMode(mode: ScreenViewStateMode) {
        _uiState.update { it.copy(viewStateMode = mode) }
    }

    fun toggleDemoVisualIndicators(enabled: Boolean) {
        _uiState.update { it.copy(showDemoVisualIndicators = enabled) }
    }

    fun selectAnalysisWindow(window: AnalysisWindow) {
        _uiState.update { it.copy(selectedAnalysisWindow = window) }
    }

    fun updateMixedDistribution(hot: Int, intermediate: Int, cold: Int) {
        val validHot = hot.coerceIn(2, 3)
        val validInterm = intermediate.coerceIn(1, 2)
        val validCold = cold.coerceIn(1, 2)
        val sum = validHot + validInterm + validCold

        val notice = if (sum != AppConfig.NUMBERS_PER_GAME) {
            "A soma das categorias ($validHot quentes + $validInterm intermediárias + $validCold frias = $sum) deve totalizar exatamente 6 dezenas."
        } else {
            null
        }

        _uiState.update {
            it.copy(
                hotCountTarget = validHot,
                intermediateCountTarget = validInterm,
                coldCountTarget = validCold,
                generationBannerNotice = notice
            )
        }
    }

    fun updateRequestedGamesCount(count: Int) {
        val safeCount = count.coerceIn(1, 20)
        _uiState.update { current ->
            val estimatedCost = safeCount.toLong() * current.unitBetPriceCents
            val notice = if (estimatedCost > current.availableBalanceCents) {
                "O custo estimado supera o saldo disponível no orçamento configurado."
            } else {
                null
            }
            current.copy(
                requestedGamesCount = safeCount,
                generationBannerNotice = notice
            )
        }
    }

    fun onGenerateGamesClicked() {
        val current = _uiState.value
        if (!current.isMixedDistributionValid) {
            _uiState.update {
                it.copy(
                    generationBannerNotice = "Ajuste a distribuição para totalizar exatamente 6 dezenas (2–3 quentes, 1–2 intermediárias, 1–2 frias)."
                )
            }
            return
        }
        if (!current.isGenerationWithinBudget) {
            _uiState.update {
                it.copy(
                    generationBannerNotice = "Orçamento insuficiente para a quantidade de jogos solicitada."
                )
            }
            return
        }
        _uiState.update {
            it.copy(
                generationBannerNotice = "MODO FASE 2: Parâmetros validados com sucesso. O motor combinatório real será ativado na Fase 4/5 após homologação da base histórica oficial."
            )
        }
    }

    fun updateBudgetInCents(newBudgetCents: Long, newUnitPriceCents: Long) {
        if (newBudgetCents <= 0L || newUnitPriceCents <= 0L) {
            _uiState.update {
                it.copy(
                    financialValidationError = "Valores negativos ou zero não são permitidos. Informe valores positivos em centavos."
                )
            }
            return
        }
        val validation = DomainValidators.validateBudgetCents(newBudgetCents, newUnitPriceCents)
        if (!validation.isValid) {
            _uiState.update {
                it.copy(
                    financialValidationError = validation.errors.joinToString(" ")
                )
            }
            return
        }
        if (_uiState.value.reservedAmountCents > newBudgetCents) {
            _uiState.update {
                it.copy(
                    financialValidationError = "O novo orçamento não pode ser menor que o valor já reservado (${_uiState.value.reservedAmountCents} centavos)."
                )
            }
            return
        }

        _uiState.update {
            it.copy(
                budgetPerContestCents = newBudgetCents,
                unitBetPriceCents = newUnitPriceCents,
                financialValidationError = null,
                statusFeedbackBanner = "Orçamento atualizado em centavos inteiros ($newBudgetCents centavos)."
            )
        }
    }

    fun loadDemonstrationSavedGames() {
        val current = _uiState.value
        val unitCost = current.unitBetPriceCents
        if (unitCost * 2 > current.budgetPerContestCents) {
            _uiState.update {
                it.copy(
                    financialValidationError = "Orçamento insuficiente para carregar os 2 jogos demonstrativos."
                )
            }
            return
        }

        val demoGames = listOf(
            SavedDemoGameItem(
                id = "DEMO-01",
                createdAtLabel = "Demonstração Visual (Fase 2)",
                targetContestLabel = "Concurso Demonstrativo (Não Oficial)",
                numbers = listOf(4, 12, 23, 38, 45, 59),
                estimatedCostCents = unitCost,
                statusLabel = "REGISTRO DEMONSTRATIVO LOCAL"
            ),
            SavedDemoGameItem(
                id = "DEMO-02",
                createdAtLabel = "Demonstração Visual (Fase 2)",
                targetContestLabel = "Concurso Demonstrativo (Não Oficial)",
                numbers = listOf(7, 19, 28, 34, 47, 56),
                estimatedCostCents = unitCost,
                statusLabel = "REGISTRO DEMONSTRATIVO LOCAL"
            )
        )

        _uiState.update {
            it.copy(
                savedGames = demoGames,
                reservedAmountCents = unitCost * demoGames.size,
                financialValidationError = null
            )
        }
    }

    fun clearDemonstrationSavedGames() {
        _uiState.update {
            it.copy(
                savedGames = emptyList(),
                reservedAmountCents = 0L,
                selectedGameForDetail = null
            )
        }
    }

    fun selectGameForDetail(game: SavedDemoGameItem?) {
        _uiState.update { it.copy(selectedGameForDetail = game) }
    }

    fun setLogoutDialogVisible(visible: Boolean) {
        _uiState.update { it.copy(isLogoutDialogVisible = visible) }
    }

    fun openAiAdvisory() {
        _uiState.update {
            it.copy(
                activeOverlay = SecondaryOverlayRoute.AI_EXPLICATIVA,
                aiValidationError = null
            )
        }
    }

    fun updateAiQueryInput(query: String) {
        _uiState.update {
            it.copy(
                aiQueryInput = query.take(2000),
                aiValidationError = null
            )
        }
    }

    fun clearAiAdvisoryError() {
        _uiState.update { it.copy(aiValidationError = null) }
    }

    fun submitAiAdvisoryQuery(
        authenticatedUserId: String = "android-authenticated-user",
        queryOverride: String? = null
    ) {
        val current = _uiState.value
        val rawQuery = (queryOverride ?: current.aiQueryInput).trim()
        val inspection = ExplainableAiEnginePhase6Kt.inspectUserPrompt(rawQuery)
        if (!inspection.isSafeToProcess && inspection.detectedRuleIds.contains("INVALID_EMPTY_PROMPT")) {
            _uiState.update {
                it.copy(
                    aiValidationError = inspection.blockedReason,
                    isAiQueryLoading = false
                )
            }
            return
        }

        val targetContest = (current.latestValidatedContest?.contestNumber ?: 3080) + 1
        val result = ExplainableAiEnginePhase6Kt.explainAdvisoryQuery(
            query = rawQuery,
            userId = authenticatedUserId,
            contestNumber = targetContest,
            snapshotId = "android-snapshot-${current.selectedAnalysisWindow.name.lowercase()}",
            inputHistoryHash = "server-verified-sha256",
            budgetCents = current.budgetPerContestCents,
            unitBetPriceCents = current.unitBetPriceCents,
            savedGamesCount = current.savedGames.size
        )

        val historyItem = AiAdvisoryHistoryItem(
            id = "ai-hist-${current.aiExplanationHistory.size + 1}",
            userQuery = rawQuery,
            response = result
        )

        _uiState.update { state ->
            state.copy(
                aiQueryInput = if (queryOverride == null) "" else state.aiQueryInput,
                isAiQueryLoading = false,
                latestAiExplanation = result,
                aiExplanationHistory = (listOf(historyItem) + state.aiExplanationHistory).take(25),
                aiValidationError = null
            )
        }
    }
}
