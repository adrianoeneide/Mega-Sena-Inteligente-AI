/**
 * MÓDULO 5: PRESENTATION — Interface Completa do Motor Estatístico (Seção 15 e 16 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Contempla as 5 sub-áreas obrigatórias da Seção 15:
 * 1. Visão Geral & Classificação (Quentes, Intermediárias e Frias + Destaques do Histórico Oficial)
 * 2. Frequência das Dezenas (01 a 60 + Comparação Multi-Janela Todo Histórico / 200 / 100 / 50)
 * 3. Atrasos e Intervalos (01 a 60 + Última ocorrência, atraso atual, máximo, mínimo, média e mediana)
 * 4. Distribuições Estruturais (Pares/Ímpares, Faixas 01-10..51-60, Soma das Dezenas e Sequências/Distâncias)
 * 5. Coocorrências de Pares e Trincas (Paginada + Filtro por Dezena 01..60)
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Filter,
  Flame,
  GitCommitHorizontal,
  Hash,
  Info,
  Layers,
  RefreshCw,
  Scale,
  Snowflake,
  Sparkles,
} from 'lucide-react';
import { NumberCategory } from '../../core/AppConfig';
import type { StatisticalSummaryEndpointResponse } from '../../application/statistics/GetStatisticalAnalysis';
import type {
  ClassificationAnalysisResult,
  CoOccurrenceAnalysisResult,
  DelayAnalysisResult,
  DistributionsAnalysisResult,
  FrequencyAnalysisResult,
  MultiWindowNumberFrequencyComparison,
  ScientificStatementStructure,
  SequencesAnalysisResult,
  StatisticalWindowParam,
  SumAnalysisResult,
} from '../../domain/statistics/StatisticalModels';

export type StatisticsSubTab =
  | 'OVERVIEW_CLASSIFICATION'
  | 'FREQUENCIES'
  | 'DELAYS'
  | 'DISTRIBUTIONS'
  | 'CO_OCCURRENCES';

export interface Phase4StatisticsScreenProps {
  readonly isDark: boolean;
  readonly onOpenOfficialHistoryOverlay?: () => void;
  readonly historyRevision?: number;
  readonly isSyncingCaixa?: boolean;
  readonly onSyncCaixa?: () => void;
}

const WINDOW_OPTIONS: ReadonlyArray<{
  readonly value: StatisticalWindowParam;
  readonly label: string;
  readonly shortLabel: string;
}> = [
  { value: 'all', label: 'Todo o Histórico Oficial', shortLabel: 'Histórico Completo' },
  { value: '200', label: 'Últimos 200 Concursos', shortLabel: 'Últimos 200' },
  { value: '100', label: 'Últimos 100 Concursos', shortLabel: 'Últimos 100' },
  { value: '50', label: 'Últimos 50 Concursos', shortLabel: 'Últimos 50' },
];

const ScientificBox: React.FC<{
  readonly title: string;
  readonly statement: ScientificStatementStructure;
  readonly isDark: boolean;
}> = ({ title, statement, isDark }) => (
  <section
    aria-label={`Rigor científico: ${title}`}
    className={`rounded-xl border p-4 text-xs leading-relaxed ${
      isDark
        ? 'bg-slate-900/90 border-slate-800 text-slate-300'
        : 'bg-slate-50 border-slate-200 text-slate-700'
    }`}
  >
    <div className="flex items-center gap-2 mb-2.5">
      <BookOpen className="w-4 h-4 text-emerald-500 shrink-0" />
      <h4 className="font-bold uppercase tracking-wider text-[11px] text-emerald-500">
        Separação Científica Obrigatória — {title}
      </h4>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
      <div
        className={`p-2.5 rounded-lg border ${
          isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-500 mb-1">
          1. Fato Observado
        </div>
        <p className="text-[11px]">{statement.observedFact}</p>
      </div>
      <div
        className={`p-2.5 rounded-lg border ${
          isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400 mb-1">
          2. Indicador Estatístico
        </div>
        <p className="text-[11px]">{statement.statisticalIndicator}</p>
      </div>
      <div
        className={`p-2.5 rounded-lg border ${
          isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
          3. Interpretação
        </div>
        <p className="text-[11px]">{statement.interpretation}</p>
      </div>
      <div
        className={`p-2.5 rounded-lg border ${
          isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 mb-1">
          4. Hipótese Matemática
        </div>
        <p className="text-[11px]">{statement.hypothesis}</p>
      </div>
      <div
        className={`p-2.5 rounded-lg border ${
          isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="text-[10px] font-bold uppercase tracking-wider text-rose-400 mb-1">
          5. Limitação Analítica
        </div>
        <p className="text-[11px]">{statement.limitation}</p>
      </div>
    </div>
  </section>
);

export const Phase4StatisticsScreen: React.FC<Phase4StatisticsScreenProps> = ({
  isDark,
  onOpenOfficialHistoryOverlay,
  historyRevision = 0,
  isSyncingCaixa = false,
  onSyncCaixa,
}) => {
  const [selectedWindow, setSelectedWindow] = useState<StatisticalWindowParam>('all');
  const [activeSubTab, setActiveSubTab] = useState<StatisticsSubTab>('OVERVIEW_CLASSIFICATION');

  // Estados de carregamento e erro
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Dados dos endpoints da Fase 4
  const [summaryData, setSummaryData] = useState<StatisticalSummaryEndpointResponse | null>(null);
  const [frequenciesData, setFrequenciesData] = useState<FrequencyAnalysisResult | null>(null);
  const [multiWindowComparison, setMultiWindowComparison] = useState<
    readonly MultiWindowNumberFrequencyComparison[]
  >([]);
  const [classificationData, setClassificationData] =
    useState<ClassificationAnalysisResult | null>(null);
  const [delaysData, setDelaysData] = useState<DelayAnalysisResult | null>(null);
  const [distributionsData, setDistributionsData] =
    useState<DistributionsAnalysisResult | null>(null);
  const [sumsData, setSumsData] = useState<SumAnalysisResult | null>(null);
  const [sequencesData, setSequencesData] = useState<SequencesAnalysisResult | null>(null);

  // Estado específico para Coocorrências paginadas (Seção 11)
  const [coOccurrenceType, setCoOccurrenceType] = useState<'pair' | 'triplet'>('pair');
  const [coOccurrencePage, setCoOccurrencePage] = useState<number>(1);
  const [coOccurrenceNumberFilter, setCoOccurrenceNumberFilter] = useState<string>('');
  const [coOccurrenceResult, setCoOccurrenceResult] =
    useState<CoOccurrenceAnalysisResult | null>(null);
  const [isCoOccurrenceLoading, setIsCoOccurrenceLoading] = useState<boolean>(false);

  // Ordenação e filtros nas tabelas de Frequência e Atraso
  const [freqSortBy, setFreqSortBy] = useState<'number' | 'occurrencesDesc' | 'occurrencesAsc'>(
    'number'
  );
  const [delaySortBy, setDelaySortBy] = useState<'currentDelayDesc' | 'maxGapDesc' | 'number'>(
    'currentDelayDesc'
  );
  const [selectedNumberInspect, setSelectedNumberInspect] = useState<number>(10);
  const [showTechnicalAudit, setShowTechnicalAudit] = useState<boolean>(false);

  const loadCoreStatistics = useCallback(async (win: StatisticalWindowParam) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [
        summaryRes,
        freqRes,
        classRes,
        delaysRes,
        distRes,
        sumsRes,
        seqRes,
      ] = await Promise.all([
        fetch(`/api/statistics/summary?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/frequencies?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/classification?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/delays?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/distributions?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/sums?window=${win}`, { cache: 'no-store' }),
        fetch(`/api/statistics/sequences?window=${win}`, { cache: 'no-store' }),
      ]);

      if (
        !summaryRes.ok ||
        !freqRes.ok ||
        !classRes.ok ||
        !delaysRes.ok ||
        !distRes.ok ||
        !sumsRes.ok ||
        !seqRes.ok
      ) {
        throw new Error('Falha ao consultar os endpoints estatísticos oficiais (/api/statistics/*).');
      }

      const [
        summaryJson,
        freqJson,
        classJson,
        delaysJson,
        distJson,
        sumsJson,
        seqJson,
      ] = await Promise.all([
        summaryRes.json(),
        freqRes.json(),
        classRes.json(),
        delaysRes.json(),
        distRes.json(),
        sumsRes.json(),
        seqRes.json(),
      ]);

      setSummaryData(summaryJson);
      setFrequenciesData(freqJson.analysis);
      setMultiWindowComparison(freqJson.multiWindowComparison ?? []);
      setClassificationData(classJson.analysis);
      setDelaysData(delaysJson.analysis);
      setDistributionsData(distJson.analysis);
      setSumsData(sumsJson.analysis);
      setSequencesData(seqJson.analysis);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro inesperado ao carregar o motor estatístico.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadCoOccurrences = useCallback(
    async (
      win: StatisticalWindowParam,
      tupleType: 'pair' | 'triplet',
      page: number,
      containsNumStr: string
    ) => {
      setIsCoOccurrenceLoading(true);
      try {
        const params = new URLSearchParams({
          window: win,
          type: tupleType,
          page: String(page),
          pageSize: '20',
        });
        const trimmed = containsNumStr.trim();
        if (trimmed !== '') {
          const parsed = Number(trimmed);
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 60) {
            params.set('containsNumber', String(parsed));
          }
        }
        const res = await fetch(`/api/statistics/co-occurrences?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error('Erro ao consultar coocorrências.');
        }
        const data = await res.json();
        setCoOccurrenceResult(data.analysis);
      } catch {
        // Mantém estado anterior seguro
      } finally {
        setIsCoOccurrenceLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadCoreStatistics(selectedWindow);
  }, [selectedWindow, historyRevision, loadCoreStatistics]);

  useEffect(() => {
    void loadCoOccurrences(
      selectedWindow,
      coOccurrenceType,
      coOccurrencePage,
      coOccurrenceNumberFilter
    );
  }, [
    selectedWindow,
    coOccurrenceType,
    coOccurrencePage,
    coOccurrenceNumberFilter,
    historyRevision,
    loadCoOccurrences,
  ]);

  const sortedFrequencyItems = useMemo(() => {
    if (!frequenciesData) return [];
    const copy = [...frequenciesData.items];
    if (freqSortBy === 'occurrencesDesc') {
      return copy.sort((a, b) => b.occurrences - a.occurrences || a.number - b.number);
    }
    if (freqSortBy === 'occurrencesAsc') {
      return copy.sort((a, b) => a.occurrences - b.occurrences || a.number - b.number);
    }
    return copy.sort((a, b) => a.number - b.number);
  }, [frequenciesData, freqSortBy]);

  const sortedDelayItems = useMemo(() => {
    if (!delaysData) return [];
    const copy = [...delaysData.items];
    if (delaySortBy === 'currentDelayDesc') {
      return copy.sort(
        (a, b) => b.currentDelayContests - a.currentDelayContests || a.number - b.number
      );
    }
    if (delaySortBy === 'maxGapDesc') {
      return copy.sort(
        (a, b) => b.maxHistoricalGapContests - a.maxHistoricalGapContests || a.number - b.number
      );
    }
    return copy.sort((a, b) => a.number - b.number);
  }, [delaysData, delaySortBy]);

  const inspectedClassificationItem = useMemo(() => {
    if (!classificationData) return null;
    return (
      classificationData.items.find((item) => item.number === selectedNumberInspect) ??
      classificationData.items[0] ??
      null
    );
  }, [classificationData, selectedNumberInspect]);

  const cardClass = isDark
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-xs';
  const subCardClass = isDark
    ? 'bg-slate-950/70 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const mutedTextClass = isDark ? 'text-slate-400' : 'text-slate-600';

  if (isLoading && !summaryData) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`rounded-2xl border p-8 text-center space-y-3 ${cardClass}`}
      >
        <RefreshCw className="w-8 h-8 text-emerald-500 animate-spin mx-auto" />
        <h2 className="text-base font-bold">
          Calculando Análise Estatística Oficial...
        </h2>
        <p className={`text-xs max-w-md mx-auto ${mutedTextClass}`}>
          Processando determinísticamente os concursos validados da CAIXA nas janelas Todo o
          Histórico, 200, 100 e 50 concursos.
        </p>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className={`rounded-2xl border p-6 space-y-4 ${
          isDark
            ? 'bg-rose-950/30 border-rose-800/70 text-rose-200'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-rose-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-bold">Erro ao Carregar Motor Estatístico</h2>
            <p className="text-xs">{errorMessage}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadCoreStatistics(selectedWindow)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Tentar Novamente
        </button>
      </div>
    );
  }

  if (!summaryData || summaryData.totalContestsAnalyzed === 0) {
    return (
      <div className={`rounded-2xl border p-6 text-center space-y-3 ${cardClass}`}>
        <AlertTriangle className="w-7 h-7 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold">Histórico Oficial Vazio para Análise</h2>
        <p className={`text-xs max-w-md mx-auto ${mutedTextClass}`}>
          Nenhum concurso validado foi localizado na janela selecionada.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" aria-label="Motor Estatístico Oficial">
      {/* CABEÇALHO DO MOTOR ESTATÍSTICO + SELETOR DE JANELA TEMPORAL */}
      <div className={`rounded-2xl border p-5 ${cardClass}`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className={`flex flex-wrap items-center gap-2 text-xs font-mono ${mutedTextClass}`}>
              <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Motor Estatístico Determinístico
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Concursos #{summaryData.firstContestNumber} a #{summaryData.lastContestNumber} ({summaryData.totalContestsAnalyzed.toLocaleString('pt-BR')})
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
              Análise Estatística — Resultados Oficiais CAIXA
            </h2>
            {summaryData.latestContestRecord && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <p className={`text-xs font-mono tabular-nums ${mutedTextClass}`}>
                  Último concurso: #{summaryData.latestContestRecord.contestNumber} (
                  {summaryData.latestContestRecord.drawDate}) • Dezenas:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {summaryData.latestContestRecord.numbers
                      .map((n) => String(n).padStart(2, '0'))
                      .join(' • ')}
                  </strong>
                </p>
                {onSyncCaixa && (
                  <button
                    type="button"
                    disabled={isSyncingCaixa}
                    onClick={onSyncCaixa}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                      isDark
                        ? 'bg-slate-950/70 border-emerald-800/60 text-emerald-300 hover:bg-emerald-950/70'
                        : 'bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    <RefreshCw
                      className={`w-3 h-3 shrink-0 ${isSyncingCaixa ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isSyncingCaixa ? 'Sincronizando...' : 'Sincronizar Caixa'}</span>
                  </button>
                )}
              </div>
            )}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowTechnicalAudit((prev) => !prev)}
                aria-expanded={showTechnicalAudit}
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium hover:text-emerald-500 transition-colors cursor-pointer ${mutedTextClass}`}
              >
                <span>Auditoria &amp; Parâmetros Técnicos</span>
                {showTechnicalAudit ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              {showTechnicalAudit && (
                <div
                  className={`mt-2 p-3 rounded-xl border text-[11px] font-mono space-y-1 ${subCardClass}`}
                >
                  <div>
                    Engine v{summaryData.engineVersion} · Snapshot ID: {summaryData.snapshotId}
                  </div>
                  <div>
                    SHA-256 de entrada: {summaryData.inputHistoryHash.slice(0, 24)}…
                  </div>
                  {summaryData.latestContestRecord && (
                    <div>
                      Ordem do sorteio:{' '}
                      {summaryData.latestContestRecord.drawOrder
                        .map((n) => String(n).padStart(2, '0'))
                        .join(', ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Seletor de Janela: all | 200 | 100 | 50 */}
          <div className="flex flex-col sm:items-end gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">
              Janela de Recorte Analítico
            </label>
            <div
              role="group"
              aria-label="Selecionar janela de concursos"
              className={`inline-flex flex-wrap gap-1 p-1 rounded-xl border ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {WINDOW_OPTIONS.map((opt) => {
                const active = selectedWindow === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setSelectedWindow(opt.value);
                      setCoOccurrencePage(1);
                    }}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : isDark
                          ? 'text-slate-300 hover:bg-slate-800'
                          : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* BARRA DE INVARIANTES MATEMÁTICOS EXATOS */}
        <div
          className={`mt-4 pt-3 border-t grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className={`p-2 rounded-lg border ${subCardClass}`}>
            <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
              Espaço Amostral C(60,6)
            </span>
            <span className="font-mono font-bold text-emerald-500">50.063.860 jogos</span>
          </div>
          <div className={`p-2 rounded-lg border ${subCardClass}`}>
            <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
              Prob. Jogo Simples (6 dez.)
            </span>
            <span className="font-mono font-bold">1 / 50.063.860</span>
          </div>
          <div className={`p-2 rounded-lg border ${subCardClass}`}>
            <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
              Prob. Marginal Dezena
            </span>
            <span className="font-mono font-bold">6 / 60 = 10,00%</span>
          </div>
          <div className={`p-2 rounded-lg border ${subCardClass}`}>
            <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
              Prob. Par C(58,4)/C(60,6)
            </span>
            <span className="font-mono font-bold">1 / 118 (0,8475%)</span>
          </div>
          <div className={`p-2 rounded-lg border col-span-2 sm:col-span-1 ${subCardClass}`}>
            <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
              Prob. Trinca C(57,3)/C(60,6)
            </span>
            <span className="font-mono font-bold">1 / 1.711 (0,0584%)</span>
          </div>
        </div>
      </div>

      {/* NAVEGAÇÃO ENTRE AS 5 SUB-TELAS DA FASE 4 (Seção 15) */}
      <nav
        aria-label="Sub-telas do motor estatístico"
        className={`rounded-xl border p-1.5 flex flex-wrap gap-1.5 ${cardClass}`}
      >
        {[
          {
            id: 'OVERVIEW_CLASSIFICATION' as const,
            label: '1. Painel & Classificação (Q/I/F)',
            icon: Sparkles,
          },
          {
            id: 'FREQUENCIES' as const,
            label: '2. Frequências (01 a 60)',
            icon: BarChart3,
          },
          {
            id: 'DELAYS' as const,
            label: '3. Atrasos e Intervalos',
            icon: Clock,
          },
          {
            id: 'DISTRIBUTIONS' as const,
            label: '4. Pares, Faixas, Soma e Sequências',
            icon: Layers,
          },
          {
            id: 'CO_OCCURRENCES' as const,
            label: '5. Coocorrências (Pares e Trincas)',
            icon: GitCommitHorizontal,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 min-w-[165px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800/80'
                    : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* =====================================================================
          ABA 1: PAINEL GERAL & CLASSIFICAÇÃO ESTATÍSTICA (QUENTE / INTERMEDIÁRIA / FRIA)
         ===================================================================== */}
      {activeSubTab === 'OVERVIEW_CLASSIFICATION' && classificationData && (
        <div className="space-y-5">
          {/* Cards de Destaques Executivos */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className={`rounded-xl border p-4 ${cardClass}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[11px] font-bold uppercase ${mutedTextClass}`}>
                  Mais Frequentes ({selectedWindow === 'all' ? 'Histórico' : `Últ. ${selectedWindow}`})
                </span>
                <Flame className="w-4 h-4 text-amber-500" />
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {summaryData.highlights.top5MostFrequentNumbers.map((item) => (
                  <div
                    key={item.number}
                    className={`px-2 py-1 rounded-lg border text-xs font-mono ${subCardClass}`}
                  >
                    <span className="font-bold text-emerald-500">{item.formattedNumber}</span>:{' '}
                    <span>{item.occurrences}x</span>{' '}
                    <span className="text-[10px] opacity-75">
                      ({item.percentageFrequency.toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-xl border p-4 ${cardClass}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[11px] font-bold uppercase ${mutedTextClass}`}>
                  Menos Frequentes ({selectedWindow === 'all' ? 'Histórico' : `Últ. ${selectedWindow}`})
                </span>
                <Snowflake className="w-4 h-4 text-sky-400" />
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {summaryData.highlights.top5LeastFrequentNumbers.map((item) => (
                  <div
                    key={item.number}
                    className={`px-2 py-1 rounded-lg border text-xs font-mono ${subCardClass}`}
                  >
                    <span className="font-bold text-sky-400">{item.formattedNumber}</span>:{' '}
                    <span>{item.occurrences}x</span>{' '}
                    <span className="text-[10px] opacity-75">
                      ({item.percentageFrequency.toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-xl border p-4 ${cardClass}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[11px] font-bold uppercase ${mutedTextClass}`}>
                  Maiores Atrasos Atuais
                </span>
                <Clock className="w-4 h-4 text-rose-400" />
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {summaryData.highlights.top5MostDelayedNumbers.map((item) => (
                  <div
                    key={item.number}
                    className={`px-2 py-1 rounded-lg border text-xs font-mono ${subCardClass}`}
                  >
                    <span className="font-bold text-rose-400">{item.formattedNumber}</span>:{' '}
                    <span>{item.currentDelayContests} conc.</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-xl border p-4 ${cardClass}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[11px] font-bold uppercase ${mutedTextClass}`}>
                  Soma & Paridade Modal
                </span>
                <Scale className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className={mutedTextClass}>Média da Soma:</span>
                  <span className="font-mono font-bold">
                    {summaryData.highlights.sumSummary.mean.toFixed(2)} (Teórica: 183,00)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className={mutedTextClass}>Paridade Modal:</span>
                  <span className="font-mono font-bold">
                    {summaryData.highlights.parityMostFrequent?.label ?? '-'} (
                    {summaryData.highlights.parityMostFrequent?.observedPercentage.toFixed(1)}%)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className={mutedTextClass}>Sem Consecutivas:</span>
                  <span className="font-mono font-bold">
                    {summaryData.highlights.sequencesNoConsecutivePercent.toFixed(2)}% (Teór.: 57,91%)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Seção 5: Classificação Estatística QUENTE / INTERMEDIÁRIA / FRIA */}
          <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-500" />
                  Classificação Estatística — 20 Quentes, 20 Intermediárias e 20 Frias
                </h3>
                <p className={`text-xs mt-0.5 ${mutedTextClass}`}>
                  {classificationData.methodology.formulaDescription}
                </p>
                {showTechnicalAudit && (
                  <div className={`text-[11px] font-mono mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 ${mutedTextClass}`}>
                    <span>Classificador: v{classificationData.methodology.classifierVersion}</span>
                    <span>·</span>
                    <span>Algoritmo: {classificationData.methodology.algorithmId}</span>
                    <span>·</span>
                    <span>Hash Parâmetros: {classificationData.methodology.parameterHash.slice(0, 16)}...</span>
                    <span>·</span>
                    <span>Snapshot: {summaryData.snapshotId}</span>
                  </div>
                )}
              </div>
              {onOpenOfficialHistoryOverlay && (
                <button
                  type="button"
                  onClick={onOpenOfficialHistoryOverlay}
                  className="self-start md:self-auto px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                >
                  Inspecionar Concursos Oficiais
                </button>
              )}
            </div>

            {/* Resumo dos 3 Tercis */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                    <Flame className="w-4 h-4" />
                    QUENTES (Ranks 1 a 20)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-400">
                    {classificationData.hotNumbers.length} dezenas
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {classificationData.hotNumbers.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSelectedNumberInspect(n)}
                      className={`px-2 py-0.5 rounded text-xs font-mono font-bold border cursor-pointer ${
                        selectedNumberInspect === n
                          ? 'ring-2 ring-amber-400 bg-amber-500 text-slate-950 border-amber-300'
                          : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      }`}
                    >
                      {String(n).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>

              <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <Scale className="w-4 h-4" />
                    INTERMEDIÁRIAS (Ranks 21 a 40)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                    {classificationData.intermediateNumbers.length} dezenas
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {classificationData.intermediateNumbers.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSelectedNumberInspect(n)}
                      className={`px-2 py-0.5 rounded text-xs font-mono font-bold border cursor-pointer ${
                        selectedNumberInspect === n
                          ? 'ring-2 ring-emerald-400 bg-emerald-500 text-slate-950 border-emerald-300'
                          : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      }`}
                    >
                      {String(n).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>

              <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                    <Snowflake className="w-4 h-4" />
                    FRIAS (Ranks 41 a 60)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">
                    {classificationData.coldNumbers.length} dezenas
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {classificationData.coldNumbers.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSelectedNumberInspect(n)}
                      className={`px-2 py-0.5 rounded text-xs font-mono font-bold border cursor-pointer ${
                        selectedNumberInspect === n
                          ? 'ring-2 ring-sky-400 bg-sky-500 text-slate-950 border-sky-300'
                          : 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                      }`}
                    >
                      {String(n).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Matriz Interativa 60 Dezenas + Inspetor de Justificativa Auditável */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">
                    Matriz Completa das 60 Dezenas (Clique em uma dezena para auditar o cálculo):
                  </span>
                  <span className={mutedTextClass}>Nenhuma dezena é excluída do universo</span>
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                  {classificationData.items.map((item) => {
                    const isSelected = item.number === selectedNumberInspect;
                    const badgeColor =
                      item.category === NumberCategory.QUENTE
                        ? isDark
                          ? 'bg-amber-950/70 border-amber-600/60 text-amber-200'
                          : 'bg-amber-50 border-amber-400 text-amber-950'
                        : item.category === NumberCategory.INTERMEDIARIA
                          ? isDark
                            ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200'
                            : 'bg-emerald-50 border-emerald-400 text-emerald-950'
                          : isDark
                            ? 'bg-sky-950/60 border-sky-600/60 text-sky-200'
                            : 'bg-sky-50 border-sky-400 text-sky-950';
                    const shortCat =
                      item.category === NumberCategory.QUENTE
                        ? 'Q'
                        : item.category === NumberCategory.INTERMEDIARIA
                          ? 'I'
                          : 'F';

                    return (
                      <button
                        key={item.number}
                        type="button"
                        onClick={() => setSelectedNumberInspect(item.number)}
                        aria-label={`Dezena ${item.formattedNumber}, categoria ${item.category}, rank ${item.rankPosition}`}
                        className={`p-1.5 rounded-lg border flex flex-col items-center justify-center transition-transform cursor-pointer ${badgeColor} ${
                          isSelected ? 'ring-2 ring-emerald-400 scale-105' : 'hover:opacity-90'
                        }`}
                      >
                        <span className="font-mono text-xs font-bold">{item.formattedNumber}</span>
                        <span className="text-[9px] font-bold uppercase opacity-80">
                          {shortCat} • #{item.rankPosition}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Painel Lateral de Auditoria Matemática da Dezena Selecionada */}
              {inspectedClassificationItem && (
                <div className={`lg:col-span-5 rounded-xl border p-4 space-y-3 ${subCardClass}`}>
                  <div className="flex items-center justify-between border-b pb-2.5 border-slate-700/40">
                    <div>
                      <span className={`text-[10px] uppercase font-bold ${mutedTextClass}`}>
                        Auditoria Individual da Dezena
                      </span>
                      <h4 className="text-base font-bold font-mono">
                        Dezena {inspectedClassificationItem.formattedNumber} —{' '}
                        <span
                          className={
                            inspectedClassificationItem.category === NumberCategory.QUENTE
                              ? 'text-amber-400'
                              : inspectedClassificationItem.category ===
                                  NumberCategory.INTERMEDIARIA
                                ? 'text-emerald-400'
                                : 'text-sky-400'
                          }
                        >
                          {inspectedClassificationItem.category}
                        </span>
                      </h4>
                    </div>
                    <div className="text-right font-mono">
                      <span className={`block text-[10px] ${mutedTextClass}`}>Rank Composto</span>
                      <span className="text-sm font-bold">
                        #{inspectedClassificationItem.rankPosition} / 60
                      </span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed">
                    {inspectedClassificationItem.explanationText}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <div
                      className={`p-2 rounded border ${
                        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] font-sans ${mutedTextClass}`}>
                        Histórico Total (peso {Math.round(classificationData.methodology.weights.allHistory * 100)}%)
                      </div>
                      <div className="font-bold">
                        F = {inspectedClassificationItem.justification.frequencyAll} (E ={' '}
                        {inspectedClassificationItem.justification.expectedAll.toFixed(1)})
                      </div>
                      <div className="text-[11px] text-emerald-400">
                        Z = {inspectedClassificationItem.justification.zScoreAll >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.zScoreAll.toFixed(3)}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded border ${
                        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] font-sans ${mutedTextClass}`}>
                        Últimos 200 (peso {Math.round(classificationData.methodology.weights.last200 * 100)}%)
                      </div>
                      <div className="font-bold">
                        F = {inspectedClassificationItem.justification.frequencyLast200} (Δ ={' '}
                        {inspectedClassificationItem.justification.diffLast200 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.diffLast200.toFixed(1)})
                      </div>
                      <div className="text-[11px] text-emerald-400">
                        Z ={' '}
                        {inspectedClassificationItem.justification.zScoreLast200 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.zScoreLast200.toFixed(3)}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded border ${
                        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] font-sans ${mutedTextClass}`}>
                        Últimos 100 (peso {Math.round(classificationData.methodology.weights.last100 * 100)}%)
                      </div>
                      <div className="font-bold">
                        F = {inspectedClassificationItem.justification.frequencyLast100} (Δ ={' '}
                        {inspectedClassificationItem.justification.diffLast100 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.diffLast100.toFixed(1)})
                      </div>
                      <div className="text-[11px] text-emerald-400">
                        Z ={' '}
                        {inspectedClassificationItem.justification.zScoreLast100 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.zScoreLast100.toFixed(3)}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded border ${
                        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className={`text-[10px] font-sans ${mutedTextClass}`}>
                        Últimos 50 (peso {Math.round(classificationData.methodology.weights.last50 * 100)}%)
                      </div>
                      <div className="font-bold">
                        F = {inspectedClassificationItem.justification.frequencyLast50} (Δ ={' '}
                        {inspectedClassificationItem.justification.diffLast50 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.diffLast50.toFixed(1)})
                      </div>
                      <div className="text-[11px] text-emerald-400">
                        Z = {inspectedClassificationItem.justification.zScoreLast50 >= 0 ? '+' : ''}
                        {inspectedClassificationItem.justification.zScoreLast50.toFixed(3)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className={mutedTextClass}>Escore Composto Ponderado (S_i):</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {inspectedClassificationItem.compositeScore >= 0 ? '+' : ''}
                      {inspectedClassificationItem.compositeScore.toFixed(4)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <ScientificBox
            title="Classificação Multi-Janela (Quente / Intermediária / Fria)"
            statement={classificationData.scientificSeparation}
            isDark={isDark}
          />
        </div>
      )}

      {/* =====================================================================
          ABA 2: MOTOR DE FREQUÊNCIA DAS DEZENAS (01 A 60) + MULTI-JANELA (Seção 4)
         ===================================================================== */}
      {activeSubTab === 'FREQUENCIES' && frequenciesData && (
        <div className="space-y-5">
          <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Frequência das Dezenas 01 a 60 — {frequenciesData.periodLabel}
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Frequência esperada por dezena sob modelo uniforme:{' '}
                  <strong className="font-mono">
                    E_i = {frequenciesData.expectedOccurrencesPerNumber.toFixed(2)} ocorrências (10,00%)
                  </strong>{' '}
                  • Mín: {frequenciesData.descriptiveStats.min} • Máx:{' '}
                  {frequenciesData.descriptiveStats.max} • Desvio-padrão:{' '}
                  {frequenciesData.descriptiveStats.standardDeviation.toFixed(2)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <ArrowDownUp className="w-4 h-4 text-emerald-500" />
                <select
                  aria-label="Ordenar tabela de frequências"
                  value={freqSortBy}
                  onChange={(e) =>
                    setFreqSortBy(
                      e.target.value as 'number' | 'occurrencesDesc' | 'occurrencesAsc'
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-slate-200'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  <option value="number">Ordenar por Dezena (01 → 60)</option>
                  <option value="occurrencesDesc">Maior Frequência (Mais sorteadas)</option>
                  <option value="occurrencesAsc">Menor Frequência (Menos sorteadas)</option>
                </select>
              </div>
            </div>

            {/* Aviso de Múltiplas Comparações e Hipótese Nula (Seção 12) */}
            <div
              className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${subCardClass}`}
            >
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {frequenciesData.hypothesisMetadata.nullHypothesisH0}
                </div>
                <p className={`text-[11px] ${mutedTextClass}`}>
                  {frequenciesData.hypothesisMetadata.multipleComparisonsWarning} (Estatística
                  Qui-Quadrado observada ={' '}
                  <span className="font-mono font-bold">
                    {frequenciesData.hypothesisMetadata.chiSquareGoodnessOfFitStat.toFixed(2)}
                  </span>{' '}
                  com {frequenciesData.hypothesisMetadata.degreesOfFreedom} graus de liberdade).
                </p>
              </div>
            </div>

            {/* Tabela Completa 60 Dezenas + Comparação Multi-Janela */}
            <div className="overflow-x-auto rounded-xl border border-slate-800/60">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className={`border-b text-[11px] uppercase tracking-wider ${
                      isDark
                        ? 'bg-slate-950 text-slate-400 border-slate-800'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    <th className="py-2.5 px-3">Dezena</th>
                    <th className="py-2.5 px-3">Ocorrências (F_i)</th>
                    <th className="py-2.5 px-3">Freq. % (P_i)</th>
                    <th className="py-2.5 px-3">Esperada (E_i)</th>
                    <th className="py-2.5 px-3">Diferença (F_i - E_i)</th>
                    <th className="py-2.5 px-3">Resíduo Z_i</th>
                    <th className="py-2.5 px-3">Hist. Completo</th>
                    <th className="py-2.5 px-3">Últ. 200</th>
                    <th className="py-2.5 px-3">Últ. 100</th>
                    <th className="py-2.5 px-3">Últ. 50</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {sortedFrequencyItems.map((item) => {
                    const mw = multiWindowComparison[item.number - 1];
                    const diffPositive = item.differenceObservedExpected >= 0;
                    return (
                      <tr
                        key={item.number}
                        className={
                          isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'
                        }
                      >
                        <td className="py-2 px-3 font-bold text-emerald-500">
                          {item.formattedNumber}
                        </td>
                        <td className="py-2 px-3 font-bold">{item.occurrences}</td>
                        <td className="py-2 px-3">{item.percentageFrequency.toFixed(2)}%</td>
                        <td className="py-2 px-3">{item.expectedOccurrences.toFixed(2)}</td>
                        <td
                          className={`py-2 px-3 font-bold ${
                            diffPositive ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {diffPositive ? '+' : ''}
                          {item.differenceObservedExpected.toFixed(2)}
                        </td>
                        <td className="py-2 px-3">
                          {item.standardizedResidualZ >= 0 ? '+' : ''}
                          {item.standardizedResidualZ.toFixed(2)}
                        </td>
                        <td className="py-2 px-3">
                          {mw ? `${mw.allHistory.occurrences} (${mw.allHistory.percentageFrequency.toFixed(1)}%)` : '-'}
                        </td>
                        <td className="py-2 px-3">
                          {mw ? `${mw.last200.occurrences} (${mw.last200.percentageFrequency.toFixed(1)}%)` : '-'}
                        </td>
                        <td className="py-2 px-3">
                          {mw ? `${mw.last100.occurrences} (${mw.last100.percentageFrequency.toFixed(1)}%)` : '-'}
                        </td>
                        <td className="py-2 px-3">
                          {mw ? `${mw.last50.occurrences} (${mw.last50.percentageFrequency.toFixed(1)}%)` : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <ScientificBox
            title="Frequência Histórica e Resíduos Padronizados"
            statement={frequenciesData.scientificSeparation}
            isDark={isDark}
          />
        </div>
      )}

      {/* =====================================================================
          ABA 3: ANÁLISE DE ATRASOS E INTERVALOS (01 A 60) (Seção 6)
         ===================================================================== */}
      {activeSubTab === 'DELAYS' && delaysData && (
        <div className="space-y-5">
          <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Atrasos e Intervalos entre Ocorrências (01 a 60)
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  {delaysData.intervalDefinitionNote}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <ArrowDownUp className="w-4 h-4 text-emerald-500" />
                <select
                  aria-label="Ordenar tabela de atrasos"
                  value={delaySortBy}
                  onChange={(e) =>
                    setDelaySortBy(
                      e.target.value as 'currentDelayDesc' | 'maxGapDesc' | 'number'
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    isDark
                      ? 'bg-slate-950 border-slate-700 text-slate-200'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  <option value="currentDelayDesc">Maior Atraso Atual</option>
                  <option value="maxGapDesc">Maior Intervalo Histórico (Gap Máximo)</option>
                  <option value="number">Ordenar por Dezena (01 → 60)</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800/60">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className={`border-b text-[11px] uppercase tracking-wider ${
                      isDark
                        ? 'bg-slate-950 text-slate-400 border-slate-800'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    <th className="py-2.5 px-3">Dezena</th>
                    <th className="py-2.5 px-3">Atraso Atual</th>
                    <th className="py-2.5 px-3">Último Concurso</th>
                    <th className="py-2.5 px-3">Data Últ. Sorteio</th>
                    <th className="py-2.5 px-3">Maior Gap Histórico</th>
                    <th className="py-2.5 px-3">Menor Gap</th>
                    <th className="py-2.5 px-3">Intervalo Médio</th>
                    <th className="py-2.5 px-3">Mediana dos Gaps</th>
                    <th className="py-2.5 px-3">Ocorrências na Janela</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {sortedDelayItems.map((item) => (
                    <tr
                      key={item.number}
                      className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}
                    >
                      <td className="py-2 px-3 font-bold text-emerald-500">
                        {item.formattedNumber}
                      </td>
                      <td className="py-2 px-3 font-bold text-rose-400">
                        {item.currentDelayContests} conc.
                      </td>
                      <td className="py-2 px-3">
                        {item.lastOccurrenceContestNumber !== null
                          ? `#${item.lastOccurrenceContestNumber}`
                          : 'Sem ocorr.'}
                      </td>
                      <td className="py-2 px-3">{item.lastOccurrenceDrawDate ?? '-'}</td>
                      <td className="py-2 px-3 font-bold">{item.maxHistoricalGapContests} conc.</td>
                      <td className="py-2 px-3">
                        {item.minHistoricalGapContests !== null
                          ? `${item.minHistoricalGapContests} conc.`
                          : 'N/A'}
                      </td>
                      <td className="py-2 px-3">
                        {item.meanGapContests !== null
                          ? `${item.meanGapContests.toFixed(2)} conc.`
                          : 'N/A'}
                      </td>
                      <td className="py-2 px-3">
                        {item.medianGapContests !== null
                          ? `${item.medianGapContests.toFixed(1)} conc.`
                          : 'N/A'}
                      </td>
                      <td className="py-2 px-3">{item.occurrencesInWindow}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <ScientificBox
            title="Atrasos e Propriedade de Ausência de Memória"
            statement={delaysData.scientificSeparation}
            isDark={isDark}
          />
        </div>
      )}

      {/* =====================================================================
          ABA 4: DISTRIBUIÇÕES ESTRUTURAIS (PARES/ÍMPARES, FAIXAS, SOMA E SEQUÊNCIAS)
         ===================================================================== */}
      {activeSubTab === 'DISTRIBUTIONS' &&
        distributionsData &&
        sumsData &&
        sequencesData && (
          <div className="space-y-5">
            {/* Seção 7: Pares e Ímpares */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Seção 7 — Distribuição de Pares e Ímpares (Comparação Observado vs. Hipergeométrica Teórica)
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Todas as 7 configurações possíveis em N = {distributionsData.totalContestsAnalyzed}{' '}
                  concursos analisados.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {distributionsData.parityDistribution.map((p) => (
                  <div
                    key={p.label}
                    className={`p-3 rounded-xl border space-y-1.5 ${subCardClass}`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{p.label}</span>
                      <span className="font-mono text-[11px] text-emerald-400">
                        {p.observedContestsCount} conc. ({p.observedPercentage.toFixed(2)}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${Math.min(100, p.observedPercentage * 2.5)}%` }}
                      />
                    </div>
                    <div className={`flex justify-between text-[11px] font-mono ${mutedTextClass}`}>
                      <span>Teórica: {p.theoreticalProbabilityPercent.toFixed(2)}%</span>
                      <span>Esperado: {p.expectedContestsCount.toFixed(1)} conc.</span>
                      <span>
                        Δ: {p.differenceObservedExpected >= 0 ? '+' : ''}
                        {p.differenceObservedExpected.toFixed(1)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Seção 8: Faixas Numéricas (01-10 a 51-60) */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Seção 8 — Distribuição por Faixas Numéricas (01–10 a 51–60)
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Média teórica esperada por faixa sob uniformidade: 1,0000 dezena por concurso
                  (16,67% do total de dezenas sorteadas).
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {distributionsData.numericBands.map((band) => (
                  <div
                    key={band.bandLabel}
                    className={`p-3 rounded-xl border space-y-1 ${subCardClass}`}
                  >
                    <div className="text-xs font-bold text-emerald-500">
                      Faixa {band.bandLabel}
                    </div>
                    <div className="text-base font-mono font-bold">
                      {band.totalOccurrences} <span className="text-[11px] font-normal">ocorr.</span>
                    </div>
                    <div className="text-[11px] font-mono">
                      Participação: {band.historicalSharePercent.toFixed(2)}%
                    </div>
                    <div className={`text-[11px] font-mono ${mutedTextClass}`}>
                      Média/conc.: {band.averagePerContest.toFixed(3)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Seção 9: Soma das Dezenas */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Seção 9 — Soma das 6 Dezenas por Concurso
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Intervalo matemático possível: 21 (1+2+3+4+5+6) a 345 (55+56+57+58+59+60) • Média
                  teórica exata: 183,00.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>Soma Mínima</span>
                  <span className="font-bold text-sm">{sumsData.descriptiveStats.min}</span>
                </div>
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>Soma Máxima</span>
                  <span className="font-bold text-sm">{sumsData.descriptiveStats.max}</span>
                </div>
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>
                    Média Observada
                  </span>
                  <span className="font-bold text-sm text-emerald-400">
                    {sumsData.descriptiveStats.mean.toFixed(2)}
                  </span>
                </div>
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>Mediana</span>
                  <span className="font-bold text-sm">
                    {sumsData.descriptiveStats.median.toFixed(1)}
                  </span>
                </div>
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>
                    Desvio-Padrão
                  </span>
                  <span className="font-bold text-sm">
                    {sumsData.descriptiveStats.standardDeviation.toFixed(2)}
                  </span>
                </div>
                <div className={`p-2.5 rounded-lg border ${subCardClass}`}>
                  <span className={`block text-[10px] font-sans ${mutedTextClass}`}>Variância</span>
                  <span className="font-bold text-sm">
                    {sumsData.descriptiveStats.variance.toFixed(1)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {sumsData.intervalBins.map((bin) => (
                  <div
                    key={bin.label}
                    className={`p-3 rounded-xl border space-y-1 ${subCardClass}`}
                  >
                    <div className="flex justify-between text-xs font-bold">
                      <span>{bin.label}</span>
                      <span className="font-mono text-emerald-400">
                        {bin.observedPercentage.toFixed(2)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${Math.min(100, bin.observedPercentage * 2.2)}%` }}
                      />
                    </div>
                    <div className={`text-[11px] font-mono ${mutedTextClass}`}>
                      {bin.observedContestsCount} concursos observados
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Seção 10: Sequências Consecutivas e Proximidade Numérica */}
            <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Seção 10 — Sequências Consecutivas e Distâncias entre Dezenas Ordenadas
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Proporção teórica exata de sorteios sem números consecutivos: C(55,6)/C(60,6) ={' '}
                  {sequencesData.theoreticalNoConsecutivePercent.toFixed(2)}%.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                  <div className={`text-[11px] uppercase font-bold ${mutedTextClass}`}>
                    Concursos SEM Dezenas Consecutivas
                  </div>
                  <div className="text-lg font-mono font-bold text-emerald-400 mt-1">
                    {sequencesData.contestsWithoutConsecutivesCount} conc. (
                    {sequencesData.contestsWithoutConsecutivesPercent.toFixed(2)}%)
                  </div>
                  <div className={`text-[11px] ${mutedTextClass}`}>
                    Esperado teórico: 57,91%
                  </div>
                </div>

                <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                  <div className={`text-[11px] uppercase font-bold ${mutedTextClass}`}>
                    Concursos COM Ao Menos 1 Par Consecutivo
                  </div>
                  <div className="text-lg font-mono font-bold text-amber-400 mt-1">
                    {sequencesData.contestsWithConsecutivesCount} conc. (
                    {sequencesData.contestsWithConsecutivesPercent.toFixed(2)}%)
                  </div>
                  <div className={`text-[11px] ${mutedTextClass}`}>
                    Esperado teórico: 42,09% • Pares adjacentes totais:{' '}
                    {sequencesData.totalConsecutivePairsObserved}
                  </div>
                </div>

                <div className={`p-3.5 rounded-xl border ${subCardClass}`}>
                  <div className={`text-[11px] uppercase font-bold ${mutedTextClass}`}>
                    Distância Adjacente (n_k+1 - n_k)
                  </div>
                  <div className="text-lg font-mono font-bold mt-1">
                    Média: {sequencesData.orderedDistanceStats.mean.toFixed(2)}
                  </div>
                  <div className={`text-[11px] ${mutedTextClass}`}>
                    Mediana: {sequencesData.orderedDistanceStats.median.toFixed(1)} • Máx corrida
                    consecutiva: {sequencesData.maxConsecutiveRunObserved} dezenas
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {sequencesData.maxRunDistribution.map((run) => (
                  <div key={run.maxRunLength} className={`p-3 rounded-xl border ${subCardClass}`}>
                    <div className="text-xs font-bold">{run.label}</div>
                    <div className="font-mono text-sm font-bold text-emerald-400 mt-1">
                      {run.contestsCount} conc. ({run.percentageOfContests.toFixed(2)}%)
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <ScientificBox
              title="Distribuições de Paridade, Faixas, Soma e Proximidade"
              statement={distributionsData.scientificSeparation}
              isDark={isDark}
            />
          </div>
        )}

      {/* =====================================================================
          ABA 5: COOCORRÊNCIA DE PARES E TRINCAS (Seção 11)
         ===================================================================== */}
      {activeSubTab === 'CO_OCCURRENCES' && (
        <div className="space-y-5">
          <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Seção 11 — Coocorrência de Pares (1.770) e Trincas (34.220)
                </h3>
                <p className={`text-xs ${mutedTextClass}`}>
                  Consulta paginada e determinística com filtro opcional por dezena participante.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Alternador Pares vs Trincas */}
                <div
                  role="group"
                  aria-label="Selecionar tipo de coocorrência"
                  className={`inline-flex p-1 rounded-xl border ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCoOccurrenceType('pair');
                      setCoOccurrencePage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      coOccurrenceType === 'pair'
                        ? 'bg-emerald-600 text-white'
                        : isDark
                          ? 'text-slate-300'
                          : 'text-slate-700'
                    }`}
                  >
                    Pares (1.770)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCoOccurrenceType('triplet');
                      setCoOccurrencePage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      coOccurrenceType === 'triplet'
                        ? 'bg-emerald-600 text-white'
                        : isDark
                          ? 'text-slate-300'
                          : 'text-slate-700'
                    }`}
                  >
                    Trincas (34.220)
                  </button>
                </div>

                {/* Filtro por dezena (01 a 60) */}
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-emerald-500" />
                  <Hash className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="number"
                    min={1}
                    max={60}
                    placeholder="Filtrar dezena (1-60)"
                    aria-label="Filtrar coocorrências que contenham a dezena"
                    value={coOccurrenceNumberFilter}
                    onChange={(e) => {
                      setCoOccurrenceNumberFilter(e.target.value);
                      setCoOccurrencePage(1);
                    }}
                    className={`w-40 rounded-lg border px-2.5 py-1.5 text-xs font-mono ${
                      isDark
                        ? 'bg-slate-950 border-slate-700 text-slate-100'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                  {coOccurrenceNumberFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoOccurrenceNumberFilter('');
                        setCoOccurrencePage(1);
                      }}
                      className="text-xs text-rose-400 hover:underline px-1.5 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>
            </div>

            {coOccurrenceResult && (
              <>
                <div
                  className={`p-3 rounded-xl border grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs ${subCardClass}`}
                >
                  <div>
                    <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
                      Probabilidade Teórica Individual
                    </span>
                    <span className="font-mono font-bold text-emerald-400">
                      {coOccurrenceResult.singleCombinationProbabilityExactFraction}
                    </span>
                  </div>
                  <div>
                    <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
                      Esperança por Combinação na Janela
                    </span>
                    <span className="font-mono font-bold">
                      E = {coOccurrenceResult.expectedOccurrencesPerCombination.toFixed(2)} ocorrências
                    </span>
                  </div>
                  <div>
                    <span className={`block text-[10px] uppercase ${mutedTextClass}`}>
                      Combinações Encontradas
                    </span>
                    <span className="font-mono font-bold">
                      {coOccurrenceResult.totalMatchingCombinations} (Página{' '}
                      {coOccurrenceResult.page} de {coOccurrenceResult.totalPages})
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800/60">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr
                        className={`border-b text-[11px] uppercase tracking-wider ${
                          isDark
                            ? 'bg-slate-950 text-slate-400 border-slate-800'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        <th className="py-2.5 px-3">Posição</th>
                        <th className="py-2.5 px-3">
                          {coOccurrenceResult.tupleType === 'pair'
                            ? 'Par de Dezenas'
                            : 'Trinca de Dezenas'}
                        </th>
                        <th className="py-2.5 px-3">Ocorrências Observadas</th>
                        <th className="py-2.5 px-3">% dos Concursos</th>
                        <th className="py-2.5 px-3">Esperada (E)</th>
                        <th className="py-2.5 px-3">Diferença (Obs - Esp)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40 font-mono">
                      {coOccurrenceResult.items.map((item, idx) => {
                        const rank =
                          (coOccurrenceResult.page - 1) * coOccurrenceResult.pageSize + idx + 1;
                        const diffPos = item.differenceObservedExpected >= 0;
                        return (
                          <tr
                            key={item.label}
                            className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}
                          >
                            <td className="py-2 px-3 text-slate-400">#{rank}</td>
                            <td className="py-2 px-3 font-bold text-emerald-400">{item.label}</td>
                            <td className="py-2 px-3 font-bold">{item.occurrences}</td>
                            <td className="py-2 px-3">{item.percentageOfContests.toFixed(2)}%</td>
                            <td className="py-2 px-3">{item.expectedOccurrences.toFixed(2)}</td>
                            <td
                              className={`py-2 px-3 font-bold ${
                                diffPos ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {diffPos ? '+' : ''}
                              {item.differenceObservedExpected.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Controles de Paginação */}
                <div className="flex items-center justify-between pt-2 text-xs">
                  <span className={mutedTextClass}>
                    {isCoOccurrenceLoading
                      ? 'Atualizando página...'
                      : `Exibindo ${coOccurrenceResult.items.length} de ${coOccurrenceResult.totalMatchingCombinations} combinações`}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={coOccurrenceResult.page <= 1 || isCoOccurrenceLoading}
                      onClick={() => setCoOccurrencePage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Anterior
                    </button>
                    <span className="font-mono font-bold">
                      {coOccurrenceResult.page} / {coOccurrenceResult.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={
                        coOccurrenceResult.page >= coOccurrenceResult.totalPages ||
                        isCoOccurrenceLoading
                      }
                      onClick={() =>
                        setCoOccurrencePage((p) =>
                          Math.min(coOccurrenceResult.totalPages, p + 1)
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      Próxima
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <ScientificBox
                  title="Coocorrência de Pares e Trincas"
                  statement={coOccurrenceResult.scientificSeparation}
                  isDark={isDark}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
