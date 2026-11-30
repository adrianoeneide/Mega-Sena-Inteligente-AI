/**
 * MÓDULO 4: PRESENTATION — Tela de Módulos Estruturados com Contratos Prontos para as Fases 2 a 10
 *
 * Exibe o estado vazio transparente ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")
 * e permite inspecionar as regras de integridade e contratos de domínio de cada módulo
 * sem jamais inventar rankings, frequências ou sorteios fictícios.
 */

import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileCode2,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { MATHEMATICAL_INTEGRITY_RULES } from '../../analytics/StatisticalEngineContract';
import { INITIAL_PRODUCT_CONFIG } from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import { AppModuleRoute, NAVIGATION_MODULES } from '../../navigation/AppNavigation';
import { AppUiState } from '../viewmodel/useAppViewModel';

interface ModulePlaceholderScreenProps {
  readonly route: AppModuleRoute;
  readonly state: AppUiState;
  readonly onBackHome: () => void;
  readonly onVerifyImportContract: () => void;
}

export const ModulePlaceholderScreen: React.FC<ModulePlaceholderScreenProps> = ({
  route,
  state,
  onBackHome,
  onVerifyImportContract,
}) => {
  const descriptor =
    NAVIGATION_MODULES.find((m) => m.route === route) ?? NAVIGATION_MODULES[0];

  const getModuleSpecifications = (targetRoute: AppModuleRoute): readonly string[] => {
    switch (targetRoute) {
      case AppModuleRoute.ESTATISTICAS:
        return [
          'Frequência histórica acumulada e janelas móveis de 50, 100 e 200 concursos.',
          'Atraso atual separado estritamente da frequência acumulada.',
          'Média e distribuição dos atrasos por dezena (01 a 60).',
          'Frequência de pares e ímpares e distribuição por 6 faixas de dezenas (01–10 a 51–60).',
          'Soma das seis dezenas (intervalo teórico 21 a 345), sequências consecutivas, pares e trincas recorrentes.',
          'Proibição estrita de tratar atraso como probabilidade futura.',
        ];
      case AppModuleRoute.QUENTES:
        return [
          'Classificação determinística das dezenas com maior frequência observada dentro da janela selecionada.',
          'Exibição vinculada obrigatoriamente à janela temporal analisada e ao concurso de corte (contestCutoff).',
          'Nenhuma dezena quente é exibida enquanto o banco estiver em estado AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS.',
        ];
      case AppModuleRoute.FRIAS:
        return [
          'Classificação determinística das dezenas com menor frequência observada e/ou maior atraso atual.',
          'Separação visual e matemática entre menor frequência na janela e atraso atual em concursos.',
          'Nenhuma dezena fria é inventada ou preenchida aleatoriamente nesta Fase 1.',
        ];
      case AppModuleRoute.GERADOR:
        return [
          `Estratégia principal: ${INITIAL_PRODUCT_CONFIG.primaryStrategy} (composição experimental de 2–3 quentes, 1–2 intermediárias e 1–2 frias).`,
          'Ajuste combinatório automático para completar exatamente 6 dezenas distintas no intervalo 01 a 60.',
          `Respeito estrito ao orçamento configurado (${MonetaryCents.fromCents(
            state.configuredBudgetCents
          ).formatBRL()} = ${state.budgetAllocation.maxAffordableGames} jogos simples).`,
          'Bloqueado na Fase 1 conforme restrição explícita: geração real será ativada após homologação da base histórica.',
        ];
      case AppModuleRoute.SIMULADOR:
        return [
          'Simulação retrospectiva determinística sem vazamento temporal (Zero Data Leakage).',
          'Garante que nenhuma análise em T utilize sorteios com contestId > T.',
          'Bloqueado na Fase 1 conforme restrição explícita do cronograma de 10 fases.',
        ];
      case AppModuleRoute.HISTORICO:
        return [
          'Contrato de importação idempotente preparado para dados oficiais estruturados da CAIXA.',
          'Validação de número do concurso, data ISO, 6 dezenas distintas (01–60), hash SHA-256 calculado e verificação de duplicidade.',
          'Marcação automática como PENDENTE DE VALIDAÇÃO (PENDING_VALIDATION) quando a integridade do conteúdo verificada por hash e a origem oficial ainda não estiverem homologadas.',
        ];
      case AppModuleRoute.MINHAS_APOSTAS:
        return [
          'Armazenamento isolado por UID no Cloud Firestore (/users/{userId}/betting_sessions/{sessionId}).',
          'Controle financeiro exclusivamente em centavos inteiros (budgetLimit, unitPrice, totalCost, prizeResult).',
          'Trava de estado terminal (SETTLED) nas Security Rules impedindo adulteração pós-apuração.',
        ];
      default:
        return [];
    }
  };

  const specs = getModuleSpecifications(route);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackHome}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-slate-200 text-sm font-medium text-[#1E2421] hover:border-[#064E3B] transition-colors flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar ao Início</span>
        </button>
        <span className="text-xs font-mono text-slate-500">
          Módulo 0{descriptor.indexNumber} · {descriptor.targetPhase}
        </span>
      </div>

      {/* Estado Vazio Transparente Obrigatório da Fase 1 */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="space-y-1">
            <p className="text-xs font-mono text-[#064E3B] font-semibold">
              {descriptor.phase1Status}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1E2421]">
              {descriptor.label}
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">{descriptor.description}</p>
          </div>

          <div className="px-4 py-3 rounded-xl bg-[#064E3B] text-white font-mono text-xs shrink-0">
            <p className="text-emerald-200">Estado da Base Oficial</p>
            <p className="font-bold text-[#A3E635] mt-0.5">{state.historicalSyncState}</p>
          </div>
        </div>

        {/* Box de Estado Vazio Sem Dados Inventados */}
        <div className="rounded-2xl bg-[#F8FAF9] border border-slate-200 p-6 flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#064E3B]/10 text-[#064E3B] flex items-center justify-center">
            {route === AppModuleRoute.GERADOR || route === AppModuleRoute.SIMULADOR ? (
              <Lock className="w-6 h-6" />
            ) : (
              <Database className="w-6 h-6" />
            )}
          </div>
          <h2 className="text-lg font-bold text-[#1E2421]">
            AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS
          </h2>
          <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
            Em conformidade com as restrições da <strong>Fase 1/10</strong>, nenhum ranking,
            frequência, percentual, atraso ou combinação experimental é gerado ou exibido com
            valores aleatórios ou fictícios. Os contratos de domínio, validadores e regras de
            segurança deste módulo já estão compilados e testados.
          </p>
        </div>

        {/* Especificações de Contrato Técnico deste Módulo */}
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[#1E2421] flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#064E3B]" />
            <span>Contratos e Regras de Integridade Especificados para {descriptor.label}</span>
          </h3>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {specs.map((item, idx) => (
              <li
                key={idx}
                className="p-4 rounded-xl bg-[#F8FAF9] border border-slate-200 text-xs sm:text-sm text-slate-700 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Verificador de Idempotência do Contrato de Importação (exclusivo na aba Histórico) */}
        {route === AppModuleRoute.HISTORICO && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-[#1E2421]">
                  Auditoria do Contrato de Importação Idempotente (Sem Persistência Fictícia)
                </h3>
                <p className="text-xs text-slate-600">
                  Executa em memória o validador de contrato (`OfficialResultImporterService`) com
                  2 registros idênticos para testar detecção de duplicidade e classificação{' '}
                  <code>PENDING_VALIDATION</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={onVerifyImportContract}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043927] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Testar Contrato de Importação
              </button>
            </div>

            {state.lastImportContractReport && (
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs font-mono space-y-1 text-[#064E3B]">
                <p className="font-bold">
                  Resultado do Teste de Contrato (Em Memória — Banco Permanece Limpo):
                </p>
                <p>Total recebido no lote: {state.lastImportContractReport.totalReceived}</p>
                <p>
                  Marcados como PENDENTES DE VALIDAÇÃO:{' '}
                  {state.lastImportContractReport.markedPendingValidationCount}
                </p>
                <p>
                  Duplicados ignorados por idempotência:{' '}
                  {state.lastImportContractReport.skippedDuplicateCount}
                </p>
                <p>
                  Rejeitados por erro de formato:{' '}
                  {state.lastImportContractReport.rejectedInvalidCount}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Nota de Invariante Probabilística */}
        <div className="pt-4 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500">
          <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span>{MATHEMATICAL_INTEGRITY_RULES.antiGamblerFallacyStatement}</span>
        </div>
      </section>
    </div>
  );
};
