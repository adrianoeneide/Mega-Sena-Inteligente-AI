/**
 * MÓDULO 4: PRESENTATION / COMPONENTS — Os 14 Componentes Reutilizáveis (Seção 11)
 *
 * Implementa todos os 14 componentes especificados:
 * 1. AppTopBar
 * 2. BottomNavigationBar
 * 3. DashboardCard
 * 4. StatCard
 * 5. NumberBall
 * 6. NumberGrid
 * 7. FrequencyChartCard
 * 8. BudgetCard
 * 9. GameCard
 * 10. EmptyState
 * 11. LoadingState
 * 12. ErrorState
 * 13. ConfirmationDialog
 * 14. SectionHeader
 *
 * Diretrizes atendidas:
 * - Tema escuro como principal + tema claro preparado (pares `dark:*` completos)
 * - Acessibilidade: descrições de conteúdo (`aria-label`), contraste WCAG AA, áreas de toque >= 44px,
 *   e identificação textual além das cores (`[Q]`, `[I]`, `[F]`, `[-]`).
 */

import React from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Code2,
  Coins,
  FolderKanban,
  Home,
  Inbox,
  Loader2,
  Settings,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { MonetaryCents } from '../../core/MonetaryValue';
import { NumberCategory } from '../../core/AppConfig';
import {
  DemoVisualNumberIndicator,
  MAIN_BOTTOM_TABS,
  MainBottomTab,
  SavedDemoGameItem,
} from '../state/Phase2UiState';
import { PWAInstallButton } from './PwaControls';

// 1. AppTopBar (Mobile-first 360px–430px sem overflow horizontal, safe-area-top e áreas de toque >= 44x44px)
export interface AppTopBarProps {
  readonly title: string;
  readonly activeTab: MainBottomTab;
  readonly canNavigateBack: boolean;
  readonly onSelectTab: (tab: MainBottomTab) => void;
  readonly onBackClick: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenArchModal: () => void;
  readonly onOpenExplainableAi?: () => void;
  readonly onOpenBacktesting?: () => void;
  readonly contestsStatusLabel?: string;
}

export const AppTopBar: React.FC<AppTopBarProps> = ({
  title,
  activeTab,
  canNavigateBack,
  onSelectTab,
  onBackClick,
  onOpenSettings,
  onOpenArchModal,
  onOpenExplainableAi,
  onOpenBacktesting,
  contestsStatusLabel = '3.080 concursos',
}) => {
  const brandTitle = title.toUpperCase().includes('MEGA SENA') ? 'Mega-Sena AI' : title;

  return (
    <header className="sticky top-0 z-30 safe-area-top bg-white/95 dark:bg-[#0C1411]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-emerald-900/50">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-[60px] py-1.5 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
        {/* Zona 1: Brand Title limpo (sem truncamento) / Ação Voltar */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {canNavigateBack && (
            <button
              type="button"
              onClick={onBackClick}
              aria-label="Voltar para a tela anterior"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/50 text-slate-800 dark:text-emerald-100 hover:bg-slate-200/80 dark:hover:bg-[#1B2B24] transition-colors flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Voltar</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectTab(MainBottomTab.INICIO)}
            aria-label={`Ir para a tela inicial de ${title}`}
            className="min-h-[44px] flex flex-col justify-center text-left shrink-0 cursor-pointer group"
          >
            <span className="text-[15px] sm:text-base font-extrabold tracking-tight text-[#064E3B] dark:text-emerald-300 group-hover:text-emerald-700 dark:group-hover:text-emerald-200 transition-colors whitespace-nowrap leading-tight">
              {brandTitle}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-emerald-400/75 whitespace-nowrap leading-tight mt-0.5">
              {contestsStatusLabel}
            </span>
          </button>
        </div>

        {/* Zona 2: 5 Links de Navegação Principal (Desktop) */}
        <nav
          aria-label="Navegação principal de 5 áreas"
          className="hidden lg:flex items-center gap-5 text-[13px] font-medium text-slate-600 dark:text-slate-300"
        >
          {MAIN_BOTTOM_TABS.map((item) => {
            const isSelected = activeTab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => onSelectTab(item.tab)}
                aria-label={item.ariaDescription}
                aria-current={isSelected ? 'page' : undefined}
                className={`min-h-[44px] flex items-center hover:text-[#064E3B] dark:hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'text-[#064E3B] dark:text-emerald-300 font-semibold underline underline-offset-[10px] decoration-2 decoration-emerald-500'
                    : ''
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zona 3: Ações Secundárias agrupadas com espaçamento generoso (gap-2) */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenBacktesting && (
            <button
              type="button"
              onClick={onOpenBacktesting}
              aria-label="Abrir Motor de Backtesting Causal (Fase 7)"
              title="Backtesting"
              className="min-h-[44px] min-w-[44px] px-2.5 md:px-3 py-2 rounded-xl bg-slate-100/90 dark:bg-[#14201B] text-slate-800 dark:text-teal-200 hover:bg-teal-50 dark:hover:bg-teal-950/70 transition-colors text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border border-slate-200/90 dark:border-teal-800/60"
            >
              <Activity className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Backtesting</span>
            </button>
          )}
          {onOpenExplainableAi && (
            <button
              type="button"
              onClick={onOpenExplainableAi}
              aria-label="Abrir Motor de IA Explicativa (Fase 6)"
              title="IA Explicativa"
              className="min-h-[44px] min-w-[44px] px-2.5 md:px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border border-emerald-200 dark:border-emerald-800/70"
            >
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">IA Explicativa</span>
            </button>
          )}
          <PWAInstallButton />
          <button
            type="button"
            onClick={onOpenArchModal}
            aria-label="Inspecionar código Kotlin e arquitetura Android"
            title="Arquitetura"
            className={`${
              canNavigateBack ? 'hidden sm:flex' : 'flex'
            } min-h-[44px] min-w-[44px] px-2.5 xl:px-3 py-2 rounded-xl bg-slate-100/90 dark:bg-[#14201B] text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-[#1B2B24] transition-colors text-xs font-semibold items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border border-slate-200/90 dark:border-emerald-900/50`}
          >
            <Code2 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">Arquitetura</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Abrir configurações do aplicativo"
            title="Configurações"
            className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Configurações</span>
          </button>
        </div>
      </div>
    </header>
  );
};

// 2. BottomNavigationBar (5 áreas inferiores obrigatórias com safe-area-bottom e toque >= 44x44px)
export interface BottomNavigationBarProps {
  readonly selectedTab: MainBottomTab;
  readonly onSelectTab: (tab: MainBottomTab) => void;
}

export const BottomNavigationBar: React.FC<BottomNavigationBarProps> = ({
  selectedTab,
  onSelectTab,
}) => {
  const getIcon = (tab: MainBottomTab, active: boolean) => {
    const cls = active
      ? 'w-5 h-5 text-[#064E3B] dark:text-emerald-300'
      : 'w-5 h-5 text-slate-500 dark:text-slate-400';
    switch (tab) {
      case MainBottomTab.INICIO:
        return <Home className={cls} aria-hidden="true" />;
      case MainBottomTab.ESTATISTICAS:
        return <BarChart3 className={cls} aria-hidden="true" />;
      case MainBottomTab.GERAR_JOGOS:
        return <Sliders className={cls} aria-hidden="true" />;
      case MainBottomTab.MEUS_JOGOS:
        return <FolderKanban className={cls} aria-hidden="true" />;
      case MainBottomTab.FINANCEIRO:
        return <Coins className={cls} aria-hidden="true" />;
    }
  };

  return (
    <nav
      aria-label="Navegação inferior Android com 5 áreas"
      className="fixed bottom-0 left-0 right-0 z-40 safe-area-bottom bg-white/95 dark:bg-[#0C1411]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-emerald-900/50 grid grid-cols-5 items-center min-h-[64px] px-1 max-w-full"
    >
      {MAIN_BOTTOM_TABS.map((item) => {
        const active = selectedTab === item.tab;
        return (
          <button
            key={item.tab}
            type="button"
            onClick={() => onSelectTab(item.tab)}
            aria-label={item.ariaDescription}
            aria-current={active ? 'page' : undefined}
            className="min-h-[48px] min-w-[44px] flex flex-col items-center justify-center py-1.5 cursor-pointer"
          >
            <div
              className={`px-3 py-0.5 rounded-full transition-colors ${
                active ? 'bg-emerald-500/18 dark:bg-emerald-500/20' : ''
              }`}
            >
              {getIcon(item.tab, active)}
            </div>
            <span
              className={`text-[10px] sm:text-xs mt-1 tracking-tight whitespace-nowrap truncate max-w-[68px] sm:max-w-none ${
                active
                  ? 'font-bold text-[#064E3B] dark:text-emerald-300'
                  : 'font-medium text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};

// 3. DashboardCard
export interface DashboardCardProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly statusLabel?: string;
  readonly children: React.ReactNode;
}

export const DashboardCard: React.FC<DashboardCardProps> = ({
  title,
  subtitle,
  statusLabel,
  children,
}) => {
  return (
    <section className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-100 dark:border-emerald-900/40">
        <div>
          <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-emerald-50">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
        {statusLabel && (
          <span className="text-xs font-mono font-semibold text-[#064E3B] dark:text-emerald-400 whitespace-nowrap">
            {statusLabel}
          </span>
        )}
      </div>
      <div>{children}</div>
    </section>
  );
};

// 4. StatCard
export interface StatCardProps {
  readonly label: string;
  readonly value: string;
  readonly caption: string;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, caption }) => {
  return (
    <div className="rounded-2xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-4 flex flex-col justify-between space-y-2">
      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
      <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-emerald-50">
        {value}
      </span>
      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{caption}</span>
    </div>
  );
};

// 5. NumberBall (Identificação textual [Q], [I], [F], [-] além da cor para acessibilidade)
export interface NumberBallProps {
  readonly number: number;
  readonly category: NumberCategory | null;
  readonly isSelected?: boolean;
  readonly onClick?: () => void;
}

export const NumberBall: React.FC<NumberBallProps> = ({
  number,
  category,
  isSelected = false,
  onClick,
}) => {
  const formatted = number.toString().padStart(2, '0');
  const tagText =
    category === NumberCategory.QUENTE
      ? 'Q'
      : category === NumberCategory.INTERMEDIARIA
      ? 'I'
      : category === NumberCategory.FRIA
      ? 'F'
      : '-';

  const fullCategoryName =
    category === NumberCategory.QUENTE
      ? 'Quente (Demonstrativo)'
      : category === NumberCategory.INTERMEDIARIA
      ? 'Intermediária (Demonstrativo)'
      : category === NumberCategory.FRIA
      ? 'Fria (Demonstrativo)'
      : 'Sem classificação oficial';

  const borderStyle =
    category === NumberCategory.QUENTE
      ? 'border-amber-500 dark:border-amber-400 text-amber-800 dark:text-amber-300'
      : category === NumberCategory.INTERMEDIARIA
      ? 'border-emerald-600 dark:border-emerald-400 text-emerald-800 dark:text-emerald-300'
      : category === NumberCategory.FRIA
      ? 'border-sky-600 dark:border-sky-400 text-sky-800 dark:text-sky-300'
      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Dezena ${formatted}, classificação: ${fullCategoryName}`}
      className={`min-h-[48px] min-w-[48px] rounded-xl border-2 px-2 py-1.5 flex flex-col items-center justify-center transition-transform active:scale-95 cursor-pointer ${borderStyle} ${
        isSelected
          ? 'bg-emerald-500/20 dark:bg-emerald-500/30 ring-2 ring-emerald-400'
          : 'bg-slate-50 dark:bg-[#1B2822]'
      }`}
    >
      <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
        {formatted}
      </span>
      <span className="text-[10px] font-mono font-semibold leading-none mt-0.5">
        [{tagText}]
      </span>
    </button>
  );
};

// 6. NumberGrid (Grade completa de 01 a 60)
export interface NumberGridProps {
  readonly items: readonly DemoVisualNumberIndicator[];
  readonly selectedNumber: number | null;
  readonly onSelectNumber: (item: DemoVisualNumberIndicator) => void;
}

export const NumberGrid: React.FC<NumberGridProps> = ({
  items,
  selectedNumber,
  onSelectNumber,
}) => {
  return (
    <div
      role="grid"
      aria-label="Grade das 60 dezenas da Mega-Sena (01 a 60)"
      className="grid grid-cols-6 sm:grid-cols-10 gap-2"
    >
      {items.map((item) => (
        <NumberBall
          key={item.number}
          number={item.number}
          category={item.demoCategory}
          isSelected={selectedNumber === item.number}
          onClick={() => onSelectNumber(item)}
        />
      ))}
    </div>
  );
};

// 7. FrequencyChartCard
export interface FrequencyChartCardProps {
  readonly windowLabel: string;
  readonly showDemoMode: boolean;
}

export const FrequencyChartCard: React.FC<FrequencyChartCardProps> = ({
  windowLabel,
  showDemoMode,
}) => {
  const demoBands = [
    { label: '01–10', heightPct: 55 },
    { label: '11–20', heightPct: 70 },
    { label: '21–30', heightPct: 60 },
    { label: '31–40', heightPct: 75 },
    { label: '41–50', heightPct: 50 },
    { label: '51–60', heightPct: 65 },
  ];

  return (
    <DashboardCard
      title="Gráfico de Frequência por Faixas de Dezenas"
      subtitle={`Janela selecionada: ${windowLabel}`}
      statusLabel={showDemoMode ? 'COMPONENTE VISUAL DEMONSTRATIVO' : 'AGUARDANDO DADOS OFICIAIS'}
    >
      {!showDemoMode ? (
        <div className="p-6 rounded-xl bg-slate-50 dark:bg-[#1B2822] text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-emerald-100">
            Área Reservada para Gráficos Estatísticos Determinísticos
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
            Nenhum gráfico de frequência real é renderizado antes da importação dos resultados
            oficiais na Fase 3. Ative o modo de demonstração visual acima se desejar inspecionar o
            layout das barras.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs font-mono text-amber-700 dark:text-amber-300">
            AVISO: Os comprimentos das barras abaixo são meramente demonstrativos de layout e não
            representam estatísticas reais da Mega-Sena.
          </p>
          <div className="grid grid-cols-6 gap-3 items-end h-36 pt-4 px-2 bg-slate-50 dark:bg-[#1B2822] rounded-xl p-4">
            {demoBands.map((b) => (
              <div key={b.label} className="flex flex-col items-center gap-2 h-full justify-end">
                <div
                  className="w-full rounded-t-md bg-emerald-600/80 dark:bg-emerald-500/80 transition-all"
                  style={{ height: `${b.heightPct}%` }}
                  aria-label={`Faixa ${b.label} (layout demonstrativo)`}
                />
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                  {b.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </DashboardCard>
  );
};

// 8. BudgetCard
export interface BudgetCardProps {
  readonly budgetCents: number;
  readonly reservedCents: number;
  readonly availableCents: number;
  readonly gamesCount: number;
}

export const BudgetCard: React.FC<BudgetCardProps> = ({
  budgetCents,
  reservedCents,
  availableCents,
  gamesCount,
}) => {
  const budgetFormatted = MonetaryCents.fromCents(budgetCents).formatBRL();
  const reservedFormatted = MonetaryCents.fromCents(reservedCents).formatBRL();
  const availableFormatted = MonetaryCents.fromCents(availableCents).formatBRL();

  return (
    <DashboardCard
      title="Resumo Financeiro por Concurso"
      subtitle="Valores representados em centavos inteiros (Sem ponto flutuante)"
      statusLabel={`Orçamento: ${budgetFormatted}`}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Orçamento Configurado"
          value={budgetFormatted}
          caption={`${budgetCents} centavos`}
        />
        <StatCard
          label="Valor Reservado"
          value={reservedFormatted}
          caption={`${reservedCents} centavos`}
        />
        <StatCard
          label="Quantidade de Jogos"
          value={String(gamesCount)}
          caption="Jogos registrados localmente"
        />
        <StatCard
          label="Saldo Disponível"
          value={availableFormatted}
          caption={`${availableCents} centavos livres`}
        />
      </div>
    </DashboardCard>
  );
};

// 9. GameCard
export interface GameCardProps {
  readonly game: SavedDemoGameItem;
  readonly onViewDetails: (game: SavedDemoGameItem) => void;
}

export const GameCard: React.FC<GameCardProps> = ({ game, onViewDetails }) => {
  const costFormatted = MonetaryCents.fromCents(game.estimatedCostCents).formatBRL();

  return (
    <DashboardCard
      title={`Jogo ${game.id} · ${game.targetContestLabel}`}
      subtitle={`Criado em: ${game.createdAtLabel} · Valor estimado: ${costFormatted} · Estratégia: ${game.strategy}`}
      statusLabel={game.statusLabel}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {game.numbers.map((num) => (
            <NumberBall key={num} number={num} category={null} />
          ))}
        </div>
        <button
          type="button"
          onClick={() => onViewDetails(game)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-emerald-200 hover:bg-slate-200 dark:hover:bg-emerald-900/50 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Visualizar detalhes
        </button>
      </div>
    </DashboardCard>
  );
};

// 10. EmptyState
export interface EmptyStateProps {
  readonly title: string;
  readonly description: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#1B2822] border border-slate-200 dark:border-emerald-900/40 p-6 sm:p-8 flex flex-col items-center text-center space-y-3">
      <div className="w-12 h-12 rounded-2xl bg-emerald-600/15 text-[#064E3B] dark:text-emerald-400 flex items-center justify-center">
        <Inbox className="w-6 h-6" />
      </div>
      <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-emerald-50">
        {title}
      </h4>
      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

// 11. LoadingState
export interface LoadingStateProps {
  readonly message: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({ message }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl bg-white dark:bg-[#131C18] border border-slate-200 dark:border-emerald-950 p-10 flex flex-col items-center justify-center text-center space-y-3"
    >
      <Loader2 className="w-8 h-8 text-[#064E3B] dark:text-emerald-400 animate-spin" />
      <p className="text-sm font-semibold text-slate-800 dark:text-emerald-100">{message}</p>
    </div>
  );
};

// 12. ErrorState
export interface ErrorStateProps {
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({ title, message, onRetry }) => {
  return (
    <div
      role="alert"
      className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-red-900 dark:text-red-200">ERRO: {title}</h4>
          <p className="text-xs text-red-800 dark:text-red-300 leading-relaxed">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Restaurar Estado
        </button>
      )}
    </div>
  );
};

// 13. ConfirmationDialog
export interface ConfirmationDialogProps {
  readonly isOpen: boolean;
  readonly title: string;
  readonly message: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export const ConfirmationDialog: React.FC<ConfirmationDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancelar',
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="rounded-2xl bg-white dark:bg-[#131C18] border border-slate-200 dark:border-emerald-900 max-w-md w-full p-6 space-y-4 shadow-xl">
        <h3
          id="confirm-dialog-title"
          className="text-lg font-bold text-slate-900 dark:text-emerald-50"
        >
          {title}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2822] text-slate-800 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#064E3B] dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-[#043927] dark:hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

// 14. SectionHeader
export interface SectionHeaderProps {
  readonly title: string;
  readonly subtitle?: string;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({ title, subtitle }) => {
  return (
    <div className="space-y-1">
      <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-emerald-50">{title}</h2>
      {subtitle && <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>}
    </div>
  );
};
