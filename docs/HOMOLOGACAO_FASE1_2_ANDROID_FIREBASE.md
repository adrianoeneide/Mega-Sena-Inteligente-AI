# FASE 1.2 — Guia de Compilação Android Studio, Homologação Credential Manager e App Check Play Integrity

## 1. Procedimento para Compilar o APK no Android Studio (`./gradlew assembleDebug`)

Como o container Linux do Google AI Studio não dispõe de JDK 17 (`java: not found`) nem do Android SDK Plataforma 35 instalados localmente, a compilação binária do APK deve ser executada no **Android Studio (Ladybug / Meerkat ou superior)** ou em máquina com JDK 17 + Android SDK 35 seguindo os passos abaixo:

1. **Pré-requisitos no Ambiente Local:**
   - **JDK:** Java Development Kit 17 (`JAVA_HOME` apontando para o JBR/JDK 17 do Android Studio).
   - **Android SDK:** Plataforma Android 15 (`compileSdk = 35`, `minSdk = 26`).
   - **Arquivo `google-services.json`:** Baixado do console Firebase do projeto `affable-keep-6c70r` após registrar o pacote `br.com.megasenainteligente.ai` e posicionado em `android/app/google-services.json`.
2. **Comandos de Compilação e Testes no Diretório `android/`:**
   ```bash
   # 1. Compilar o APK de Debug
   ./gradlew assembleDebug

   # 2. Executar a suíte de testes unitários JUnit4 (JVM local)
   ./gradlew testDebugUnitTest

   # 3. Executar o teste instrumentado de homologação em dispositivo Android conectado
   ./gradlew connectedDebugAndroidTest
   ```

---

## 2. Homologação do Fluxo Play Integrity (Firebase App Check)

1. **Registro SHA-256:**
   - Obter a impressão digital **SHA-256** do certificado de assinatura de produção (Play App Signing ou keystore de release) e do keystore de debug:
     ```bash
     keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
     ```
   - Cadastrar o **SHA-1** e o **SHA-256** em **Configurações do Projeto > Seus aplicativos > App Android (`br.com.megasenainteligente.ai`)** no console do Firebase (`affable-keep-6c70r`).
2. **Associação ao Google Cloud Project e API Play Integrity:**
   - No Google Cloud Console do projeto `affable-keep-6c70r` (Project Number `969660816499`), habilitar a **Google Play Integrity API**.
   - No Firebase Console > **App Check > Apps**, selecionar o aplicativo Android e ativar o provedor **Play Integrity** com o SHA-256 configurado e TTL recomendado (ex.: 1 hora).
3. **Isolamento Estrito Debug vs Release (`android/app/build.gradle.kts` e `FirebaseBootstrap.kt`):**
   - A dependência `com.google.firebase:firebase-appcheck-debug` está declarada exclusivamente como `debugImplementation`, garantindo que **nenhum binário ou token de debug seja empacotado ou distribuído no APK de Release**.
   - Em tempo de execução, `FirebaseBootstrap.initialize(context, BuildConfig.DEBUG)` instala `PlayIntegrityAppCheckProviderFactory` quando `BuildConfig.DEBUG == false`.
4. **Política de Enforcement em Produção:**
   - **NÃO habilitar o enforcement (aplicação obrigatória) do App Check em produção** antes de publicar a versão homologada para os testadores e monitorar as métricas de solicitações verificadas no painel do App Check, evitando bloqueio acidental de clientes legítimos.
