package br.com.megasenainteligente.ai.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.core.NumberCategory
import br.com.megasenainteligente.ai.presentation.state.DemoVisualNumberIndicator
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.SavedDemoGameItem
import br.com.megasenainteligente.ai.presentation.theme.MegaSenaPalette

/**
 * MÓDULO 4: PRESENTATION / COMPONENTS — Os 14 Componentes Reutilizáveis Jetpack Compose (Seção 11)
 *
 * 1. AppTopBar
 * 2. BottomNavigationBar
 * 3. DashboardCard
 * 4. StatCard
 * 5. NumberBall
 * 6. NumberGrid
 * 7. FrequencyChartCard
 * 8. BudgetCard
 * 9. GameCard
 * 10. EmptyState
 * 11. LoadingState
 * 12. ErrorState
 * 13. ConfirmationDialog
 * 14. SectionHeader
 */

// 1. AppTopBar
@Composable
fun AppTopBar(
    title: String,
    userStatusLabel: String,
    onOpenSettings: () -> Unit,
    onBackClick: (() -> Unit)? = null
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 60.dp)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .padding(end = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (onBackClick != null) {
                    OutlinedButton(
                        onClick = onBackClick,
                        modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                    ) {
                        Text("Voltar")
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = userStatusLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            OutlinedButton(
                onClick = onOpenSettings,
                modifier = Modifier
                    .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                    .semantics { contentDescription = "Abrir configurações do aplicativo" }
            ) {
                Text("Ajustes")
            }
        }
    }
}

// 2. BottomNavigationBar (5 áreas principais: Início, Estatísticas, Gerar jogos, Meus jogos, Financeiro)
@Composable
fun BottomNavigationBar(
    selectedTab: MainBottomTab,
    onSelectTab: (MainBottomTab) -> Unit
) {
    NavigationBar(
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        MainBottomTab.entries.forEach { tab ->
            val selected = tab == selectedTab
            NavigationBarItem(
                selected = selected,
                onClick = { onSelectTab(tab) },
                icon = {
                    Box(
                        modifier = Modifier
                            .size(24.dp)
                            .clip(CircleShape)
                            .background(
                                if (selected) MaterialTheme.colorScheme.primary
                                else Color.Transparent
                            )
                    )
                },
                label = {
                    Text(
                        text = tab.title,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal
                    )
                },
                modifier = Modifier.semantics { contentDescription = tab.contentDescription }
            )
        }
    }
}

// 3. DashboardCard
@Composable
fun DashboardCard(
    title: String,
    subtitle: String? = null,
    badgeLabel: String? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .padding(end = 8.dp)
                ) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    if (subtitle != null) {
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                if (badgeLabel != null) {
                    Text(
                        text = badgeLabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
            content()
        }
    }
}

// 4. StatCard
@Composable
fun StatCard(
    label: String,
    value: String,
    caption: String,
    modifier: Modifier = Modifier
) {
    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = value,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = caption,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

// 5. NumberBall (Identificação textual além da cor para acessibilidade)
@Composable
fun NumberBall(
    number: Int,
    category: NumberCategory? = null,
    onClick: (() -> Unit)? = null
) {
    val formattedNumber = "%02d".format(number)
    val categoryShortTag = when (category) {
        NumberCategory.QUENTE -> "Q"
        NumberCategory.INTERMEDIARIA -> "I"
        NumberCategory.FRIA -> "F"
        null -> "-"
    }
    val categoryFullLabel = when (category) {
        NumberCategory.QUENTE -> "Quente (Demonstrativo)"
        NumberCategory.INTERMEDIARIA -> "Intermediária (Demonstrativo)"
        NumberCategory.FRIA -> "Fria (Demonstrativo)"
        null -> "Sem classificação histórica"
    }
    val borderColor = when (category) {
        NumberCategory.QUENTE -> MegaSenaPalette.CategoryHot
        NumberCategory.INTERMEDIARIA -> MegaSenaPalette.CategoryIntermediate
        NumberCategory.FRIA -> MegaSenaPalette.CategoryCold
        null -> MegaSenaPalette.CategoryNeutral
    }

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.5.dp, borderColor, RoundedCornerShape(12.dp))
            .let { if (onClick != null) it.clickable { onClick() } else it }
            .padding(vertical = 6.dp, horizontal = 8.dp)
            .semantics {
                contentDescription = "Dezena $formattedNumber, classificação: $categoryFullLabel"
            }
    ) {
        Text(
            text = formattedNumber,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onSurface
        )
        Text(
            text = categoryShortTag,
            style = MaterialTheme.typography.labelSmall,
            color = borderColor
        )
    }
}

// 6. NumberGrid (Grade 01 a 60)
@Composable
fun NumberGrid(
    items: List<DemoVisualNumberIndicator>,
    onNumberClick: (DemoVisualNumberIndicator) -> Unit
) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 54.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(max = 520.dp)
    ) {
        items(items, key = { it.number }) { item ->
            NumberBall(
                number = item.number,
                category = item.demoCategory,
                onClick = { onNumberClick(item) }
            )
        }
    }
}

// 7. FrequencyChartCard
@Composable
fun FrequencyChartCard(
    windowLabel: String,
    isDemonstrationMode: Boolean
) {
    DashboardCard(
        title = "Distribuição de Frequência por Faixa de Dezenas",
        subtitle = "Janela selecionada: $windowLabel",
        badgeLabel = if (isDemonstrationMode) "LAYOUT DEMONSTRATIVO" else "AGUARDANDO DADOS"
    ) {
        if (!isDemonstrationMode) {
            Text(
                text = "Espaço reservado para o gráfico de barras de frequência por dezenas (01–10 a 51–60). Aguardando importação dos resultados oficiais na Fase 3.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            Text(
                text = "Visualização estrutural demonstrativa: os indicadores abaixo testam apenas a renderização gráfica e não refletem sorteios reais.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

// 8. BudgetCard
@Composable
fun BudgetCard(
    budgetCents: Long,
    reservedCents: Long,
    availableCents: Long,
    gamesCount: Int
) {
    val budgetFormatted = MonetaryCents(budgetCents).formatBRL()
    val reservedFormatted = MonetaryCents(reservedCents).formatBRL()
    val availableFormatted = MonetaryCents(availableCents).formatBRL()

    DashboardCard(
        title = "Resumo Financeiro por Concurso",
        subtitle = "Controle estrito em centavos inteiros (sem ponto flutuante)",
        badgeLabel = "Orçamento: $budgetFormatted"
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column {
                Text("Orçamento Configurado", style = MaterialTheme.typography.labelSmall)
                Text(budgetFormatted, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            Column {
                Text("Valor Reservado", style = MaterialTheme.typography.labelSmall)
                Text(reservedFormatted, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            Column {
                Text("Saldo Disponível", style = MaterialTheme.typography.labelSmall)
                Text(availableFormatted, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            Column {
                Text("Qtd. Jogos", style = MaterialTheme.typography.labelSmall)
                Text("$gamesCount", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
        }
    }
}

// 9. GameCard
@Composable
fun GameCard(
    game: SavedDemoGameItem,
    onViewDetails: (SavedDemoGameItem) -> Unit
) {
    val costFormatted = MonetaryCents(game.estimatedCostCents).formatBRL()
    DashboardCard(
        title = "Jogo ${game.id} · ${game.targetContestLabel}",
        subtitle = "Criado em: ${game.createdAtLabel} · Valor estimado: $costFormatted",
        badgeLabel = game.statusLabel
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            game.numbers.forEach { n ->
                NumberBall(number = n, category = null)
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End
        ) {
            OutlinedButton(
                onClick = { onViewDetails(game) },
                modifier = Modifier.sizeIn(minHeight = 48.dp)
            ) {
                Text("Visualizar detalhes")
            }
        }
    }
}

// 10. EmptyState
@Composable
fun EmptyState(
    title: String,
    description: String,
    actionLabel: String? = null,
    onActionClick: (() -> Unit)? = null
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = description,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (actionLabel != null && onActionClick != null) {
                Spacer(modifier = Modifier.height(4.dp))
                Button(
                    onClick = onActionClick,
                    modifier = Modifier.sizeIn(minHeight = 48.dp)
                ) {
                    Text(actionLabel)
                }
            }
        }
    }
}

// 11. LoadingState
@Composable
fun LoadingState(message: String) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(32.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

// 12. ErrorState
@Composable
fun ErrorState(
    title: String,
    errorMessage: String,
    onRetry: (() -> Unit)? = null
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "ERRO: $title",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onErrorContainer
            )
            Text(
                text = errorMessage,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onErrorContainer
            )
            if (onRetry != null) {
                OutlinedButton(
                    onClick = onRetry,
                    modifier = Modifier.sizeIn(minHeight = 48.dp)
                ) {
                    Text("Restaurar Estado Padrão")
                }
            }
        }
    }
}

// 13. ConfirmationDialog
@Composable
fun ConfirmationDialog(
    isOpen: Boolean,
    title: String,
    message: String,
    confirmLabel: String,
    dismissLabel: String = "Cancelar",
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    if (!isOpen) return
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(text = title, fontWeight = FontWeight.Bold) },
        text = { Text(text = message) },
        confirmButton = {
            Button(
                onClick = onConfirm,
                modifier = Modifier.sizeIn(minHeight = 48.dp)
            ) {
                Text(confirmLabel)
            }
        },
        dismissButton = {
            OutlinedButton(
                onClick = onDismiss,
                modifier = Modifier.sizeIn(minHeight = 48.dp)
            ) {
                Text(dismissLabel)
            }
        }
    )
}

// 14. SectionHeader
@Composable
fun SectionHeader(
    title: String,
    subtitle: String? = null
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground
        )
        if (subtitle != null) {
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
