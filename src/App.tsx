/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * MEGA SENA INTELIGENTE AI — Fases 1, 2 e 3/10:
 * - Fase 1/1.2: Arquitetura Clean + MVVM + Firebase Homologado (affable-keep-6c70r / ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff)
 * - Fase 2: Interface Android Nativa (5 abas principais + Configurações + Botão Voltar)
 * - Fase 3: Banco de Dados e Importação do Histórico Oficial da CAIXA (#1 a #3079 validados, paginação real, busca e sincronização incremental)
 */

import React, { useCallback, useEffect, useState } from 'react';
import { PlusCircle, RefreshCw } from 'lucide-react';
import type { User } from 'firebase/auth';
import { HistoricalSyncState, INITIAL_PRODUCT_CONFIG } from './core/AppConfig';
import {
  signInWithGooglePopup,
  signOutUser,
  subscribeToAuthChanges,
} from './firebase/firebaseClient';
import { mergeCursorPagesWithoutDuplicates } from './data/importers/FirestoreAdminMigrator';
import { PaginatedContestResult } from './data/importers/OfficialCaixaSyncEngine';
import { Contest, SystemLotteryDataConfig } from './domain/models/Entities';
import {
  AppTopBar,
  BottomNavigationBar,
  DashboardCard,
} from './presentation/components/ReusableComponents';
import { OfflineBanner } from './presentation/components/PwaControls';
import { RegisterOfficialContestModal } from './presentation/components/RegisterOfficialContestModal';
import { ArchitectureDocsModal } from './presentation/screens/ArchitectureDocsModal';
import {
  DashboardScreen,
  FinancialScreen,
  Phase2SettingsScreen,
} from './presentation/screens/Phase2Screens';
import {
  ContestAuditDetailModal,
  Phase3DashboardOfficialBanner,
  Phase3OfficialHistoryScreen,
} from './presentation/screens/Phase3HistoryScreens';
import { Phase4StatisticsScreen } from './presentation/screens/Phase4StatisticsScreen';
import {
  Phase5GenerateGamesScreen,
  Phase5MyGamesScreen,
  clearCombinatorialSessionCache,
  fetchWithCombinatorialAuth,
} from './presentation/screens/Phase5CombinatorialScreens';
import { Phase6ExplainableAiWorkspace } from './presentation/screens/Phase6ExplainableAiScreens';
import { Phase7BacktestingScreen } from './presentation/screens/Phase7BacktestingScreen';
import {
  MainBottomTab,
  Phase2StateController,
  Phase2UiState,
  SecondaryOverlayRoute,
  computeDerivedPhase2Metrics,
  createInitialPhase2UiState,
} from './presentation/state/Phase2UiState';
import {
  Phase3HistoryUiState,
  Phase3HistoryVisualState,
  createInitialPhase3HistoryUiState,
} from './presentation/state/Phase3HistoryUiState';

export default function App() {
  const [state, setState] = useState<Phase2UiState>(() => createInitialPhase2UiState());
  const [phase3State, setPhase3State] = useState<Phase3HistoryUiState>(() => ({
    ...createInitialPhase3HistoryUiState(),
    visualState: Phase3HistoryVisualState.LOADING,
  }));
  const [isArchModalOpen, setIsArchModalOpen] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [degradedReadinessMessage, setDegradedReadinessMessage] = useState<string | null>(null);
  const [isSyncingCaixa, setIsSyncingCaixa] = useState<boolean>(false);
  const [isRegisterContestModalOpen, setIsRegisterContestModalOpen] = useState<boolean>(false);
  const [historyRevision, setHistoryRevision] = useState<number>(0);
  const [caixaSyncFeedback, setCaixaSyncFeedback] = useState<{
    readonly text: string;
    readonly isFallback: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health/readiness')
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          setDegradedReadinessMessage(null);
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          readonly status?: string;
          readonly degradedReason?: string;
        } | null;
        if (res.status === 503 || data?.status === 'DEGRADED') {
          setDegradedReadinessMessage(
            'Modo de leitura ativo: o histórico oficial (#1 a #3080) e as estatísticas estão disponíveis. Recursos autenticados (Gerar Jogos, Meus Jogos, IA Explicativa e Backtesting) exigem a configuração do segredo COMBINATORIAL_AUTH_HMAC_SECRET no ambiente de publicação.'
          );
        }
      })
      .catch(() => {
        // Falhas transitórias de rede são tratadas pelos estados específicos de cada tela.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let previousUid: string | null = null;
    const unsubscribe = subscribeToAuthChanges((user) => {
      const nextUid = user?.uid ?? null;
      const didSwitchOrLogout = !nextUid || (previousUid !== null && previousUid !== nextUid);
      previousUid = nextUid;

      setFirebaseUser(user);
      setAuthResolved(true);
      setAuthError(null);

      if (didSwitchOrLogout) {
        clearCombinatorialSessionCache();
        setState((prev) => ({
          ...prev,
          budgetPerContestCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents,
          unitBetPriceCents: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.unitBetPriceCents,
          reservedAmountCents: 0,
        }));
      }
    });
    return () => unsubscribe();
  }, []);

  const handleFirebaseGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir o login com Google/Firebase.'
      );
    } finally {
      setAuthBusy(false);
    }
  }, []);

  // Sincroniza Tema Escuro Principal / Tema Claro com <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', state.isDarkTheme);
  }, [state.isDarkTheme]);

  // Consulta paginada ao backend (/api/lottery/contests) evitando carregar todo o histórico na memória do cliente (Fase 3.1 Etapa F)
  const fetchPaginatedPage = useCallback(
    async (params: {
      readonly direction: 'desc' | 'asc';
      readonly page: number;
      readonly pageSize: number;
      readonly searchContestNumberInput: string;
      readonly filterStartDateIso: string;
      readonly filterEndDateIso: string;
    }) => {
      try {
        const query = new URLSearchParams({
          direction: params.direction,
          page: String(params.page),
          pageSize: String(params.pageSize),
        });
        const parsedSearch = params.searchContestNumberInput.trim()
          ? Number.parseInt(params.searchContestNumberInput.trim(), 10)
          : null;
        if (parsedSearch && Number.isFinite(parsedSearch) && parsedSearch > 0) {
          query.set('searchContestNumber', String(parsedSearch));
        }
        if (params.filterStartDateIso.trim()) {
          query.set('startDateIso', params.filterStartDateIso.trim());
        }
        if (params.filterEndDateIso.trim()) {
          query.set('endDateIso', params.filterEndDateIso.trim());
        }

        const res = await fetch(`/api/lottery/contests?${query.toString()}`);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const pageData = (await res.json()) as PaginatedContestResult;
        const deduplicatedItems = mergeCursorPagesWithoutDuplicates(
          [],
          pageData.items ?? [],
          params.direction
        );

        setPhase3State((prev) => ({
          ...prev,
          sortDirection: params.direction,
          searchContestNumberInput: params.searchContestNumberInput,
          filterStartDateIso: params.filterStartDateIso,
          filterEndDateIso: params.filterEndDateIso,
          currentPageResult: {
            ...pageData,
            items: deduplicatedItems,
          },
        }));
      } catch (err) {
        setPhase3State((prev) => ({
          ...prev,
          visualState: Phase3HistoryVisualState.CONNECTION_ERROR,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Indisponibilidade de rede ao paginar concursos oficiais.',
        }));
      }
    },
    []
  );

  // Inicialização: busca exclusivamente o resumo (/api/lottery/summary) e a 1ª página (15 itens)
  useEffect(() => {
    let cancelled = false;
    async function loadSummaryAndFirstPage() {
      try {
        const [summaryRes, pageRes] = await Promise.all([
          fetch('/api/lottery/summary'),
          fetch('/api/lottery/contests?direction=desc&page=1&pageSize=15'),
        ]);
        if (!summaryRes.ok || !pageRes.ok) {
          throw new Error(`HTTP ${summaryRes.status} / ${pageRes.status}`);
        }
        const summaryPayload = await summaryRes.json();
        const pagePayload = (await pageRes.json()) as PaginatedContestResult;
        if (cancelled) return;

        const summary: SystemLotteryDataConfig | null = summaryPayload?.summary ?? null;
        const latestContest: Contest | null = summaryPayload?.latestContest ?? null;
        const firstContest: Contest | null = summaryPayload?.firstContest ?? null;
        const totalValidated =
          summaryPayload?.validatedContestsCount ?? summary?.totalValidatedContests ?? 0;
        const isCompleteHistory =
          typeof summaryPayload?.isCompleteHistory === 'boolean'
            ? summaryPayload.isCompleteHistory
            : summary?.firstValidatedContestNumber === 1 &&
              summary?.lastValidatedContestNumber === totalValidated &&
              (summary?.missingContestGaps?.length ?? 0) === 0;
        const integrityStatus =
          typeof summaryPayload?.integrityStatus === 'string'
            ? summaryPayload.integrityStatus
            : isCompleteHistory
            ? 'HEALTHY_COMPLETE'
            : 'INCOMPLETE_HISTORY';

        const deduplicatedItems = mergeCursorPagesWithoutDuplicates(
          [],
          pagePayload.items ?? [],
          'desc'
        );

        setPhase3State((prev) => ({
          ...prev,
          visualState:
            totalValidated === 0
              ? Phase3HistoryVisualState.NOT_IMPORTED
              : (summary?.totalNeedsReviewContests ?? 0) > 0
              ? Phase3HistoryVisualState.NEEDS_REVIEW
              : !isCompleteHistory
              ? Phase3HistoryVisualState.INCOMPLETE
              : Phase3HistoryVisualState.AVAILABLE,
          summary,
          latestValidatedContest: latestContest,
          firstValidatedContest: firstContest,
          currentPageResult: {
            ...pagePayload,
            items: deduplicatedItems,
          },
          errorMessage: null,
          isCompleteHistory,
          integrityStatus,
        }));

        if (totalValidated > 0) {
          setState((prev) => ({
            ...prev,
            historicalSyncState: HistoricalSyncState.SYNCHRONIZED,
          }));
        }
      } catch (err) {
        if (cancelled) return;
        setPhase3State((prev) => ({
          ...prev,
          visualState: Phase3HistoryVisualState.CONNECTION_ERROR,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Falha de conexão ao consultar a camada oficial de leitura.',
        }));
      }
    }
    loadSummaryAndFirstPage();
    return () => {
      cancelled = true;
    };
  }, []);

  const derived = computeDerivedPhase2Metrics(state);

  const handleSelectTab = (tab: MainBottomTab) => {
    setState((prev) => Phase2StateController.selectBottomTab(prev, tab));
  };

  const handleOpenOverlay = (overlay: SecondaryOverlayRoute) => {
    setState((prev) => Phase2StateController.openOverlay(prev, overlay));
  };

  const handleBackPress = () => {
    if (phase3State.selectedContestDetail !== null) {
      setPhase3State((prev) => ({ ...prev, selectedContestDetail: null }));
      return;
    }
    setState((prev) => Phase2StateController.handleBackPress(prev).nextState);
  };

  const handleSyncCaixaOnDemand = useCallback(async () => {
    if (isSyncingCaixa) return;
    setIsSyncingCaixa(true);
    setCaixaSyncFeedback(null);
    setPhase3State((prev) => ({
      ...prev,
      visualState: Phase3HistoryVisualState.SYNC_IN_PROGRESS,
      lastSyncFeedbackMessage: null,
      errorMessage: null,
    }));

    try {
      let syncMessage = '';
      let isFallback = false;

      if (firebaseUser) {
        const syncRes = await fetchWithCombinatorialAuth('/api/lottery/sync-caixa', {
          expectedUserId: firebaseUser.uid,
          method: 'POST',
        });
        const syncPayload = (await syncRes.json().catch(() => null)) as {
          readonly error?: string;
          readonly usedFallbackCache?: boolean;
          readonly syncResult?: {
            readonly message?: string;
            readonly usedFallbackCache?: boolean;
            readonly newlyImportedCount?: number;
          };
        } | null;

        if (!syncRes.ok) {
          throw new Error(
            syncPayload?.error || `Falha ao sincronizar com a Caixa (HTTP ${syncRes.status}).`
          );
        }

        isFallback = Boolean(
          syncPayload?.usedFallbackCache ?? syncPayload?.syncResult?.usedFallbackCache
        );
        syncMessage =
          syncPayload?.syncResult?.message ??
          'Sincronização com a Caixa concluída com sucesso.';
      } else {
        isFallback = true;
        syncMessage =
          'Base oficial local recarregada. Entre com sua conta Google para consultar novos concursos da Caixa sob demanda.';
      }

      const [summaryRes, recRes] = await Promise.all([
        fetch('/api/lottery/summary', { cache: 'no-store' }),
        fetch('/api/lottery/reconciliation', { cache: 'no-store' }),
      ]);
      if (!summaryRes.ok || !recRes.ok) {
        throw new Error(`HTTP ${summaryRes.status} / ${recRes.status}`);
      }
      const summaryData = await summaryRes.json();
      const recData = await recRes.json();
      const message =
        syncMessage ||
        recData?.summaryMessage ||
        'Reconciliação e integridade do histórico verificadas junto à API Backend.';
      const updatedSummary: SystemLotteryDataConfig | null =
        summaryData?.summary ?? phase3State.summary;
      const updatedLatest: Contest | null =
        summaryData?.latestContest ?? phase3State.latestValidatedContest;
      const isComplete = Boolean(summaryData?.isCompleteHistory);

      setPhase3State((prev) => ({
        ...prev,
        visualState:
          (updatedSummary?.totalValidatedContests ?? 0) === 0
            ? Phase3HistoryVisualState.NOT_IMPORTED
            : !isComplete
            ? Phase3HistoryVisualState.INCOMPLETE
            : Phase3HistoryVisualState.AVAILABLE,
        summary: updatedSummary,
        latestValidatedContest: updatedLatest,
        lastSyncFeedbackMessage: message,
        errorMessage: null,
        isCompleteHistory: isComplete,
        integrityStatus: summaryData?.integrityStatus ?? 'HEALTHY_COMPLETE',
      }));

      setCaixaSyncFeedback({
        text: message,
        isFallback,
      });

      await fetchPaginatedPage({
        direction: phase3State.sortDirection,
        page: 1,
        pageSize: phase3State.currentPageResult.pageSize,
        searchContestNumberInput: phase3State.searchContestNumberInput,
        filterStartDateIso: phase3State.filterStartDateIso,
        filterEndDateIso: phase3State.filterEndDateIso,
      });

      // Atualiza automaticamente Estatísticas e a conferência de bilhetes em Meus Jogos
      setHistoryRevision((rev) => rev + 1);
    } catch (err) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'Falha de conexão durante a sincronização com a Caixa.';
      setCaixaSyncFeedback({
        text: errorMsg,
        isFallback: true,
      });
      setPhase3State((prev) => ({
        ...prev,
        visualState:
          (prev.summary?.totalValidatedContests ?? 0) > 0
            ? Phase3HistoryVisualState.AVAILABLE
            : Phase3HistoryVisualState.CONNECTION_ERROR,
        errorMessage: errorMsg,
      }));
    } finally {
      setIsSyncingCaixa(false);
    }
  }, [
    firebaseUser,
    isSyncingCaixa,
    fetchPaginatedPage,
    phase3State.summary,
    phase3State.latestValidatedContest,
    phase3State.sortDirection,
    phase3State.currentPageResult.pageSize,
    phase3State.searchContestNumberInput,
    phase3State.filterStartDateIso,
    phase3State.filterEndDateIso,
  ]);

  const handleTriggerIncrementalSync = handleSyncCaixaOnDemand;

  const handleManualOfficialContestRegistered = useCallback(
    async (successMessage: string) => {
      const [summaryRes, recRes] = await Promise.all([
        fetch('/api/lottery/summary', { cache: 'no-store' }),
        fetch('/api/lottery/reconciliation', { cache: 'no-store' }),
      ]);
      if (summaryRes.ok && recRes.ok) {
        const summaryData = await summaryRes.json();
        const updatedSummary: SystemLotteryDataConfig | null =
          summaryData?.summary ?? phase3State.summary;
        const updatedLatest: Contest | null =
          summaryData?.latestContest ?? phase3State.latestValidatedContest;
        const isComplete = Boolean(summaryData?.isCompleteHistory);

        setPhase3State((prev) => ({
          ...prev,
          visualState:
            (updatedSummary?.totalValidatedContests ?? 0) === 0
              ? Phase3HistoryVisualState.NOT_IMPORTED
              : !isComplete
              ? Phase3HistoryVisualState.INCOMPLETE
              : Phase3HistoryVisualState.AVAILABLE,
          summary: updatedSummary,
          latestValidatedContest: updatedLatest,
          lastSyncFeedbackMessage: successMessage,
          errorMessage: null,
          isCompleteHistory: isComplete,
          integrityStatus: summaryData?.integrityStatus ?? 'HEALTHY_COMPLETE',
        }));
      }

      setCaixaSyncFeedback({
        text: successMessage,
        isFallback: false,
      });

      await fetchPaginatedPage({
        direction: phase3State.sortDirection,
        page: 1,
        pageSize: phase3State.currentPageResult.pageSize,
        searchContestNumberInput: phase3State.searchContestNumberInput,
        filterStartDateIso: phase3State.filterStartDateIso,
        filterEndDateIso: phase3State.filterEndDateIso,
      });

      setHistoryRevision((rev) => rev + 1);
    },
    [
      fetchPaginatedPage,
      phase3State.summary,
      phase3State.latestValidatedContest,
      phase3State.sortDirection,
      phase3State.currentPageResult.pageSize,
      phase3State.searchContestNumberInput,
      phase3State.filterStartDateIso,
      phase3State.filterEndDateIso,
    ]
  );

  const handlePortfolioUpdated = useCallback(
    (summary: {
      readonly budgetCents: number;
      readonly unitBetPriceCents: number;
      readonly committedCents: number;
      readonly savedGamesCount: number;
    }) => {
      setState((prev) => ({
        ...prev,
        budgetPerContestCents: summary.budgetCents,
        unitBetPriceCents: summary.unitBetPriceCents,
        reservedAmountCents: summary.committedCents,
      }));
    },
    []
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAF9] dark:bg-[#0B110E] text-[#1E2421] dark:text-[#ECFDF5] pb-24 transition-colors">
      <a href="#main-content" className="skip-to-content">
        Pular para o conteúdo principal
      </a>

      {/* 1. AppTopBar */}
      <AppTopBar
        title={INITIAL_PRODUCT_CONFIG.appName}
        activeTab={state.selectedBottomTab}
        canNavigateBack={derived.canNavigateBack || phase3State.selectedContestDetail !== null}
        onSelectTab={handleSelectTab}
        onBackClick={handleBackPress}
        onOpenSettings={() => handleOpenOverlay(SecondaryOverlayRoute.CONFIGURACOES)}
        onOpenArchModal={() => setIsArchModalOpen(true)}
        onOpenExplainableAi={() => handleOpenOverlay(SecondaryOverlayRoute.IA_EXPLICATIVA)}
        onOpenBacktesting={() => handleOpenOverlay(SecondaryOverlayRoute.SIMULACOES)}
        contestsStatusLabel={
          phase3State.summary?.totalValidatedContests
            ? `${phase3State.summary.totalValidatedContests.toLocaleString('pt-BR')} concursos`
            : '3.080 concursos'
        }
      />

      {/* Faixa Dinâmica do Último Concurso Sincronizado + Botão Discreto "Sincronizar Caixa" */}
      {phase3State.latestValidatedContest && (
        <div className="bg-slate-50/90 dark:bg-[#0E1813]/90 border-b border-slate-200/80 dark:border-emerald-900/40">
          <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums text-slate-700 dark:text-emerald-100/90">
              <span>
                Último concurso:{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">
                  #{phase3State.latestValidatedContest.contestNumber}
                </strong>{' '}
                ({phase3State.latestValidatedContest.drawDate})
              </span>
              <span aria-hidden="true" className="text-slate-400 dark:text-emerald-700">
                •
              </span>
              <span>
                Dezenas:{' '}
                <strong className="text-slate-900 dark:text-emerald-200">
                  {(
                    phase3State.latestValidatedContest.numbers ??
                    phase3State.latestValidatedContest.drawnNumbers ??
                    []
                  )
                    .map((n) => String(n).padStart(2, '0'))
                    .join(' • ')}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isSyncingCaixa}
                onClick={() => void handleSyncCaixaOnDemand()}
                aria-label="Sincronizar resultados oficiais da Caixa do mais recente para o mais antigo"
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#14201B] hover:bg-emerald-50 dark:hover:bg-emerald-950/70 border border-slate-200 dark:border-emerald-800/60 text-slate-700 dark:text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 ${
                    isSyncingCaixa ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{isSyncingCaixa ? 'Sincronizando...' : 'Sincronizar Caixa'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsRegisterContestModalOpen(true)}
                aria-label="Registrar concurso oficial verificado por contingência"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14201B] hover:bg-emerald-50 dark:hover:bg-emerald-950/70 border border-slate-200 dark:border-emerald-800/60 text-slate-700 dark:text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <PlusCircle
                  className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Registrar Concurso Oficial</span>
                <span className="sm:hidden">Registrar</span>
              </button>
            </div>
          </div>
          {caixaSyncFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`max-w-6xl mx-auto px-3.5 sm:px-6 pb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                caixaSyncFeedback.isFallback
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{caixaSyncFeedback.text}</span>
              <div className="flex items-center gap-3 shrink-0">
                {caixaSyncFeedback.isFallback && (
                  <button
                    type="button"
                    onClick={() => setIsRegisterContestModalOpen(true)}
                    className="font-semibold underline hover:opacity-80 cursor-pointer"
                  >
                    Registrar Concurso Oficial Verificado
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCaixaSyncFeedback(null)}
                  aria-label="Fechar aviso de sincronização"
                  className="underline hover:opacity-80 cursor-pointer shrink-0"
                >
                  Ocultar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Indicador Offline Não Bloqueante (Fase 8 PWA) */}
      <OfflineBanner />

      {/* Aviso Claro de Modo Degradado quando /api/health/readiness retorna indisponível */}
      {degradedReadinessMessage && (
        <div
          role="status"
          aria-live="polite"
          className="max-w-6xl w-full mx-auto px-3.5 sm:px-6 pt-3"
        >
          <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/60 px-4 py-3 text-xs sm:text-sm text-amber-950 dark:text-amber-100 flex items-start justify-between gap-3">
            <span>{degradedReadinessMessage}</span>
            <button
              type="button"
              onClick={() => setDegradedReadinessMessage(null)}
              aria-label="Ocultar aviso de modo degradado"
              className="min-h-[36px] px-2.5 rounded-lg bg-amber-200/70 dark:bg-amber-900/70 hover:bg-amber-300/80 dark:hover:bg-amber-800/80 text-xs font-semibold shrink-0 cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}

      {/* Área Principal Responsiva */}
      <main id="main-content" className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 pt-5 sm:pt-6 pb-8">
        {state.activeOverlay === SecondaryOverlayRoute.CONFIGURACOES && (
          <Phase2SettingsScreen
            state={state}
            firebaseUserUid={firebaseUser?.uid ?? null}
            firebaseUserEmail={firebaseUser?.email ?? null}
            authResolved={authResolved}
            authBusy={authBusy}
            authError={authError}
            onSignInClick={() => void handleFirebaseGoogleSignIn()}
            onToggleDarkTheme={(isDark) => setState((prev) => ({ ...prev, isDarkTheme: isDark }))}
            onOpenLogoutDialog={() =>
              setState((prev) => ({ ...prev, isLogoutDialogVisible: true }))
            }
            onConfirmPreparedLogout={() => {
              clearCombinatorialSessionCache();
              void signOutUser().catch(() => undefined);
              setState((prev) => ({
                ...prev,
                budgetPerContestCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents,
                unitBetPriceCents: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.unitBetPriceCents,
                reservedAmountCents: 0,
                isLogoutDialogVisible: false,
                statusFeedbackBanner: 'Sessão encerrada com segurança.',
              }));
            }}
            onCancelLogoutDialog={() =>
              setState((prev) => ({ ...prev, isLogoutDialogVisible: false }))
            }
          />
        )}

        {state.activeOverlay === SecondaryOverlayRoute.HISTORICO_CONCURSOS && (
          <Phase3OfficialHistoryScreen
            phase3State={phase3State}
            onSearchContestChange={(val) =>
              fetchPaginatedPage({
                direction: phase3State.sortDirection,
                page: 1,
                pageSize: phase3State.currentPageResult.pageSize,
                searchContestNumberInput: val,
                filterStartDateIso: phase3State.filterStartDateIso,
                filterEndDateIso: phase3State.filterEndDateIso,
              })
            }
            onDatePeriodChange={(startIso, endIso) =>
              fetchPaginatedPage({
                direction: phase3State.sortDirection,
                page: 1,
                pageSize: phase3State.currentPageResult.pageSize,
                searchContestNumberInput: phase3State.searchContestNumberInput,
                filterStartDateIso: startIso,
                filterEndDateIso: endIso,
              })
            }
            onClearFilters={() =>
              fetchPaginatedPage({
                direction: phase3State.sortDirection,
                page: 1,
                pageSize: phase3State.currentPageResult.pageSize,
                searchContestNumberInput: '',
                filterStartDateIso: '',
                filterEndDateIso: '',
              })
            }
            onToggleSortDirection={(dir) =>
              fetchPaginatedPage({
                direction: dir,
                page: 1,
                pageSize: phase3State.currentPageResult.pageSize,
                searchContestNumberInput: phase3State.searchContestNumberInput,
                filterStartDateIso: phase3State.filterStartDateIso,
                filterEndDateIso: phase3State.filterEndDateIso,
              })
            }
            onPageChange={(page) =>
              fetchPaginatedPage({
                direction: phase3State.sortDirection,
                page,
                pageSize: phase3State.currentPageResult.pageSize,
                searchContestNumberInput: phase3State.searchContestNumberInput,
                filterStartDateIso: phase3State.filterStartDateIso,
                filterEndDateIso: phase3State.filterEndDateIso,
              })
            }
            onPageSizeChange={(pageSize) =>
              fetchPaginatedPage({
                direction: phase3State.sortDirection,
                page: 1,
                pageSize,
                searchContestNumberInput: phase3State.searchContestNumberInput,
                filterStartDateIso: phase3State.filterStartDateIso,
                filterEndDateIso: phase3State.filterEndDateIso,
              })
            }
            onSelectContestDetail={(contest) =>
              setPhase3State((prev) => ({ ...prev, selectedContestDetail: contest }))
            }
            onTriggerIncrementalSync={handleTriggerIncrementalSync}
            onBackToDashboard={() => handleOpenOverlay(SecondaryOverlayRoute.NONE)}
          />
        )}

        {state.activeOverlay === SecondaryOverlayRoute.SIMULACOES &&
          (firebaseUser ? (
            <Phase7BacktestingScreen
              key={firebaseUser.uid}
              userId={firebaseUser.uid}
              onCloseOverlay={() => handleOpenOverlay(SecondaryOverlayRoute.NONE)}
            />
          ) : (
            <DashboardCard
              title="Autenticação Firebase Obrigatória — Backtesting Causal"
              subtitle="Simulações retrospectivas sem vazamento temporal isoladas por UID"
              statusLabel={authResolved ? 'AGUARDANDO LOGIN' : 'VERIFICANDO SESSÃO'}
            >
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <p>
                  O Motor de Backtesting Causal (Fase 7) exige sessão autenticada via Firebase
                  Authentication para executar simulações walk-forward e salvar seu histórico
                  individual com integridade HMAC-SHA256.
                </p>
                {authError && (
                  <p role="alert" className="text-rose-600 dark:text-rose-400 font-medium">
                    {authError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleFirebaseGoogleSignIn()}
                    aria-label="Entrar com Google via Firebase Auth para acessar o Backtesting Causal"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold cursor-pointer"
                  >
                    {authBusy ? 'Autenticando...' : 'Entrar com Google (Firebase Auth)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenOverlay(SecondaryOverlayRoute.NONE)}
                    aria-label="Voltar para a tela anterior"
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            </DashboardCard>
          ))}

        {state.activeOverlay === SecondaryOverlayRoute.IA_EXPLICATIVA &&
          (firebaseUser ? (
            <Phase6ExplainableAiWorkspace
              key={firebaseUser.uid}
              userId={firebaseUser.uid}
              onCloseOverlay={() => handleOpenOverlay(SecondaryOverlayRoute.NONE)}
            />
          ) : (
            <DashboardCard
              title="Autenticação Firebase Obrigatória"
              subtitle="Proteção criptográfica de conta e histórico privado (SEC-01)"
              statusLabel={authResolved ? 'AGUARDANDO LOGIN' : 'VERIFICANDO SESSÃO'}
            >
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <p>
                  O Motor de IA Explicativa e a carteira de jogos utilizam identidade verificada via
                  Firebase Authentication no servidor. Entre com sua conta Google para continuar.
                </p>
                {authError && (
                  <p role="alert" className="text-rose-600 dark:text-rose-400 font-medium">
                    {authError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleFirebaseGoogleSignIn()}
                    aria-label="Entrar com Google via Firebase Auth para acessar a IA Explicativa"
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold cursor-pointer"
                  >
                    {authBusy ? 'Autenticando...' : 'Entrar com Google (Firebase Auth)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenOverlay(SecondaryOverlayRoute.NONE)}
                    aria-label="Voltar para a tela anterior"
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            </DashboardCard>
          ))}

        {state.activeOverlay === SecondaryOverlayRoute.NONE && (
          <>
            {state.selectedBottomTab === MainBottomTab.INICIO && (
              <>
                <Phase3DashboardOfficialBanner
                  phase3State={phase3State}
                  onOpenFullHistory={() =>
                    handleOpenOverlay(SecondaryOverlayRoute.HISTORICO_CONCURSOS)
                  }
                  onTriggerIncrementalSync={handleTriggerIncrementalSync}
                  onSelectContestDetail={(contest) =>
                    setPhase3State((prev) => ({ ...prev, selectedContestDetail: contest }))
                  }
                  onChangeVisualStateForAudit={(visualState) =>
                    setPhase3State((prev) => ({ ...prev, visualState }))
                  }
                />
                <DashboardScreen
                  state={state}
                  onSelectTab={handleSelectTab}
                  onOpenOverlay={handleOpenOverlay}
                  officialStatsSummary={
                    phase3State.summary
                      ? {
                          totalContestsAnalyzed: phase3State.summary.totalValidatedContests,
                          firstContestNumber: phase3State.summary.firstValidatedContestNumber,
                          lastContestNumber: phase3State.summary.lastValidatedContestNumber,
                          lastDrawDate: phase3State.latestValidatedContest?.drawDate ?? null,
                          latestNumbers: phase3State.latestValidatedContest?.numbers ?? [],
                        }
                      : null
                  }
                />
              </>
            )}

            {state.selectedBottomTab === MainBottomTab.ESTATISTICAS && (
              <Phase4StatisticsScreen
                isDark={state.isDarkTheme}
                historyRevision={historyRevision}
                isSyncingCaixa={isSyncingCaixa}
                onSyncCaixa={() => void handleSyncCaixaOnDemand()}
                onOpenOfficialHistoryOverlay={() =>
                  handleOpenOverlay(SecondaryOverlayRoute.HISTORICO_CONCURSOS)
                }
              />
            )}

            {state.selectedBottomTab === MainBottomTab.GERAR_JOGOS &&
              (firebaseUser ? (
                <Phase5GenerateGamesScreen
                  key={firebaseUser.uid}
                  userId={firebaseUser.uid}
                  onNavigateToMyGames={() => handleSelectTab(MainBottomTab.MEUS_JOGOS)}
                  onPortfolioUpdated={handlePortfolioUpdated}
                />
              ) : (
                <DashboardCard
                  title="Autenticação Firebase Obrigatória — Gerar Jogos"
                  subtitle="Acesso exclusivo para usuário autenticado no Firebase"
                  statusLabel={authResolved ? 'SESSÃO NECESSÁRIA' : 'CARREGANDO'}
                >
                  <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                    <p>
                      Entre com sua conta Google/Firebase para gerar, salvar e isolar jogos
                      combinatórios na sua carteira pessoal.
                    </p>
                    {authError && (
                      <p role="alert" className="text-rose-600 dark:text-rose-400 font-medium">
                        {authError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleFirebaseGoogleSignIn()}
                      aria-label="Entrar com Google via Firebase Auth para gerar jogos"
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold cursor-pointer"
                    >
                      {authBusy ? 'Autenticando...' : 'Entrar com Google (Firebase Auth)'}
                    </button>
                  </div>
                </DashboardCard>
              ))}

            {state.selectedBottomTab === MainBottomTab.MEUS_JOGOS &&
              (firebaseUser ? (
                <Phase5MyGamesScreen
                  key={firebaseUser.uid}
                  userId={firebaseUser.uid}
                  historyRevision={historyRevision}
                  isSyncingCaixa={isSyncingCaixa}
                  onSyncCaixa={() => void handleSyncCaixaOnDemand()}
                  onNavigateToGenerate={() => handleSelectTab(MainBottomTab.GERAR_JOGOS)}
                  onPortfolioUpdated={handlePortfolioUpdated}
                />
              ) : (
                <DashboardCard
                  title="Autenticação Firebase Obrigatória — Meus Jogos"
                  subtitle="Carteira privada isolada por Firebase UID verificado"
                  statusLabel={authResolved ? 'SESSÃO NECESSÁRIA' : 'CARREGANDO'}
                >
                  <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                    <p>
                      Entre com sua conta Google/Firebase para consultar ou gerenciar seus jogos
                      salvos com isolamento criptográfico de usuário.
                    </p>
                    {authError && (
                      <p role="alert" className="text-rose-600 dark:text-rose-400 font-medium">
                        {authError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleFirebaseGoogleSignIn()}
                      aria-label="Entrar com Google via Firebase Auth para consultar Meus Jogos"
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold cursor-pointer"
                    >
                      {authBusy ? 'Autenticando...' : 'Entrar com Google (Firebase Auth)'}
                    </button>
                  </div>
                </DashboardCard>
              ))}

            {state.selectedBottomTab === MainBottomTab.FINANCEIRO && (
              <FinancialScreen
                state={state}
                onUpdateBudgetCents={(b, u) => {
                  setState((prev) => Phase2StateController.updateBudgetInCents(prev, b, u));
                  if (
                    firebaseUser &&
                    Number.isSafeInteger(b) &&
                    b >= 600 &&
                    Number.isSafeInteger(u) &&
                    u >= 100
                  ) {
                    void (async () => {
                      try {
                        await fetchWithCombinatorialAuth('/api/combinatorial/config', {
                          expectedUserId: firebaseUser.uid,
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                          },
                          body: JSON.stringify({
                            budgetCents: b,
                            unitBetPriceCents: u,
                          }),
                        });
                      } catch {
                        // Mantém estado local resiliente
                      }
                    })();
                  }
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Rodapé Institucional */}
      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-4 border-t border-slate-200/90 dark:border-emerald-900/50 text-[11px] text-slate-600 dark:text-slate-400 text-center">
        <span>
          Mega-Sena AI • Base Oficial CAIXA (#1 a #
          {phase3State.summary?.lastValidatedContestNumber ?? 3080}) • P(Sena) = 1 / 50.063.860 •
          Sem vínculo com casas de apostas
        </span>
      </footer>

      {/* 2. BottomNavigationBar (5 Áreas Principais) */}
      <BottomNavigationBar
        selectedTab={state.selectedBottomTab}
        onSelectTab={handleSelectTab}
      />

      {/* Modal de Auditoria de Concurso Individual (Fase 3) */}
      <ContestAuditDetailModal
        contest={phase3State.selectedContestDetail}
        onClose={() => setPhase3State((prev) => ({ ...prev, selectedContestDetail: null }))}
      />

      {/* Modal de Contingência Determinística: Registrar Concurso Oficial Verificado */}
      <RegisterOfficialContestModal
        isOpen={isRegisterContestModalOpen}
        onClose={() => setIsRegisterContestModalOpen(false)}
        suggestedNextContestNumber={
          (phase3State.latestValidatedContest?.contestNumber ??
            phase3State.summary?.lastValidatedContestNumber ??
            3080) + 1
        }
        firebaseUserUid={firebaseUser?.uid ?? null}
        authBusy={authBusy}
        onSignInClick={() => void handleFirebaseGoogleSignIn()}
        onRegistered={handleManualOfficialContestRegistered}
      />

      {/* Modal de Documentação Arquitetural e Código Kotlin */}
      <ArchitectureDocsModal
        isOpen={isArchModalOpen}
        onClose={() => setIsArchModalOpen(false)}
      />
    </div>
  );
}
