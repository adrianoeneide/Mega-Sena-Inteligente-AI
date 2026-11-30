package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * SEÇÃO 10: TELA DE CONFIGURAÇÕES (Jetpack Compose)
 *
 * Contém:
 * - Perfil
 * - Preferências visuais e Tema Claro/Escuro (Escuro como principal)
 * - Orçamento padrão
 * - Preferências de geração
 * - Privacidade e segurança
 * - Sobre o aplicativo e Versão do aplicativo
 * - Opção de sair da conta preparada para integração posterior com ConfirmationDialog
 */
@Composable
fun SettingsScreen(
    uiState: Phase2UiState,
    onToggleDarkTheme: (Boolean) -> Unit,
    onRequestLogoutConfirmation: () -> Unit,
    onConfirmPreparedLogout: () -> Unit,
    onDismissLogoutConfirmation: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Configurações do Aplicativo",
            subtitle = "Preferências visuais, parâmetros padrão, privacidade e informações da versão"
        )

        // 1. Perfil
        DashboardCard(
            title = "Perfil do Usuário",
            subtitle = "Autenticação nativa Google Credential Manager preparada (Fase 1.2)",
            badgeLabel = "MODO LOCAL FASE 2"
        ) {
            Text("Identificação: Sessão local analítica (Homologação de dispositivo pendente de SHA-1/SHA-256).")
        }

        // 2. Preferências Visuais e Tema Claro/Escuro
        DashboardCard(
            title = "Preferências Visuais e Tema",
            subtitle = "Tema escuro definido como opção visual principal"
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (uiState.isDarkTheme) "Tema Escuro Ativo (Principal)" else "Tema Claro Ativo (Preparado)"
                )
                Switch(
                    checked = uiState.isDarkTheme,
                    onCheckedChange = onToggleDarkTheme
                )
            }
        }

        // 3. Orçamento Padrão e Preferências de Geração
        DashboardCard(
            title = "Orçamento Padrão e Preferências de Geração",
            subtitle = "Configuração base para novos concursos"
        ) {
            Text("Orçamento padrão por concurso: ${MonetaryCents(uiState.budgetPerContestCents).formatBRL()} (${uiState.budgetPerContestCents} centavos)")
            Text("Estratégia padrão: ${uiState.selectedStrategy.name} (${uiState.hotCountTarget}Q · ${uiState.intermediateCountTarget}I · ${uiState.coldCountTarget}F = 6 dezenas)")
        }

        // 4. Privacidade e Segurança
        DashboardCard(
            title = "Privacidade e Segurança",
            subtitle = "Isolamento por UID e regras Zero-Trust"
        ) {
            Text("• Nenhum segredo, token ou chave privada está embutido no código-fonte ou APK.")
            Text("• Isolamento de dados por UID e verificação de e-mail configurados em firestore.rules.")
            Text("• App Check Play Integrity preparado (debugImplementation isolado).")
        }

        // 5. Sobre o Aplicativo e Versão
        DashboardCard(
            title = "Sobre o Aplicativo",
            badgeLabel = "v1.2.0-fase2"
        ) {
            Text("Aplicativo: MEGA SENA INTELIGENTE AI")
            Text("Versão: 1.2.0-fase2 (Fase 2/10 — Interface Android Nativa)")
            Text("Finalidade: Análise estatística descritiva, organização orçamentária e simulação de estratégias, sem vínculo com casas lotéricas.")
        }

        // 6. Opção de Sair da Conta (Preparada para integração posterior)
        OutlinedButton(
            onClick = onRequestLogoutConfirmation,
            modifier = Modifier
                .fillMaxWidth()
                .sizeIn(minHeight = 48.dp)
        ) {
            Text("Sair da conta (Preparado para integração)")
        }

        ConfirmationDialog(
            isOpen = uiState.isLogoutDialogVisible,
            title = "Sair da conta",
            message = "Esta ação está preparada na interface da Fase 2. Na integração completa com o Credential Manager homologado, encerrará a sessão Firebase e limpará as credenciais locais.",
            confirmLabel = "Confirmar ação preparada",
            onConfirm = onConfirmPreparedLogout,
            onDismiss = onDismissLogoutConfirmation
        )
    }
}
