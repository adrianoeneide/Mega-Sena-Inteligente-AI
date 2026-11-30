package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * SEÇÃO 7: TELA GERAR JOGOS (Jetpack Compose)
 *
 * Parâmetros:
 * - Estratégia: MISTA
 * - Quantidade de dezenas: 6
 * - Quantidade de jogos
 * - Orçamento por concurso: R$ 30,00 (3000 centavos)
 * - Distribuição experimental: 2 a 3 quentes, 1 a 2 intermediárias, 1 a 2 frias (soma = 6)
 * - Botão Gerar jogos, espaço para visualização das combinações, valor estimado e validações
 * - Não inventa resultados de geração nesta Fase 2.
 */
@Composable
fun GenerateGamesScreen(
    uiState: Phase2UiState,
    onUpdateDistribution: (hot: Int, intermediate: Int, cold: Int) -> Unit,
    onUpdateGamesCount: (Int) -> Unit,
    onGenerateClick: () -> Unit
) {
    val budgetFormatted = MonetaryCents(uiState.budgetPerContestCents).formatBRL()
    val estimatedFormatted = MonetaryCents(uiState.estimatedGenerationCostCents).formatBRL()
    val sum = uiState.hotCountTarget + uiState.intermediateCountTarget + uiState.coldCountTarget

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Configurar Geração de Jogos",
            subtitle = "Estratégia: ${uiState.selectedStrategy.name} · Exatamente ${uiState.numbersPerGame} dezenas por jogo"
        )

        // Parâmetros Principais e Orçamento
        DashboardCard(
            title = "Parâmetros e Orçamento por Concurso",
            subtitle = "Orçamento configurado: $budgetFormatted",
            badgeLabel = "Custo Estimado: $estimatedFormatted"
        ) {
            Text("Quantidade de jogos a configurar: ${uiState.requestedGamesCount}")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { onUpdateGamesCount(uiState.requestedGamesCount - 1) },
                    modifier = Modifier.sizeIn(minHeight = 48.dp)
                ) {
                    Text("- 1 Jogo")
                }
                OutlinedButton(
                    onClick = { onUpdateGamesCount(uiState.requestedGamesCount + 1) },
                    modifier = Modifier.sizeIn(minHeight = 48.dp)
                ) {
                    Text("+ 1 Jogo")
                }
            }
        }

        // Distribuição Experimental (2–3 quentes, 1–2 intermediárias, 1–2 frias, soma = 6)
        DashboardCard(
            title = "Distribuição Experimental de Dezenas",
            subtitle = "2 a 3 Quentes · 1 a 2 Intermediárias · 1 a 2 Frias (Soma obrigatória = 6)",
            badgeLabel = "Soma atual: $sum / 6"
        ) {
            Text("Presets válidos de composição mista (Soma = 6):")
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = { onUpdateDistribution(3, 2, 1) },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("3Q · 2I · 1F")
                }
                OutlinedButton(
                    onClick = { onUpdateDistribution(3, 1, 2) },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("3Q · 1I · 2F")
                }
                OutlinedButton(
                    onClick = { onUpdateDistribution(2, 2, 2) },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("2Q · 2I · 2F")
                }
            }

            Text(
                text = "Selecionado: ${uiState.hotCountTarget} Quentes + ${uiState.intermediateCountTarget} Intermediárias + ${uiState.coldCountTarget} Frias = $sum dezenas",
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold
            )
        }

        // Avisos e Validações
        uiState.generationBannerNotice?.let { notice ->
            DashboardCard(
                title = "Aviso de Validação",
                badgeLabel = "FASE 2"
            ) {
                Text(text = notice, style = MaterialTheme.typography.bodySmall)
            }
        }

        // Botão Gerar Jogos
        Button(
            onClick = onGenerateClick,
            enabled = uiState.isMixedDistributionValid && uiState.isGenerationWithinBudget,
            modifier = Modifier
                .fillMaxWidth()
                .sizeIn(minHeight = 52.dp)
        ) {
            Text(
                text = "Gerar jogos (Validar Parâmetros Fase 2)",
                fontWeight = FontWeight.Bold
            )
        }

        // Espaço Reservado para Visualização das Combinações (Sem inventar resultados)
        EmptyState(
            title = "Espaço Reservado para Visualização das Combinações",
            description = "O motor combinatório definitivo pertence às Fases 4 e 5. Nenhuma combinação de dezenas é gerada aleatoriamente ou inventada nesta Fase 2."
        )
    }
}
