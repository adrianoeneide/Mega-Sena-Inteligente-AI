package br.com.megasenainteligente.ai.presentation.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/**
 * MÓDULO 4: PRESENTATION / THEME — Sistema de Design e Identidade Visual (Fase 2/10)
 *
 * Diretrizes:
 * - Tema escuro como opção visual principal (analítico, sóbrio, alto contraste).
 * - Tema claro preparado e compatível com toda a estrutura.
 * - Verde esmeralda/limão analítico como cor de destaque sem aparência de cassino.
 */
object MegaSenaPalette {
    // Dark Theme (Principal)
    val DarkBackground = Color(0xFF0B110E)
    val DarkSurface = Color(0xFF131C18)
    val DarkSurfaceVariant = Color(0xFF1B2822)
    val DarkOnBackground = Color(0xFFECFDF5)
    val DarkOnSurfaceVariant = Color(0xFF94A3B8)
    val EmeraldHighlight = Color(0xFF10B981)
    val LimeAccent = Color(0xFFA3E635)

    // Light Theme (Preparado)
    val LightBackground = Color(0xFFF8FAF9)
    val LightSurface = Color(0xFFFFFFFF)
    val LightSurfaceVariant = Color(0xFFEEF2F0)
    val LightOnBackground = Color(0xFF1E2421)
    val LightOnSurfaceVariant = Color(0xFF475569)
    val DeepEmeraldPrimary = Color(0xFF064E3B)

    // Categorias Visuais Demonstrativas (Sem aparência de jogos de azar)
    val CategoryHot = Color(0xFFD97706)          // Âmbar analítico (Quente)
    val CategoryIntermediate = Color(0xFF10B981) // Esmeralda (Intermediária)
    val CategoryCold = Color(0xFF0284C7)         // Azul ciano técnico (Fria)
    val CategoryNeutral = Color(0xFF64748B)      // Neutro (Sem histórico oficial)
}

private val DarkAnalyticalColorScheme = darkColorScheme(
    primary = MegaSenaPalette.EmeraldHighlight,
    onPrimary = MegaSenaPalette.DarkBackground,
    secondary = MegaSenaPalette.LimeAccent,
    onSecondary = MegaSenaPalette.DarkBackground,
    background = MegaSenaPalette.DarkBackground,
    onBackground = MegaSenaPalette.DarkOnBackground,
    surface = MegaSenaPalette.DarkSurface,
    onSurface = MegaSenaPalette.DarkOnBackground,
    surfaceVariant = MegaSenaPalette.DarkSurfaceVariant,
    onSurfaceVariant = MegaSenaPalette.DarkOnSurfaceVariant,
    error = Color(0xFFF87171)
)

private val LightAnalyticalColorScheme = lightColorScheme(
    primary = MegaSenaPalette.DeepEmeraldPrimary,
    onPrimary = MegaSenaPalette.LightSurface,
    secondary = MegaSenaPalette.LimeAccent,
    onSecondary = MegaSenaPalette.DeepEmeraldPrimary,
    background = MegaSenaPalette.LightBackground,
    onBackground = MegaSenaPalette.LightOnBackground,
    surface = MegaSenaPalette.LightSurface,
    onSurface = MegaSenaPalette.LightOnBackground,
    surfaceVariant = MegaSenaPalette.LightSurfaceVariant,
    onSurfaceVariant = MegaSenaPalette.LightOnSurfaceVariant,
    error = Color(0xFFDC2626)
)

@Composable
fun MegaSenaTheme(
    darkTheme: Boolean = true, // Tema escuro como padrão principal na Fase 2
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkAnalyticalColorScheme else LightAnalyticalColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        content = content
    )
}
