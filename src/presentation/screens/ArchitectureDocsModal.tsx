/**
 * MÓDULO 4: PRESENTATION — Modal de Documentação Arquitetural, Entidades, Regras Matemáticas e Código Android Kotlin
 */

import React, { useState } from 'react';
import { Code2, Database, Scale, Shield, X } from 'lucide-react';

interface ArchitectureDocsModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export const ArchitectureDocsModal: React.FC<ArchitectureDocsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'arquitetura' | 'entidades' | 'matematica' | 'kotlin'>(
    'arquitetura'
  );

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-arch-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 bg-[#064E3B] text-white flex items-center justify-between">
          <div>
            <p className="text-xs font-mono text-[#A3E635]">
              DOCUMENTAÇÃO TÉCNICA — ENTREGÁVEIS FASE 1/10
            </p>
            <h2 id="modal-arch-title" className="text-lg font-bold">
              Arquitetura MVVM, Entidades, Regras Matemáticas e Estrutura Android Nativa
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar especificação"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5 text-white" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-2 overflow-x-auto bg-[#F8FAF9]">
          <button
            type="button"
            onClick={() => setActiveTab('arquitetura')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'arquitetura'
                ? 'border-[#064E3B] text-[#064E3B]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>1. Arquitetura (9 Módulos)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('entidades')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'entidades'
                ? 'border-[#064E3B] text-[#064E3B]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>2. Entidades & Firestore</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('matematica')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'matematica'
                ? 'border-[#064E3B] text-[#064E3B]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Scale className="w-4 h-4" />
            <span>3. Regras Matemáticas</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('kotlin')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'kotlin'
                ? 'border-[#064E3B] text-[#064E3B]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>4. Projeto Android Kotlin (`/android`)</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
          {activeTab === 'arquitetura' && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#1E2421]">
                Divisão Modular em 9 Pacotes Lógicos (Clean Architecture + MVVM)
              </h3>
              <p>
                O sistema foi estruturado tanto na árvore Android nativa (
                <code>/android/app/src/main/java/br/com/megasenainteligente/ai/</code>) quanto no
                runtime de pré-visualização interativa do Google AI Studio (<code>/src/</code>),
                garantindo separação estrita de responsabilidades:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>1. core:</strong> Configuração imutável do produto, constantes da
                  estratégia MISTA e aritmética monetária estrita em centavos inteiros (
                  <code>MonetaryCents</code>).
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>2. data:</strong> Repositórios Cloud Firestore e serviço de validação de
                  importação idempotente da CAIXA (<code>OfficialResultImporterService</code>).
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>3. domain:</strong> Entidades puras, validadores determinísticos,
                  contratos de repositórios e interfaces dos serviços das Fases 2 a 10.
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>4. presentation:</strong> Single-Activity UI (Jetpack Compose / M3) e
                  ViewModel reativo via StateFlow/Hooks sem lógica estatística na view.
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>5. navigation:</strong> Grafo de navegação preparado para os 9 módulos
                  (Início, Estatísticas, Quentes, Frias, Gerador, Simulador, Histórico, Minhas
                  apostas, Configurações).
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>6. analytics:</strong> Contratos determinísticos de frequência, janelas
                  (50/100/200), atraso separado, paridade, faixas, soma e sequências.
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>7. firebase:</strong> Firebase Auth, Cloud Firestore, App Check, AI Logic
                  para futura integração Gemini e tratador estruturado de erros.
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>8. security & 9. testing:</strong> Guardas de isolamento por UID,
                  proteção contra ID Poisoning, regras <code>firestore.rules</code> auditadas e
                  suíte de testes unitários.
                </div>
              </div>
            </div>
          )}

          {activeTab === 'entidades' && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#1E2421]">
                Especificação das Entidades de Domínio e Coleções Firestore
              </h3>
              <ul className="space-y-3 font-mono text-xs">
                <li className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>Concurso (/contests/&#123;contestId&#125;)</strong>: contestId,
                  contestDate, numbers (6 dezenas distintas 01..60), source, importedAt,
                  validatedAt, validationStatus (VALIDATED | PENDING_VALIDATION | REJECTED),
                  sourceHash (SHA-256). Somente leitura pública para registros VALIDATED.
                </li>
                <li className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>
                    StatisticalSnapshot (/statistical_snapshots/&#123;snapshotId&#125;)
                  </strong>
                  : id, contestCutoff, analysisWindow (ALL_HISTORY | LAST_50 | LAST_100 |
                  LAST_200), frequencyByNumber, currentDelayByNumber, categoryByNumber,
                  calculatedAt, algorithmVersion.
                </li>
                <li className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>
                    GeneratedGame (/users/&#123;userId&#125;/generated_games/&#123;gameId&#125;)
                  </strong>
                  : id, userId, contestTarget, numbers, strategy (MISTA), generationParameters,
                  generatedAt, budgetReferenceCents. Isolamento privado por UID.
                </li>
                <li className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200">
                  <strong>
                    BettingSession (/users/&#123;userId&#125;/betting_sessions/&#123;sessionId&#125;)
                  </strong>
                  : id, userId, contestId, budgetLimitCents, unitPriceCents, games, totalCostCents,
                  actualResult, prizeResultCents, status (OPEN | SETTLED), createdAt.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'matematica' && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#1E2421]">
                Regras Matemáticas e Invariantes Estatísticas Determinísticas
              </h3>
              <ul className="space-y-2.5">
                <li>
                  • <strong>Equiprobabilidade Combinatória:</strong> O espaço amostral possui{' '}
                  <code>C(60, 6) = 50.063.860</code> combinações possíveis. Toda combinação válida
                  de 6 dezenas possui probabilidade exata de <code>1 / 50.063.860</code> em cada
                  concurso.
                </li>
                <li>
                  • <strong>Separação entre Frequência e Atraso:</strong> A frequência conta o
                  número de ocorrências dentro da janela temporal (Histórico Completo, 50, 100 ou
                  200 concursos), enquanto o atraso atual mede a quantidade de concursos
                  consecutivos desde a última aparição da dezena até <code>contestCutoff</code>.
                </li>
                <li>
                  • <strong>Prevenção de Vazamento Temporal (Zero Data Leakage):</strong> Nenhuma
                  análise retrospectiva no concurso <code>T</code> pode acessar registros com{' '}
                  <code>contestId &gt; T</code>.
                </li>
                <li>
                  • <strong>Precisão Monetária Inteira:</strong> Proibido o uso de{' '}
                  <code>Double</code> ou <code>Float</code> para orçamento, custo unitário ou
                  premiação. Todo valor financeiro é armazenado e validado como inteiro em centavos
                  (<code>Long</code> no Kotlin / <code>SafeInteger</code> no TypeScript).
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'kotlin' && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#1E2421]">
                Estrutura Nativa Android Kotlin + Jetpack Compose Homologada em `/android` (Fase 1.2)
              </h3>
              <p className="text-xs text-slate-600">
                Consulte a documentação completa de compilação Android Studio, Credential Manager e
                App Check Play Integrity em{' '}
                <code>/docs/HOMOLOGACAO_FASE1_2_ANDROID_FIREBASE.md</code>:
              </p>
              <pre className="p-4 rounded-xl bg-slate-900 text-emerald-300 font-mono text-xs overflow-x-auto leading-relaxed">
{`android/
├── gradle/wrapper/gradle-wrapper.properties (Gradle 8.11.1)
├── settings.gradle.kts & build.gradle.kts & gradle.properties
├── app/
│   ├── build.gradle.kts (BoM 35.1.0: firebase-auth, firebase-firestore, firebase-ai,
│   │                     firebase-appcheck-playintegrity, debugImplementation appcheck-debug)
│   └── src/
│       ├── main/
│       │   ├── AndroidManifest.xml (Single-Activity: MainActivity)
│       │   └── java/br/com/megasenainteligente/ai/
│       │       ├── MainActivity.kt (Inicializa FirebaseBootstrap AppCheck + AndroidAuthManager)
│       │       ├── core/AppConfig.kt (Centavos inteiros Long)
│       │       ├── domain/DomainModule.kt (Entidades e Validadores)
│       │       ├── firebase/AndroidAuthManager.kt (Google Credential Manager + PreFlight Audit)
│       │       ├── firebase/FirebaseBootstrap.kt (PlayIntegrity vs Debug AppCheck)
│       │       ├── firebase/FirebaseAiAdvisoryContract.kt (firebase-ai sem chaves no APK)
│       │       └── presentation/MegaSenaComposeApp.kt (Material 3 Compose UI)
│       ├── test/java/br/com/megasenainteligente/ai/testing/Phase1UnitTest.kt
│       └── androidTest/java/br/com/megasenainteligente/ai/testing/AndroidAuthDeviceHomologationTest.kt`}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
