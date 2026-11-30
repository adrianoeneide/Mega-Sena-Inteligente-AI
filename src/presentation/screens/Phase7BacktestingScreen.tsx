/**
 * MÓDULO 5: PRESENTATION / SCREENS — Tela de Simulações Retrospectivas e Backtesting Causal (Fase 7)
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Princípios de UX/UI, Segurança e Rigor Científico:
 * - Usa exclusivamente `fetchWithCombinatorialAuth` (AuthenticatedSessionClient) com renovação
 *   automática em HTTP 401 e zero armazenamento de tokens em localStorage/sessionStorage.
 * - Exibe explicitamente os 4 estados obrigatórios: loading, empty, error e success.
 * - Conversão monetária estrita em centavos inteiros via MonetaryCents (sem Float/Double).
 * - Destaca o selo Zero Data Leakage (`causalChainSha256` e `reportSha256`), comparativo
 *   Estratégia vs. Baseline Aleatório Uniforme e aviso científico (P = 1 / 50.063.860).
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { StrategyType } from '../../core/AppConfig';
import { MonetaryCents } from '../../core/MonetaryValue';
import {
  BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS,
  BACKTEST_MAX_CONTESTS_PER_RUN,
  BACKTEST_MAX_CONTEST_NUMBER,
  BACKTEST_MAX_GAMES_PER_CONTEST,
  BACKTEST_MIN_CONTEST_NUMBER,
  BACKTEST_MIN_ROLLING_WINDOW,
  BacktestHistorySummaryItem,
  BacktestReport,
  BacktestWindowMode,
  HitsDistribution,
  PHASE7_SCIENTIFIC_DISCLAIMER,
} from '../../domain/backtesting/BacktestTypes';
import { fetchWithCombinatorialAuth } from '../../security/AuthenticatedSessionClient';

export interface Phase7BacktestingScreenProps {
  readonly userId: string;
  readonly onCloseOverlay?: () => void;
}

function formatSignedBrlFromCents(cents: number): string {
  const sign = cents < 0 ? '-' : cents > 0 ? '+' : '';
  const abs = Math.abs(Math.trunc(cents));
  const formatted = MonetaryCents.fromCents(abs).formatBRL();
  return `${sign}${formatted}`;
}

function formatUnsignedBrlFromCents(cents: number): string {
  return MonetaryCents.fromCents(Math.max(0, Math.trunc(cents))).formatBRL();
}

function extractHitBucketArray(dist: HitsDistribution): readonly { readonly hits: number; readonly count: number }[] {
  return [
    { hits: 0, count: dist.hits0 },
    { hits: 1, count: dist.hits1 },
    { hits: 2, count: dist.hits2 },
    { hits: 3, count: dist.hits3 },
    { hits: 4, count: dist.hits4 },
    { hits: 5, count: dist.hits5 },
    { hits: 6, count: dist.hits6 },
  ];
}

export const Phase7BacktestingScreen: React.FC<Phase7BacktestingScreenProps> = ({
  userId,
  onCloseOverlay,
}) => {
  // Parâmetros configuráveis do Backtesting Causal
  const [startContestInput, setStartContestInput] = useState<string>('3061');
  const [endContestInput, setEndContestInput] = useState<string>('3080');
  const [windowMode, setWindowMode] = useState<BacktestWindowMode>('EXPANDING');
  const [rollingWindowInput, setRollingWindowInput] = useState<string>('100');
  const [strategy, setStrategy] = useState<StrategyType>(StrategyType.EQUILIBRADA);
  const [gamesPerContestInput, setGamesPerContestInput] = useState<string>('3');
  const [budgetReaisInput, setBudgetReaisInput] = useState<string>('30,00');
  const [seedInput, setSeedInput] = useState<string>('backtest-fase7-causal-01');

  // Estados de Dados e UI (loading, empty, error, success)
  const [activeReport, setActiveReport] = useState<BacktestReport | null>(null);
  const [historyItems, setHistoryItems] = useState<readonly BacktestHistorySummaryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [runningSimulation, setRunningSimulation] = useState<boolean>(false);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedStepContest, setExpandedStepContest] = useState<number | null>(null);
  const [showAllSteps, setShowAllSteps] = useState<boolean>(false);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetchWithCombinatorialAuth('/api/backtesting/history?limit=20', {
        expectedUserId: userId,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível carregar o histórico de simulações.');
      }
      setHistoryItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro ao consultar histórico autenticado de simulações.'
      );
    } finally {
      setLoadingHistory(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleOpenHistoryReport = async (simulationId: string) => {
    setLoadingDetailId(simulationId);
    setErrorMessage(null);
    try {
      const res = await fetchWithCombinatorialAuth(
        `/api/backtesting/history/${encodeURIComponent(simulationId)}`,
        {
          expectedUserId: userId,
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao carregar o relatório detalhado da simulação.');
      }
      const report = data as BacktestReport;
      setActiveReport(report);
      setExpandedStepContest(report.steps[0]?.contestNumber ?? null);
      setShowAllSteps(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao abrir simulação selecionada.'
      );
    } finally {
      setLoadingDetailId(null);
    }
  };

  const handleRunBacktest = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const startContest = Number.parseInt(startContestInput.trim(), 10);
    const endContest = Number.parseInt(endContestInput.trim(), 10);
    const gamesPerContest = Number.parseInt(gamesPerContestInput.trim(), 10);
    const rollingWindowSize =
      windowMode === 'ROLLING' ? Number.parseInt(rollingWindowInput.trim(), 10) : undefined;

    if (!Number.isInteger(startContest) || !Number.isInteger(endContest)) {
      setErrorMessage('Informe números inteiros válidos para concurso inicial e concurso final.');
      return;
    }

    if (
      startContest < BACKTEST_MIN_CONTEST_NUMBER ||
      endContest > BACKTEST_MAX_CONTEST_NUMBER ||
      startContest > endContest
    ) {
      setErrorMessage(
        `A faixa de concursos deve estar entre #${BACKTEST_MIN_CONTEST_NUMBER} e #${BACKTEST_MAX_CONTEST_NUMBER}, com início menor ou igual ao fim.`
      );
      return;
    }

    if (endContest - startContest + 1 > BACKTEST_MAX_CONTESTS_PER_RUN) {
      setErrorMessage(
        `Limite máximo por execução: ${BACKTEST_MAX_CONTESTS_PER_RUN} concursos (selecionado: ${endContest - startContest + 1}).`
      );
      return;
    }

    if (
      windowMode === 'ROLLING' &&
      (!Number.isInteger(rollingWindowSize) || (rollingWindowSize ?? 0) < BACKTEST_MIN_ROLLING_WINDOW)
    ) {
      setErrorMessage(
        `No modo ROLLING, o tamanho da janela deve ser inteiro maior ou igual a ${BACKTEST_MIN_ROLLING_WINDOW}.`
      );
      return;
    }

    if (
      !Number.isInteger(gamesPerContest) ||
      gamesPerContest < 1 ||
      gamesPerContest > BACKTEST_MAX_GAMES_PER_CONTEST
    ) {
      setErrorMessage(
        `Quantidade de jogos por concurso deve ser entre 1 e ${BACKTEST_MAX_GAMES_PER_CONTEST}.`
      );
      return;
    }

    let budgetPerContestCents: number;
    try {
      budgetPerContestCents = MonetaryCents.parseBrlStringToCents(budgetReaisInput).toCents();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Formato de orçamento inválido. Informe em reais (ex.: 30,00).'
      );
      return;
    }

    const trimmedSeed = seedInput.trim();
    if (trimmedSeed.length < 3 || trimmedSeed.length > 128) {
      setErrorMessage('Informe uma semente determinística entre 3 e 128 caracteres.');
      return;
    }

    setRunningSimulation(true);
    try {
      const payload: Record<string, unknown> = {
        startContest,
        endContest,
        windowMode,
        strategy,
        gamesPerContest,
        numbersPerGame: 6,
        budgetPerContestCents,
        unitBetPriceCents: BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS,
        seed: trimmedSeed,
      };
      if (windowMode === 'ROLLING' && rollingWindowSize !== undefined) {
        payload.rollingWindowSize = rollingWindowSize;
      }

      const res = await fetchWithCombinatorialAuth('/api/backtesting/run', {
        expectedUserId: userId,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Falha na execução do backtesting (HTTP ${res.status}).`);
      }

      const report = data as BacktestReport;
      setActiveReport(report);
      setExpandedStepContest(report.steps[0]?.contestNumber ?? null);
      setShowAllSteps(false);
      await loadHistory();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível concluir o backtesting causal.'
      );
    } finally {
      setRunningSimulation(false);
    }
  };

  const isLoadingAny = runningSimulation || loadingDetailId !== null;
  const visibleSteps = activeReport
    ? showAllSteps
      ? activeReport.steps
      : activeReport.steps.slice(0, 10)
    : [];

  return (
    <div className="space-y-5">
      {/* Cabeçalho da Fase 7 */}
      <div className="rounded-2xl border border-emerald-300 dark:border-emerald-900 bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-950 text-white p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
                FASE 7/10 · BACKTESTING CAUSAL v7.0.0
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                ZERO DATA LEAKAGE VERIFICADO
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold">
              Motor de Simulações Retrospectivas Walk-Forward
            </h2>
            <p className="text-xs text-emerald-100/90 leading-relaxed max-w-3xl">
              Avalia estratégias combinatórias passo a passo sobre os 3.080 concursos oficiais da
              CAIXA utilizando estritamente o histórico anterior{' '}
              <span className="font-mono">H_(t-1)</span>, com prova criptográfica SHA-256 e
              comparação direta contra Baseline Aleatório Uniforme Determinístico.
            </p>
          </div>
          {onCloseOverlay && (
            <button
              type="button"
              onClick={onCloseOverlay}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white border border-white/20 shrink-0 cursor-pointer"
            >
              Voltar ao Início
            </button>
          )}
        </div>
      </div>

      {/* Aviso Científico Obrigatório */}
      <div className="rounded-xl border border-amber-300 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-slate-800 dark:text-amber-100/90 leading-relaxed">
          {PHASE7_SCIENTIFIC_DISCLAIMER}
        </p>
      </div>

      {/* Formulário de Configuração */}
      <form
        onSubmit={(e) => void handleRunBacktest(e)}
        className="rounded-2xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
              Parâmetros da Simulação Walk-Forward Causal
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Faixa oficial permitida: concursos #2 a #3080 (máximo {BACKTEST_MAX_CONTESTS_PER_RUN}{' '}
              concursos por execução síncrona).
            </p>
          </div>
          <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1 rounded-lg">
            Aposta simples: R$ 6,00 (6 dezenas)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Concurso Inicial (t_min ≥ 2)
            </span>
            <input
              type="number"
              min={BACKTEST_MIN_CONTEST_NUMBER}
              max={BACKTEST_MAX_CONTEST_NUMBER}
              value={startContestInput}
              onChange={(e) => setStartContestInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Concurso Final (t_max ≤ 3080)
            </span>
            <input
              type="number"
              min={BACKTEST_MIN_CONTEST_NUMBER}
              max={BACKTEST_MAX_CONTEST_NUMBER}
              value={endContestInput}
              onChange={(e) => setEndContestInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Modo da Janela Causal
            </span>
            <select
              value={windowMode}
              onChange={(e) => setWindowMode(e.target.value as BacktestWindowMode)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-slate-100 font-semibold"
            >
              <option value="EXPANDING">EXPANDING (#1 até t - 1)</option>
              <option value="ROLLING">ROLLING (últimos W concursos &lt; t)</option>
            </select>
          </label>

          {windowMode === 'ROLLING' ? (
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Tamanho Janela W (≥ 30)
              </span>
              <input
                type="number"
                min={BACKTEST_MIN_ROLLING_WINDOW}
                max={BACKTEST_MAX_CONTEST_NUMBER - 1}
                value={rollingWindowInput}
                onChange={(e) => setRollingWindowInput(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </label>
          ) : (
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Estratégia Combinatória
              </span>
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as StrategyType)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-slate-100 font-semibold"
              >
                <option value={StrategyType.EQUILIBRADA}>EQUILIBRADA (2Q+2I+2F)</option>
                <option value={StrategyType.MISTA}>MISTA (3Q+2I+1F)</option>
                <option value={StrategyType.DIVERSIFICADA}>DIVERSIFICADA (Rotação)</option>
              </select>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {windowMode === 'ROLLING' && (
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Estratégia Combinatória
              </span>
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as StrategyType)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-slate-100 font-semibold"
              >
                <option value={StrategyType.EQUILIBRADA}>EQUILIBRADA (2Q+2I+2F)</option>
                <option value={StrategyType.MISTA}>MISTA (3Q+2I+1F)</option>
                <option value={StrategyType.DIVERSIFICADA}>DIVERSIFICADA (Rotação)</option>
              </select>
            </label>
          )}

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Jogos por Concurso (1–50)
            </span>
            <input
              type="number"
              min={1}
              max={BACKTEST_MAX_GAMES_PER_CONTEST}
              value={gamesPerContestInput}
              onChange={(e) => setGamesPerContestInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Orçamento / Concurso (R$)
            </span>
            <input
              type="text"
              value={budgetReaisInput}
              onChange={(e) => setBudgetReaisInput(e.target.value)}
              placeholder="30,00"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1 text-xs lg:col-span-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Semente Determinística (Seed)
            </span>
            <input
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              placeholder="backtest-fase7-causal-01"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-emerald-950/70">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Reprodutibilidade garantida: mesma configuração e seed geram exatamente o mesmo{' '}
            <code className="font-mono">reportSha256</code>.
          </p>
          <button
            type="submit"
            disabled={isLoadingAny}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] dark:bg-emerald-600 hover:bg-[#043927] dark:hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {runningSimulation ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Executando Walk-Forward Causal...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Executar Backtesting Causal</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Estado 1: ERROR */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Não foi possível concluir a operação</p>
            <p>{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Estado 2: LOADING */}
      {isLoadingAny && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-[#111A15] p-6 flex flex-col items-center justify-center text-center space-y-2">
          <Loader2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 animate-spin" />
          <p className="text-sm font-bold text-slate-900 dark:text-emerald-100">
            {runningSimulation
              ? 'Executando simulação walk-forward estritamente causal...'
              : 'Carregando relatório detalhado da simulação...'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
            Calculando janelas históricas H_(t-1), selando jogos candidatos e confrontando contra os
            sorteios oficiais sem vazamento temporal.
          </p>
        </div>
      )}

      {/* Estado 3: EMPTY */}
      {!isLoadingAny && !activeReport && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-emerald-900/80 bg-white dark:bg-[#111A15] p-8 text-center space-y-2">
          <Activity className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
            Nenhuma simulação carregada no momento
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Configure a faixa de concursos (#2 a #3080), o modo de janela causal e a seed acima para
            executar um novo backtesting retrospectivo, ou selecione uma execução anterior no seu
            histórico abaixo.
          </p>
        </div>
      )}

      {/* Estado 4: SUCCESS */}
      {!isLoadingAny && activeReport && (
        <div className="space-y-5">
          {/* Selo Criptográfico Zero Data Leakage */}
          <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Selo Verificado: Zero Data Leakage ({activeReport.zeroDataLeakageProof.stepsVerifiedCount}{' '}
                  passos causais auditados)
                </span>
              </div>
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded bg-emerald-600 text-white">
                Concursos #{activeReport.config.startContest} → #{activeReport.config.endContest}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              {activeReport.zeroDataLeakageProof.invariantDescription} Cutoffs verificados: #
              {activeReport.zeroDataLeakageProof.firstCutoffContestNumber} até #
              {activeReport.zeroDataLeakageProof.lastCutoffContestNumber}.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
              <div className="p-2 rounded-lg bg-white/80 dark:bg-slate-950/70 border border-emerald-200 dark:border-emerald-900/60 truncate">
                <span className="text-slate-500">reportSha256: </span>
                <span className="text-emerald-800 dark:text-emerald-300">
                  {activeReport.reportSha256}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white/80 dark:bg-slate-950/70 border border-emerald-200 dark:border-emerald-900/60 truncate">
                <span className="text-slate-500">causalChainSha256: </span>
                <span className="text-emerald-800 dark:text-emerald-300">
                  {activeReport.zeroDataLeakageProof.causalChainSha256}
                </span>
              </div>
            </div>
          </div>

          {/* Cards de Métricas Principais */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Concursos / Jogos Gerados
              </p>
              <p className="text-base font-bold font-mono text-slate-900 dark:text-emerald-100 mt-1">
                {activeReport.strategySummary.totalContestsSimulated} conc. ·{' '}
                {activeReport.strategySummary.totalGamesGenerated} jogos
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Janela: {activeReport.config.windowMode}
                {activeReport.config.rollingWindowSize
                  ? ` (W=${activeReport.config.rollingWindowSize})`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Custo Acumulado (Estratégia)
              </p>
              <p className="text-base font-bold font-mono text-slate-900 dark:text-emerald-100 mt-1">
                {formatUnsignedBrlFromCents(activeReport.strategySummary.totalCostCents)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Retorno bruto:{' '}
                {formatUnsignedBrlFromCents(activeReport.strategySummary.totalGrossReturnCents)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Saldo Líquido &amp; ROI
              </p>
              <p
                className={`text-base font-bold font-mono mt-1 ${
                  activeReport.strategySummary.netBalanceCents >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {formatSignedBrlFromCents(activeReport.strategySummary.netBalanceCents)}
              </p>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                ROI: {activeReport.strategySummary.roiPercentFormatted} · Drawdown:{' '}
                {formatUnsignedBrlFromCents(activeReport.strategySummary.maxDrawdownCents)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Faixas Premiadas (4 / 5 / 6)
              </p>
              <p className="text-base font-bold font-mono text-slate-900 dark:text-emerald-100 mt-1">
                {activeReport.strategySummary.quadraCount}Q ·{' '}
                {activeReport.strategySummary.quinaCount}Qi ·{' '}
                {activeReport.strategySummary.senaCount}S
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Média de acertos/jogo: {activeReport.strategySummary.averageHitsPerGame.toFixed(4)}
              </p>
            </div>
          </div>

          {/* Comparativo Estratégia vs. Baseline Aleatório Uniforme */}
          <div className="rounded-2xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
                  Comparativo Lado a Lado: Estratégia Causal vs. Baseline Aleatório Uniforme
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Seed: {activeReport.config.seed}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Indicador</th>
                    <th className="py-2 px-3 font-semibold text-emerald-700 dark:text-emerald-300">
                      {activeReport.strategySummary.label}
                    </th>
                    <th className="py-2 px-3 font-semibold text-sky-700 dark:text-sky-300">
                      {activeReport.baselineSummary.label}
                    </th>
                    <th className="py-2 pl-3 font-semibold">Diferença (Est. - Base.)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Custo Acumulado
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(activeReport.strategySummary.totalCostCents)}
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(activeReport.baselineSummary.totalCostCents)}
                    </td>
                    <td className="py-2 pl-3 text-slate-500">Idêntico (mesmo orçamento)</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Retorno Bruto Simulado
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(
                        activeReport.strategySummary.totalGrossReturnCents
                      )}
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(
                        activeReport.baselineSummary.totalGrossReturnCents
                      )}
                    </td>
                    <td className="py-2 pl-3">
                      {formatSignedBrlFromCents(
                        activeReport.strategySummary.totalGrossReturnCents -
                          activeReport.baselineSummary.totalGrossReturnCents
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Saldo Líquido
                    </td>
                    <td className="py-2 px-3">
                      {formatSignedBrlFromCents(activeReport.strategySummary.netBalanceCents)}
                    </td>
                    <td className="py-2 px-3">
                      {formatSignedBrlFromCents(activeReport.baselineSummary.netBalanceCents)}
                    </td>
                    <td className="py-2 pl-3">
                      {formatSignedBrlFromCents(activeReport.deltaComparison.netBalanceDiffCents)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      ROI Percentual
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.strategySummary.roiPercentFormatted}
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.baselineSummary.roiPercentFormatted}
                    </td>
                    <td className="py-2 pl-3">
                      {activeReport.deltaComparison.roiDiffPercent >= 0 ? '+' : ''}
                      {activeReport.deltaComparison.roiDiffPercent.toFixed(2).replace('.', ',')} p.p.
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Drawdown Máximo
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(activeReport.strategySummary.maxDrawdownCents)}
                    </td>
                    <td className="py-2 px-3">
                      {formatUnsignedBrlFromCents(activeReport.baselineSummary.maxDrawdownCents)}
                    </td>
                    <td className="py-2 pl-3">
                      {formatSignedBrlFromCents(
                        activeReport.strategySummary.maxDrawdownCents -
                          activeReport.baselineSummary.maxDrawdownCents
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Quadra / Quina / Sena
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.strategySummary.quadraCount} /{' '}
                      {activeReport.strategySummary.quinaCount} /{' '}
                      {activeReport.strategySummary.senaCount}
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.baselineSummary.quadraCount} /{' '}
                      {activeReport.baselineSummary.quinaCount} /{' '}
                      {activeReport.baselineSummary.senaCount}
                    </td>
                    <td className="py-2 pl-3">
                      {activeReport.deltaComparison.quadraDiff >= 0 ? '+' : ''}
                      {activeReport.deltaComparison.quadraDiff}Q /{' '}
                      {activeReport.deltaComparison.quinaDiff >= 0 ? '+' : ''}
                      {activeReport.deltaComparison.quinaDiff}Qi /{' '}
                      {activeReport.deltaComparison.senaDiff >= 0 ? '+' : ''}
                      {activeReport.deltaComparison.senaDiff}S
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-sans text-slate-700 dark:text-slate-300">
                      Média de Acertos / Jogo
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.strategySummary.averageHitsPerGame.toFixed(4)}
                    </td>
                    <td className="py-2 px-3">
                      {activeReport.baselineSummary.averageHitsPerGame.toFixed(4)}
                    </td>
                    <td className="py-2 pl-3">
                      {activeReport.deltaComparison.averageHitsDiff >= 0 ? '+' : ''}
                      {activeReport.deltaComparison.averageHitsDiff.toFixed(4)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
              {activeReport.deltaComparison.interpretationNote}
            </p>
          </div>

          {/* Distribuição de Acertos 0 a 6 */}
          <div className="rounded-2xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
              Distribuição de Acertos por Faixa (0 a 6 Dezenas)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
              {extractHitBucketArray(activeReport.strategySummary.hitsDistribution).map(
                (bucket, idx) => {
                  const baseBucket = extractHitBucketArray(
                    activeReport.baselineSummary.hitsDistribution
                  )[idx];
                  const isPrizeTier = bucket.hits >= 4;
                  const stratRate =
                    activeReport.strategySummary.totalGamesGenerated > 0
                      ? ((bucket.count / activeReport.strategySummary.totalGamesGenerated) * 100).toFixed(1)
                      : '0.0';
                  const baseRate =
                    activeReport.baselineSummary.totalGamesGenerated > 0
                      ? ((baseBucket.count / activeReport.baselineSummary.totalGamesGenerated) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <div
                      key={bucket.hits}
                      className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                        isPrizeTier
                          ? 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>
                          {bucket.hits}{' '}
                          {bucket.hits === 4
                            ? '(Quadra)'
                            : bucket.hits === 5
                            ? '(Quina)'
                            : bucket.hits === 6
                            ? '(Sena)'
                            : bucket.hits === 1
                            ? 'acerto'
                            : 'acertos'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] space-y-0.5">
                        <div className="text-emerald-700 dark:text-emerald-300">
                          Est.: <strong>{bucket.count}</strong> ({stratRate}%)
                        </div>
                        <div className="text-sky-700 dark:text-sky-300">
                          Base.: <strong>{baseBucket.count}</strong> ({baseRate}%)
                        </div>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {/* Auditoria Passo a Passo por Concurso */}
          <div className="rounded-2xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
                Auditoria Causal Passo a Passo ({activeReport.steps.length} concursos)
              </h3>
              {activeReport.steps.length > 10 && (
                <button
                  type="button"
                  onClick={() => setShowAllSteps((prev) => !prev)}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  {showAllSteps
                    ? 'Mostrar primeiros 10 passos'
                    : `Exibir todos os ${activeReport.steps.length} passos`}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {visibleSteps.map((step) => {
                const isExpanded = expandedStepContest === step.contestNumber;
                return (
                  <div
                    key={step.contestNumber}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedStepContest(isExpanded ? null : step.contestNumber)
                      }
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-left text-xs cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="font-bold font-mono text-slate-900 dark:text-emerald-100">
                          Concurso #{step.contestNumber}
                        </span>
                        <span className="text-slate-500 font-mono text-[11px]">
                          ({step.drawDate})
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                          Cutoff H_(t-1) = #{step.cutoffContestNumber} ({step.trainingContestsCount}{' '}
                          conc.)
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <span>
                          Oficial:{' '}
                          {step.officialNumbers
                            .map((n) => String(n).padStart(2, '0'))
                            .join('-')}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="p-3.5 space-y-3 text-xs bg-white dark:bg-[#111A15]">
                        <div className="text-[11px] font-mono text-slate-500 break-all">
                          Janela causal: #{step.trainingWindowStartContest}..#
                          {step.trainingWindowEndContest} · causalWindowSha256:{' '}
                          {step.causalWindowSha256}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <p className="font-bold text-emerald-700 dark:text-emerald-300">
                              Jogos da Estratégia ({step.strategyGames.length})
                            </p>
                            {step.strategyGames.map((g) => (
                              <div
                                key={g.gameIndex}
                                className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono text-[11px]"
                              >
                                <span>
                                  #{g.gameIndex}: {g.canonicalKey}
                                </span>
                                <span
                                  className={
                                    g.hitCount >= 4
                                      ? 'font-bold text-amber-500'
                                      : 'text-slate-500'
                                  }
                                >
                                  {g.hitCount} acerto(s)
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="space-y-1.5">
                            <p className="font-bold text-sky-700 dark:text-sky-300">
                              Jogos do Baseline Uniforme ({step.baselineGames.length})
                            </p>
                            {step.baselineGames.map((g) => (
                              <div
                                key={g.gameIndex}
                                className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono text-[11px]"
                              >
                                <span>
                                  #{g.gameIndex}: {g.canonicalKey}
                                </span>
                                <span
                                  className={
                                    g.hitCount >= 4
                                      ? 'font-bold text-amber-500'
                                      : 'text-slate-500'
                                  }
                                >
                                  {g.hitCount} acerto(s)
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Histórico Isolado de Simulações do Usuário */}
      <div className="rounded-2xl border border-slate-200 dark:border-emerald-950 bg-white dark:bg-[#111A15] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-100">
              Meu Histórico de Simulações ({historyItems.length})
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Isolado por UID autenticado (HMAC-SHA256)
          </span>
        </div>

        {loadingHistory ? (
          <p className="text-xs text-slate-500">Carregando histórico de simulações...</p>
        ) : historyItems.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma simulação salva ainda para sua conta. Execute uma simulação acima para registrar
            o relatório auditável.
          </p>
        ) : (
          <div className="space-y-2">
            {historyItems.map((item) => {
              const isSelected = activeReport?.simulationId === item.simulationId;
              return (
                <button
                  key={item.simulationId}
                  type="button"
                  onClick={() => void handleOpenHistoryReport(item.simulationId)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-emerald-100">
                      Concursos #{item.startContest} → #{item.endContest} ({item.totalContestsSimulated}{' '}
                      conc.) · {item.strategy} · {item.windowMode}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Seed: {item.seed} · Hash: {item.reportSha256.slice(0, 16)}... ·{' '}
                      {item.createdAtUtc.slice(0, 19).replace('T', ' ')} UTC
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono shrink-0">
                    <span className="text-emerald-700 dark:text-emerald-300">
                      Est: {item.strategyRoiPercent.toFixed(1)}%
                    </span>
                    <span className="text-sky-700 dark:text-sky-300">
                      Base: {item.baselineRoiPercent.toFixed(1)}%
                    </span>
                    <span className="text-slate-500">
                      {item.strategyQuadraCount}Q/{item.strategyQuinaCount}Qi/{item.strategySenaCount}S
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
