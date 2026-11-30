package br.com.megasenainteligente.ai.testing

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import br.com.megasenainteligente.ai.BuildConfig
import br.com.megasenainteligente.ai.firebase.AndroidAuthManager
import br.com.megasenainteligente.ai.firebase.FirebaseBootstrap
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/**
 * MÓDULO 9: TESTING — Teste Instrumentado Real para Dispositivo Android (`androidTest`)
 *
 * Execução em dispositivo físico ou emulador Android com Google Play Services:
 * `./gradlew connectedDebugAndroidTest`
 *
 * IMPORTANTE: Não declarar a autenticação nativa como homologada até que este teste
 * seja executado em dispositivo Android real com o arquivo `google-services.json` e os
 * hashes SHA-1 e SHA-256 registrados no projeto Firebase `affable-keep-6c70r`.
 */
@RunWith(AndroidJUnit4::class)
class AndroidAuthDeviceHomologationTest {

    @Test
    fun verifyPackageNameAndFirebaseProjectBindingsOnDevice() {
        val appContext = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("br.com.megasenainteligente.ai", appContext.packageName)
        assertTrue(AndroidAuthManager.isValidServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID))
        assertEquals("affable-keep-6c70r", BuildConfig.FIREBASE_PROJECT_ID)
        assertEquals(
            "ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff",
            BuildConfig.FIRESTORE_DATABASE_ID
        )
    }

    @Test
    fun verifyAppCheckInitializationOnDevice() = runBlocking {
        val appContext = InstrumentationRegistry.getInstrumentation().targetContext
        FirebaseBootstrap.initialize(appContext, isDebugBuild = BuildConfig.DEBUG)
        val diag = FirebaseBootstrap.verifyAppCheckToken(isDebugBuild = BuildConfig.DEBUG)
        assertTrue(diag.initializedInRuntime)
    }
}
