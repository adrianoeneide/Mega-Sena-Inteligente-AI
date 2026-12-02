plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Aplica Google Services automaticamente quando android/app/google-services.json estiver presente
// (ex.: injetado via Secret ANDROID_GOOGLE_SERVICES_JSON_BASE64 no GitHub Actions ou localmente).
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

android {
    namespace = "br.com.megasenainteligente.ai"
    compileSdk = 35

    defaultConfig {
        applicationId = "br.com.megasenainteligente.ai"
        minSdk = 26
        targetSdk = 35
        versionCode = 4
        versionName = "1.3.0-auth"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // URL pública de produção do backend para chamadas /api/* e troca de sessão Firebase
        buildConfigField(
            "String",
            "BACKEND_BASE_URL",
            "\"https://mega-sena-inteligente-ai.ai.studio\""
        )
        // OAuth 2.0 Web Client ID do projeto Firebase (affable-keep-6c70r) usado pelo Credential Manager
        buildConfigField(
            "String",
            "GOOGLE_WEB_CLIENT_ID",
            "\"969660816499-jl0fm19ma3ig4gsm3p0lt8e36mdbfv6j.apps.googleusercontent.com\""
        )
        buildConfigField(
            "String",
            "FIREBASE_PROJECT_ID",
            "\"affable-keep-6c70r\""
        )
        buildConfigField(
            "String",
            "FIRESTORE_DATABASE_ID",
            "\"ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff\""
        )
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.02.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // Google Credential Manager para Autenticação Android Nativa
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")

    // Firebase BoM 34.12.0 — última série com metadados Kotlin 2.1.0 em todos os módulos (incluindo firebase-auth:24.0.1),
    // garantindo 100% de compatibilidade com Kotlin 2.1.0, AGP 8.8.0, compileSdk 35 e Java 17.
    val firebaseBom = platform("com.google.firebase:firebase-bom:34.12.0")
    implementation(firebaseBom)
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")
    implementation("com.google.firebase:firebase-ai")
    implementation("com.google.firebase:firebase-appcheck-playintegrity")
    // Isolado estritamente em debugImplementation para jamais distribuir provedor/token de debug em release
    debugImplementation("com.google.firebase:firebase-appcheck-debug")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}
