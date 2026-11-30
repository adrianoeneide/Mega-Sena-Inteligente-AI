package br.com.megasenainteligente.ai.presentation.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.presentation.components.AppTopBar
import br.com.megasenainteligente.ai.presentation.components.BottomNavigationBar
import br.com.megasenainteligente.ai.presentation.components.EmptyState
import br.com.megasenainteligente.ai.presentation.screens.*
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute
import br.com.megasenainteligente.ai.presentation.theme.MegaSenaTheme
import br.com.megasenainteligente.ai.presentation.viewmodel.MainUiViewModel

/**
 * MÓDULO 5: NAVIGATION — Shell de Navegação Principal Jetpack Compose (Fase 2/10)
 *
 * Implementa:
 * - Navegação inferior com 5 áreas (Início, Estatísticas, Gerar jogos, Meus jogos, Financeiro)
 * - Configurações acessível pelo topo (`AppTopBar`)
 * - Suporte nativo ao botão Voltar do Android (`BackHandler`)
 */
@Composable
fun MegaSenaPhase2NavHost(
    viewModel: MainUiViewModel
) {
    val uiState by viewModel.uiState.collectAsState()

    val canNavigateBack = uiState.activeOverlay != SecondaryOverlayRoute.NONE ||
            uiState.navigationBackStack.size > 1 ||
            uiState.selectedBottomTab != MainBottomTab.INICIO ||
            uiState.selectedGameForDetail != null ||
            uiState.isLogoutDialogVisible

    BackHandler(enabled = canNavigateBack) {
        viewModel.handleBackPress()
    }

    MegaSenaTheme(darkTheme = uiState.isDarkTheme) {
        Scaffold(
            topBar = {
                AppTopBar(
                    title = AppConfig.APP_NAME,
                    userStatusLabel = "Fase 2/10 · Interface Android Nativa",
                    onOpenSettings = {
                        viewModel.openOverlay(SecondaryOverlayRoute.CONFIGURACOES)
                    },
                    onBackClick = if (canNavigateBack) {
                        { viewModel.handleBackPress() }
                    } else null
                )
            },
            bottomBar = {
                BottomNavigationBar(
                    selectedTab = uiState.selectedBottomTab,
                    onSelectTab = { viewModel.selectBottomTab(it) }
                )
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                when (uiState.activeOverlay) {
                    SecondaryOverlayRoute.CONFIGURACOES -> {
                        SettingsScreen(
                            uiState = uiState,
                            onToggleDarkTheme = { viewModel.toggleDarkTheme(it) },
                            onRequestLogoutConfirmation = { viewModel.setLogoutDialogVisible(true) },
                            onConfirmPreparedLogout = { viewModel.setLogoutDialogVisible(false) },
                            onDismissLogoutConfirmation = { viewModel.setLogoutDialogVisible(false) }
                        )
                    }
                    SecondaryOverlayRoute.HISTORICO_CONCURSOS -> {
                        Box(modifier = Modifier.padding(16.dp)) {
                            EmptyState(
                                title = AppConfig.SYNC_AWAITING_MESSAGE,
                                description = "Histórico de concursos oficiais: a importação real será implementada na Fase 3. Nenhum concurso fictício é exibido.",
                                actionLabel = "Voltar ao Início",
                                onActionClick = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                            )
                        }
                    }
                    SecondaryOverlayRoute.SIMULACOES -> {
                        Box(modifier = Modifier.padding(16.dp)) {
                            EmptyState(
                                title = "Simulações Retrospectivas (Preparado)",
                                description = "O motor de simulação e backtesting pertence às Fases 6 e 7.",
                                actionLabel = "Voltar ao Início",
                                onActionClick = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                            )
                        }
                    }
                    SecondaryOverlayRoute.AI_EXPLICATIVA -> {
                        ExplainableAiScreen(
                            uiState = uiState,
                            onQueryChange = { viewModel.updateAiQueryInput(it) },
                            onSubmitQuery = { viewModel.submitAiAdvisoryQuery() },
                            onQuickPromptClick = { quick ->
                                viewModel.submitAiAdvisoryQuery(queryOverride = quick)
                            },
                            onClose = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                        )
                    }
                    SecondaryOverlayRoute.NONE -> {
                        when (uiState.selectedBottomTab) {
                            MainBottomTab.INICIO -> DashboardScreen(
                                uiState = uiState,
                                onNavigateTab = { viewModel.selectBottomTab(it) },
                                onOpenOverlay = { viewModel.openOverlay(it) }
                            )
                            MainBottomTab.ESTATISTICAS -> StatisticsScreen(
                                uiState = uiState,
                                onSelectWindow = { viewModel.selectAnalysisWindow(it) },
                                onToggleDemoVisualIndicators = { viewModel.toggleDemoVisualIndicators(it) }
                            )
                            MainBottomTab.GERAR_JOGOS -> GenerateGamesScreen(
                                uiState = uiState,
                                onUpdateDistribution = { h, i, c ->
                                    viewModel.updateMixedDistribution(h, i, c)
                                },
                                onUpdateGamesCount = { viewModel.updateRequestedGamesCount(it) },
                                onGenerateClick = { viewModel.onGenerateGamesClicked() }
                            )
                            MainBottomTab.MEUS_JOGOS -> MyGamesScreen(
                                uiState = uiState,
                                onLoadDemoGames = { viewModel.loadDemonstrationSavedGames() },
                                onClearDemoGames = { viewModel.clearDemonstrationSavedGames() },
                                onSelectGameDetail = { viewModel.selectGameForDetail(it) },
                                onChangeViewStateMode = { viewModel.setViewStateMode(it) }
                            )
                            MainBottomTab.FINANCEIRO -> FinancialScreen(
                                uiState = uiState,
                                onUpdateBudgetCents = { b, u -> viewModel.updateBudgetInCents(b, u) }
                            )
                        }
                    }
                }
            }
        }
    }
}
