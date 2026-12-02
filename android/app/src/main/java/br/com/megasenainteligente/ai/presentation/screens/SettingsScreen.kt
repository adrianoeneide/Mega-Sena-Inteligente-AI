package br.com.megasenainteligente.ai.presentation.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.megasenainteligente.ai.BuildConfig
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.firebase.AndroidAuthSessionState
import br.com.megasenainteligente.ai.firebase.AppSigningCertificateInfo
import br.com.megasenainteligente.ai.presentation.components.*
import br.com.megasenainteligente.ai.presentation.state.Phase2UiState

/**
 * TELA DE CONFIGURAÇÕES (Jetpack Compose)
 *
 * Contém:
 * - Perfil do Usuário conectado ao fluxo real de FirebaseAuth / Google Credential Manager
 * - Diagnóstico de Assinatura SHA-1 / SHA-256 em tempo de execução com botões de copiar
 * - Preferências visuais e Tema Claro/Escuro
 * - Orçamento padrão e preferências de geração
 * - Privacidade e segurança
 * - Sobre o aplicativo e versão real do APK
 * - Ação real de Login Google ou Logout (FirebaseAuth.signOut + CredentialManager.clearCredentialState)
 */
@Composable
fun SettingsScreen(
    uiState: Phase2UiState,
    authState: AndroidAuthSessionState = AndroidAuthSessionState.Unauthenticated,
    isFirebaseConfigured: Boolean = false,
    signingCertInfo: AppSigningCertificateInfo? = null,
    onToggleDarkTheme: (Boolean) -> Unit,
    onSignInWithGoogle: () -> Unit = {},
    onRequestLogoutConfirmation: () -> Unit,
    onConfirmSignOut: () -> Unit,
    onDismissLogoutConfirmation: () -> Unit
) {
    val clipboardManager = LocalClipboardManager.current
    var copiedFeedback by remember { mutableStateOf<String?>(null) }

    val profileBadgeLabel = when (authState) {
        is AndroidAuthSessionState.Authenticated -> "CONTA GOOGLE ATIVA"
        is AndroidAuthSessionState.Authenticating -> "AUTENTICANDO..."
        is AndroidAuthSessionState.Error -> "ERRO DE AUTENTICAÇÃO"
        is AndroidAuthSessionState.Unauthenticated -> {
            if (isFirebaseConfigured) "DESCONECTADO" else "GOOGLE-SERVICES PENDENTE"
        }
    }

    val profileSubtitle = when (authState) {
        is AndroidAuthSessionState.Authenticated -> "Sessão autenticada via Firebase Auth + Google Credential Manager"
        is AndroidAuthSessionState.Authenticating -> "Aguardando confirmação da Conta Google no dispositivo"
        is AndroidAuthSessionState.Error -> "Falha ao autenticar via Google Credential Manager"
        is AndroidAuthSessionState.Unauthenticated -> "Autenticação nativa Google Credential Manager / Firebase Auth"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SectionHeader(
            title = "Configurações do Aplicativo",
            subtitle = "Conta Google/Firebase, diagnóstico SHA-1/SHA-256, tema e parâmetros padrão"
        )

        // 1. Perfil do Usuário (Fluxo real FirebaseAuth + Diagnóstico SHA-1 / SHA-256)
        DashboardCard(
            title = "Perfil do Usuário",
            subtitle = profileSubtitle,
            badgeLabel = profileBadgeLabel
        ) {
            when (authState) {
                is AndroidAuthSessionState.Authenticated -> {
                    if (!authState.displayName.isNullOrBlank()) {
                        Text(
                            text = "Nome: ${authState.displayName}",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    Text(
                        text = "E-mail: ${authState.email ?: "Não informado"}",
                        style = MaterialTheme.typography.bodyMedium
                    )
                    Text(
                        text = "UID: ${authState.uid}",
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = "E-mail verificado: ${if (authState.isEmailVerified) "Sim" else "Não"}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                is AndroidAuthSessionState.Authenticating -> {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                        Text(
                            text = "Conectando com sua Conta Google via Credential Manager...",
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
                is AndroidAuthSessionState.Error -> {
                    Text(
                        text = authState.message,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Button(
                        onClick = onSignInWithGoogle,
                        modifier = Modifier
                            .fillMaxWidth()
                            .sizeIn(minHeight = 48.dp)
                    ) {
                        Text("Entrar com Conta Google", fontWeight = FontWeight.SemiBold)
                    }
                }
                is AndroidAuthSessionState.Unauthenticated -> {
                    Text(
                        text = if (isFirebaseConfigured) {
                            "Nenhuma conta Google conectada no momento. Entre para sincronizar sua sessão autenticada com o Firebase."
                        } else {
                            "Firebase SDK aguardando google-services.json no build do APK (Secret ANDROID_GOOGLE_SERVICES_JSON_BASE64 no GitHub Actions)."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Button(
                        onClick = onSignInWithGoogle,
                        modifier = Modifier
                            .fillMaxWidth()
                            .sizeIn(minHeight = 48.dp)
                    ) {
                        Text("Entrar com Conta Google", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))

            // Diagnóstico de Assinatura SHA-1 / SHA-256 em tempo de execução
            Text(
                text = "Diagnóstico de Assinatura do APK (Firebase Console)",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
            if (signingCertInfo != null) {
                Text(
                    text = "Pacote: ${signingCertInfo.packageName}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = "SHA-1:",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = signingCertInfo.sha1,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace
                )
                Text(
                    text = "SHA-256:",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = signingCertInfo.sha256,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace
                )
                if (!signingCertInfo.errorMessage.isNullOrBlank()) {
                    Text(
                        text = signingCertInfo.errorMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            clipboardManager.setText(AnnotatedString(signingCertInfo.sha1))
                            copiedFeedback = "SHA-1 copiado para a área de transferência."
                        },
                        enabled = signingCertInfo.errorMessage == null,
                        modifier = Modifier
                            .weight(1f)
                            .sizeIn(minHeight = 44.dp)
                    ) {
                        Text("Copiar SHA-1")
                    }
                    OutlinedButton(
                        onClick = {
                            clipboardManager.setText(AnnotatedString(signingCertInfo.sha256))
                            copiedFeedback = "SHA-256 copiado para a área de transferência."
                        },
                        enabled = signingCertInfo.errorMessage == null,
                        modifier = Modifier
                            .weight(1f)
                            .sizeIn(minHeight = 44.dp)
                    ) {
                        Text("Copiar SHA-256")
                    }
                }
                if (copiedFeedback != null) {
                    Text(
                        text = copiedFeedback.orEmpty(),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                Text(
                    text = "Caso ocorra ApiException: 10 (DEVELOPER_ERROR), registre estes hashes no app Android do projeto ${BuildConfig.FIREBASE_PROJECT_ID} no Firebase Console.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                Text(
                    text = "Diagnóstico de assinatura disponível somente em execução no dispositivo Android.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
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
                    text = if (uiState.isDarkTheme) "Tema Escuro Ativo (Principal)" else "Tema Claro Ativo"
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
            Text("• Backend oficial: ${BuildConfig.BACKEND_BASE_URL}")
        }

        // 5. Sobre o Aplicativo e Versão
        DashboardCard(
            title = "Sobre o Aplicativo",
            badgeLabel = "v${BuildConfig.VERSION_NAME}"
        ) {
            Text("Aplicativo: MEGA SENA INTELIGENTE AI")
            Text("Versão: ${BuildConfig.VERSION_NAME} (code ${BuildConfig.VERSION_CODE})")
            Text("Projeto Firebase: ${BuildConfig.FIREBASE_PROJECT_ID}")
            Text("Finalidade: Análise estatística descritiva, organização orçamentária e simulação de estratégias, sem vínculo com casas lotéricas.")
        }

        // 6. Ação Real de Conta (Sair da Conta quando autenticado / Entrar com Conta Google quando desconectado)
        if (authState is AndroidAuthSessionState.Authenticated) {
            OutlinedButton(
                onClick = onRequestLogoutConfirmation,
                modifier = Modifier
                    .fillMaxWidth()
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text("Sair da conta")
            }
        } else {
            Button(
                onClick = onSignInWithGoogle,
                enabled = authState !is AndroidAuthSessionState.Authenticating,
                modifier = Modifier
                    .fillMaxWidth()
                    .sizeIn(minHeight = 48.dp)
            ) {
                Text(
                    text = if (authState is AndroidAuthSessionState.Authenticating) {
                        "Autenticando com Google..."
                    } else {
                        "Entrar com Conta Google"
                    },
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        ConfirmationDialog(
            isOpen = uiState.isLogoutDialogVisible && authState is AndroidAuthSessionState.Authenticated,
            title = "Sair da conta",
            message = "Deseja encerrar sua sessão no Firebase Auth e limpar o estado de credenciais do Google Credential Manager neste dispositivo?",
            confirmLabel = "Sair da conta",
            onConfirm = onConfirmSignOut,
            onDismiss = onDismissLogoutConfirmation
        )
    }
}
