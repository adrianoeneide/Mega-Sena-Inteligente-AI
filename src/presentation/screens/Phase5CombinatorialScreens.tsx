/**
 * MÓDULO 5: PRESENTATION / SCREENS — Telas do Motor Combinatório: Gerar Jogos e Meus Jogos
 *
 * Princípios Visuais e Científicos:
 * - Acabamento analítico clean fintech / dark emerald com pares light/dark completos.
 * - Divulgação progressiva de metadados técnicos (hashes, snapshot, seed, matriz de interseção).
 * - Transparência financeira estrita em centavos inteiros com formatação monetária BRL em destaque.
 * - Aviso científico de probabilidade (1 em 50.063.860) em rodapé informativo legível.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Compass,
  History,
  Info,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  CheckedSavedUserGameRecord,
  CombinatorialConfigSummaryResponse,
  OfficialContestsRangeInfo,
  PortfolioCheckSummary,
} from '../../application/combinatorial/GameGenerationService';
import { NumberCategory, StrategyType } from '../../core/AppConfig';
import {
  CategoryCompositionRule,
  GameGenerationResult,
  GeneratedGameRecord,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  PHASE5_SCIENTIFIC_DISCLAIMER,
} from '../../domain/combinatorial/CombinatorialModels';
import { GameBudgetValidator } from '../../domain/combinatorial/GameBudgetValidator';
import { TicketCheckEvaluation } from '../../domain/combinatorial/TicketResultChecker';
import {
  clearCombinatorialSessionCache,
  fetchWithCombinatorialAuth,
  getCombinatorialAuthHeaders,
} from '../../security/AuthenticatedSessionClient';

export {
  clearCombinatorialSessionCache,
  fetchWithCombinatorialAuth,
  getCombinatorialAuthHeaders,
};

interface Phase5CombinatorialProps {
  readonly userId: string;
  readonly historyRevision?: number;
  readonly isSyncingCaixa?: boolean;
  readonly onSyncCaixa?: () => void;
  readonly onNavigateToMyGames?: () => void;
  readonly onNavigateToGenerate?: () => void;
  readonly onPortfolioUpdated?: (summary: {
    readonly budgetCents: number;
    readonly unitBetPriceCents: number;
    readonly committedCents: number;
    readonly savedGamesCount: number;
  }) => void;
}

function getSphereCategoryClasses(category: NumberCategory): string {
  switch (category) {
    case NumberCategory.QUENTE:
      return 'lotto-sphere-hot border-amber-500/60 dark:border-amber-400/55 text-amber-900 dark:text-amber-100';
    case NumberCategory.INTERMEDIARIA:
      return 'lotto-sphere-mid border-emerald-500/60 dark:border-emerald-400/55 text-emerald-900 dark:text-emerald-100';
    case NumberCategory.FRIA:
      return 'lotto-sphere-cold border-slate-400/70 dark:border-slate-500/60 text-slate-800 dark:text-slate-100';
  }
}

function getCategoryDisplayName(category: NumberCategory): string {
  switch (category) {
    case NumberCategory.QUENTE:
      return 'Quente';
    case NumberCategory.INTERMEDIARIA:
      return 'Intermediária';
    case NumberCategory.FRIA:
      return 'Fria';
  }
}

function getCategoryTextAccent(category: NumberCategory): string {
  switch (category) {
    case NumberCategory.QUENTE:
      return 'text-amber-700 dark:text-amber-300';
    case NumberCategory.INTERMEDIARIA:
      return 'text-emerald-700 dark:text-emerald-300';
    case NumberCategory.FRIA:
      return 'text-slate-600 dark:text-slate-300';
  }
}

function getStrategyDisplayLabel(strategy: StrategyType): string {
  switch (strategy) {
    case StrategyType.EQUILIBRADA:
      return 'Equilibrada';
    case StrategyType.MISTA:
      return 'Mista';
    case StrategyType.DIVERSIFICADA:
      return 'Diversificada';
  }
}

function formatGameNumber(index: number): string {
  return String(index).padStart(2, '0');
}

function formatCompactParity(game: GeneratedGameRecord): string {
  return `${game.evenCount}P/${game.oddCount}I`;
}

export const Phase5GenerateGamesScreen: React.FC<Phase5CombinatorialProps> = ({
  userId,
  onNavigateToMyGames,
  onPortfolioUpdated,
}) => {
  const [configSummary, setConfigSummary] =
    useState<CombinatorialConfigSummaryResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Parâmetros configuráveis de geração
  const [strategy, setStrategy] = useState<StrategyType>(StrategyType.EQUILIBRADA);
  const [budgetReaisInput, setBudgetReaisInput] = useState<string>('30');
  const [unitPriceReaisInput, setUnitPriceReaisInput] = useState<string>('6');
  const [requestedGamesCount, setRequestedGamesCount] = useState<number>(5);
  const [hotCount, setHotCount] = useState<number>(2);
  const [intermediateCount, setIntermediateCount] = useState<number>(2);
  const [coldCount, setColdCount] = useState<number>(2);
  const [maxSharedNumbers, setMaxSharedNumbers] = useState<number>(2);
  const [maxConsecutiveRun, setMaxConsecutiveRun] = useState<number>(2);
  const [generationSeed, setGenerationSeed] = useState<string>('seed-auditavel-01');
  const [regenCounter, setRegenCounter] = useState<number>(1);

  // Resultado do lote gerado temporariamente, seleção manual e divulgação progressiva
  const [generationResult, setGenerationResult] = useState<GameGenerationResult | null>(null);
  const [selectedGameIndices, setSelectedGameIndices] = useState<number[]>([]);
  const [expandedGameIndex, setExpandedGameIndex] = useState<number | null>(null);
  const [isAuditPanelOpen, setIsAuditPanelOpen] = useState<boolean>(false);
  const [initialAutoGenDone, setInitialAutoGenDone] = useState<boolean>(false);

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setErrorMessage(null);
    try {
      const res = await fetchWithCombinatorialAuth('/api/combinatorial/config', {
        expectedUserId: userId,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao carregar configuração combinatória.');
      }
      const typed = data as CombinatorialConfigSummaryResponse;
      setConfigSummary(typed);
      setBudgetReaisInput(String(Math.floor(typed.budgetConfig.budgetCents / 100)));
      setUnitPriceReaisInput(String(Math.floor(typed.budgetConfig.unitBetPriceCents / 100)));
      const maxAllowed = Math.max(
        1,
        typed.contestCommitment.maxAdditionalGamesAllowed || typed.budgetConfig.maxGames
      );
      setRequestedGamesCount((prev) => Math.min(prev, maxAllowed));
      if (onPortfolioUpdated) {
        onPortfolioUpdated({
          budgetCents: typed.budgetConfig.budgetCents,
          unitBetPriceCents: typed.budgetConfig.unitBetPriceCents,
          committedCents: typed.contestCommitment.committedCents,
          savedGamesCount: typed.contestCommitment.savedGamesCount,
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao consultar configuração combinatória.'
      );
    } finally {
      setLoadingConfig(false);
    }
  }, [userId, onPortfolioUpdated]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleStrategySelect = (nextStrategy: StrategyType) => {
    setStrategy(nextStrategy);
    if (nextStrategy === StrategyType.EQUILIBRADA) {
      setHotCount(2);
      setIntermediateCount(2);
      setColdCount(2);
    } else if (nextStrategy === StrategyType.MISTA) {
      setHotCount(3);
      setIntermediateCount(2);
      setColdCount(1);
    } else {
      setHotCount(2);
      setIntermediateCount(2);
      setColdCount(2);
    }
  };

  const parsedBudgetCents = Math.max(0, Math.round(Number(budgetReaisInput || '0') * 100));
  const parsedUnitPriceCents = Math.max(100, Math.round(Number(unitPriceReaisInput || '6') * 100));
  const committedCents = configSummary?.contestCommitment.committedCents ?? 0;
  const availableBeforeCents = Math.max(0, parsedBudgetCents - committedCents);
  const maxGamesPossible = Math.floor(availableBeforeCents / parsedUnitPriceCents);
  const predictedCostCents = requestedGamesCount * parsedUnitPriceCents;
  const predictedRemainingCents = availableBeforeCents - predictedCostCents;
  const compositionSum = hotCount + intermediateCount + coldCount;

  const executeGeneration = async (overrideSeed?: string) => {
    setGenerating(true);
    setErrorMessage(null);
    setStatusBanner(null);

    try {
      if (compositionSum !== 6) {
        throw new Error(
          `A soma das dezenas por categoria (${hotCount} Quentes + ${intermediateCount} Intermediárias + ${coldCount} Frias = ${compositionSum}) deve ser exatamente 6.`
        );
      }

      const activeSeed = overrideSeed ?? generationSeed;
      const customCategoryComposition: CategoryCompositionRule | undefined =
        strategy === StrategyType.DIVERSIFICADA &&
        hotCount === 2 &&
        intermediateCount === 2 &&
        coldCount === 2
          ? undefined
          : { hotCount, intermediateCount, coldCount };

      const response = await fetchWithCombinatorialAuth('/api/combinatorial/generate', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          strategy,
          requestedGamesCount,
          budgetCents: parsedBudgetCents,
          unitBetPriceCents: parsedUnitPriceCents,
          customCategoryComposition,
          filters: {
            maxSharedNumbersBetweenGames: maxSharedNumbers,
            maxConsecutiveRun,
          },
          generationSeed: activeSeed,
          window: 'all',
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Falha ao gerar jogos combinatórios.');
      }

      const result = payload as GameGenerationResult;
      setGenerationResult(result);
      setSelectedGameIndices(result.games.map((g) => g.gameIndex));
      setExpandedGameIndex(null);
      await loadConfig();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro durante a geração.');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (
      !initialAutoGenDone &&
      !loadingConfig &&
      configSummary &&
      !generationResult &&
      maxGamesPossible >= 1
    ) {
      setInitialAutoGenDone(true);
      void executeGeneration('seed-auditavel-01');
    }
  }, [
    initialAutoGenDone,
    loadingConfig,
    configSummary,
    generationResult,
    maxGamesPossible,
  ]);

  const handleRegenerateWithNewSeed = async () => {
    const nextCount = regenCounter + 1;
    setRegenCounter(nextCount);
    const nextSeed = `seed-auditavel-${String(nextCount).padStart(2, '0')}`;
    setGenerationSeed(nextSeed);
    await executeGeneration(nextSeed);
  };

  const toggleGameSelection = (gameIndex: number) => {
    setSelectedGameIndices((prev) =>
      prev.includes(gameIndex)
        ? prev.filter((idx) => idx !== gameIndex)
        : [...prev, gameIndex].sort((a, b) => a - b)
    );
  };

  const handleSaveSelectedGames = async () => {
    if (!generationResult) return;
    if (selectedGameIndices.length === 0) {
      setErrorMessage('Selecione manualmente pelo menos 1 jogo gerado antes de salvar.');
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setStatusBanner(null);

    try {
      const res = await fetchWithCombinatorialAuth('/api/combinatorial/games', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          generationId: generationResult.generationId,
          selectedGameIndices,
          status: 'CONFIRMED_SAVED',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao salvar jogos selecionados.');
      }
      setStatusBanner(
        `${data.savedCount} jogo(s) confirmado(s) e salvo(s) em "Meus Jogos" para o Concurso #${generationResult.contestNumber}.`
      );
      await loadConfig();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao salvar jogos.');
    } finally {
      setSaving(false);
    }
  };

  const contestNumberLabel = configSummary?.budgetConfig.contestNumber ?? 3081;

  return (
    <div className="space-y-6">
      {/* Cabeçalho Limpo da Tela */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-1">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-emerald-50">
            Gerador Combinatório
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Configure seu orçamento, escolha a distribuição desejada e gere jogos auditáveis para o
            Concurso <span className="font-mono font-semibold text-slate-800 dark:text-emerald-200">#{contestNumberLabel}</span>.
          </p>
        </div>
        {configSummary && (
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-2 shrink-0">
            <span>Base oficial CAIXA</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {configSummary.phase4SnapshotMetadata.totalContestsAnalyzed.toLocaleString('pt-BR')} concursos
            </span>
          </div>
        )}
      </header>

      {/* Seção 1: Orçamento do Concurso */}
      <section
        aria-labelledby="budget-section-title"
        className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100 dark:border-emerald-900/40">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <h2
              id="budget-section-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-emerald-50"
            >
              Orçamento do Concurso #{contestNumberLabel}
            </h2>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums flex items-center gap-2">
            <span>Já salvo: {GameBudgetValidator.formatBrlFromCents(committedCents)}</span>
            <span aria-hidden="true">·</span>
            <span>{configSummary?.contestCommitment.savedGamesCount ?? 0} jogo(s)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="budget-reais-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Orçamento Total
              </label>
              <span className="text-sm font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {GameBudgetValidator.formatBrlFromCents(parsedBudgetCents)}
              </span>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400">
                R$
              </span>
              <input
                id="budget-reais-input"
                type="number"
                min={6}
                max={10000}
                step={1}
                value={budgetReaisInput}
                onChange={(e) => setBudgetReaisInput(e.target.value)}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl pl-9 pr-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:border-emerald-500 transition-colors"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {parsedBudgetCents} centavos
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="unit-price-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Aposta Unitária
              </label>
              <span className="text-sm font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {GameBudgetValidator.formatBrlFromCents(parsedUnitPriceCents)}
              </span>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400">
                R$
              </span>
              <input
                id="unit-price-input"
                type="number"
                min={1}
                max={1000}
                step={1}
                value={unitPriceReaisInput}
                onChange={(e) => setUnitPriceReaisInput(e.target.value)}
                className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl pl-9 pr-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:border-emerald-500 transition-colors"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {parsedUnitPriceCents} centavos por jogo simples
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="requested-games-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Quantidade de Jogos
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Máx. {maxGamesPossible}
              </span>
            </div>
            <input
              id="requested-games-input"
              type="number"
              min={1}
              max={Math.max(1, maxGamesPossible)}
              step={1}
              value={requestedGamesCount}
              onChange={(e) =>
                setRequestedGamesCount(Math.max(1, Number.parseInt(e.target.value || '1', 10)))
              }
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:border-emerald-500 transition-colors"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Limite pelo saldo atual: {maxGamesPossible} jogo(s)
            </p>
          </div>
        </div>

        {/* Resumo Financeiro Horizontal */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100 dark:border-emerald-900/40">
          <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Saldo Disponível
            </span>
            <span className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5 block">
              {GameBudgetValidator.formatBrlFromCents(availableBeforeCents)}
            </span>
          </div>

          <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Custo Previsto ({requestedGamesCount}x)
            </span>
            <span className="text-lg font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300 mt-0.5 block">
              {GameBudgetValidator.formatBrlFromCents(predictedCostCents)}
            </span>
          </div>

          <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Saldo Remanescente
            </span>
            <span
              className={`text-lg font-mono font-bold tabular-nums mt-0.5 block ${
                predictedRemainingCents < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {GameBudgetValidator.formatBrlFromCents(predictedRemainingCents)}
              {predictedRemainingCents < 0 && (
                <span className="text-[11px] font-sans font-medium ml-1.5">(Excedido)</span>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Seção 2: Estratégia Combinatória e Parâmetros */}
      <section
        aria-labelledby="strategy-section-title"
        className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100 dark:border-emerald-900/40">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <h2
              id="strategy-section-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-emerald-50"
            >
              Estratégia e Critérios de Diversidade
            </h2>
          </div>
          <span
            className={`text-xs font-mono tabular-nums font-semibold ${
              compositionSum === 6
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            Composição: {compositionSum}/6 dezenas
          </span>
        </div>

        {/* 3 Cards de Estratégia */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[
            {
              type: StrategyType.EQUILIBRADA,
              title: 'Equilibrada',
              subtitle: '2 Quentes · 2 Interm. · 2 Frias',
              desc: 'Distribuição simétrica entre os três tercis estatísticos, com paridade e faixas balanceadas.',
              icon: Scale,
            },
            {
              type: StrategyType.MISTA,
              title: 'Mista',
              subtitle: '3 Quentes · 2 Interm. · 1 Fria',
              desc: 'Composição personalizável mantendo presença nas três categorias históricas.',
              icon: Layers,
            },
            {
              type: StrategyType.DIVERSIFICADA,
              title: 'Diversificada',
              subtitle: 'Rotação · Cobertura ampla',
              desc: 'Maximiza dezenas distintas na carteira e reduz sobreposição entre jogos.',
              icon: Compass,
            },
          ].map((item) => {
            const active = strategy === item.type;
            const Icon = item.icon;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => handleStrategySelect(item.type)}
                aria-pressed={active}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  active
                    ? 'bg-emerald-50/75 dark:bg-emerald-950/35 border-emerald-500/80 dark:border-emerald-400/75 ring-1 ring-emerald-500/25'
                    : 'bg-slate-50/70 dark:bg-[#14201B]/70 border-slate-200/90 dark:border-emerald-900/40 hover:border-slate-300 dark:hover:border-emerald-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200/70 dark:bg-[#1B2B24] text-slate-600 dark:text-emerald-300/80'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <span className="text-sm font-bold text-slate-900 dark:text-emerald-50 block leading-tight">
                        {item.title}
                      </span>
                      <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 block mt-0.5">
                        {item.subtitle}
                      </span>
                    </div>
                  </div>
                  {active && (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 shrink-0">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Ativa
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>

        {/* Composição de Dezenas por Categoria */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="hot-count-input"
              className="text-xs font-medium text-amber-700 dark:text-amber-300 block"
            >
              Quentes
            </label>
            <input
              id="hot-count-input"
              type="number"
              min={0}
              max={6}
              value={hotCount}
              onChange={(e) => setHotCount(Number.parseInt(e.target.value || '0', 10))}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="mid-count-input"
              className="text-xs font-medium text-emerald-700 dark:text-emerald-300 block"
            >
              Intermediárias
            </label>
            <input
              id="mid-count-input"
              type="number"
              min={0}
              max={6}
              value={intermediateCount}
              onChange={(e) => setIntermediateCount(Number.parseInt(e.target.value || '0', 10))}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="cold-count-input"
              className="text-xs font-medium text-slate-600 dark:text-slate-300 block"
            >
              Frias
            </label>
            <input
              id="cold-count-input"
              type="number"
              min={0}
              max={6}
              value={coldCount}
              onChange={(e) => setColdCount(Number.parseInt(e.target.value || '0', 10))}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-emerald-50"
            />
          </div>
        </div>

        {/* Seletores Avançados: 2 colunas no mobile (Seed ocupa linha cheia para evitar truncamento), 3 colunas no desktop */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-emerald-900/40">
          <div className="space-y-1.5">
            <label
              htmlFor="max-shared-select"
              className="text-xs font-medium text-slate-600 dark:text-slate-300 block"
            >
              Interseção Máx
            </label>
            <select
              id="max-shared-select"
              value={maxSharedNumbers}
              onChange={(e) => setMaxSharedNumbers(Number.parseInt(e.target.value, 10))}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-emerald-50"
            >
              <option value={1}>Até 1 em comum</option>
              <option value={2}>Até 2 em comum</option>
              <option value={3}>Até 3 em comum</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="max-consecutive-select"
              className="text-xs font-medium text-slate-600 dark:text-slate-300 block"
            >
              Consecutivos
            </label>
            <select
              id="max-consecutive-select"
              value={maxConsecutiveRun}
              onChange={(e) => setMaxConsecutiveRun(Number.parseInt(e.target.value, 10))}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-emerald-50"
            >
              <option value={1}>Sem consecutivas</option>
              <option value={2}>Até 1 par (2)</option>
              <option value={3}>Até trinca (3)</option>
            </select>
          </div>

          <div className="col-span-2 md:col-span-1 space-y-1.5">
            <label
              htmlFor="generation-seed-input"
              className="text-xs font-medium text-slate-600 dark:text-slate-300 block"
            >
              Seed
            </label>
            <input
              id="generation-seed-input"
              type="text"
              value={generationSeed}
              onChange={(e) => setGenerationSeed(e.target.value)}
              className="w-full min-h-[44px] bg-slate-50 dark:bg-[#0B120F] border border-slate-200 dark:border-emerald-900/60 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-emerald-50"
            />
          </div>
        </div>

        {/* Ações de Geração */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={generating || loadingConfig || predictedRemainingCents < 0 || compositionSum !== 6}
            onClick={() => void executeGeneration()}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#043927] dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-45 text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            {generating
              ? 'Gerando jogos...'
              : `Gerar ${requestedGamesCount} jogo(s) · ${GameBudgetValidator.formatBrlFromCents(predictedCostCents)}`}
          </button>

          {generationResult && (
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleRegenerateWithNewSeed()}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#14201B] dark:hover:bg-[#1C2C25] border border-slate-200/90 dark:border-emerald-900/50 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              Gerar nova variação
            </button>
          )}
        </div>
      </section>

      {/* Mensagens de Erro ou Sucesso */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 p-4 flex items-start gap-3 text-xs sm:text-sm text-rose-900 dark:text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 p-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-emerald-900 dark:text-emerald-100"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{statusBanner}</span>
          </div>
          {onNavigateToMyGames && (
            <button
              type="button"
              onClick={onNavigateToMyGames}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-semibold text-xs whitespace-nowrap cursor-pointer"
            >
              Ver Meus Jogos
            </button>
          )}
        </div>
      )}

      {/* Seção 3: Jogos Gerados */}
      {generationResult && (
        <section
          aria-labelledby="generated-games-title"
          className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-emerald-900/40">
            <div className="space-y-1">
              <h2
                id="generated-games-title"
                className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-emerald-50"
              >
                {generationResult.generatedGamesCount} Jogos Gerados · Estratégia{' '}
                {getStrategyDisplayLabel(generationResult.strategy)}
              </h2>
              {/* Legenda limpa de categorias */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full border border-amber-500/80 bg-amber-400/30"
                  />
                  Quente
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full border border-emerald-500/80 bg-emerald-400/30"
                  />
                  Intermediária
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full border border-slate-400/80 bg-slate-400/30"
                  />
                  Fria
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={saving || selectedGameIndices.length === 0}
              onClick={() => void handleSaveSelectedGames()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              {saving
                ? 'Salvando...'
                : `Salvar selecionados (${selectedGameIndices.length})`}
            </button>
          </div>

          {/* Lista de Cards dos Jogos Gerados */}
          <div className="space-y-3">
            {generationResult.games.map((game: GeneratedGameRecord) => {
              const isSelected = selectedGameIndices.includes(game.gameIndex);
              const isExpanded = expandedGameIndex === game.gameIndex;
              const formattedIdx = formatGameNumber(game.gameIndex);

              return (
                <article
                  key={game.canonicalKey}
                  className={`rounded-2xl border transition-colors ${
                    isSelected
                      ? 'bg-slate-50/75 dark:bg-[#131F1A] border-emerald-500/45 dark:border-emerald-500/40'
                      : 'bg-slate-50/35 dark:bg-[#0D1612]/60 border-slate-200/80 dark:border-emerald-950/70 opacity-75'
                  }`}
                >
                  {/* Estado Recolhido Limpo: Checkbox + Jogo #01 + 6 Esferas + Resumo Compacto */}
                  <div className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4 min-w-0">
                      <div className="flex items-center gap-2.5 shrink-0">
                        <label className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGameSelection(game.gameIndex)}
                            className="w-4.5 h-4.5 accent-emerald-600 rounded cursor-pointer"
                            aria-label={`Selecionar Jogo #${formattedIdx}`}
                          />
                        </label>
                        <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-emerald-50 whitespace-nowrap">
                          Jogo #{formattedIdx}
                        </span>
                      </div>

                      {/* 6 Dezenas em Esferas Circulares (40x40px / 44x44px) */}
                      <div
                        className="flex flex-wrap items-center gap-2 sm:gap-2.5"
                        aria-label={`Dezenas do Jogo #${formattedIdx}`}
                      >
                        {game.numberDetails.map((nd) => (
                          <div
                            key={nd.number}
                            title={`Dezena ${nd.formattedNumber} · ${getCategoryDisplayName(nd.category)}`}
                            aria-label={`Dezena ${nd.formattedNumber}, categoria ${getCategoryDisplayName(nd.category)}`}
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center font-mono font-bold text-sm sm:text-[15px] tabular-nums select-none transition-transform ${getSphereCategoryClasses(
                              nd.category
                            )}`}
                          >
                            {nd.formattedNumber}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Resumo Compacto + Ação de Expandir */}
                    <div className="flex items-center justify-between lg:justify-end gap-4 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-200/70 dark:border-emerald-900/40 shrink-0">
                      <span className="text-xs sm:text-[13px] font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        Soma <strong className="text-slate-900 dark:text-emerald-50">{game.sumOfNumbers}</strong> •{' '}
                        <strong className="text-slate-900 dark:text-emerald-50">{formatCompactParity(game)}</strong>
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGameIndex(isExpanded ? null : game.gameIndex)
                        }
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Ocultar' : 'Expandir'} detalhes estatísticos do Jogo #${formattedIdx}`}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#0D1612] border border-slate-200 dark:border-emerald-900/60 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500/50 dark:hover:text-emerald-200 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <span>Detalhes estatísticos</span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Gaveta Expandida: Detalhes Estatísticos com Respiro Interno (p-4 / p-5) */}
                  {isExpanded && (
                    <div className="p-4 sm:p-5 border-t border-slate-200/80 dark:border-emerald-900/50 bg-white/70 dark:bg-[#0C1411]/80 rounded-b-2xl space-y-5 text-xs">
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="rounded-xl bg-slate-50 dark:bg-[#131F1A] border border-slate-200/80 dark:border-emerald-900/40 p-3.5 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Paridade e Composição
                          </span>
                          <span className="font-mono text-slate-900 dark:text-emerald-50 font-semibold block">
                            {game.parityLabel}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block">
                            {game.categoryComposition.hotCount}Q · {game.categoryComposition.intermediateCount}I ·{' '}
                            {game.categoryComposition.coldCount}F
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-[#131F1A] border border-slate-200/80 dark:border-emerald-900/40 p-3.5 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Faixas (01–10 a 51–60)
                          </span>
                          <span className="font-mono text-slate-900 dark:text-emerald-50 font-semibold block">
                            {game.bandSignature}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            {game.occupiedBandsCount} de 6 faixas ocupadas
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-[#131F1A] border border-slate-200/80 dark:border-emerald-900/40 p-3.5 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Soma das 6 Dezenas
                          </span>
                          <span className="font-mono text-slate-900 dark:text-emerald-50 font-semibold block">
                            {game.sumOfNumbers}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block leading-snug">
                            {game.sumHistoricalPositionLabel}
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-[#131F1A] border border-slate-200/80 dark:border-emerald-900/40 p-3.5 space-y-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Sequências e Escore
                          </span>
                          <span className="font-mono text-slate-900 dark:text-emerald-50 font-semibold block">
                            Seq. máx: {game.maxConsecutiveRun} ({game.consecutivePairsCount} par)
                          </span>
                          <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 block">
                            Score {game.descriptiveCompositeScoreAverage} · Rank #{game.descriptiveRankAverage}
                          </span>
                        </div>
                      </div>

                      {/* Tabela Detalhada por Dezena */}
                      <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-emerald-900/40">
                        <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-[#131F1A] border-b border-slate-200/80 dark:border-emerald-900/50 text-slate-500 dark:text-slate-400 font-sans text-[11px]">
                              <th className="py-2.5 px-3.5 font-semibold">Dezena</th>
                              <th className="py-2.5 px-3 font-semibold">Categoria</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Rank</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Escore</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Freq. Histórica</th>
                              <th className="py-2.5 px-3.5 font-semibold text-right">Atraso Atual</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-emerald-950/60">
                            {game.numberDetails.map((nd) => (
                              <tr
                                key={nd.number}
                                className="text-slate-800 dark:text-slate-200 hover:bg-slate-50/70 dark:hover:bg-[#14201B]/60 transition-colors"
                              >
                                <td className="py-2.5 px-3.5 font-bold text-slate-900 dark:text-white">
                                  {nd.formattedNumber}
                                </td>
                                <td className={`py-2.5 px-3 font-sans font-medium ${getCategoryTextAccent(nd.category)}`}>
                                  {getCategoryDisplayName(nd.category)}
                                </td>
                                <td className="py-2.5 px-3 text-right">#{nd.rankPosition}/60</td>
                                <td className="py-2.5 px-3 text-right">{nd.compositeScore.toFixed(4)}</td>
                                <td className="py-2.5 px-3 text-right">{nd.frequencyAll}x</td>
                                <td className="py-2.5 px-3.5 text-right">{nd.currentDelayContests} conc.</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Critérios de Validação Atendidos */}
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                          {game.criteriaMetSummary.map((crit) => (
                            <span key={crit} className="inline-flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                              <span>{crit}</span>
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {game.scientificNote}
                        </p>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Painel Colapsável Discreto: Auditoria & Parâmetros Técnicos (Fechado por Padrão) */}
      {(configSummary || generationResult) && (
        <section
          aria-label="Auditoria e Parâmetros Técnicos"
          className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setIsAuditPanelOpen((prev) => !prev)}
            aria-expanded={isAuditPanelOpen}
            className="w-full min-h-[52px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-[#14201B]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <div>
                <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-emerald-50 block">
                  Auditoria &amp; Parâmetros Técnicos
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Hashes SHA-256, Snapshot, Classificador, Seed determinística e Matriz de Interseção
                </span>
              </div>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
              <span className="hidden sm:inline">{isAuditPanelOpen ? 'Recolher' : 'Inspecionar'}</span>
              {isAuditPanelOpen ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {isAuditPanelOpen && (
            <div className="p-5 pt-4 border-t border-slate-100 dark:border-emerald-900/40 space-y-5 text-xs">
              {configSummary && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Snapshot Estatístico Homologado
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                      {configSummary.phase4SnapshotMetadata.totalContestsAnalyzed} concursos oficiais (até #
                      {configSummary.phase4SnapshotMetadata.lastContestNumber})
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-[11px]">
                    <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                      <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                        Snapshot ID
                      </span>
                      <span className="text-slate-900 dark:text-slate-200 truncate block">
                        {configSummary.phase4SnapshotMetadata.snapshotId}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                      <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                        Hash do Histórico (SHA-256)
                      </span>
                      <span className="text-slate-900 dark:text-slate-200 truncate block">
                        {configSummary.phase4SnapshotMetadata.inputHistoryHash.slice(0, 20)}...
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                      <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                        Classificador
                      </span>
                      <span className="text-slate-900 dark:text-slate-200 block">
                        v{configSummary.phase4SnapshotMetadata.classifierVersion} (20Q / 20I / 20F)
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                      <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                        Parameter Hash
                      </span>
                      <span className="text-slate-900 dark:text-slate-200 truncate block">
                        {configSummary.phase4SnapshotMetadata.parameterHash.slice(0, 20)}...
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {generationResult && (
                <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-emerald-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Rastreabilidade do Lote &amp; Matriz de Interseção I(A, B) = |A ∩ B|
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Seed: <strong className="text-slate-800 dark:text-emerald-300">{generationSeed}</strong> · ID:{' '}
                      {generationResult.generationId}
                    </span>
                  </div>

                  <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                    Máx. observado: {generationResult.diversitySummary.maxSharedObserved} dezena(s) (Limite:{' '}
                    {generationResult.diversitySummary.maxSharedNumbersAllowed}) · Média:{' '}
                    {generationResult.diversitySummary.meanSharedObserved}
                  </div>

                  {generationResult.diversitySummary.pairwiseIntersections.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 font-mono text-[11px]">
                      {generationResult.diversitySummary.pairwiseIntersections.map((pair) => (
                        <div
                          key={`${pair.gameAIndex}-${pair.gameBIndex}`}
                          className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 text-slate-700 dark:text-slate-300"
                        >
                          J{pair.gameAIndex}∩J{pair.gameBIndex} = {pair.sharedCount}
                          {pair.sharedNumbers.length > 0
                            ? ` (${pair.sharedNumbers.map((n) => String(n).padStart(2, '0')).join(',')})`
                            : ''}
                        </div>
                      ))}
                    </div>
                  )}

                  {generationResult.coverageMetrics && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-[11px]">
                      <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                        <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                          Cobertura de Dezenas (01..60)
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          {generationResult.coverageMetrics.distinctNumbersCount} /{' '}
                          {generationResult.coverageMetrics.totalUniverseNumbers} (
                          {generationResult.coverageMetrics.distinctNumbersRatioPercent}%)
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                        <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                          Cobertura de Pares C(60,2)
                        </span>
                        <span className="text-slate-800 dark:text-sky-300 font-bold">
                          {generationResult.coverageMetrics.distinctPairsCount} /{' '}
                          {generationResult.coverageMetrics.totalPossiblePairs} (
                          {generationResult.coverageMetrics.distinctPairsRatioPercent}%)
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 p-3">
                        <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                          Cobertura de Trincas C(60,3)
                        </span>
                        <span className="text-amber-700 dark:text-amber-300 font-bold">
                          {generationResult.coverageMetrics.distinctTripletsCount} /{' '}
                          {generationResult.coverageMetrics.totalPossibleTriplets} (
                          {generationResult.coverageMetrics.distinctTripletsRatioPercent}%)
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Rodapé Informativo Científico */}
      <footer className="rounded-2xl bg-slate-100/70 dark:bg-[#0D1612] border border-slate-200/80 dark:border-emerald-900/40 p-4 sm:p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-emerald-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            Nota Científica de Probabilidade
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-emerald-300 font-semibold">
            Probabilidade de 1 jogo simples: 1 em 50.063.860 ({MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION})
          </span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {PHASE5_SCIENTIFIC_DISCLAIMER}
        </p>
      </footer>
    </div>
  );
};

interface SavedManualDrawDto {
  readonly id: string;
  readonly userId: string;
  readonly contestNumber: number;
  readonly drawnNumbers: readonly [number, number, number, number, number, number];
  readonly drawDate: string | null;
  readonly source: 'UNOFFICIAL_MANUAL_USER_INPUT';
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

interface CheckedPortfolioResponse {
  readonly userId: string;
  readonly contestNumber: number;
  readonly budgetConfig: {
    readonly budgetCents: number;
    readonly unitBetPriceCents: number;
    readonly maxGames: number;
  };
  readonly totalSavedGames: number;
  readonly totalCommittedCents: number;
  readonly remainingBalanceCents: number;
  readonly items: readonly CheckedSavedUserGameRecord[];
  readonly checkSummary: PortfolioCheckSummary;
  readonly manualDraws: readonly SavedManualDrawDto[];
  readonly officialContestsRange: OfficialContestsRangeInfo;
  readonly scientificDisclaimer: string;
}

function getTicketStatusBadgeClasses(check: TicketCheckEvaluation): string {
  if (check.status === 'PENDING_DRAW') {
    return 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
  switch (check.prizeTier) {
    case 'SENA':
      return 'bg-amber-400/20 dark:bg-amber-400/20 text-amber-900 dark:text-amber-200 border-amber-500/70';
    case 'QUINA':
      return 'bg-emerald-500/20 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 border-emerald-500/70';
    case 'QUADRA':
      return 'bg-sky-500/15 dark:bg-sky-500/20 text-sky-900 dark:text-sky-200 border-sky-500/60';
    default:
      return 'bg-slate-100/90 dark:bg-[#14201B] text-slate-600 dark:text-slate-300 border-slate-200/90 dark:border-emerald-900/50';
  }
}

function getCheckedSphereClasses(
  category: NumberCategory,
  check: TicketCheckEvaluation,
  num: number
): string {
  if (check.status !== 'CHECKED') {
    return getSphereCategoryClasses(category);
  }
  const isMatched = check.matchedNumbers.includes(num);
  if (isMatched) {
    if (check.prizeTier === 'SENA') {
      return 'bg-amber-500 dark:bg-amber-400 border-amber-600 dark:border-amber-200 text-slate-950 ring-2 ring-amber-400/60 shadow-sm scale-[1.03]';
    }
    return 'bg-emerald-600 dark:bg-emerald-500 border-emerald-700 dark:border-emerald-300 text-white dark:text-slate-950 ring-2 ring-emerald-400/55 shadow-sm scale-[1.03]';
  }
  return 'bg-slate-100/80 dark:bg-[#0D1612] border-slate-200/80 dark:border-emerald-950/80 text-slate-400 dark:text-slate-500 opacity-75';
}

function validateClientManualInputs(
  contestRaw: string,
  numberInputs: readonly string[],
  minManualContest: number
): {
  readonly valid: boolean;
  readonly contestNumber: number | null;
  readonly drawnNumbers: readonly number[];
  readonly duplicateNumbers: ReadonlySet<number>;
  readonly error: string | null;
} {
  const contestNum = Number.parseInt(contestRaw.trim(), 10);
  if (!/^\d+$/.test(contestRaw.trim()) || !Number.isSafeInteger(contestNum)) {
    return {
      valid: false,
      contestNumber: null,
      drawnNumbers: [],
      duplicateNumbers: new Set(),
      error: `Informe um número de concurso válido (igual ou superior a #${minManualContest}).`,
    };
  }
  if (contestNum < minManualContest) {
    return {
      valid: false,
      contestNumber: contestNum,
      drawnNumbers: [],
      duplicateNumbers: new Set(),
      error: `Concursos até #${minManualContest - 1} pertencem à base oficial CAIXA. Para conferência manual, informe #${minManualContest} ou superior.`,
    };
  }

  const parsedNums: number[] = [];
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  let hasEmpty = false;
  let outOfRange = false;

  for (const raw of numberInputs) {
    const trimmed = raw.trim();
    if (!trimmed) {
      hasEmpty = true;
      continue;
    }
    if (!/^\d{1,2}$/.test(trimmed)) {
      outOfRange = true;
      continue;
    }
    const n = Number.parseInt(trimmed, 10);
    if (n < 1 || n > 60) {
      outOfRange = true;
      continue;
    }
    if (seen.has(n)) {
      duplicates.add(n);
    } else {
      seen.add(n);
    }
    parsedNums.push(n);
  }

  if (outOfRange) {
    return {
      valid: false,
      contestNumber: contestNum,
      drawnNumbers: parsedNums,
      duplicateNumbers: duplicates,
      error: 'Cada dezena deve ser um número inteiro entre 01 e 60.',
    };
  }

  if (duplicates.size > 0) {
    const dupList = Array.from(duplicates)
      .sort((a, b) => a - b)
      .map((n) => String(n).padStart(2, '0'))
      .join(', ');
    return {
      valid: false,
      contestNumber: contestNum,
      drawnNumbers: parsedNums,
      duplicateNumbers: duplicates,
      error: `Dezena(s) duplicada(s): ${dupList}. Informe 6 dezenas distintas.`,
    };
  }

  if (hasEmpty || parsedNums.length !== 6) {
    return {
      valid: false,
      contestNumber: contestNum,
      drawnNumbers: parsedNums,
      duplicateNumbers: duplicates,
      error: 'Preencha todas as 6 dezenas sorteadas entre 01 e 60.',
    };
  }

  return {
    valid: true,
    contestNumber: contestNum,
    drawnNumbers: [...parsedNums].sort((a, b) => a - b),
    duplicateNumbers: duplicates,
    error: null,
  };
}

/**
 * Tela Meus Jogos — Carteira Salva do Usuário com Conferência Oficial (#1..#3080) e Conferência Manual Isolada (#3081+)
 */
export const Phase5MyGamesScreen: React.FC<Phase5CombinatorialProps> = ({
  userId,
  historyRevision = 0,
  isSyncingCaixa = false,
  onSyncCaixa,
  onNavigateToGenerate,
  onPortfolioUpdated,
}) => {
  const [portfolio, setPortfolio] = useState<CheckedPortfolioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [expandedSavedId, setExpandedSavedId] = useState<string | null>(null);

  // Simulação contra concurso oficial da base homologada (#1..#3080)
  const [simulatedOfficialContest, setSimulatedOfficialContest] = useState<number | null>(null);
  const [officialLookupInput, setOfficialLookupInput] = useState<string>('3080');

  // Painel de Conferência Manual Isolada (#3081+)
  const [isManualPanelOpen, setIsManualPanelOpen] = useState<boolean>(false);
  const [manualContestInput, setManualContestInput] = useState<string>('3081');
  const [manualNumbersInput, setManualNumbersInput] = useState<string[]>([
    '',
    '',
    '',
    '',
    '',
    '',
  ]);
  const [manualDrawDateInput, setManualDrawDateInput] = useState<string>('');
  const [submittingManual, setSubmittingManual] = useState<boolean>(false);
  const [deletingManual, setDeletingManual] = useState<boolean>(false);

  const minAllowedManualContest =
    portfolio?.officialContestsRange?.lastContestNumber !== null &&
    portfolio?.officialContestsRange?.lastContestNumber !== undefined
      ? portfolio.officialContestsRange.lastContestNumber + 1
      : 3081;

  const maxOfficialContest = portfolio?.officialContestsRange?.lastContestNumber ?? 3080;

  const fetchSavedGames = useCallback(
    async (overrideCheckAgainst?: number | null) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const targetSim =
          overrideCheckAgainst !== undefined ? overrideCheckAgainst : simulatedOfficialContest;
        const query = targetSim
          ? `?checkAgainstContestNumber=${encodeURIComponent(String(targetSim))}`
          : '';
        const res = await fetchWithCombinatorialAuth(`/api/combinatorial/my-games/check${query}`, {
          expectedUserId: userId,
        });
        const data = (await res.json()) as CheckedPortfolioResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Falha ao carregar Meus Jogos.');
        }
        setPortfolio(data);

        // Preenche automaticamente os campos da conferência manual se já existir para o concurso atual
        const existingManual = data.manualDraws?.find(
          (md) => md.contestNumber === data.contestNumber
        );
        if (existingManual) {
          setManualContestInput(String(existingManual.contestNumber));
          setManualNumbersInput(
            existingManual.drawnNumbers.map((n) => String(n).padStart(2, '0'))
          );
          setManualDrawDateInput(existingManual.drawDate ?? '');
        } else if (data.contestNumber) {
          setManualContestInput(String(data.contestNumber));
        }

        if (onPortfolioUpdated && data?.budgetConfig) {
          onPortfolioUpdated({
            budgetCents: data.budgetConfig.budgetCents,
            unitBetPriceCents: data.budgetConfig.unitBetPriceCents,
            committedCents: data.totalCommittedCents ?? 0,
            savedGamesCount: data.totalSavedGames ?? 0,
          });
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao listar jogos salvos.');
      } finally {
        setLoading(false);
      }
    },
    [userId, onPortfolioUpdated, simulatedOfficialContest]
  );

  useEffect(() => {
    void fetchSavedGames();
  }, [fetchSavedGames, historyRevision]);

  const handleDeleteGame = async (gameId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithCombinatorialAuth(
        `/api/combinatorial/games/${encodeURIComponent(gameId)}`,
        {
          expectedUserId: userId,
          method: 'DELETE',
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao remover jogo.');
      }
      if (simulatedOfficialContest !== null) {
        await fetchSavedGames(simulatedOfficialContest);
      } else {
        setPortfolio(data.updatedPortfolio);
        if (onPortfolioUpdated && data?.updatedPortfolio?.budgetConfig) {
          onPortfolioUpdated({
            budgetCents: data.updatedPortfolio.budgetConfig.budgetCents,
            unitBetPriceCents: data.updatedPortfolio.budgetConfig.unitBetPriceCents,
            committedCents: data.updatedPortfolio.totalCommittedCents ?? 0,
            savedGamesCount: data.updatedPortfolio.totalSavedGames ?? 0,
          });
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir jogo.');
    }
  };

  const manualValidation = validateClientManualInputs(
    manualContestInput,
    manualNumbersInput,
    minAllowedManualContest
  );

  const handleManualNumberChange = (index: number, rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 2);
    setManualNumbersInput((prev) => {
      const next = [...prev];
      next[index] = digitsOnly;
      return next;
    });
  };

  const handleSaveManualDraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualValidation.valid || manualValidation.contestNumber === null) {
      setErrorMsg(manualValidation.error || 'Preencha corretamente as 6 dezenas.');
      return;
    }

    setSubmittingManual(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const payload: Record<string, unknown> = {
        contestNumber: manualValidation.contestNumber,
        drawnNumbers: manualValidation.drawnNumbers,
      };
      if (manualDrawDateInput.trim().length > 0) {
        payload.drawDate = manualDrawDateInput.trim();
      }

      const res = await fetchWithCombinatorialAuth('/api/combinatorial/manual-draws', {
        expectedUserId: userId,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao salvar conferência manual.');
      }

      setSimulatedOfficialContest(null);
      setPortfolio(data.updatedPortfolio);
      setIsManualPanelOpen(false);
      setSuccessMsg(
        `Conferência manual do concurso #${manualValidation.contestNumber} aplicada à sua conta (sem alterar a base oficial CAIXA).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar conferência manual.');
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleDeleteManualDraw = async (contestNumber: number) => {
    setDeletingManual(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetchWithCombinatorialAuth(
        `/api/combinatorial/manual-draws/${encodeURIComponent(String(contestNumber))}`,
        {
          expectedUserId: userId,
          method: 'DELETE',
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao remover conferência manual.');
      }
      setSimulatedOfficialContest(null);
      setPortfolio(data.updatedPortfolio);
      setManualNumbersInput(['', '', '', '', '', '']);
      setManualDrawDateInput('');
      setSuccessMsg(`Conferência manual do concurso #${contestNumber} removida da sua conta.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover conferência manual.');
    } finally {
      setDeletingManual(false);
    }
  };

  const handleApplyOfficialSimulation = (contestNum: number) => {
    if (!Number.isSafeInteger(contestNum) || contestNum < 1 || contestNum > maxOfficialContest) {
      setErrorMsg(`Informe um concurso oficial válido entre #1 e #${maxOfficialContest}.`);
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setOfficialLookupInput(String(contestNum));
    setSimulatedOfficialContest(contestNum);
  };

  const handleResetToTargetContest = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSimulatedOfficialContest(null);
  };

  const activeContestManualDraw = portfolio?.manualDraws?.find(
    (md) => md.contestNumber === (portfolio?.contestNumber ?? 3081)
  );

  return (
    <div className="space-y-6">
      {/* Cabeçalho e KPIs Financeiros da Carteira */}
      <section className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-emerald-900/40">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-emerald-50">
                Meus Jogos · Concurso #{portfolio?.contestNumber ?? 3081}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Conferência automática na base oficial CAIXA (#1 a #{maxOfficialContest}) ou conferência manual isolada
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSyncCaixa && (
              <button
                type="button"
                disabled={isSyncingCaixa}
                onClick={onSyncCaixa}
                aria-label="Sincronizar resultados oficiais da Caixa e atualizar conferência de bilhetes"
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#14201B] hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200 dark:border-emerald-800/60 text-xs sm:text-sm font-semibold text-slate-700 dark:text-emerald-200 transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 ${
                    isSyncingCaixa ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{isSyncingCaixa ? 'Sincronizando...' : 'Sincronizar Caixa'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsManualPanelOpen((prev) => !prev)}
              aria-expanded={isManualPanelOpen}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/45 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-300/80 dark:border-amber-700/60 text-xs sm:text-sm font-semibold text-amber-950 dark:text-amber-200 transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Conferir Sorteio Recente (Manual)</span>
            </button>

            {onNavigateToGenerate && (
              <button
                type="button"
                onClick={onNavigateToGenerate}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#064E3B] dark:bg-emerald-600 hover:bg-[#043927] dark:hover:bg-emerald-500 text-xs sm:text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                Gerar Novos Jogos
              </button>
            )}
          </div>
        </div>

        {portfolio && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Jogos Salvos</span>
              <span className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5 block">
                {portfolio.totalSavedGames} / {portfolio.budgetConfig.maxGames}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Total Comprometido
              </span>
              <span className="text-lg font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300 mt-0.5 block">
                {GameBudgetValidator.formatBrlFromCents(portfolio.totalCommittedCents)}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50/90 dark:bg-[#14201B] border border-slate-200/80 dark:border-emerald-900/40 px-4 py-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">
                Saldo Remanescente
              </span>
              <span className="text-lg font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                {GameBudgetValidator.formatBrlFromCents(portfolio.remainingBalanceCents)}
              </span>
            </div>
          </div>
        )}

        {/* Barra de Conferência Ativa + Simulador da Base Oficial (#1 a #3080) */}
        {portfolio && (
          <div className="rounded-xl bg-slate-50/90 dark:bg-[#0D1612] border border-slate-200/80 dark:border-emerald-900/45 p-4 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-emerald-50">
                    Conferência ativa: Concurso #{portfolio.checkSummary.evaluatedContestNumber}
                  </span>
                  {portfolio.checkSummary.activeDrawSource === 'OFFICIAL_CAIXA_VERIFIED' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-700/60">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Base Oficial CAIXA
                    </span>
                  ) : portfolio.checkSummary.activeDrawSource === 'UNOFFICIAL_MANUAL_USER_INPUT' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300/80 dark:border-amber-700/60">
                      <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Conferência Manual (Não Oficial)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200/75 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border border-slate-300/70 dark:border-slate-700">
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Aguardando Sorteio (#{portfolio.checkSummary.evaluatedContestNumber})
                    </span>
                  )}
                </div>

                {portfolio.checkSummary.activeDrawnNumbers ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Dezenas sorteadas{portfolio.checkSummary.activeDrawDate ? ` (${portfolio.checkSummary.activeDrawDate})` : ''}:
                    </span>
                    <div className="flex items-center gap-1.5">
                      {portfolio.checkSummary.activeDrawnNumbers.map((num) => (
                        <span
                          key={num}
                          className="w-7 h-7 rounded-full bg-emerald-600/15 dark:bg-emerald-500/20 border border-emerald-500/50 text-emerald-900 dark:text-emerald-200 font-mono font-bold text-xs tabular-nums flex items-center justify-center"
                        >
                          {String(num).padStart(2, '0')}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ainda não há resultado oficial publicado na base homologada para o Concurso #
                    {portfolio.checkSummary.evaluatedContestNumber}. Você pode informar um resultado recente manualmente ou simular contra qualquer concurso oficial (#1 a #{maxOfficialContest}).
                  </p>
                )}
              </div>

              {/* Controle de Simulação contra Base Oficial (#1..#3080) */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label htmlFor="official-contest-check-input" className="sr-only">
                  Conferir contra concurso oficial (#1 a #{maxOfficialContest})
                </label>
                <div className="flex items-center gap-1.5">
                  <History className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  <input
                    id="official-contest-check-input"
                    type="number"
                    min={1}
                    max={maxOfficialContest}
                    value={officialLookupInput}
                    onChange={(e) => setOfficialLookupInput(e.target.value)}
                    placeholder={`1-${maxOfficialContest}`}
                    className="w-24 min-h-[44px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#14201B] border border-slate-200 dark:border-emerald-900/60 text-xs font-mono tabular-nums text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyOfficialSimulation(Number.parseInt(officialLookupInput, 10))
                    }
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#14201B] hover:bg-slate-100 dark:hover:bg-[#1C2C25] border border-slate-200 dark:border-emerald-900/60 text-xs font-semibold text-slate-800 dark:text-emerald-100 whitespace-nowrap cursor-pointer"
                  >
                    Conferir Oficial
                  </button>
                </div>

                {simulatedOfficialContest !== null && (
                  <button
                    type="button"
                    onClick={handleResetToTargetContest}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-200/80 dark:bg-emerald-950/70 hover:bg-slate-300/80 dark:hover:bg-emerald-900/70 text-xs font-semibold text-slate-800 dark:text-emerald-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Voltar ao #{portfolio.contestNumber}
                  </button>
                )}
              </div>
            </div>

            {/* Contadores de Premiação quando já conferido */}
            {portfolio.checkSummary.evaluatedCount > 0 && (
              <div className="pt-3 border-t border-slate-200/80 dark:border-emerald-900/40 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono tabular-nums">
                <span className="text-amber-700 dark:text-amber-300 font-semibold">
                  Sena: {portfolio.checkSummary.senaCount}
                </span>
                <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                  Quina: {portfolio.checkSummary.quinaCount}
                </span>
                <span className="text-sky-700 dark:text-sky-300 font-semibold">
                  Quadra: {portfolio.checkSummary.quadraCount}
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Não Premiados: {portfolio.checkSummary.noPrizeCount}
                </span>
                <span className="text-slate-500 dark:text-slate-400 ml-auto">
                  Total de acertos nos jogos: <strong className="text-slate-900 dark:text-emerald-50">{portfolio.checkSummary.totalHits}</strong>
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Painel de Conferência Manual Isolada (#3081+) */}
      {isManualPanelOpen && (
        <section
          aria-labelledby="manual-draw-panel-title"
          className="rounded-2xl bg-white dark:bg-[#101915] border-2 border-amber-400/60 dark:border-amber-600/50 p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2
                id="manual-draw-panel-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-emerald-50 flex items-center gap-2"
              >
                <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                Conferir Sorteio Recente (Conferência Manual Isolada)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Informe o número do concurso recente (a partir de #{minAllowedManualContest}) e as 6
                dezenas sorteadas. Os dados ficam isolados na sua conta e nunca alteram a base oficial
                CAIXA (#1 a #{maxOfficialContest}) nem o motor estatístico ou o backtesting.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsManualPanelOpen(false)}
              aria-label="Fechar painel de conferência manual"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-[#14201B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1C2C25] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSaveManualDraw(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Número do Concurso (mín. #{minAllowedManualContest})
                </span>
                <input
                  type="number"
                  min={minAllowedManualContest}
                  max={999999}
                  value={manualContestInput}
                  onChange={(e) => setManualContestInput(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200 dark:border-emerald-900/60 font-mono text-sm tabular-nums text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Data do Sorteio (opcional)
                </span>
                <input
                  type="date"
                  value={manualDrawDateInput}
                  onChange={(e) => setManualDrawDateInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200 dark:border-emerald-900/60 font-mono text-sm text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                />
              </label>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                6 Dezenas Sorteadas (01 a 60, sem repetições)
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {manualNumbersInput.map((val, idx) => {
                  const parsed = /^\d{1,2}$/.test(val.trim()) ? Number.parseInt(val.trim(), 10) : NaN;
                  const isDup = !Number.isNaN(parsed) && manualValidation.duplicateNumbers.has(parsed);
                  const isOutOfRange = val.trim().length > 0 && (Number.isNaN(parsed) || parsed < 1 || parsed > 60);
                  return (
                    <input
                      key={idx}
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={val}
                      onChange={(e) => handleManualNumberChange(idx, e.target.value)}
                      placeholder={`0${idx + 1}`}
                      aria-label={`Dezena sorteada ${idx + 1}`}
                      className={`min-h-[48px] text-center rounded-xl font-mono font-bold text-base tabular-nums border transition-colors focus:outline-none focus:ring-2 ${
                        isDup || isOutOfRange
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-200 focus:ring-rose-500/50'
                          : 'bg-slate-50 dark:bg-[#14201B] border-slate-200 dark:border-emerald-900/60 text-slate-900 dark:text-emerald-50 focus:ring-amber-500/50'
                      }`}
                    />
                  );
                })}
              </div>

              {manualValidation.error && (
                <p className="text-xs text-rose-700 dark:text-rose-300 flex items-center gap-1.5 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{manualValidation.error}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={!manualValidation.valid || submittingManual}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs sm:text-sm transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {submittingManual ? 'Conferindo...' : 'Salvar e Conferir Jogos'}
                </button>

                {activeContestManualDraw && (
                  <button
                    type="button"
                    disabled={deletingManual}
                    onClick={() => void handleDeleteManualDraw(activeContestManualDraw.contestNumber)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {deletingManual
                      ? 'Removendo...'
                      : `Remover Conferência Manual (#${activeContestManualDraw.contestNumber})`}
                  </button>
                )}
              </div>

              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Rótulo obrigatório: Conferência Manual (Não Oficial)
              </span>
            </div>
          </form>
        </section>
      )}

      {/* Feedback de Erro / Sucesso */}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 p-4 flex items-start gap-2.5 text-xs sm:text-sm text-rose-900 dark:text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 p-4 flex items-start gap-2.5 text-xs sm:text-sm text-emerald-900 dark:text-emerald-100"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Lista de Jogos Salvos com Conferência */}
      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400"
        >
          Carregando e conferindo jogos salvos do concurso...
        </div>
      ) : !portfolio || portfolio.items.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#101915] border border-slate-200/90 dark:border-emerald-900/45 p-8 text-center space-y-2">
          <p className="text-sm text-slate-800 dark:text-emerald-50 font-semibold">
            Nenhum jogo confirmado salvo para o Concurso #{portfolio?.contestNumber ?? 3081}.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Gere jogos na aba &quot;Gerar Jogos&quot; e salve os selecionados para registrá-los na
            sua carteira pessoal e acompanhar os acertos automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {portfolio.items.map((record, idx) => {
            const g = record.game;
            const check = record.checkResult;
            const isExpanded = expandedSavedId === record.id;
            const formattedIdx = formatGameNumber(idx + 1);
            const isWinningTier =
              check.prizeTier === 'SENA' ||
              check.prizeTier === 'QUINA' ||
              check.prizeTier === 'QUADRA';

            return (
              <article
                key={record.id}
                className={`rounded-2xl bg-white dark:bg-[#101915] border overflow-hidden transition-colors ${
                  check.prizeTier === 'SENA'
                    ? 'border-amber-500/80 dark:border-amber-400/70'
                    : isWinningTier
                    ? 'border-emerald-500/70 dark:border-emerald-500/60'
                    : 'border-slate-200/90 dark:border-emerald-900/45'
                }`}
              >
                <div className="p-4 sm:px-5 sm:py-4 space-y-3.5">
                  {/* Linha Superior: Identificação + Badges de Status e Origem */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-emerald-900/35">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-emerald-50">
                        Jogo #{formattedIdx}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {getStrategyDisplayLabel(g.strategy)} ·{' '}
                        {GameBudgetValidator.formatBrlFromCents(record.unitCostCents)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Badge Principal de Resultado */}
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold tabular-nums ${getTicketStatusBadgeClasses(
                          check
                        )}`}
                      >
                        {isWinningTier ? (
                          <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : check.status === 'PENDING_DRAW' ? (
                          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{check.statusLabel}</span>
                      </span>

                      {/* Rótulo Explícito de Origem quando conferido */}
                      {check.status === 'CHECKED' && check.source && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border ${
                            check.source === 'OFFICIAL_CAIXA_VERIFIED'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800/60'
                          }`}
                        >
                          {check.source === 'OFFICIAL_CAIXA_VERIFIED' ? (
                            <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {check.sourceLabel}
                            {check.isHistoricalSimulation
                              ? ` (#${check.evaluatedContestNumber})`
                              : ''}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Linha Principal: 6 Esferas (com destaque visual nos acertos) + Ações */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div
                      className="flex flex-wrap items-center gap-2 sm:gap-2.5"
                      aria-label={`Dezenas do Jogo #${formattedIdx}`}
                    >
                      {g.numberDetails.map((nd) => {
                        const isHit =
                          check.status === 'CHECKED' && check.matchedNumbers.includes(nd.number);
                        return (
                          <div
                            key={nd.number}
                            title={
                              isHit
                                ? `Dezena ${nd.formattedNumber} — Acertada no concurso #${check.evaluatedContestNumber}`
                                : `Dezena ${nd.formattedNumber} · ${getCategoryDisplayName(nd.category)}`
                            }
                            aria-label={
                              isHit
                                ? `Dezena ${nd.formattedNumber}, acertada`
                                : `Dezena ${nd.formattedNumber}, categoria ${getCategoryDisplayName(nd.category)}`
                            }
                            className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center font-mono font-bold text-sm sm:text-[15px] tabular-nums select-none transition-all ${getCheckedSphereClasses(
                              nd.category,
                              check,
                              nd.number
                            )}`}
                          >
                            {nd.formattedNumber}
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-emerald-900/40 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        Soma <strong className="text-slate-900 dark:text-emerald-50">{g.sumOfNumbers}</strong> •{' '}
                        <strong className="text-slate-900 dark:text-emerald-50">{formatCompactParity(g)}</strong>
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedSavedId(isExpanded ? null : record.id)}
                          aria-expanded={isExpanded}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#14201B] border border-slate-200 dark:border-emerald-900/60 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500/50 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {isExpanded ? 'Ocultar' : 'Detalhes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteGame(record.id)}
                          aria-label={`Remover Jogo #${formattedIdx}`}
                          title="Remover jogo salvo"
                          className="min-h-[44px] min-w-[44px] rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-4 sm:p-5 border-t border-slate-100 dark:border-emerald-900/40 bg-slate-50/70 dark:bg-[#0C1411]/80 text-xs text-slate-600 dark:text-slate-300 space-y-2 font-mono">
                    {check.status === 'CHECKED' && (
                      <div className="text-emerald-800 dark:text-emerald-300 font-semibold">
                        Conferido contra Concurso #{check.evaluatedContestNumber} ({check.sourceLabel})
                        {check.matchedNumbers.length > 0
                          ? ` · Dezenas acertadas: ${check.matchedNumbers.map((n) => String(n).padStart(2, '0')).join(', ')}`
                          : ' · Nenhuma dezena coincidente'}
                      </div>
                    )}
                    <div>
                      Paridade: {g.parityLabel} · Faixas: {g.bandSignature} · Soma: {g.sumOfNumbers}{' '}
                      · Seq. Máx: {g.maxConsecutiveRun}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Snapshot estatístico: {record.snapshotId} · Seed: {record.generationSeed}
                    </div>
                    <p className="text-[11px] font-sans text-slate-500 dark:text-slate-400 leading-relaxed">
                      {g.scientificNote}
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

