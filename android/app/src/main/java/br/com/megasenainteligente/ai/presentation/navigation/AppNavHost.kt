package br.com.megasenainteligente.ai.presentation.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.firebase.AndroidAuthSessionState
import br.com.megasenainteligente.ai.firebase.AppSigningCertificateInfo
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.screens.*
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.Phase3HistoryAvailabilityState
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute
import br.com.megasenainteligente.ai.presentation.theme.MegaSenaTheme
import br.com.megasenainteligente.ai.presentation.viewmodel.MainUiViewModel

/**
 * MÓDULO 5: NAVIGATION — Shell de Navegação Principal Jetpack Compose
 *
 * Implementa:
 * - Navegação inferior com 5 áreas (Início, Estatísticas, Gerar jogos, Meus jogos, Financeiro)
 * - Configurações acessível pelo topo (`AppTopBar`) com status real do FirebaseAuth
 * - Suporte nativo ao botão Voltar do Android (`BackHandler`)
 * - Histórico de concursos oficiais sincronizado do mais recente para o mais antigo
 */
@Composable
fun MegaSenaPhase2NavHost(
    viewModel: MainUiViewModel,
    authState: AndroidAuthSessionState = AndroidAuthSessionState.Unauthenticated,
    isFirebaseConfigured: Boolean = false,
    signingCertInfo: AppSigningCertificateInfo? = null,
    onSignInWithGoogle: () -> Unit = {},
    onConfirmSignOut: () -> Unit = {},
    onSyncOfficialContests: () -> Unit = {}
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

    val topBarStatusLabel = when (authState) {
        is AndroidAuthSessionState.Authenticated -> {
            val idLabel = authState.email?.takeIf { it.isNotBlank() } ?: authState.uid
            "$idLabel · Google/Firebase"
        }
        is AndroidAuthSessionState.Authenticating -> "Autenticando com Google..."
        is AndroidAuthSessionState.Error -> "Erro de autenticação · Toque em Ajustes"
        is AndroidAuthSessionState.Unauthenticated -> "Sessão não autenticada · Entrar em Ajustes"
    }

    val authenticatedUid = (authState as? AndroidAuthSessionState.Authenticated)?.uid
        ?: "android-unauthenticated-user"

    MegaSenaTheme(darkTheme = uiState.isDarkTheme) {
        Scaffold(
            topBar = {
                AppTopBar(
                    title = AppConfig.APP_NAME,
                    userStatusLabel = topBarStatusLabel,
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
                            authState = authState,
                            isFirebaseConfigured = isFirebaseConfigured,
                            signingCertInfo = signingCertInfo,
                            onToggleDarkTheme = { viewModel.toggleDarkTheme(it) },
                            onSignInWithGoogle = onSignInWithGoogle,
                            onRequestLogoutConfirmation = { viewModel.setLogoutDialogVisible(true) },
                            onConfirmSignOut = onConfirmSignOut,
                            onDismissLogoutConfirmation = { viewModel.setLogoutDialogVisible(false) }
                        )
                    }
                    SecondaryOverlayRoute.HISTORICO_CONCURSOS -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            SectionHeader(
                                title = "Histórico de Concursos Oficiais",
                                subtitle = uiState.syncStatusMessage
                                    ?: "Ordem decrescente (do concurso mais recente para o mais antigo)"
                            )
                            Button(
                                onClick = onSyncOfficialContests,
                                enabled = uiState.historyAvailabilityState != Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .sizeIn(minHeight = 48.dp)
                            ) {
                                Text(
                                    if (uiState.historyAvailabilityState == Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS) {
                                        "Sincronizando concursos..."
                                    } else {
                                        "Sincronizar Concursos Oficiais"
                                    }
                                )
                            }
                            if (uiState.historyAvailabilityState == Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS &&
                                uiState.paginatedHistoryContests.isEmpty()
                            ) {
                                LoadingState(message = "Buscando concursos do mais recente para o mais antigo...")
                            } else if (uiState.paginatedHistoryContests.isEmpty()) {
                                EmptyState(
                                    title = AppConfig.SYNC_AWAITING_MESSAGE,
                                    description = uiState.syncStatusMessage
                                        ?: "Toque em Sincronizar Concursos Oficiais para buscar os resultados validados.",
                                    actionLabel = "Voltar ao Início",
                                    onActionClick = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                                )
                            } else {
                                uiState.paginatedHistoryContests.forEach { contest ->
                                    DashboardCard(
                                        title = "Concurso #${contest.contestNumber}",
                                        subtitle = "Data: ${contest.drawDate} · Fonte: ${contest.source}",
                                        badgeLabel = "VALIDADO"
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            contest.drawnNumbers.forEach { n ->
                                                NumberBall(number = n, category = null)
                                            }
                                        }
                                    }
                                }
                                OutlinedButton(
                                    onClick = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) },
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .sizeIn(minHeight = 48.dp)
                                ) {
                                    Text("Voltar ao Início")
                                }
                            }
                        }
                    }
                    SecondaryOverlayRoute.SIMULACOES -> {
                        Box(modifier = Modifier.padding(16.dp)) {
                            EmptyState(
                                title = "Simulações Retrospectivas",
                                description = "As simulações retrospectivas auditáveis estão disponíveis no painel web autenticado e conectadas ao histórico validado.",
                                actionLabel = "Voltar ao Início",
                                onActionClick = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                            )
                        }
                    }
                    SecondaryOverlayRoute.AI_EXPLICATIVA -> {
                        ExplainableAiScreen(
                            uiState = uiState,
                            onQueryChange = { viewModel.updateAiQueryInput(it) },
                            onSubmitQuery = {
                                viewModel.submitAiAdvisoryQuery(authenticatedUserId = authenticatedUid)
                            },
                            onQuickPromptClick = { quick ->
                                viewModel.submitAiAdvisoryQuery(
                                    authenticatedUserId = authenticatedUid,
                                    queryOverride = quick
                                )
                            },
                            onClose = { viewModel.openOverlay(SecondaryOverlayRoute.NONE) }
                        )
                    }
                    SecondaryOverlayRoute.NONE -> {
                        when (uiState.selectedBottomTab) {
                            MainBottomTab.INICIO -> DashboardScreen(
                                uiState = uiState,
                                onNavigateTab = { viewModel.selectBottomTab(it) },
                                onOpenOverlay = { viewModel.openOverlay(it) },
                                onSyncOfficialContests = onSyncOfficialContests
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
