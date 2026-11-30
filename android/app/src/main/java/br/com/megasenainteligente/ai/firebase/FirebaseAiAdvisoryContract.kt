package br.com.megasenainteligente.ai.firebase

import br.com.megasenainteligente.ai.domain.StatisticalSnapshot
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend

/**
 * MÓDULO 7: FIREBASE AI LOGIC — Preparação Arquitetural com `com.google.firebase:firebase-ai` (Seção 6)
 *
 * RESTRIÇÕES CUMPRIDAS:
 * - Substituiu o pacote depreciado `firebase-vertexai` pelo módulo atual `com.google.firebase:firebase-ai`.
 * - Nenhuma chave privada de API (GEMINI_API_KEY) é embutida no APK; a autenticação ocorre via
 *   Firebase App Check + Firebase Auth gerenciados pelo backend do Firebase AI Logic.
 * - NÃO implementa geração de combinações por IA e NÃO executa chamadas nesta Fase 1.1.
 */
interface FirebaseAiStatisticalExplainerContract {
    fun createConfiguredModelSnapshotDescriptor(): String
    suspend fun explainDeterministicSnapshotInPhase8(snapshot: StatisticalSnapshot): Result<String>
}

class FirebaseAiLogicPreparedAdapter(
    private val modelName: String = "gemini-2.5-flash"
) : FirebaseAiStatisticalExplainerContract {

    /**
     * Instanciação preguiçosa (lazy) usando o SDK oficial `com.google.firebase:firebase-ai`.
     * Não é invocada na Fase 1.1.
     */
    private val generativeModel: GenerativeModel by lazy {
        Firebase.ai(backend = GenerativeBackend.googleAI())
            .generativeModel(modelName = modelName)
    }

    override fun createConfiguredModelSnapshotDescriptor(): String {
        return "Firebase AI Logic (com.google.firebase:firebase-ai) | Backend: GenerativeBackend.googleAI() | Model: $modelName | Status: Preparado para Fase 8 (Sem chaves no APK)"
    }

    override suspend fun explainDeterministicSnapshotInPhase8(
        snapshot: StatisticalSnapshot
    ): Result<String> {
        return Result.failure(
            UnsupportedOperationException(
                "RESTRIÇÃO FASE 1.1: Integração ativa do Firebase AI Logic será habilitada exclusivamente na Fase 8 para leitura descritiva do snapshot ${snapshot.id}."
            )
        )
    }
}
