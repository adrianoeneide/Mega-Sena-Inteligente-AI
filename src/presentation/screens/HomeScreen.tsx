/**
 * MÓDULO 4: PRESENTATION — Tela Inicial (Seção 9 e Seção 10)
 *
 * Contém obrigatoriamente:
 * - Nome e identidade visual (MEGA SENA INTELIGENTE AI — Verde-escuro, Verde-limão, Branco, Grafite)
 * - Último concurso validado, se existir
 * - Estado da atualização histórica ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")
 * - Orçamento configurado: R$ 30,00 (3000 centavos)
 * - Estratégia selecionada: MISTA (2–3 quentes, 1–2 intermediárias, 1–2 frias)
 * - Atalhos para os 9 módulos
 * - Aviso explícito de que as análises não preveem sorteios e todas as combinações possuem igual probabilidade
 * - Zero frequências, percentuais, rankings ou dezenas quentes/frias inventadas.
 */

import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Coins,
  Database,
  Flame,
  FolderKanban,
  Layers,
  Settings,
  ShieldCheck,
  Shuffle,
  Snowflake,
} from 'lucide-react';
import { MATHEMATICAL_INTEGRITY_RULES } from '../../analytics/StatisticalEngineContract';
import { INITIAL_PRODUCT_CONFIG } from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import { AppModuleRoute, NAVIGATION_MODULES } from '../../navigation/AppNavigation';
import { AppUiState } from '../viewmodel/useAppViewModel';

interface HomeScreenProps {
  readonly state: AppUiState;
  readonly onNavigate: (route: AppModuleRoute) => void;
  readonly onOpenTechSpecModal: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  state,
  onNavigate,
  onOpenTechSpecModal,
}) => {
  const formattedBudget = MonetaryCents.fromCents(state.configuredBudgetCents).formatBRL();
  const formattedUnitPrice = MonetaryCents.fromCents(state.unitBetPriceCents).formatBRL();
  const comp = INITIAL_PRODUCT_CONFIG.experimentalComposition;

  const getModuleIcon = (route: AppModuleRoute) => {
    switch (route) {
      case AppModuleRoute.INICIO:
        return <Layers className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.ESTATISTICAS:
        return <BarChart3 className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.QUENTES:
        return <Flame className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.FRIAS:
        return <Snowflake className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.GERADOR:
        return <Shuffle className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.SIMULADOR:
        return <CalendarClock className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.HISTORICO:
        return <Database className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.MINHAS_APOSTAS:
        return <FolderKanban className="w-5 h-5 text-[#064E3B]" />;
      case AppModuleRoute.CONFIGURACOES:
        return <Settings className="w-5 h-5 text-[#064E3B]" />;
    }
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner Identidade Visual Verde-Escuro + Verde-Limão */}
      <section className="rounded-2xl bg-[#064E3B] text-white p-6 md:p-8 shadow-sm border border-[#043927]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A3E635] font-medium">
              <span>Arquitetura Android Kotlin + Jetpack Compose</span>
              <span aria-hidden="true">·</span>
              <span>Fase 1 de 10</span>
              <span aria-hidden="true">·</span>
              <span>Material Design 3</span>
            </div>
            <h1
              className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              MEGA SENA INTELIGENTE AI
            </h1>
            <p className="text-sm sm:text-base text-emerald-100 leading-relaxed">
              Sistema determinístico de análise estatística histórica, classificação de frequência,
              controle de atrasos, organização orçamentária em centavos e simulação de estratégias.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenTechSpecModal}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#A3E635] text-[#064E3B] font-semibold text-sm hover:bg-[#bef264] transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>Especificação & Código Kotlin</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(AppModuleRoute.CONFIGURACOES)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 text-white font-medium text-sm hover:bg-white/15 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Configurar Orçamento</span>
            </button>
          </div>
        </div>

        {/* Estado Explícito da Atualização Histórica Obrigatório na Fase 1 */}
        <div className="mt-6 pt-6 border-t border-white/15 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <Database className="w-5 h-5 text-[#A3E635] shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <p className="text-xs text-emerald-200">Estado da Atualização Histórica Oficial</p>
              <p className="text-sm sm:text-base font-bold tracking-wide text-[#A3E635] font-mono">
                {state.historicalSyncState}
              </p>
            </div>
          </div>

          <div className="text-xs text-emerald-100 font-mono tabular-nums">
            {state.latestValidatedContest ? (
              <span>
                Último concurso validado: #{state.latestValidatedContest.contestId} (
                {state.latestValidatedContest.contestDate})
              </span>
            ) : (
              <span>Último concurso validado: Nenhum registro importado na Fase 1</span>
            )}
          </div>
        </div>
      </section>

      {/* Aviso Obrigatório de Integridade Matemática e Probabilística */}
      <section
        aria-label="Aviso de integridade matemática"
        className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6"
      >
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#1E2421]">
              Aviso de Transparência Estatística e Probabilística
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Este aplicativo <strong>não prevê resultados futuros</strong> e não atribui maior
              probabilidade matemática a nenhuma dezena com base em seu histórico. Todas as{' '}
              <span className="font-mono font-semibold tabular-nums">50.063.860</span> combinações
              válidas de seis dezenas possuem exatamente a mesma probabilidade individual de sorteio (
              <span className="font-mono font-semibold tabular-nums">
                {MATHEMATICAL_INTEGRITY_RULES.singleGameExactProbabilityFraction}
              </span>
              ). Não há vínculo com casas de apostas ou execução de apostas.
            </p>
          </div>
        </div>
      </section>

      {/* Painel de Indicadores Reais de Configuração da Fase 1 (Sem dados estatísticos inventados) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Orçamento Configurado */}
        <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Orçamento por Concurso</span>
              <Coins className="w-4 h-4 text-[#064E3B]" />
            </div>
            <p className="text-3xl font-bold text-[#1E2421] font-mono tabular-nums">
              {formattedBudget}
            </p>
            <p className="text-xs text-slate-600 font-mono tabular-nums">
              Representação interna: {state.configuredBudgetCents} centavos (Inteiro)
            </p>
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 font-mono tabular-nums">
            <span>Aposta simples (6 dez.): {formattedUnitPrice}</span>
            <span>Capacidade: {state.budgetAllocation.maxAffordableGames} jogos</span>
          </div>
        </div>

        {/* Card 2: Estratégia Principal Selecionada */}
        <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Estratégia Selecionada</span>
              <Shuffle className="w-4 h-4 text-[#064E3B]" />
            </div>
            <p className="text-3xl font-bold text-[#064E3B] font-display">
              {state.selectedStrategy}
            </p>
            <p className="text-xs text-slate-600">
              Diversificação balanceada entre categorias de frequência e atraso
            </p>
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-700 font-mono tabular-nums">
            <span>
              {comp.hotMin}–{comp.hotMax} Quentes · {comp.intermediateMin}–{comp.intermediateMax}{' '}
              Interm. · {comp.coldMin}–{comp.coldMax} Frias = {comp.totalNumbersRequired} dezenas
            </span>
          </div>
        </div>

        {/* Card 3: Último Concurso Validado & Base Histórica */}
        <div className="rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Último Concurso Validado</span>
              <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
            </div>
            {state.latestValidatedContest ? (
              <>
                <p className="text-2xl font-bold text-[#1E2421] font-mono tabular-nums">
                  Concurso #{state.latestValidatedContest.contestId}
                </p>
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  Sorteio: {state.latestValidatedContest.contestDate}
                </p>
              </>
            ) : (
              <>
                <p className="text-lg font-bold text-[#1E2421]">
                  AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS
                </p>
                <p className="text-xs text-slate-600">
                  Nenhum ranking, percentual ou dezena quente/fria é exibido antes da carga oficial
                  auditada na Fase 2.
                </p>
              </>
            )}
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#064E3B]" />
              <span>Zero Dados Fictícios</span>
            </span>
            <span className="font-mono tabular-nums">
              Intervalo válido: 01 a 60
            </span>
          </div>
        </div>
      </section>

      {/* Atalhos para os 9 Módulos Obrigatórios do Sistema */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-[#1E2421]">
              01. Módulos de Navegação da Arquitetura
            </h2>
            <p className="text-sm text-slate-600">
              Acesse os 9 módulos estruturados para o ciclo de 10 fases do aplicativo.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            9 módulos configurados · Single-Activity Navigation
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {NAVIGATION_MODULES.map((mod) => {
            const isCurrent = state.activeRoute === mod.route;
            return (
              <button
                key={mod.route}
                type="button"
                onClick={() => onNavigate(mod.route)}
                className={`text-left rounded-2xl p-5 border transition-all flex flex-col justify-between min-h-[148px] cursor-pointer ${
                  isCurrent
                    ? 'bg-[#064E3B]/5 border-[#064E3B]'
                    : 'bg-white border-slate-200 hover:border-[#064E3B]/60'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-[#064E3B]/10 flex items-center justify-center">
                      {getModuleIcon(mod.route)}
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      Módulo 0{mod.indexNumber} · {mod.targetPhase}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-[#1E2421] flex items-center justify-between">
                      <span>{mod.label}</span>
                      <ArrowRight className="w-4 h-4 text-[#064E3B]" />
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed line-clamp-2">
                      {mod.description}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] font-mono text-slate-600 truncate">
                  {mod.phase1Status}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
