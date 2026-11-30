package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.domain.ExplainableAiEnginePhase6Kt
import br.com.megasenainteligente.ai.presentation.components.DashboardCard
import br.com.megasenainteligente.ai.presentation.components.EmptyState
import br.com.megasenainteligente.ai.presentation.components.ErrorState
import br.com.megasenainteligente.ai.presentation.components.SectionHeader
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * TELA DE INTELIGÊNCIA ARTIFICIAL EXPLICATIVA (Fase 6 / 6.2 — MVVM Jetpack Compose)
 *
 * Restrições cumpridas:
 * - Nenhuma chave de API externa armazenada ou requisitada no aplicativo Android.
 * - Separação explícita entre Fatos Oficiais, Estatísticas Calculadas, Interpretação e Limitações.
 * - Invariante matemático obrigatório P(Sena) = 1 / 50.063.860 visível em todas as explicações.
 */
@Composable
fun ExplainableAiScreen(
    uiState: Phase2UiState,
    onQueryChange: (String) -> Unit,
    onSubmitQuery: () -> Unit,
    onQuickPromptClick: (String) -> Unit,
    onClose: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "IA Explicativa (Fase 6)",
            subtitle = "Consultoria descritiva e auditável · P(Sena) = 1 / 50.063.860"
        )

        DashboardCard(
            title = "Princípio Científico Obrigatório",
            badgeLabel = ExplainableAiEnginePhase6Kt.AI_POLICY_VERSION
        ) {
            Text(
                text = ExplainableAiEnginePhase6Kt.MANDATORY_SCIENTIFIC_DISCLAIMER,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        DashboardCard(
            title = "Consultar Motor Explicativo",
            subtitle = "Pergunte sobre dezenas, estratégias combinatórias ou orçamento",
            badgeLabel = "v${ExplainableAiEnginePhase6Kt.AI_ENGINE_VERSION}"
        ) {
            OutlinedTextField(
                value = uiState.aiQueryInput,
                onValueChange = onQueryChange,
                label = { Text("Sua consulta técnica em Português") },
                modifier = Modifier.fillMaxWidth(),
                minLines = 2,
                maxLines = 4
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = { onQuickPromptClick("Compare as estratégias Equilibrada, Mista e Diversificada.") },
                    modifier = Modifier
                        .weight(1f)
                        .sizeIn(minHeight = 48.dp)
                ) {
                    Text("Comparar Estratégias")
                }
                OutlinedButton(
                    onClick = { onQuickPromptClick("Explique meu orçamento e limite de jogos por concurso.") },
                    modifier = Modifier
                        .weight(1f)
                        .sizeIn(minHeight = 48.dp)
                ) {
                    Text("Explicar Orçamento")
                }
            }

            Button(
                onClick = onSubmitQuery,
                enabled = !uiState.isAiQueryLoading,
                modifier = Modifier
                    .fillMaxWidth()
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Analisar Consulta", fontWeight = FontWeight.SemiBold)
            }
        }

        uiState.aiValidationError?.let { errorMsg ->
            ErrorState(
                title = "Validação de Consulta",
                errorMessage = errorMsg
            )
        }

        val latest = uiState.latestAiExplanation
        if (latest == null) {
            EmptyState(
                title = "Nenhuma consulta explicativa enviada",
                description = "Envie uma pergunta ou selecione um atalho acima para visualizar Fatos Oficiais, Estatísticas Calculadas, Interpretação e Limitações."
            )
        } else {
            DashboardCard(
                title = latest.summaryTitle,
                subtitle = "Modelo: ${latest.traceability.modelId} · Status de Segurança: ${if (latest.traceability.safetyValidationPassed) "VALIDADO" else "SANITIZADO"}",
                badgeLabel = if (latest.isBlockedBySafetyGuard) "BLOQUEADO" else "AUDITADO"
            ) {
                Text("1. Fatos Oficiais (Fase 3)", fontWeight = FontWeight.Bold)
                latest.structuredSections.officialFacts.forEach { fact ->
                    Text("• $fact", style = MaterialTheme.typography.bodySmall)
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text("2. Estatísticas e Orçamento Calculados (Fases 4 e 5)", fontWeight = FontWeight.Bold)
                latest.structuredSections.calculatedStatistics.forEach { stat ->
                    Text("• $stat", style = MaterialTheme.typography.bodySmall)
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text("3. Interpretação Explicativa (Fase 6)", fontWeight = FontWeight.Bold)
                latest.structuredSections.aiInterpretation.forEach { interp ->
                    Text("• $interp", style = MaterialTheme.typography.bodySmall)
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text("4. Limitações e Rigor Científico", fontWeight = FontWeight.Bold)
                latest.structuredSections.limitationsAndUncertainties.forEach { limit ->
                    Text("• $limit", style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        OutlinedButton(
            onClick = onClose,
            modifier = Modifier
                .fillMaxWidth()
                .sizeIn(minHeight = 48.dp)
        ) {
            Text("Voltar ao Início")
        }
    }
}
