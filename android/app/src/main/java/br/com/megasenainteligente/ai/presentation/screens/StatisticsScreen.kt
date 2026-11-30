package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.AnalysisWindow
import br.com.megasenainteligente.ai.core.NumberCategory
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.DemoVisualNumberIndicator
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * SEÇÃO 6: TELA DE ESTATÍSTICAS (Jetpack Compose)
 *
 * Contém:
 * - Dezenas de 01 a 60 em grade (`NumberGrid`)
 * - Identificação visual e legenda de quentes, intermediárias e frias (modo demonstrativo claramente sinalizado)
 * - Indicadores de frequência e atraso
 * - Filtros preparados para janelas de 50, 100 e 200 concursos
 * - Espaço para gráficos de frequência (`FrequencyChartCard`)
 * - Observação obrigatória:
 *   "Frequências e atrasos representam resultados passados e não aumentam a probabilidade individual de uma dezena ser sorteada."
 */
@Composable
fun StatisticsScreen(
    uiState: Phase2UiState,
    onSelectWindow: (AnalysisWindow) -> Unit,
    onToggleDemoVisualIndicators: (Boolean) -> Unit
) {
    var selectedIndicator by remember { mutableStateOf<DemoVisualNumberIndicator?>(null) }

    val gridItems = remember(uiState.showDemoVisualIndicators) {
        (1..60).map { n ->
            val demoCat = if (!uiState.showDemoVisualIndicators) {
                null
            } else {
                when (n % 3) {
                    1 -> NumberCategory.QUENTE
                    2 -> NumberCategory.INTERMEDIARIA
                    else -> NumberCategory.FRIA
                }
            }
            DemoVisualNumberIndicator(
                number = n,
                demoCategory = demoCat,
                demoFrequencyText = if (uiState.showDemoVisualIndicators) "DEMO (Sem valor oficial)" else "Indisponível (Fase 2)",
                demoDelayText = if (uiState.showDemoVisualIndicators) "DEMO (Sem atraso oficial)" else "Indisponível (Fase 2)"
            )
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Estatísticas das 60 Dezenas",
            subtitle = "Grade analítica 01 a 60 · Frequência e atraso por janela temporal"
        )

        // Observação Obrigatória da Seção 6
        DashboardCard(
            title = "Nota de Transparência Estatística",
            badgeLabel = "REGRA MATEMÁTICA"
        ) {
            Text(
                text = "Frequências e atrasos representam resultados passados e não aumentam a probabilidade individual de uma dezena ser sorteada.",
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface
            )
        }

        // Filtros preparados para janelas de 50, 100 e 200 concursos
        DashboardCard(
            title = "Janela Estatística de Análise",
            subtitle = "Filtros preparados para cálculo determinístico na Fase 4"
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf(
                    AnalysisWindow.LAST_50 to "50 concursos",
                    AnalysisWindow.LAST_100 to "100 concursos",
                    AnalysisWindow.LAST_200 to "200 concursos"
                ).forEach { (win, label) ->
                    val active = uiState.selectedAnalysisWindow == win
                    if (active) {
                        Button(
                            onClick = { onSelectWindow(win) },
                            modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                        ) {
                            Text(label)
                        }
                    } else {
                        OutlinedButton(
                            onClick = { onSelectWindow(win) },
                            modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                        ) {
                            Text(label)
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = if (uiState.showDemoVisualIndicators)
                        "EXIBINDO COMPONENTE VISUAL DEMONSTRATIVO (Não oficial)"
                    else
                        "MODO REAL: Aguardando importação dos resultados oficiais",
                    style = MaterialTheme.typography.bodySmall
                )
                Switch(
                    checked = uiState.showDemoVisualIndicators,
                    onCheckedChange = onToggleDemoVisualIndicators
                )
            }
        }

        // Legenda das Classificações
        DashboardCard(
            title = "Legenda das Classificações",
            subtitle = "Identificação por cor e marcador textual (Q / I / F / -)"
        ) {
            Text("• [Q] Quentes: Maior frequência observada na janela selecionada.")
            Text("• [I] Intermediárias: Frequência intermediária na janela selecionada.")
            Text("• [F] Frias: Menor frequência observada e/ou maior atraso atual.")
            Text("• [-] Sem classificação: Estado padrão enquanto o histórico oficial não foi importado.")
        }

        // Grade de Dezenas 01 a 60
        DashboardCard(
            title = "Matriz de Dezenas (01 a 60)",
            subtitle = "Toque em uma dezena para inspecionar os indicadores de frequência e atraso",
            badgeLabel = if (uiState.showDemoVisualIndicators) "DEMONSTRAÇÃO VISUAL" else "SEM DADOS OFICIAIS"
        ) {
            NumberGrid(
                items = gridItems,
                onNumberClick = { selectedIndicator = it }
            )
        }

        // Indicador da dezena selecionada
        selectedIndicator?.let { item ->
            DashboardCard(
                title = "Inspeção da Dezena %02d".format(item.number),
                badgeLabel = "COMPONENTE DEMONSTRATIVO"
            ) {
                Text("Frequência na janela: ${item.demoFrequencyText}")
                Text("Atraso atual em concursos: ${item.demoDelayText}")
            }
        }

        // Espaço para gráficos de frequência
        FrequencyChartCard(
            windowLabel = uiState.selectedAnalysisWindow.name,
            isDemonstrationMode = uiState.showDemoVisualIndicators
        )
    }
}
