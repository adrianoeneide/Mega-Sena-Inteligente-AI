# Regras ProGuard/R8 — Mega Sena Inteligente AI (Android Nativo Kotlin + Compose)
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class br.com.megasenainteligente.ai.domain.** { *; }
-keep class br.com.megasenainteligente.ai.data.** { *; }
-dontwarn com.google.firebase.**
