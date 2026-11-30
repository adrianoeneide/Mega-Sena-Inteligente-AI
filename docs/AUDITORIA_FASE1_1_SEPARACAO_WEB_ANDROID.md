# FASE 1.1 — Auditoria de Compatibilidade Android, Separação Web/Android e Homologação Firebase

## 1. Separação Estrita entre Implementação Web (`/src`) e Implementação Android (`/android`)

| Dimensão | Pré-visualização Interativa Web (`/src`) | Aplicativo Nativo Android APK (`/android`) |
| :--- | :--- | :--- |
| **Finalidade** | Pré-visualização interativa em tempo real no iframe do Google AI Studio (porta 3000) | Código-fonte nativo Android para geração de APK/AAB |
| **Linguagem e UI** | TypeScript + React 19 + Tailwind CSS v4 (Material Design 3) | Kotlin 2.1 + Jetpack Compose Material 3 (`androidx.compose.material3`) |
| **Autenticação Google** | `signInWithPopup(auth, new GoogleAuthProvider())` via SDK Web (`firebase/auth`) | **Google Credential Manager** (`androidx.credentials.CredentialManager` + `GetGoogleIdOption` + `GoogleIdTokenCredential` + `GoogleAuthProvider.getCredential` + `FirebaseAuth.signInWithCredential`) |
| **Inicialização App Check** | Web SDK (aguardando `recaptchaSiteKey` no console) | `FirebaseBootstrap.initialize()` com `PlayIntegrityAppCheckProviderFactory` (Release) e `DebugAppCheckProviderFactory` (Debug) |
| **Firebase AI Logic** | Contrato TypeScript (`StatisticalAdvisoryAIServiceContract`) | `com.google.firebase:firebase-ai` (`Firebase.ai(backend = GenerativeBackend.googleAI())`) em `FirebaseAiAdvisoryContract.kt` |
| **Compartilhamento de Código** | Não há compartilhamento de binários entre TypeScript e Kotlin; ambos implementam os mesmos contratos de domínio, regras de centavos inteiros e esquema Firestore (`firebase-blueprint.json`). | Mesmo esquema de coleções no banco `ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff` e mesmas invariantes de validação. |

---

## 2. Limitações Reais do Ambiente de Execução (Container Linux do Google AI Studio)

1. **Compilação Gradle e Testes JUnit Kotlin:**
   - O ambiente Linux do container AI Studio possui Node.js, Vite, TypeScript (`tsc`), Vitest, ESLint e Firebase CLI (`15.34.1`), mas **não possui JVM (`java: not found`), Android SDK nem binário Gradle instalados**.
   - Portanto, a compilação do APK via Gradle e a execução direta do runner JUnit Kotlin **não podem ser executadas dentro deste container** e devem ser rodadas em ambiente Android Studio / CI com JDK 17 e Android SDK 35.
2. **Firestore Local Emulator vs Instância Real Implantada:**
   - O comando `firebase emulators:exec --only firestore` exige o executável `java` no `PATH` para iniciar o arquivo JAR do emulador (`Error: Could not spawn java -version`).
   - Para garantir verificação rigorosa sem inventar resultados:
     - Os 7 cenários de isolamento (`user_A`, `user_B`, `unauthenticated`, `email_verified: false`, leitura cruzada, escrita em coleção pública e imutabilidade `SETTLED`) são validados pelo avaliador determinístico das expressões de `firestore.rules` (`src/testing/firestoreIsolationSimulator.ts`).
     - Adicionalmente, a suíte executa chamadas reais via rede contra o banco Cloud Firestore provisionado (`ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff` no projeto `affable-keep-6c70r`), comprovando que as regras implantadas rejeitam na prática leituras privadas sem autenticação e escritas de clientes em `/contests`.
3. **Homologação Externa Pendente no Console Firebase (`affable-keep-6c70r`):**
   - Para que o login nativo Android (`CredentialManager`) e o provedor `PlayIntegrityAppCheckProviderFactory` emitam tokens válidos em um dispositivo Android físico, o administrador do projeto `affable-keep-6c70r` deve registrar o aplicativo Android (`br.com.megasenainteligente.ai`) no Firebase Console informando as impressões digitais **SHA-1** e **SHA-256** do keystore e baixar o arquivo `google-services.json` correspondente em `android/app/google-services.json`.
