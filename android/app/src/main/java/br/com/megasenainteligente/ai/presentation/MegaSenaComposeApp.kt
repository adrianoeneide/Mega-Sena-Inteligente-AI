package br.com.megasenainteligente.ai.presentation

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.lifecycle.viewmodel.compose.viewModel
import br.com.megasenainteligente.ai.firebase.AndroidAuthManager
import br.com.megasenainteligente.ai.presentation.navigation.MegaSenaPhase2NavHost
import br.com.megasenainteligente.ai.presentation.viewmodel.MainUiViewModel

/**
 * MÓDULO 4: PRESENTATION — Ponto de Entrada Compose Conectado ao MainUiViewModel (Fase 2/10)
 */
@Composable
fun MegaSenaComposeApp(
    @Suppress("UNUSED_PARAMETER") authManager: AndroidAuthManager,
    @Suppress("UNUSED_PARAMETER") activityContext: Context,
    mainUiViewModel: MainUiViewModel = viewModel()
) {
    MegaSenaPhase2NavHost(viewModel = mainUiViewModel)
}
