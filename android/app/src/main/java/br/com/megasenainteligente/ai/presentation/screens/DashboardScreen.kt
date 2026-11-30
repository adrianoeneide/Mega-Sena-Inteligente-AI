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
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute

/**
 * SEÇÃO 5: TELA INICIAL — DASHBOARD (Jetpack Compose)
 *
 * Exibe:
 * - Card do último concurso ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS", sem inventar sorteios)
 * - Resumo estatístico (quentes, intermediárias, frias, total de concursos analisados, com estado vazio explicativo)
 * - Resumo financeiro (orçamento R$ 30,00, valor reservado, quantidade de jogos, saldo disponível)
 * - Acesso rápido (Analisar dezenas, Gerar jogos, Consultar histórico, Visualizar meus jogos)
 */
@Composable
fun DashboardScreen(
    uiState: Phase2UiState,
    onNavigateTab: (MainBottomTab) -> Unit,
    onOpenOverlay: (SecondaryOverlayRoute) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // 1. Card do Último Concurso
        DashboardCard(
            title = "Último Concurso Oficial",
            subtitle = "Número do concurso: Indisponível · Data: Indisponível",
            badgeLabel = AppConfig.SYNC_AWAITING_MESSAGE
        ) {
            EmptyState(
                title = AppConfig.SYNC_AWAITING_MESSAGE,
                description = "A importação auditada dos concursos oficiais da CAIXA pertence à Fase 3. Nenhum número, data ou concurso fictício é exibido."
            )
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
                value = "—",
                caption = "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
            StatCard(
                label = "Intermediárias",
                value = "—",
                caption = "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            StatCard(
                label = "Dezenas Frias",
                value = "—",
                caption = "Aguardando base oficial",
                modifier = Modifier.weight(1f)
            )
            StatCard(
                label = "Concursos Analisados",
                value = "0",
                caption = "Sem histórico importado",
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
            Text("IA Explicativa (Fase 6)")
        }
    }
}
