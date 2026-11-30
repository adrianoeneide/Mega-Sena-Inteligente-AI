package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * SEÇÃO 9: TELA FINANCEIRO (Jetpack Compose)
 *
 * Exibe:
 * - Orçamento por concurso: R$ 30,00 (3000 centavos)
 * - Valor utilizado / reservado
 * - Saldo disponível
 * - Quantidade de jogos
 * - Histórico financeiro
 * - Regras: valores em centavos inteiros, sem ultrapassar orçamento, sem valores negativos,
 *   sem transações financeiras ou pagamentos.
 */
@Composable
fun FinancialScreen(
    uiState: Phase2UiState,
    onUpdateBudgetCents: (newBudgetCents: Long, newUnitPriceCents: Long) -> Unit
) {
    var budgetCentsInput by remember(uiState.budgetPerContestCents) {
        mutableStateOf(uiState.budgetPerContestCents.toString())
    }
    var unitPriceCentsInput by remember(uiState.unitBetPriceCents) {
        mutableStateOf(uiState.unitBetPriceCents.toString())
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Controle Financeiro de Apostas",
            subtitle = "Planejamento orçamentário por concurso em centavos inteiros (Sem transações ou pagamentos)"
        )

        BudgetCard(
            budgetCents = uiState.budgetPerContestCents,
            reservedCents = uiState.reservedAmountCents,
            availableCents = uiState.availableBalanceCents,
            gamesCount = uiState.savedGames.size
        )

        DashboardCard(
            title = "Configuração de Orçamento (Centavos Inteiros)",
            subtitle = "Exemplo: 3000 centavos = R$ 30,00 · 500 centavos = R$ 5,00"
        ) {
            OutlinedTextField(
                value = budgetCentsInput,
                onValueChange = { budgetCentsInput = it },
                label = { Text("Orçamento por Concurso (em centavos inteiros)") },
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = unitPriceCentsInput,
                onValueChange = { unitPriceCentsInput = it },
                label = { Text("Preço Unitário da Aposta Simples (em centavos inteiros)") },
                modifier = Modifier.fillMaxWidth()
            )

            uiState.financialValidationError?.let { err ->
                ErrorState(
                    title = "Validação Orçamentária",
                    errorMessage = err
                )
            }

            Button(
                onClick = {
                    val parsedBudget = budgetCentsInput.trim().toLongOrNull() ?: -1L
                    val parsedUnit = unitPriceCentsInput.trim().toLongOrNull() ?: -1L
                    onUpdateBudgetCents(parsedBudget, parsedUnit)
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Aplicar Orçamento em Centavos")
            }
        }

        // Histórico Financeiro
        SectionHeader(
            title = "Histórico Financeiro de Simulações",
            subtitle = "Registro meramente organizacional — o aplicativo não executa pagamentos nem apostas"
        )
        if (uiState.savedGames.isEmpty()) {
            EmptyState(
                title = "Sem Alocações Registradas",
                description = "Nenhum valor foi reservado no concurso atual. O saldo integral de ${MonetaryCents(uiState.budgetPerContestCents).formatBRL()} encontra-se disponível."
            )
        } else {
            DashboardCard(
                title = "Alocação Demonstrativa Local",
                subtitle = "${uiState.savedGames.size} jogos demonstrativos reservados",
                badgeLabel = MonetaryCents(uiState.reservedAmountCents).formatBRL()
            ) {
                Text("Saldo remanescente: ${MonetaryCents(uiState.availableBalanceCents).formatBRL()}")
            }
        }
    }
}
