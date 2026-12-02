package br.com.megasenainteligente.ai.presentation.state

import br.com.megasenainteligente.ai.core.AnalysisWindow
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.core.NumberCategory
import br.com.megasenainteligente.ai.core.StrategyType
import br.com.megasenainteligente.ai.domain.AiAdvisoryExplanationResultKt
import br.com.megasenainteligente.ai.domain.Contest

/**
 * MÓDULO 4: PRESENTATION / UI STATE — Estados Imutáveis da Interface (Fases 2 e 3/10)
 */

enum class MainBottomTab(
    val route: String,
    val title: String,
    val contentDescription: String
) {
    INICIO("inicio", "Início", "Aba Início e Dashboard Principal"),
    ESTATISTICAS("estatisticas", "Estatísticas", "Aba Estatísticas das 60 Dezenas"),
    GERAR_JOGOS("gerar_jogos", "Gerar jogos", "Aba Configuração de Geração de Jogos"),
    MEUS_JOGOS("meus_jogos", "Meus jogos", "Aba Jogos Salvos e Simulações"),
    FINANCEIRO("financeiro", "Financeiro", "Aba Orçamento e Controle de Apostas")
}

enum class SecondaryOverlayRoute {
    NONE,
    CONFIGURACOES,
    HISTORICO_CONCURSOS,
    SIMULACOES,
    AI_EXPLICATIVA
}

enum class ScreenViewStateMode {
    CONTENT_READY,
    EMPTY_STATE,
    LOADING_STATE,
    ERROR_STATE
}

/**
 * Estados obrigatórios da Seção 11 da Fase 3/10:
 * - Carregando
 * - Histórico disponível
 * - Histórico ainda não importado
 * - Sincronização em andamento
 * - Erro de conexão
 * - Dados desatualizados
 * - Divergência aguardando revisão
 */
enum class Phase3HistoryAvailabilityState(val label: String) {
    LOADING("Carregando histórico oficial..."),
    AVAILABLE("Histórico oficial disponível e validado"),
    NOT_IMPORTED("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS"),
    SYNC_IN_PROGRESS("Sincronização incremental em andamento..."),
    CONNECTION_ERROR("Erro de conexão ao consultar resultados"),
    OUTDATED("Dados desatualizados — sincronização recomendada"),
    NEEDS_REVIEW("Divergência aguardando revisão humana")
}

data class DemoVisualNumberIndicator(
    val number: Int,
    val demoCategory: NumberCategory?,
    val demoFrequencyText: String,
    val demoDelayText: String,
    val isDemonstrationVisualOnly: Boolean = true
)

data class SavedDemoGameItem(
    val id: String,
    val createdAtLabel: String,
    val targetContestLabel: String,
    val numbers: List<Int>,
    val estimatedCostCents: Long,
    val statusLabel: String,
    val strategy: StrategyType = StrategyType.MISTA,
    val isDemonstrationRecord: Boolean = true
)

data class FinancialLedgerEntry(
    val id: String,
    val dateLabel: String,
    val contestLabel: String,
    val description: String,
    val amountCents: Long,
    val gamesCount: Int,
    val isDemonstrationOnly: Boolean = true
)

data class AiAdvisoryHistoryItem(
    val id: String,
    val userQuery: String,
    val response: AiAdvisoryExplanationResultKt
)

data class Phase2UiState(
    val selectedBottomTab: MainBottomTab = MainBottomTab.INICIO,
    val navigationBackStack: List<MainBottomTab> = listOf(MainBottomTab.INICIO),
    val activeOverlay: SecondaryOverlayRoute = SecondaryOverlayRoute.NONE,
    val isDarkTheme: Boolean = true, // Tema escuro como principal
    val fontScaleMultiplier: Float = 1.0f,
    val viewStateMode: ScreenViewStateMode = ScreenViewStateMode.CONTENT_READY,
    val showDemoVisualIndicators: Boolean = false,
    val selectedAnalysisWindow: AnalysisWindow = AnalysisWindow.LAST_100,

    // Fase 3/10: Integração com o Histórico Oficial Validado
    val historyAvailabilityState: Phase3HistoryAvailabilityState = Phase3HistoryAvailabilityState.AVAILABLE,
    val latestValidatedContest: Contest? = null,
    val totalValidatedContestsCount: Int = 0,
    val lastOfficialSyncTimestamp: String? = null,
    val syncStatusMessage: String? = null,
    val syncSourceLabel: String? = null,
    val paginatedHistoryContests: List<Contest> = emptyList(),
    val historyCurrentPage: Int = 1,
    val historyPageSize: Int = 20,
    val historyTotalPages: Int = 1,
    val historySearchContestNumber: Int? = null,
    val historyFilterStartDateIso: String? = null,
    val historyFilterEndDateIso: String? = null,
    val selectedContestForDetail: Contest? = null,

    // Parâmetros de Geração (Estratégia MISTA — soma obrigatória = 6)
    val selectedStrategy: StrategyType = StrategyType.MISTA,
    val numbersPerGame: Int = AppConfig.NUMBERS_PER_GAME,
    val requestedGamesCount: Int = 2,
    val hotCountTarget: Int = 3,
    val intermediateCountTarget: Int = 2,
    val coldCountTarget: Int = 1,
    val generationBannerNotice: String? = null,

    // Controle Financeiro (Exclusivamente em centavos inteiros Long)
    val budgetPerContestCents: Long = AppConfig.INITIAL_BUDGET_CENTS, // 3000L = R$ 30,00 por concurso
    val unitBetPriceCents: Long = AppConfig.DEFAULT_UNIT_BET_PRICE_CENTS, // 600L = R$ 6,00 conforme CAIXA
    val reservedAmountCents: Long = 0L,
    val financialValidationError: String? = null,

    // Jogos Salvos
    val savedGames: List<SavedDemoGameItem> = emptyList(),
    val selectedGameForDetail: SavedDemoGameItem? = null,

    // Diálogo de confirmação
    val isLogoutDialogVisible: Boolean = false,
    val statusFeedbackBanner: String? = null,

    // Fase 6 / 6.2: IA Explicativa fundamentada (aditiva, sem alterar Fases 1-5)
    val aiQueryInput: String = "",
    val isAiQueryLoading: Boolean = false,
    val latestAiExplanation: AiAdvisoryExplanationResultKt? = null,
    val aiExplanationHistory: List<AiAdvisoryHistoryItem> = emptyList(),
    val aiValidationError: String? = null
) {
    val availableBalanceCents: Long
        get() = (budgetPerContestCents - reservedAmountCents).coerceAtLeast(0L)

    val maxAffordableGamesInBudget: Int
        get() = if (unitBetPriceCents > 0L) (budgetPerContestCents / unitBetPriceCents).toInt() else 0

    val estimatedGenerationCostCents: Long
        get() = requestedGamesCount.toLong() * unitBetPriceCents

    val isGenerationWithinBudget: Boolean
        get() = estimatedGenerationCostCents <= availableBalanceCents

    val isMixedDistributionValid: Boolean
        get() = (hotCountTarget in 2..3) &&
                (intermediateCountTarget in 1..2) &&
                (coldCountTarget in 1..2) &&
                (hotCountTarget + intermediateCountTarget + coldCountTarget == AppConfig.NUMBERS_PER_GAME)
}
