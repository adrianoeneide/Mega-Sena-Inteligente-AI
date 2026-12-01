package br.com.megasenainteligente.ai.firebase

import android.content.Context
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.firestore
import kotlinx.coroutines.tasks.await

/**
 * MÓDULO 7: FIREBASE ANDROID NATIVO — Inicialização Real do App Check e Cloud Firestore
 *
 * AUDITORIA DO ESTADO REAL DO APP CHECK (Seção 5):
 * - Código de inicialização Android implementado com separação estrita entre:
 *   1. Produção (`!isDebugBuild`): `PlayIntegrityAppCheckProviderFactory.getInstance()`
 *   2. Desenvolvimento (`isDebugBuild`): `DebugAppCheckProviderFactory.getInstance()`
 * - Estado de Homologação Cloud/Console (`affable-keep-6c70r`):
 *   A emissão real de tokens Play Integrity exige que o APK Android (`br.com.megasenainteligente.ai`)
 *   esteja registrado no Firebase Console com certificado SHA-256 vinculado ao Google Play Console.
 *   Enquanto o app Android não estiver registrado no Play Console, o provedor Play Integrity
 *   não pode emitir tokens válidos de produção.
 */
data class AppCheckDiagnosticStatus(
    val initializedInRuntime: Boolean,
    val activeProviderName: String,
    val tokenAcquired: Boolean,
    val diagnosticMessage: String
)

object FirebaseBootstrap {
    const val FIRESTORE_DATABASE_ID = "ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff"

    @Volatile
    private var isInitialized = false

    fun initialize(context: Context, isDebugBuild: Boolean): FirebaseAppCheck? {
        if (!isInitialized) {
            synchronized(this) {
                if (!isInitialized) {
                    FirebaseApp.getApps(context).firstOrNull()
                        ?: FirebaseApp.initializeApp(context)
                        ?: return null
                    val appCheck = Firebase.appCheck
                    val providerFactory = if (isDebugBuild) {
                        DebugAppCheckProviderFactory.getInstance()
                    } else {
                        PlayIntegrityAppCheckProviderFactory.getInstance()
                    }
                    appCheck.installAppCheckProviderFactory(
                        providerFactory,
                        /* isTokenAutoRefreshEnabled = */ true
                    )
                    isInitialized = true
                }
            }
        }
        return runCatching { Firebase.appCheck }.getOrNull()
    }

    fun getFirestoreInstance(): FirebaseFirestore {
        return Firebase.firestore(FirebaseApp.getInstance(), FIRESTORE_DATABASE_ID)
    }

    /**
     * Verifica a validade real do token App Check sem mascarar falhas de provisionamento.
     */
    suspend fun verifyAppCheckToken(isDebugBuild: Boolean): AppCheckDiagnosticStatus {
        val providerLabel = if (isDebugBuild) "DebugAppCheckProvider" else "PlayIntegrityAppCheckProvider"
        return try {
            val tokenResult = Firebase.appCheck.getAppCheckToken(false).await()
            val valid = tokenResult.token.isNotBlank() && tokenResult.expireTimeMillis > System.currentTimeMillis()
            AppCheckDiagnosticStatus(
                initializedInRuntime = isInitialized,
                activeProviderName = providerLabel,
                tokenAcquired = valid,
                diagnosticMessage = if (valid) {
                    "Token App Check válido obtido via $providerLabel."
                } else {
                    "Token App Check vazio ou expirado."
                }
            )
        } catch (e: Exception) {
            AppCheckDiagnosticStatus(
                initializedInRuntime = isInitialized,
                activeProviderName = providerLabel,
                tokenAcquired = false,
                diagnosticMessage = "App Check inicializado no cliente, porém aguardando registro SHA-256 / Play Integrity no Firebase Console: ${e.message}"
            )
        }
    }
}
