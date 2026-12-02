package br.com.megasenainteligente.ai.firebase

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.security.MessageDigest

/**
 * Diagnóstico em tempo de execução dos certificados de assinatura do APK (SHA-1 e SHA-256).
 * Permite ao usuário copiar os hashes exatos do APK instalado e registrá-los no Firebase Console
 * (projeto affable-keep-6c70r) caso ocorra ApiException: 10 (DEVELOPER_ERROR).
 */
data class AppSigningCertificateInfo(
    val packageName: String,
    val sha1: String,
    val sha256: String,
    val errorMessage: String? = null
)

object AppSignatureInspector {

    fun inspect(context: Context): AppSigningCertificateInfo {
        val pkgName = context.packageName
        return try {
            val certBytes = extractPrimaryCertificateBytes(context, pkgName)
            if (certBytes == null) {
                AppSigningCertificateInfo(
                    packageName = pkgName,
                    sha1 = "Indisponível",
                    sha256 = "Indisponível",
                    errorMessage = "Nenhum certificado de assinatura retornado pelo PackageManager."
                )
            } else {
                AppSigningCertificateInfo(
                    packageName = pkgName,
                    sha1 = computeFormattedDigest("SHA-1", certBytes),
                    sha256 = computeFormattedDigest("SHA-256", certBytes),
                    errorMessage = null
                )
            }
        } catch (e: Exception) {
            AppSigningCertificateInfo(
                packageName = pkgName,
                sha1 = "Indisponível",
                sha256 = "Indisponível",
                errorMessage = "Falha ao ler assinatura do pacote: ${e.message ?: e::class.java.simpleName}"
            )
        }
    }

    private fun extractPrimaryCertificateBytes(context: Context, packageName: String): ByteArray? {
        val pm = context.packageManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val pkgInfo = pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            val signingInfo = pkgInfo.signingInfo ?: return null
            val signers = if (signingInfo.hasMultipleSigners()) {
                signingInfo.apkContentsSigners
            } else {
                signingInfo.signingCertificateHistory
            }
            signers?.firstOrNull()?.toByteArray()
        } else {
            @Suppress("DEPRECATION")
            val pkgInfo = pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            @Suppress("DEPRECATION")
            pkgInfo.signatures?.firstOrNull()?.toByteArray()
        }
    }

    private fun computeFormattedDigest(algorithm: String, certBytes: ByteArray): String {
        val digest = MessageDigest.getInstance(algorithm).digest(certBytes)
        return digest.joinToString(":") { byte ->
            "%02X".format(byte.toInt() and 0xFF)
        }
    }
}
