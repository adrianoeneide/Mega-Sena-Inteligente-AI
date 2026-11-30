/**
 * MÓDULO 4: PRESENTATION / SCREENS — Telas Nativas da Fase 2/10 (Seções 5 a 10)
 *
 * Contém:
 * 1. DashboardScreen (Tela Inicial — Dashboard)
 * 2. StatisticsScreen (Tela de Estatísticas 01 a 60)
 * 3. GenerateGamesScreen (Tela Gerar Jogos — Estratégia MISTA, soma = 6)
 * 4. MyGamesScreen (Tela Meus Jogos — Lista local demonstrativa e estados vazio/carregando/erro)
 * 5. FinancialScreen (Tela Financeiro — Orçamento R$ 30,00 em centavos inteiros)
 * 6. Phase2SettingsScreen (Tela Configurações — Tema escuro/claro, orçamento padrão, versão, sair da conta)
 */

import React, { useMemo, useState } from 'react';
import {
  AnalysisWindow,
  NumberCategory,
} from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import {
  BudgetCard,
  ConfirmationDialog,
  DashboardCard,
  EmptyState,
  ErrorState,
  FrequencyChartCard,
  GameCard,
  LoadingState,
  NumberBall,
  NumberGrid,
  SectionHeader,
  StatCard,
} from '../components/ReusableComponents';
import {
  DemoVisualNumberIndicator,
  MainBottomTab,
  Phase2UiState,
  SavedDemoGameItem,
  ScreenViewStateMode,
  SecondaryOverlayRoute,
  computeDerivedPhase2Metrics,
} from '../state/Phase2UiState';

// ============================================================================
// 1. TELA INICIAL — DASHBOARD (Seção 5)
// ============================================================================
export interface DashboardScreenProps {
  readonly state: Phase2UiState;
  readonly onSelectTab: (tab: MainBottomTab) => void;
  readonly onOpenOverlay: (overlay: SecondaryOverlayRoute) => void;
  readonly officialStatsSummary?: {
    readonly totalContestsAnalyzed: number;
    readonly firstContestNumber: number | null;
    readonly lastContestNumber: number | null;
    readonly lastDrawDate: string | null;
    readonly latestNumbers: readonly number[];
  } | null;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  state,
  onSelectTab,
  onOpenOverlay,
  officialStatsSummary,
}) => {
  const derived = computeDerivedPhase2Metrics(state);
  const hasOfficialData =
    Boolean(officialStatsSummary) && (officialStatsSummary?.totalContestsAnalyzed ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Banner Identidade Visual */}
      <div className="rounded-2xl bg-[#064E3B] dark:bg-[#131C18] border border-[#043927] dark:border-emerald-800/60 p-6 text-white space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-300 font-mono">
          <span>
            {hasOfficialData
              ? `Base Oficial CAIXA (#1 a #${officialStatsSummary?.lastContestNumber})`
              : 'Ambiente Analítico Mega-Sena AI'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Espaço amostral: 50.063.860 combinações</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
          Mega-Sena AI
        </h1>
        <p className="text-xs sm:text-sm text-emerald-100/90 max-w-2xl leading-relaxed">
          Ambiente analítico para organização estatística, controle de orçamento em centavos e
          simulação de estratégias. Sem vínculo com casas lotéricas ou promessas de previsão.
        </p>
      </div>

      {/* Card do Último Concurso (exibido apenas se ainda não houver histórico oficial carregado) */}
      {!hasOfficialData && (
        <DashboardCard
          title="Último Concurso Oficial"
          subtitle="Número do concurso: Indisponível · Data: Indisponível · Dezenas: Indisponíveis"
          statusLabel={state.historicalSyncState}
        >
          <EmptyState
            title={state.historicalSyncState}
            description="Enquanto não existir histórico oficial importado (previsto para a Fase 3), nenhum número, data ou concurso fictício é apresentado."
          />
        </DashboardCard>
      )}

      {/* Resumo Estatístico */}
      <div className="space-y-3">
        <SectionHeader
          title="Resumo Estatístico"
          subtitle="Classificação de dezenas quentes, intermediárias e frias na janela selecionada"
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Dezenas Quentes"
            value={hasOfficialData ? '20 dezenas' : '—'}
            caption={
              hasOfficialData
                ? '1º tercil (Ranks 1 a 20 · Escore Z composto)'
                : 'Estado vazio: sem histórico oficial'
            }
          />
          <StatCard
            label="Dezenas Intermediárias"
            value={hasOfficialData ? '20 dezenas' : '—'}
            caption={
              hasOfficialData
                ? '2º tercil (Ranks 21 a 40 · Escore Z composto)'
                : 'Estado vazio: sem histórico oficial'
            }
          />
          <StatCard
            label="Dezenas Frias"
            value={hasOfficialData ? '20 dezenas' : '—'}
            caption={
              hasOfficialData
                ? '3º tercil (Ranks 41 a 60 · Escore Z composto)'
                : 'Estado vazio: sem histórico oficial'
            }
          />
          <StatCard
            label="Concursos Analisados"
            value={
              hasOfficialData
                ? String(officialStatsSummary?.totalContestsAnalyzed ?? 0)
                : '0'
            }
            caption={
              hasOfficialData
                ? `Concursos #${officialStatsSummary?.firstContestNumber} a #${officialStatsSummary?.lastContestNumber} (CAIXA)`
                : 'Aguardando importação Fase 3'
            }
          />
        </div>
      </div>

      {/* Resumo Financeiro */}
      <BudgetCard
        budgetCents={state.budgetPerContestCents}
        reservedCents={state.reservedAmountCents}
        availableCents={derived.availableBalanceCents}
        gamesCount={state.savedGames.length}
      />

      {/* Acesso Rápido */}
      <DashboardCard
        title="Acesso Rápido"
        subtitle="Atalhos diretos para análise, geração, IA explicativa, histórico e jogos registrados"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => onSelectTab(MainBottomTab.ESTATISTICAS)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            Analisar dezenas
          </button>
          <button
            type="button"
            onClick={() => onSelectTab(MainBottomTab.GERAR_JOGOS)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            Gerar jogos
          </button>
          <button
            type="button"
            onClick={() => onOpenOverlay(SecondaryOverlayRoute.IA_EXPLICATIVA)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-emerald-700 dark:bg-emerald-500 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-800 dark:hover:bg-emerald-400 transition-colors cursor-pointer"
          >
            IA Explicativa
          </button>
          <button
            type="button"
            onClick={() => onOpenOverlay(SecondaryOverlayRoute.HISTORICO_CONCURSOS)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 hover:bg-slate-200 dark:hover:bg-emerald-900/50 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Consultar histórico
          </button>
          <button
            type="button"
            onClick={() => onSelectTab(MainBottomTab.MEUS_JOGOS)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 hover:bg-slate-200 dark:hover:bg-emerald-900/50 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            Visualizar meus jogos
          </button>
        </div>
      </DashboardCard>
    </div>
  );
};

// ============================================================================
// 2. TELA DE ESTATÍSTICAS (Seção 6)
// ============================================================================
export interface StatisticsScreenProps {
  readonly state: Phase2UiState;
  readonly onSelectWindow: (win: AnalysisWindow) => void;
  readonly onToggleDemoVisualIndicators: (enabled: boolean) => void;
}

export const StatisticsScreen: React.FC<StatisticsScreenProps> = ({
  state,
  onSelectWindow,
  onToggleDemoVisualIndicators,
}) => {
  const [selectedIndicator, setSelectedIndicator] =
    useState<DemoVisualNumberIndicator | null>(null);

  const gridItems: readonly DemoVisualNumberIndicator[] = useMemo(() => {
    return Array.from({ length: 60 }, (_, idx) => {
      const n = idx + 1;
      const demoCat: NumberCategory | null = !state.showDemoVisualIndicators
        ? null
        : n % 3 === 1
        ? NumberCategory.QUENTE
        : n % 3 === 2
        ? NumberCategory.INTERMEDIARIA
        : NumberCategory.FRIA;

      return {
        number: n,
        demoCategory: demoCat,
        demoFrequencyText: state.showDemoVisualIndicators
          ? 'INDICADOR VISUAL DEMONSTRATIVO (Sem valor oficial)'
          : 'Aguardando importação oficial (Fase 3)',
        demoDelayText: state.showDemoVisualIndicators
          ? 'INDICADOR VISUAL DEMONSTRATIVO (Sem atraso oficial)'
          : 'Aguardando importação oficial (Fase 3)',
        isDemonstrationVisualOnly: true,
      };
    });
  }, [state.showDemoVisualIndicators]);

  const windowOptions = [
    { win: AnalysisWindow.LAST_50, label: 'Últimos 50 concursos' },
    { win: AnalysisWindow.LAST_100, label: 'Últimos 100 concursos' },
    { win: AnalysisWindow.LAST_200, label: 'Últimos 200 concursos' },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Estatísticas das Dezenas (01 a 60)"
        subtitle="Grade completa de dezenas, legenda de categorias, indicadores de frequência/atraso e filtros temporais"
      />

      {/* Observação Obrigatória Exata da Seção 6 */}
      <DashboardCard
        title="Observação de Transparência Estatística"
        statusLabel="PRINCÍPIO MATEMÁTICO"
      >
        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-emerald-100 leading-relaxed">
          "Frequências e atrasos representam resultados passados e não aumentam a probabilidade
          individual de uma dezena ser sorteada."
        </p>
      </DashboardCard>

      {/* Filtros de Janelas (50, 100, 200 concursos) + Chave de Demonstração Visual */}
      <DashboardCard
        title="Filtros de Janela Estatística e Modo de Exibição"
        subtitle="Filtros preparados para janelas de 50, 100 e 200 concursos"
        statusLabel={
          state.showDemoVisualIndicators
            ? 'MODO DEMONSTRATIVO VISUAL'
            : 'ESTADO REAL (SEM HISTÓRICO)'
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {windowOptions.map((opt) => {
              const active = state.selectedAnalysisWindow === opt.win;
              return (
                <button
                  key={opt.win}
                  type="button"
                  onClick={() => onSelectWindow(opt.win)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#064E3B] dark:bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-[#1B2822] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-emerald-900/50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-800 dark:text-emerald-100">
                Pré-visualizar Cores e Marcadores das Categorias (Apenas Demonstração Visual)
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Quando ativado, colore as dezenas de forma estritamente demonstrativa para validar
                contraste e legenda.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.showDemoVisualIndicators}
              onClick={() => onToggleDemoVisualIndicators(!state.showDemoVisualIndicators)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                state.showDemoVisualIndicators
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-200 dark:bg-[#1B2822] text-slate-800 dark:text-slate-200'
              }`}
            >
              {state.showDemoVisualIndicators
                ? 'Desativar Demonstração Visual'
                : 'Ativar Demonstração Visual'}
            </button>
          </div>
        </div>
      </DashboardCard>

      {/* Legenda das Classificações (Cor + Identificação Textual [Q], [I], [F], [-]) */}
      <DashboardCard
        title="Legenda das Classificações"
        subtitle="Acessibilidade: identificação por código textual além das cores"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2822] border border-amber-500/50">
            <p className="font-bold text-amber-800 dark:text-amber-300">[Q] Quentes</p>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
              Maior frequência observada na janela estatística.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2822] border border-emerald-500/50">
            <p className="font-bold text-emerald-800 dark:text-emerald-300">[I] Intermediárias</p>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
              Frequência intermediária dentro da janela.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2822] border border-sky-500/50">
            <p className="font-bold text-sky-800 dark:text-sky-300">[F] Frias</p>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
              Menor frequência observada e/ou maior atraso atual.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2822] border border-slate-400/50">
            <p className="font-bold text-slate-800 dark:text-slate-200">[-] Sem Classificação</p>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
              Estado oficial enquanto o histórico não foi importado.
            </p>
          </div>
        </div>
      </DashboardCard>

      {/* Grade de 60 Dezenas */}
      <DashboardCard
        title="Grade de Dezenas (01 a 60)"
        subtitle="Toque em qualquer dezena para visualizar os indicadores de frequência e atraso"
        statusLabel={
          state.showDemoVisualIndicators
            ? 'DEMONSTRAÇÃO VISUAL (NÃO OFICIAL)'
            : 'AGUARDANDO HISTÓRICO OFICIAL'
        }
      >
        <NumberGrid
          items={gridItems}
          selectedNumber={selectedIndicator?.number ?? null}
          onSelectNumber={(item) => setSelectedIndicator(item)}
        />
      </DashboardCard>

      {/* Indicadores de Frequência e Atraso da Dezena Selecionada */}
      <DashboardCard
        title={
          selectedIndicator
            ? `Indicadores da Dezena ${selectedIndicator.number.toString().padStart(2, '0')}`
            : 'Indicadores de Frequência e Atraso'
        }
        subtitle="Separação estrita entre frequência histórica na janela e atraso atual em concursos"
      >
        {selectedIndicator ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2822]">
              <p className="text-slate-500 dark:text-slate-400">Indicador de Frequência:</p>
              <p className="font-bold text-slate-900 dark:text-emerald-100 mt-1">
                {selectedIndicator.demoFrequencyText}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2822]">
              <p className="text-slate-500 dark:text-slate-400">Indicador de Atraso Atual:</p>
              <p className="font-bold text-slate-900 dark:text-emerald-100 mt-1">
                {selectedIndicator.demoDelayText}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Selecione uma dezena na grade acima para inspecionar seus campos de frequência e atraso.
          </p>
        )}
      </DashboardCard>

      {/* Espaço para Gráficos de Frequência */}
      <FrequencyChartCard
        windowLabel={state.selectedAnalysisWindow}
        showDemoMode={state.showDemoVisualIndicators}
      />
    </div>
  );
};

// ============================================================================
// 3. TELA GERAR JOGOS (Seção 7)
// ============================================================================
export interface GenerateGamesScreenProps {
  readonly state: Phase2UiState;
  readonly onUpdateDistribution: (hot: number, intermediate: number, cold: number) => void;
  readonly onUpdateGamesCount: (count: number) => void;
  readonly onGenerateClick: () => void;
}

export const GenerateGamesScreen: React.FC<GenerateGamesScreenProps> = ({
  state,
  onUpdateDistribution,
  onUpdateGamesCount,
  onGenerateClick,
}) => {
  const derived = computeDerivedPhase2Metrics(state);
  const budgetFormatted = MonetaryCents.fromCents(state.budgetPerContestCents).formatBRL();
  const estimatedFormatted = MonetaryCents.fromCents(derived.estimatedGenerationCostCents).formatBRL();
  const availableFormatted = MonetaryCents.fromCents(derived.availableBalanceCents).formatBRL();

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Gerar Jogos — Configuração Experimental"
        subtitle="Configure os parâmetros da estratégia MISTA e valide o enquadramento no orçamento por concurso"
      />

      {/* Parâmetros Base */}
      <DashboardCard
        title="Parâmetros Gerais da Estratégia"
        subtitle="Configuração base para geração combinatória nas Fases 4 e 5"
        statusLabel={`Orçamento: ${budgetFormatted}`}
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Estratégia"
            value={state.selectedStrategy}
            caption="Combinação balanceada Q/I/F"
          />
          <StatCard
            label="Dezenas por Jogo"
            value={String(state.numbersPerGame)}
            caption="Aposta simples oficial"
          />
          <StatCard
            label="Quantidade de Jogos"
            value={String(state.requestedGamesCount)}
            caption={`Máx. no orçamento: ${derived.maxAffordableGamesInBudget}`}
          />
          <StatCard
            label="Valor Estimado"
            value={estimatedFormatted}
            caption={`Saldo disponível: ${availableFormatted}`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Ajustar quantidade de jogos:
          </span>
          <button
            type="button"
            onClick={() => onUpdateGamesCount(Math.max(1, state.requestedGamesCount - 1))}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 text-xs font-bold cursor-pointer"
          >
            - 1 Jogo
          </button>
          <button
            type="button"
            onClick={() => onUpdateGamesCount(Math.min(20, state.requestedGamesCount + 1))}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 text-xs font-bold cursor-pointer"
          >
            + 1 Jogo
          </button>
        </div>
      </DashboardCard>

      {/* Distribuição de Dezenas Quentes, Intermediárias e Frias */}
      <DashboardCard
        title="Distribuição Experimental de Categorias"
        subtitle="Regras: 2 a 3 Quentes · 1 a 2 Intermediárias · 1 a 2 Frias (Soma obrigatória = 6 dezenas)"
        statusLabel={`Soma atual: ${derived.totalSelectedNumbers} / 6`}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2822] space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                [Q] Dezenas Quentes (2 a 3)
              </span>
              <span className="text-lg font-mono font-bold text-slate-900 dark:text-white">
                {state.hotCountTarget}
              </span>
            </div>
            <div className="flex gap-2">
              {[2, 3].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onUpdateDistribution(val, state.intermediateCountTarget, state.coldCountTarget)
                  }
                  className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer ${
                    state.hotCountTarget === val
                      ? 'bg-[#064E3B] dark:bg-emerald-600 text-white'
                      : 'bg-white dark:bg-[#131C18] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-emerald-900'
                  }`}
                >
                  {val} Quentes
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2822] space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                [I] Intermediárias (1 a 2)
              </span>
              <span className="text-lg font-mono font-bold text-slate-900 dark:text-white">
                {state.intermediateCountTarget}
              </span>
            </div>
            <div className="flex gap-2">
              {[1, 2].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onUpdateDistribution(state.hotCountTarget, val, state.coldCountTarget)
                  }
                  className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer ${
                    state.intermediateCountTarget === val
                      ? 'bg-[#064E3B] dark:bg-emerald-600 text-white'
                      : 'bg-white dark:bg-[#131C18] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-emerald-900'
                  }`}
                >
                  {val} Interm.
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2822] space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-sky-800 dark:text-sky-300">
                [F] Dezenas Frias (1 a 2)
              </span>
              <span className="text-lg font-mono font-bold text-slate-900 dark:text-white">
                {state.coldCountTarget}
              </span>
            </div>
            <div className="flex gap-2">
              {[1, 2].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onUpdateDistribution(state.hotCountTarget, state.intermediateCountTarget, val)
                  }
                  className={`flex-1 min-h-[44px] rounded-lg text-xs font-bold cursor-pointer ${
                    state.coldCountTarget === val
                      ? 'bg-[#064E3B] dark:bg-emerald-600 text-white'
                      : 'bg-white dark:bg-[#131C18] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-emerald-900'
                  }`}
                >
                  {val} Frias
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Avisos e Validações */}
        {!derived.isMixedDistributionValid && (
          <ErrorState
            title="Soma de Dezenas Inválida"
            message={`A combinação selecionada (${state.hotCountTarget}Q + ${state.intermediateCountTarget}I + ${state.coldCountTarget}F = ${derived.totalSelectedNumbers}) deve resultar obrigatoriamente em 6 dezenas.`}
            onRetry={() => onUpdateDistribution(3, 2, 1)}
          />
        )}

        {!derived.isGenerationWithinBudget && (
          <ErrorState
            title="Limite Orçamentário Excedido"
            message={`O valor estimado (${estimatedFormatted}) ultrapassa o saldo disponível (${availableFormatted}). Reduza a quantidade de jogos ou ajuste o orçamento na aba Financeiro.`}
            onRetry={() => onUpdateGamesCount(Math.max(1, derived.maxAffordableGamesInBudget))}
          />
        )}

        {state.generationBannerNotice && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-mono text-[#064E3B] dark:text-emerald-200">
            {state.generationBannerNotice}
          </div>
        )}

        {/* Botão Gerar Jogos */}
        <button
          type="button"
          onClick={onGenerateClick}
          disabled={!derived.isMixedDistributionValid || !derived.isGenerationWithinBudget}
          className={`w-full min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm transition-colors ${
            derived.isMixedDistributionValid && derived.isGenerationWithinBudget
              ? 'bg-[#064E3B] dark:bg-emerald-600 text-white hover:bg-[#043927] dark:hover:bg-emerald-500 cursor-pointer'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
          }`}
        >
          Gerar jogos (Validar Configuração Fase 2)
        </button>
      </DashboardCard>

      {/* Espaço Reservado para Visualização das Combinações */}
      <DashboardCard
        title="Visualização das Combinações"
        subtitle="Área reservada para listagem das combinações geradas pelo motor combinatório"
        statusLabel="AGUARDANDO MOTOR FASE 4/5"
      >
        <EmptyState
          title="Nenhuma Combinação Gerada Nesta Fase"
          description="Conforme restrição obrigatória da Fase 2, o motor combinatório não é executado nem inventa resultados aleatórios antes da importação e homologação da base histórica oficial."
        />
      </DashboardCard>
    </div>
  );
};

// ============================================================================
// 4. TELA MEUS JOGOS (Seção 8)
// ============================================================================
export interface MyGamesScreenProps {
  readonly state: Phase2UiState;
  readonly onLoadDemoGames: () => void;
  readonly onClearDemoGames: () => void;
  readonly onSelectGameDetail: (game: SavedDemoGameItem | null) => void;
  readonly onChangeViewStateMode: (mode: ScreenViewStateMode) => void;
}

export const MyGamesScreen: React.FC<MyGamesScreenProps> = ({
  state,
  onLoadDemoGames,
  onClearDemoGames,
  onSelectGameDetail,
  onChangeViewStateMode,
}) => {
  return (
    <div className="space-y-6">
      <SectionHeader
        title="Meus Jogos"
        subtitle="Lista de jogos salvos localmente, data de criação, concurso associado, valor estimado e estado"
      />

      {/* Barra de Teste dos Estados de Interface (Conteúdo Demo, Vazio, Carregando, Erro) */}
      <DashboardCard
        title="Verificador de Estados Visuais (Seções 8 e 12)"
        subtitle="Inspecione os estados de carregamento, vazio, erro e lista demonstrativa local (sem persistência em backend não homologado)"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={onLoadDemoGames}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            Carregar Demo Local
          </button>
          <button
            type="button"
            onClick={() => {
              onClearDemoGames();
              onChangeViewStateMode(ScreenViewStateMode.EMPTY_STATE);
            }}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Estado Vazio
          </button>
          <button
            type="button"
            onClick={() => onChangeViewStateMode(ScreenViewStateMode.LOADING_STATE)}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Estado Carregando
          </button>
          <button
            type="button"
            onClick={() => onChangeViewStateMode(ScreenViewStateMode.ERROR_STATE)}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Estado de Erro
          </button>
        </div>
      </DashboardCard>

      {state.viewStateMode === ScreenViewStateMode.LOADING_STATE && (
        <LoadingState message="Carregando registros locais da tela Meus Jogos..." />
      )}

      {state.viewStateMode === ScreenViewStateMode.ERROR_STATE && (
        <ErrorState
          title="Estado de Erro Demonstrativo"
          message="Simulação visual de falha de leitura. Nenhuma tentativa de escrita em backend não homologado foi realizada."
          onRetry={() => onChangeViewStateMode(ScreenViewStateMode.CONTENT_READY)}
        />
      )}

      {(state.viewStateMode === ScreenViewStateMode.CONTENT_READY ||
        state.viewStateMode === ScreenViewStateMode.EMPTY_STATE) &&
        (state.savedGames.length === 0 ? (
          <EmptyState
            title="Nenhum Jogo Salvo"
            description="Não há jogos armazenados no momento. Você pode carregar 2 cartões demonstrativos claramente identificados para inspecionar o componente GameCard."
            actionLabel="Carregar 2 Jogos Demonstrativos"
            onAction={onLoadDemoGames}
          />
        ) : (
          <div className="space-y-4">
            {state.savedGames.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                onViewDetails={(g) => onSelectGameDetail(g)}
              />
            ))}
          </div>
        ))}

      {/* Modal de Detalhes do Jogo */}
      {state.selectedGameForDetail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="rounded-2xl bg-white dark:bg-[#131C18] border border-slate-200 dark:border-emerald-900 max-w-lg w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900 dark:text-emerald-50">
              Detalhes do Jogo {state.selectedGameForDetail.id}
            </h3>
            <div className="space-y-2 text-xs sm:text-sm font-mono text-slate-700 dark:text-slate-300">
              <p>Estado: {state.selectedGameForDetail.statusLabel}</p>
              <p>Concurso associado: {state.selectedGameForDetail.targetContestLabel}</p>
              <p>Data de criação: {state.selectedGameForDetail.createdAtLabel}</p>
              <p>Estratégia: {state.selectedGameForDetail.strategy}</p>
              <p>
                Valor estimado:{' '}
                {MonetaryCents.fromCents(
                  state.selectedGameForDetail.estimatedCostCents
                ).formatBRL()}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              {state.selectedGameForDetail.numbers.map((n) => (
                <NumberBall key={n} number={n} category={null} />
              ))}
            </div>
            <div className="flex justify-end pt-3">
              <button
                type="button"
                onClick={() => onSelectGameDetail(null)}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                Fechar detalhes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 5. TELA FINANCEIRO (Seção 9)
// ============================================================================
export interface FinancialScreenProps {
  readonly state: Phase2UiState;
  readonly onUpdateBudgetCents: (budgetCents: number, unitPriceCents: number) => void;
}

export const FinancialScreen: React.FC<FinancialScreenProps> = ({
  state,
  onUpdateBudgetCents,
}) => {
  const derived = computeDerivedPhase2Metrics(state);
  const [budgetCentsText, setBudgetCentsText] = useState<string>(
    String(state.budgetPerContestCents)
  );
  const [unitPriceCentsText, setUnitPriceCentsText] = useState<string>(
    String(state.unitBetPriceCents)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedBudget = Number(budgetCentsText.trim());
    const parsedUnit = Number(unitPriceCentsText.trim());
    onUpdateBudgetCents(parsedBudget, parsedUnit);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Controle Financeiro de Apostas"
        subtitle="Orçamento por concurso, valor utilizado, saldo disponível e validações estritas em centavos inteiros"
      />

      <BudgetCard
        budgetCents={state.budgetPerContestCents}
        reservedCents={state.reservedAmountCents}
        availableCents={derived.availableBalanceCents}
        gamesCount={state.savedGames.length}
      />

      <DashboardCard
        title="Configurar Orçamento e Custo Unitário (Em Centavos Inteiros)"
        subtitle="Regras: valores inteiros em centavos (ex.: 3000 = R$ 30,00), proibidos valores negativos ou decimais flutuantes"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="fin-budget-cents"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Orçamento por Concurso (em centavos inteiros)
              </label>
              <input
                id="fin-budget-cents"
                type="text"
                value={budgetCentsText}
                onChange={(e) => setBudgetCentsText(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-emerald-900 bg-white dark:bg-[#1B2822] text-slate-900 dark:text-white font-mono text-sm"
                placeholder="3000"
              />
            </div>
            <div>
              <label
                htmlFor="fin-unit-cents"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Preço da Aposta Simples 6 Dezenas (em centavos inteiros)
              </label>
              <input
                id="fin-unit-cents"
                type="text"
                value={unitPriceCentsText}
                onChange={(e) => setUnitPriceCentsText(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-emerald-900 bg-white dark:bg-[#1B2822] text-slate-900 dark:text-white font-mono text-sm"
                placeholder="500"
              />
            </div>
          </div>

          {state.financialValidationError && (
            <ErrorState
              title="Validação Financeira Rejeitada"
              message={state.financialValidationError}
            />
          )}

          {state.statusFeedbackBanner && !state.financialValidationError && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-mono text-[#064E3B] dark:text-emerald-200">
              {state.statusFeedbackBanner}
            </div>
          )}

          <button
            type="submit"
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            Atualizar Orçamento em Centavos
          </button>
        </form>
      </DashboardCard>

      {/* Histórico Financeiro */}
      <DashboardCard
        title="Histórico Financeiro de Simulações"
        subtitle="Controle exclusivamente organizacional — sem realização de pagamentos ou transações reais"
      >
        {state.savedGames.length === 0 ? (
          <EmptyState
            title="Nenhum Lançamento no Histórico Financeiro"
            description="Quando jogos demonstrativos são carregados na aba Meus Jogos, o valor reservado correspondente é deduzido do saldo disponível sem ultrapassar o orçamento de R$ 30,00."
          />
        ) : (
          <div className="space-y-2 text-xs font-mono text-slate-700 dark:text-slate-300">
            {state.savedGames.map((g) => (
              <div
                key={g.id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2822] flex items-center justify-between"
              >
                <span>
                  {g.id} · {g.targetContestLabel}
                </span>
                <span className="font-bold text-slate-900 dark:text-emerald-300">
                  {MonetaryCents.fromCents(g.estimatedCostCents).formatBRL()} ({g.estimatedCostCents}{' '}
                  centavos)
                </span>
              </div>
            ))}
          </div>
        )}
      </DashboardCard>
    </div>
  );
};

// ============================================================================
// 6. TELA CONFIGURAÇÕES (Seção 10)
// ============================================================================
export interface Phase2SettingsScreenProps {
  readonly state: Phase2UiState;
  readonly onToggleDarkTheme: (isDark: boolean) => void;
  readonly onOpenLogoutDialog: () => void;
  readonly onConfirmPreparedLogout: () => void;
  readonly onCancelLogoutDialog: () => void;
  readonly firebaseUserUid?: string | null;
  readonly firebaseUserEmail?: string | null;
  readonly authResolved?: boolean;
  readonly authBusy?: boolean;
  readonly authError?: string | null;
  readonly onSignInClick?: () => void;
}

export const Phase2SettingsScreen: React.FC<Phase2SettingsScreenProps> = ({
  state,
  onToggleDarkTheme,
  onOpenLogoutDialog,
  onConfirmPreparedLogout,
  onCancelLogoutDialog,
  firebaseUserUid,
  firebaseUserEmail,
  authResolved = true,
  authBusy = false,
  authError = null,
  onSignInClick,
}) => {
  const budgetFormatted = MonetaryCents.fromCents(state.budgetPerContestCents).formatBRL();

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Configurações"
        subtitle="Perfil, preferências visuais, tema escuro/claro, orçamento padrão, privacidade e sobre o aplicativo"
      />

      {/* Perfil */}
      <DashboardCard
        title="Perfil"
        subtitle="Estado de identificação do usuário na Fase 2 e Sessão Firebase (Fase 6.2.3)"
        statusLabel={
          !authResolved
            ? 'VERIFICANDO SESSÃO'
            : firebaseUserUid
            ? 'FIREBASE AUTENTICADO'
            : 'INTEGRAÇÃO PREPARADA'
        }
      >
        <div className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
          {firebaseUserUid ? (
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 space-y-1">
              <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                Sessão Firebase Ativa ({firebaseUserEmail || 'Conta Verificada'})
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                UID: {firebaseUserUid} · Token de sessão efêmero em memória (HKDF SESSION_TOKEN)
              </p>
            </div>
          ) : (
            <p>
              Sessão local ativa. O fluxo nativo Android (<code>Google Credential Manager</code>) está
              estruturado em <code>AndroidAuthManager.kt</code> para ativação após a homologação dos
              certificados SHA-1/SHA-256 no console Firebase.
            </p>
          )}
          {authError && (
            <p className="text-xs text-rose-500 font-medium">{authError}</p>
          )}
          {!firebaseUserUid && onSignInClick && (
            <div>
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignInClick}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {authBusy ? 'Autenticando...' : 'Entrar com Google (Firebase Auth)'}
              </button>
            </div>
          )}
        </div>
      </DashboardCard>

      {/* Preferências Visuais e Tema Claro/Escuro */}
      <DashboardCard
        title="Preferências Visuais e Tema"
        subtitle="Tema escuro como opção visual principal e tema claro preparado"
        statusLabel={state.isDarkTheme ? 'TEMA ESCURO ATIVO' : 'TEMA CLARO ATIVO'}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-emerald-50">
              Alternar entre Tema Escuro (Principal) e Tema Claro
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Mantém contraste elevado, superfície analítica limpa e destaque em verde esmeralda.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleDarkTheme(true)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                state.isDarkTheme
                  ? 'bg-[#064E3B] dark:bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-[#1B2822] text-slate-700 dark:text-slate-300'
              }`}
            >
              Tema Escuro (Principal)
            </button>
            <button
              type="button"
              onClick={() => onToggleDarkTheme(false)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                !state.isDarkTheme
                  ? 'bg-[#064E3B] text-white'
                  : 'bg-slate-100 dark:bg-[#1B2822] text-slate-700 dark:text-slate-300'
              }`}
            >
              Tema Claro
            </button>
          </div>
        </div>
      </DashboardCard>

      {/* Orçamento Padrão e Preferências de Geração */}
      <DashboardCard
        title="Orçamento Padrão e Preferências de Geração"
        subtitle="Parâmetros aplicados por padrão em novos concursos"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono text-slate-700 dark:text-slate-300">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2822]">
            <p className="text-slate-500 dark:text-slate-400">Orçamento Padrão por Concurso:</p>
            <p className="text-sm font-bold text-slate-900 dark:text-emerald-100 mt-1">
              {budgetFormatted} ({state.budgetPerContestCents} centavos inteiros)
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2822]">
            <p className="text-slate-500 dark:text-slate-400">Preferência de Geração (MISTA):</p>
            <p className="text-sm font-bold text-slate-900 dark:text-emerald-100 mt-1">
              {state.hotCountTarget} Quentes · {state.intermediateCountTarget} Interm. ·{' '}
              {state.coldCountTarget} Frias = 6 dezenas
            </p>
          </div>
        </div>
      </DashboardCard>

      {/* Privacidade, Segurança e Sobre o Aplicativo */}
      <DashboardCard
        title="Privacidade, Segurança e Sobre o Aplicativo"
        subtitle="Transparência arquitetural e versão atual"
        statusLabel="Versão 1.2.0-fase2"
      >
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
          <li>
            • <strong>Privacidade e Segurança:</strong> Nenhum segredo, token ou chave privada está
            inserido no código-fonte. Regras Firestore Zero-Trust com isolamento por UID.
          </li>
          <li>
            • <strong>Sobre o Aplicativo:</strong> MEGA SENA INTELIGENTE AI — Ferramenta de análise
            estatística descritiva, organização orçamentária e simulação de estratégias.
          </li>
          <li>
            • <strong>Versão do Aplicativo:</strong> <code>1.2.0-fase2</code> (Fase 2/10 —
            Desenvolvimento da Interface Android Nativa).
          </li>
        </ul>

        <div className="pt-4 border-t border-slate-100 dark:border-emerald-950 flex justify-end">
          <button
            type="button"
            onClick={onOpenLogoutDialog}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 text-xs font-semibold hover:bg-slate-300 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer"
          >
            Sair da conta (Preparado para integração posterior)
          </button>
        </div>
      </DashboardCard>

      <ConfirmationDialog
        isOpen={state.isLogoutDialogVisible}
        title="Sair da conta"
        message="Esta opção está preparada na interface da Fase 2. Nenhuma alteração real de autenticação remota é disparada nesta etapa."
        confirmLabel="Confirmar (Modo Preparado)"
        onConfirm={onConfirmPreparedLogout}
        onCancel={onCancelLogoutDialog}
      />
    </div>
  );
};
