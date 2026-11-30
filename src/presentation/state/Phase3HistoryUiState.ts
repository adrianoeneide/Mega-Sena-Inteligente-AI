/**
 * MÓDULO 4: PRESENTATION / UI STATE — Controlador de Estado da Fase 3/10 (Histórico Oficial e Sincronização)
 *
 * Implementa todos os requisitos da Seção 11 e Seção 13 (Interface):
 * - Exibição do último concurso validado
 * - Busca por número do concurso
 * - Filtro por período de datas e intervalo
 * - Paginação real
 * - Os 7 estados obrigatórios:
 *   1. Carregando (`LOADING`)
 *   2. Histórico disponível (`AVAILABLE`)
 *   3. Histórico ainda não importado (`NOT_IMPORTED` -> "AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")
 *   4. Sincronização em andamento (`SYNC_IN_PROGRESS`)
 *   5. Erro de conexão (`CONNECTION_ERROR`)
 *   6. Dados desatualizados (`OUTDATED`)
 *   7. Divergência aguardando revisão (`NEEDS_REVIEW`)
 * - Atualização após sincronização incremental
 */

import { INITIAL_PRODUCT_CONFIG } from '../../core/AppConfig';
import {
  OfficialCaixaContestRepository,
  PaginatedContestResult,
} from '../../data/importers/OfficialCaixaSyncEngine';
import { Contest, SystemLotteryDataConfig } from '../../domain/models/Entities';

export enum Phase3HistoryVisualState {
  LOADING = 'LOADING',
  AVAILABLE = 'AVAILABLE',
  INCOMPLETE = 'INCOMPLETE',
  NOT_IMPORTED = 'NOT_IMPORTED',
  SYNC_IN_PROGRESS = 'SYNC_IN_PROGRESS',
  CONNECTION_ERROR = 'CONNECTION_ERROR',
  OUTDATED = 'OUTDATED',
  NEEDS_REVIEW = 'NEEDS_REVIEW',
}

export const PHASE3_MANDATORY_STATISTICAL_DISCLAIMER =
  'Resultados históricos descrevem sorteios anteriores. Frequências e atrasos não alteram a probabilidade matemática de uma combinação válida ser sorteada.';

export const PHASE3_AWAITING_IMPORT_MESSAGE =
  'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS';

export interface Phase3HistoryUiState {
  readonly visualState: Phase3HistoryVisualState;
  readonly summary: SystemLotteryDataConfig | null;
  readonly latestValidatedContest: Contest | null;
  readonly firstValidatedContest: Contest | null;
  readonly currentPageResult: PaginatedContestResult;
  readonly sortDirection: 'desc' | 'asc';
  readonly searchContestNumberInput: string;
  readonly filterStartDateIso: string;
  readonly filterEndDateIso: string;
  readonly selectedContestDetail: Contest | null;
  readonly lastSyncFeedbackMessage: string | null;
  readonly errorMessage: string | null;
  readonly unitBetPriceCents: number; // 600 centavos = R$ 6,00 (Tabela CAIXA consultada na Fase 3)
  readonly contestBudgetCents: number; // 3000 centavos = R$ 30,00 (Orçamento por concurso)
  readonly isCompleteHistory?: boolean;
  readonly integrityStatus?: string;
}

export function createInitialPhase3HistoryUiState(
  repo?: OfficialCaixaContestRepository
): Phase3HistoryUiState {
  if (!repo || repo.getValidatedContestCount() === 0) {
    return {
      visualState: Phase3HistoryVisualState.NOT_IMPORTED,
      summary: null,
      latestValidatedContest: null,
      firstValidatedContest: null,
      currentPageResult: {
        items: [],
        page: 1,
        pageSize: 15,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        firstContestInPage: null,
        lastContestInPage: null,
      },
      sortDirection: 'desc',
      searchContestNumberInput: '',
      filterStartDateIso: '',
      filterEndDateIso: '',
      selectedContestDetail: null,
      lastSyncFeedbackMessage: null,
      errorMessage: null,
      unitBetPriceCents: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.unitBetPriceCents,
      contestBudgetCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents,
      isCompleteHistory: false,
      integrityStatus: 'EMPTY',
    };
  }

  const summary = repo.getSystemLotteryDataConfig();
  const latestValidatedContest = repo.getLatestValidatedContest();
  const firstValidatedContest = repo.getFirstValidatedContest();
  const currentPageResult = repo.queryValidatedContestsPaginated({
    direction: 'desc',
    page: 1,
    pageSize: 15,
  });

  const isComplete =
    summary.firstValidatedContestNumber === 1 &&
    summary.lastValidatedContestNumber !== null &&
    summary.totalValidatedContests === summary.lastValidatedContestNumber &&
    summary.missingContestGaps.length === 0;

  const visualState =
    summary.totalNeedsReviewContests > 0
      ? Phase3HistoryVisualState.NEEDS_REVIEW
      : !isComplete
      ? Phase3HistoryVisualState.INCOMPLETE
      : Phase3HistoryVisualState.AVAILABLE;

  return {
    visualState,
    summary,
    latestValidatedContest,
    firstValidatedContest,
    currentPageResult,
    sortDirection: 'desc',
    searchContestNumberInput: '',
    filterStartDateIso: '',
    filterEndDateIso: '',
    selectedContestDetail: null,
    lastSyncFeedbackMessage: null,
    errorMessage: null,
    unitBetPriceCents: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.unitBetPriceCents,
    contestBudgetCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents,
    isCompleteHistory: isComplete,
    integrityStatus: isComplete ? 'HEALTHY_COMPLETE' : 'INCOMPLETE_HISTORY',
  };
}

export class Phase3HistoryStateController {
  public static applySearchAndPagination(
    state: Phase3HistoryUiState,
    repo: OfficialCaixaContestRepository,
    params: {
      readonly page?: number;
      readonly pageSize?: number;
      readonly direction?: 'asc' | 'desc';
      readonly searchContestNumberInput?: string;
      readonly filterStartDateIso?: string;
      readonly filterEndDateIso?: string;
    }
  ): Phase3HistoryUiState {
    const direction = params.direction ?? state.sortDirection;
    const searchInput =
      params.searchContestNumberInput !== undefined
        ? params.searchContestNumberInput
        : state.searchContestNumberInput;
    const startDateIso =
      params.filterStartDateIso !== undefined
        ? params.filterStartDateIso
        : state.filterStartDateIso;
    const endDateIso =
      params.filterEndDateIso !== undefined ? params.filterEndDateIso : state.filterEndDateIso;
    const page = params.page ?? state.currentPageResult.page;
    const pageSize = params.pageSize ?? state.currentPageResult.pageSize;

    const parsedSearchNum = searchInput.trim() ? Number.parseInt(searchInput.trim(), 10) : null;

    const pageResult = repo.queryValidatedContestsPaginated({
      direction,
      page,
      pageSize,
      searchContestNumber:
        parsedSearchNum !== null && Number.isFinite(parsedSearchNum) && parsedSearchNum > 0
          ? parsedSearchNum
          : null,
      startDateIso: startDateIso.trim() || null,
      endDateIso: endDateIso.trim() || null,
    });

    return {
      ...state,
      sortDirection: direction,
      searchContestNumberInput: searchInput,
      filterStartDateIso: startDateIso,
      filterEndDateIso: endDateIso,
      currentPageResult: pageResult,
    };
  }

  public static refreshAfterSync(
    state: Phase3HistoryUiState,
    repo: OfficialCaixaContestRepository,
    syncMessage: string
  ): Phase3HistoryUiState {
    const total = repo.getValidatedContestCount();
    if (total === 0) {
      return {
        ...state,
        visualState: Phase3HistoryVisualState.NOT_IMPORTED,
        summary: null,
        latestValidatedContest: null,
        firstValidatedContest: null,
        lastSyncFeedbackMessage: syncMessage,
      };
    }

    const summary = repo.getSystemLotteryDataConfig();
    const latestValidatedContest = repo.getLatestValidatedContest();
    const firstValidatedContest = repo.getFirstValidatedContest();
    const updatedPage = Phase3HistoryStateController.applySearchAndPagination(state, repo, {
      page: 1,
    });

    return {
      ...updatedPage,
      visualState:
        summary.totalNeedsReviewContests > 0
          ? Phase3HistoryVisualState.NEEDS_REVIEW
          : Phase3HistoryVisualState.AVAILABLE,
      summary,
      latestValidatedContest,
      firstValidatedContest,
      lastSyncFeedbackMessage: syncMessage,
      errorMessage: null,
    };
  }
}
