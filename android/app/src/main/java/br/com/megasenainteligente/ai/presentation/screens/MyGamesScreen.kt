package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState
import br.com.megasenainteligente.ai.presentation.state.SavedDemoGameItem
import br.com.megasenainteligente.ai.presentation.state.ScreenViewStateMode

/**
 * SEÇÃO 8: TELA MEUS JOGOS (Jetpack Compose)
 *
 * Contém:
 * - Lista de jogos salvos (apenas estado local demonstrativo claramente identificado)
 * - Data de criação, concurso associado, seis dezenas por jogo, valor estimado, estado do jogo
 * - Opção de visualizar detalhes
 * - Estados vazios, carregamento e erro preparados
 * - Não persiste informações em backend não homologado.
 */
@Composable
fun MyGamesScreen(
    uiState: Phase2UiState,
    onLoadDemoGames: () -> Unit,
    onClearDemoGames: () -> Unit,
    onSelectGameDetail: (SavedDemoGameItem?) -> Unit,
    onChangeViewStateMode: (ScreenViewStateMode) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Meus Jogos Salvos",
            subtitle = "Armazenamento exclusivamente em memória local nesta Fase 2"
        )

        // Seletor de Estados da Tela (Conteúdo / Vazio / Carregamento / Erro)
        DashboardCard(
            title = "Inspeção de Estados de Interface (Fase 2)",
            subtitle = "Alterne para verificar os estados de carregamento, vazio, erro e demonstração"
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = {
                        onChangeViewStateMode(ScreenViewStateMode.CONTENT_READY)
                        onLoadDemoGames()
                    },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("Demo Local")
                }
                OutlinedButton(
                    onClick = {
                        onChangeViewStateMode(ScreenViewStateMode.EMPTY_STATE)
                        onClearDemoGames()
                    },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("Estado Vazio")
                }
                OutlinedButton(
                    onClick = { onChangeViewStateMode(ScreenViewStateMode.LOADING_STATE) },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("Carregando")
                }
                OutlinedButton(
                    onClick = { onChangeViewStateMode(ScreenViewStateMode.ERROR_STATE) },
                    modifier = Modifier.weight(1f).sizeIn(minHeight = 48.dp)
                ) {
                    Text("Erro")
                }
            }
        }

        when (uiState.viewStateMode) {
            ScreenViewStateMode.LOADING_STATE -> {
                LoadingState(message = "Carregando lista local de jogos demonstrativos...")
            }
            ScreenViewStateMode.ERROR_STATE -> {
                ErrorState(
                    title = "Falha de Leitura Simulada (Estado de Teste Fase 2)",
                    errorMessage = "Não foi possível carregar os registros. Nenhuma escrita em servidor remoto foi executada.",
                    onRetry = { onChangeViewStateMode(ScreenViewStateMode.CONTENT_READY) }
                )
            }
            ScreenViewStateMode.EMPTY_STATE, ScreenViewStateMode.CONTENT_READY -> {
                if (uiState.savedGames.isEmpty()) {
                    EmptyState(
                        title = "Nenhum Jogo Salvo",
                        description = "Você ainda não possui jogos registrados. Toque abaixo para visualizar cards demonstrativos de layout (identificados como não oficiais).",
                        actionLabel = "Carregar 2 Jogos Demonstrativos",
                        onActionClick = onLoadDemoGames
                    )
                } else {
                    uiState.savedGames.forEach { game ->
                        GameCard(
                            game = game,
                            onViewDetails = { onSelectGameDetail(it) }
                        )
                    }
                }
            }
        }

        // Modal de Detalhes do Jogo
        uiState.selectedGameForDetail?.let { detail ->
            AlertDialog(
                onDismissRequest = { onSelectGameDetail(null) },
                title = { Text("Detalhes do Jogo ${detail.id}") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Status: ${detail.statusLabel}")
                        Text("Concurso associado: ${detail.targetContestLabel}")
                        Text("Data de criação: ${detail.createdAtLabel}")
                        Text("Estratégia: ${detail.strategy.name}")
                        Text("Seis dezenas: ${detail.numbers.joinToString(" - ") { "%02d".format(it) }}")
                        Text("Valor estimado: ${MonetaryCents(detail.estimatedCostCents).formatBRL()}")
                    }
                },
                confirmButton = {
                    Button(onClick = { onSelectGameDetail(null) }) {
                        Text("Fechar")
                    }
                }
            )
        }
    }
}
