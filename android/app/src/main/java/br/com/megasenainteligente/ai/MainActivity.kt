package br.com.megasenainteligente.ai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import br.com.megasenainteligente.ai.firebase.AndroidAuthManager
import br.com.megasenainteligente.ai.firebase.AppSignatureInspector
import br.com.megasenainteligente.ai.firebase.FirebaseBootstrap
import br.com.megasenainteligente.ai.presentation.MegaSenaComposeApp
import com.google.firebase.FirebaseApp

/**
 * Single-Activity Architecture — MEGA SENA INTELIGENTE AI
 *
 * Inicializa o FirebaseApp e o Firebase App Check, resolve o OAuth Web Client ID, lê a assinatura SHA-1/SHA-256 do APK
 * e conecta o AndroidAuthManager real à interface Jetpack Compose.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (FirebaseApp.getApps(this).isEmpty()) {
            FirebaseApp.initializeApp(this)
        }
        FirebaseBootstrap.initialize(
            context = applicationContext,
            isDebugBuild = BuildConfig.DEBUG
        )

        val resolvedWebClientId = AndroidAuthManager.resolveWebClientId(
            context = applicationContext,
            fallbackClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID
        )

        val authManager = AndroidAuthManager(
            serverWebClientId = resolvedWebClientId
        )

        val signingCertInfo = AppSignatureInspector.inspect(applicationContext)

        setContent {
            MegaSenaComposeApp(
                authManager = authManager,
                activityContext = this@MainActivity,
                signingCertInfo = signingCertInfo
            )
        }
    }
}
