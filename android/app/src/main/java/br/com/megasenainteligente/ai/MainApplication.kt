package br.com.megasenainteligente.ai

import android.app.Application
import br.com.megasenainteligente.ai.firebase.FirebaseBootstrap
import com.google.firebase.FirebaseApp

/**
 * Ponto de inicialização global do processo Android (registrado em AndroidManifest.xml).
 * Garante que FirebaseApp.initializeApp(this) seja executado antes de qualquer acesso
 * a FirebaseAuth.getInstance(), Cloud Firestore ou Google Credential Manager.
 */
class MainApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        if (FirebaseApp.getApps(this).isEmpty()) {
            FirebaseApp.initializeApp(this)
        }
        FirebaseBootstrap.initialize(
            context = this,
            isDebugBuild = BuildConfig.DEBUG
        )
    }
}
