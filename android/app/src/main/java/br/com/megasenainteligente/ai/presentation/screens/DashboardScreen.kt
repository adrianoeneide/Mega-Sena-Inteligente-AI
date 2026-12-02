package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState
import br.com.megasenainteligente.ai.presentation.state.Phase3HistoryAvailabilityState
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute

/**
 * TELA INICIAL — DASHBOARD (Jetpack Compose)
 *
 * Exibe:
 * - Card do último concurso oficial sincronizado (do mais recente para o mais antigo com fallback seguro)
 * - Resumo estatístico e total de concursos validados
 * - Resumo financeiro (orçamento em centavos inteiros)
 * - Acesso rápido
 */
@Composable
fun DashboardScreen(
    uiState: Phase2UiState,
    onNavigateTab: (MainBottomTab) -> Unit,
    onOpenOverlay: (SecondaryOverlayRoute) -> Unit,
    onSyncOfficialContests: () -> Unit = {}
) {
    val latestContest = uiState.latestValidatedContest
    val isSyncing = uiState.historyAvailabilityState == Phase3HistoryAvailabilityState.SYNC_IN_PROGRESS

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // 1. Card do Último Concurso Oficial
        DashboardCard(
            title = "Último Concurso Oficial",
            subtitle = if (latestContest != null) {
                "Concurso #${latestContest.contestNumber} · Data: ${latestContest.drawDate}"
            } else {
                "Número do concurso: Aguardando sincronização"
            },
            badgeLabel = when {
                isSyncing -> "SINCRONIZANDO..."
                latestContest != null -> uiState.syncSourceLabel ?: "OFICIAL VALIDADO"
                else -> AppConfig.SYNC_AWAITING_MESSAGE
            }
        ) {
            if (isSyncing && latestContest == null) {
                LoadingState(message = "Sincronizando concursos oficiais...")
            } else if (latestContest != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    latestContest.drawnNumbers.forEach { n ->
                        NumberBall(number = n, category = null)
                    }
                }
                if (!uiState.syncStatusMessage.isNullOrBlank()) {
                    Text(
                        text = uiState.syncStatusMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                OutlinedButton(
                    onClick = onSyncOfficialContests,
                    enabled = !isSyncing,
                    modifier = Modifier
                        .fillMaxWidth()
                        .sizeIn(minHeight = 44.dp)
                ) {
                    Text(if (isSyncing) "Sincronizando..." else "Sincronizar Concursos Oficiais")
                }
            } else {
                EmptyState(
                    title = AppConfig.SYNC_AWAITING_MESSAGE,
                    description = uiState.syncStatusMessage
                        ?: "Toque abaixo para sincronizar os resultados oficiais da CAIXA (do mais recente para o mais antigo).",
                    actionLabel = "Sincronizar Agora",
                    onActionClick = onSyncOfficialContests
                )
            }
        }

        // 2. Resumo Estatístico
        SectionHeader(
            title = "Resumo Estatístico",
            subtitle = "Classificação por janelas temporais (Quentes, Intermediárias e Frias)"
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            StatCard(
                label = "Dezenas Quentes",
                value = if (uiState.totalValidatedContestsCount > 0) "20" else "—",
                caption = if (uiState.totalValidatedContestsCount > 0) "Tercil superior" else "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
            StatCard(
                label = "Intermediárias",
                value = if (uiState.totalValidatedContestsCount > 0) "20" else "—",
                caption = if (uiState.totalValidatedContestsCount > 0) "Tercil central" else "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            StatCard(
                label = "Dezenas Frias",
                value = if (uiState.totalValidatedContestsCount > 0) "20" else "—",
                caption = if (uiState.totalValidatedContestsCount > 0) "Tercil inferior" else "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
            StatCard(
                label = "Concursos Analisados",
                value = "${uiState.totalValidatedContestsCount}",
                caption = if (latestContest != null) "Até #${latestContest.contestNumber}" else "Sem histórico importado",
                modifier = Modifier.weight(1f)
            )
        }

        // 3. Resumo Financeiro (Orçamento inicial R$ 30,00 = 3000 centavos)
        BudgetCard(
            budgetCents = uiState.budgetPerContestCents,
            reservedCents = uiState.reservedAmountCents,
            availableCents = uiState.availableBalanceCents,
            gamesCount = uiState.savedGames.size
        )

        // 4. Acesso Rápido
        SectionHeader(
            title = "Acesso Rápido",
            subtitle = "Navegação direta para as áreas de análise e organização"
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Button(
                onClick = { onNavigateTab(MainBottomTab.ESTATISTICAS) },
                modifier = Modifier
                    .weight(1f)
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Analisar dezenas", fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { onNavigateTab(MainBottomTab.GERAR_JOGOS) },
                modifier = Modifier
                    .weight(1f)
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Gerar jogos", fontWeight = FontWeight.SemiBold)
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedButton(
                onClick = { onOpenOverlay(SecondaryOverlayRoute.HISTORICO_CONCURSOS) },
                modifier = Modifier
                    .weight(1f)
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Consultar histórico")
            }
            OutlinedButton(
                onClick = { onNavigateTab(MainBottomTab.MEUS_JOGOS) },
                modifier = Modifier
                    .weight(1f)
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Visualizar meus jogos")
            }
        }
        OutlinedButton(
            onClick = { onOpenOverlay(SecondaryOverlayRoute.AI_EXPLICATIVA) },
            modifier = Modifier
                .fillMaxWidth()
                .sizeIn(minHeight = 48.dp)
        ) {
            Text("IA Explicativa")
        }
    }
}
