package br.com.megasenainteligente.ai.firebase

import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import java.security.SecureRandom
import java.util.Base64

/**
 * MÓDULO 7: FIREBASE ANDROID NATIVO — Google Credential Manager & Validação Pré-Voo (Fase 1.2)
 *
 * Valida explicitamente:
 * - Server Client ID (`969660816499-jl0fm19ma3ig4gsm3p0lt8e36mdbfv6j.apps.googleusercontent.com`)
 * - Package Name (`br.com.megasenainteligente.ai`)
 * - Formato SHA-1 e SHA-256
 * - Nonce criptográfico (256 bits)
 * - Estrutura JWT do Google ID Token (`header.payload.signature`)
 * - Firebase UID e `isEmailVerified`
 * - Persistência de sessão e Logout com limpeza do CredentialManager
 */

data class NativeAuthPreFlightValidation(
    val serverClientIdValid: Boolean,
    val packageNameValid: Boolean,
    val sha1FormatValid: Boolean,
    val sha256FormatValid: Boolean,
    val nonceValid: Boolean,
    val idTokenStructureValid: Boolean,
    val allParametersValid: Boolean
)

sealed interface AndroidAuthSessionState {
    data object Unauthenticated : AndroidAuthSessionState
    data object Authenticating : AndroidAuthSessionState
    data class Authenticated(
        val uid: String,
        val email: String?,
        val isEmailVerified: Boolean,
        val displayName: String?
    ) : AndroidAuthSessionState
    data class Error(val message: String, val cause: Throwable? = null) : AndroidAuthSessionState
}

class AndroidAuthManager(
    private val firebaseAuth: FirebaseAuth? = try {
        FirebaseAuth.getInstance()
    } catch (_: Throwable) {
        null
    },
    private val serverWebClientId: String
) {
    private val _sessionState = MutableStateFlow<AndroidAuthSessionState>(
        evaluateCurrentUser(firebaseAuth?.currentUser)
    )
    val sessionState: StateFlow<AndroidAuthSessionState> = _sessionState.asStateFlow()

    val isFirebaseConfigured: Boolean
        get() = firebaseAuth != null

    init {
        require(isValidServerClientId(serverWebClientId)) {
            "Server Client ID OAuth 2.0 inválido para Google Credential Manager."
        }
    }

    suspend fun getCurrentFirebaseIdToken(forceRefresh: Boolean = false): String? {
        val currentUser = firebaseAuth?.currentUser ?: return null
        return try {
            currentUser.getIdToken(forceRefresh).await().token
        } catch (_: Throwable) {
            null
        }
    }

    fun observeAuthState(): Flow<AndroidAuthSessionState> = callbackFlow {
        val authInstance = firebaseAuth
        if (authInstance == null) {
            trySend(AndroidAuthSessionState.Unauthenticated)
            awaitClose { }
            return@callbackFlow
        }
        val listener = FirebaseAuth.AuthStateListener { auth: FirebaseAuth ->
            val updatedState = evaluateCurrentUser(auth.currentUser)
            _sessionState.value = updatedState
            trySend(updatedState)
        }
        authInstance.addAuthStateListener(listener)
        awaitClose { authInstance.removeAuthStateListener(listener) }
    }

    suspend fun signInWithGoogleCredentialManager(activityContext: Context): AndroidAuthSessionState {
        val authInstance = firebaseAuth
        if (authInstance == null) {
            val err = AndroidAuthSessionState.Error(
                "Firebase não inicializado neste APK: adicione google-services.json (ou secret ANDROID_GOOGLE_SERVICES_JSON_BASE64 no GitHub Actions) para habilitar o login Google/Firebase."
            )
            _sessionState.value = err
            return err
        }

        _sessionState.value = AndroidAuthSessionState.Authenticating
        val credentialManager = CredentialManager.create(activityContext)

        return try {
            val effectiveWebClientId = resolveWebClientId(activityContext, serverWebClientId)
            val nonce = generateCryptographicNonce()
            val googleIdOption = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(effectiveWebClientId)
                .setAutoSelectEnabled(false)
                .setNonce(nonce)
                .build()

            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()

            val result = credentialManager.getCredential(
                request = request,
                context = activityContext
            )

            val credential = result.credential
            if (credential !is CustomCredential ||
                credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                val err = AndroidAuthSessionState.Error(
                    "Credencial retornada não é do tipo GoogleIdTokenCredential."
                )
                _sessionState.value = err
                return err
            }

            val googleIdTokenCredential = GoogleIdTokenCredential.createFrom(credential.data)
            val idToken = googleIdTokenCredential.idToken
            if (!isValidJwtIdTokenStructure(idToken)) {
                val err = AndroidAuthSessionState.Error("Google ID Token malformado ou vazio.")
                _sessionState.value = err
                return err
            }

            val firebaseCredential = GoogleAuthProvider.getCredential(idToken, null)
            val authResult = authInstance.signInWithCredential(firebaseCredential).await()
            val verifiedState = validateAuthenticatedFirebaseUser(authResult.user)
            _sessionState.value = verifiedState
            verifiedState
        } catch (e: GetCredentialException) {
            val rawMsg = e.message.orEmpty()
            val developerErrorHint = if (
                rawMsg.contains("10") ||
                rawMsg.contains("DEVELOPER_ERROR", ignoreCase = true) ||
                rawMsg.contains("NoCredential", ignoreCase = true)
            ) {
                " Copie o SHA-1 e SHA-256 exibidos abaixo e registre o pacote br.com.megasenainteligente.ai no Firebase Console (affable-keep-6c70r)."
            } else {
                ""
            }
            val err = AndroidAuthSessionState.Error(
                "Falha no Google Credential Manager: ${rawMsg.ifBlank { e::class.java.simpleName }}.$developerErrorHint",
                e
            )
            _sessionState.value = err
            err
        } catch (e: Exception) {
            val err = AndroidAuthSessionState.Error(
                "Falha na autenticação Firebase Android: ${e.message ?: e::class.java.simpleName}",
                e
            )
            _sessionState.value = err
            err
        }
    }

    suspend fun signOutAndClearCredentials(context: Context) {
        firebaseAuth?.signOut()
        try {
            val credentialManager = CredentialManager.create(context)
            credentialManager.clearCredentialState(ClearCredentialStateRequest())
        } finally {
            _sessionState.value = AndroidAuthSessionState.Unauthenticated
        }
    }

    private fun evaluateCurrentUser(user: FirebaseUser?): AndroidAuthSessionState {
        return if (user == null) {
            AndroidAuthSessionState.Unauthenticated
        } else {
            validateAuthenticatedFirebaseUser(user)
        }
    }

    private fun validateAuthenticatedFirebaseUser(user: FirebaseUser?): AndroidAuthSessionState {
        if (user == null || user.uid.isBlank()) {
            return AndroidAuthSessionState.Error("Firebase UID ausente após autenticação.")
        }
        if (!user.isEmailVerified) {
            return AndroidAuthSessionState.Error(
                "UID ${user.uid} autenticado, porém e-mail não verificado (bloqueado pelas Security Rules)."
            )
        }
        return AndroidAuthSessionState.Authenticated(
            uid = user.uid,
            email = user.email,
            isEmailVerified = user.isEmailVerified,
            displayName = user.displayName
        )
    }

    companion object {
        const val EXPECTED_PACKAGE_NAME = "br.com.megasenainteligente.ai"
        private val SERVER_CLIENT_ID_REGEX = Regex("^[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com$")
        private val SHA1_REGEX = Regex("^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){19}$")
        private val SHA256_REGEX = Regex("^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){31}$")

        fun isValidServerClientId(clientId: String): Boolean = SERVER_CLIENT_ID_REGEX.matches(clientId)
        fun isValidPackageName(pkg: String): Boolean = pkg == EXPECTED_PACKAGE_NAME
        fun isValidSha1Fingerprint(fingerprint: String): Boolean = SHA1_REGEX.matches(fingerprint)
        fun isValidSha256Fingerprint(fingerprint: String): Boolean = SHA256_REGEX.matches(fingerprint)

        /**
         * Resolve o default_web_client_id gerado pelo plugin google-services (a partir de google-services.json)
         * e utiliza como fallback determinístico o Web Client ID oficial do projeto (firebase-applet-config.json).
         */
        fun resolveWebClientId(context: Context, fallbackClientId: String): String {
            return try {
                val resId = context.resources.getIdentifier(
                    "default_web_client_id",
                    "string",
                    context.packageName
                )
                if (resId != 0) {
                    val value = context.getString(resId).trim()
                    if (isValidServerClientId(value)) value else fallbackClientId
                } else {
                    fallbackClientId
                }
            } catch (_: Throwable) {
                fallbackClientId
            }
        }

        fun generateCryptographicNonce(): String {
            val randomBytes = ByteArray(32)
            SecureRandom().nextBytes(randomBytes)
            return Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes)
        }

        fun isValidJwtIdTokenStructure(idToken: String): Boolean {
            if (idToken.isBlank()) return false
            val parts = idToken.split(".")
            return parts.size == 3 && parts.all { it.isNotBlank() }
        }

        fun runPreFlightAudit(
            serverClientId: String,
            packageName: String,
            sha1: String,
            sha256: String,
            sampleIdToken: String
        ): NativeAuthPreFlightValidation {
            val clientOk = isValidServerClientId(serverClientId)
            val pkgOk = isValidPackageName(packageName)
            val sha1Ok = isValidSha1Fingerprint(sha1)
            val sha256Ok = isValidSha256Fingerprint(sha256)
            val nonce = generateCryptographicNonce()
            val nonceOk = nonce.length >= 43
            val tokenOk = isValidJwtIdTokenStructure(sampleIdToken)
            return NativeAuthPreFlightValidation(
                serverClientIdValid = clientOk,
                packageNameValid = pkgOk,
                sha1FormatValid = sha1Ok,
                sha256FormatValid = sha256Ok,
                nonceValid = nonceOk,
                idTokenStructureValid = tokenOk,
                allParametersValid = clientOk && pkgOk && sha1Ok && sha256Ok && nonceOk && tokenOk
            )
        }
    }
}
