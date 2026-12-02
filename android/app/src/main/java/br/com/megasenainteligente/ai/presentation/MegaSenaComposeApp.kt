package br.com.megasenainteligente.ai.presentation

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.viewmodel.compose.viewModel
import br.com.megasenainteligente.ai.firebase.AndroidAuthManager
import br.com.megasenainteligente.ai.firebase.AppSigningCertificateInfo
import br.com.megasenainteligente.ai.presentation.navigation.MegaSenaPhase2NavHost
import br.com.megasenainteligente.ai.presentation.viewmodel.MainUiViewModel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch

/**
 * MÓDULO 4: PRESENTATION — Ponto de Entrada Compose Conectado ao AndroidAuthManager e MainUiViewModel
 */
@Composable
fun MegaSenaComposeApp(
    authManager: AndroidAuthManager,
    activityContext: Context,
    signingCertInfo: AppSigningCertificateInfo? = null,
    mainUiViewModel: MainUiViewModel = viewModel()
) {
    val authState by authManager.sessionState.collectAsState()
    val coroutineScope = rememberCoroutineScope()

    // Observa mudanças reais no FirebaseAuth.AuthStateListener enquanto a Activity estiver ativa
    LaunchedEffect(authManager) {
        authManager.observeAuthState().collect()
    }

    // Dispara a sincronização oficial inicial dos concursos (mais recente -> mais antigo com fallback)
    LaunchedEffect(mainUiViewModel) {
        mainUiViewModel.syncOfficialContests(
            firebaseIdTokenProvider = { authManager.getCurrentFirebaseIdToken(false) }
        )
    }

    MegaSenaPhase2NavHost(
        viewModel = mainUiViewModel,
        authState = authState,
        isFirebaseConfigured = authManager.isFirebaseConfigured,
        signingCertInfo = signingCertInfo,
        onSignInWithGoogle = {
            coroutineScope.launch {
                authManager.signInWithGoogleCredentialManager(activityContext)
            }
        },
        onConfirmSignOut = {
            coroutineScope.launch {
                authManager.signOutAndClearCredentials(activityContext)
                mainUiViewModel.setLogoutDialogVisible(false)
            }
        },
        onSyncOfficialContests = {
            mainUiViewModel.syncOfficialContests(
                firebaseIdTokenProvider = { authManager.getCurrentFirebaseIdToken(false) }
            )
        }
    )
}
