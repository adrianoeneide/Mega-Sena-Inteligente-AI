/**
 * MÓDULO 4: PRESENTATION / UI STATE — Estado Imutável e Controlador Puro da Fase 2/10
 *
 * Espelha fielmente `UiState.kt` e `MainUiViewModel.kt` do projeto Android nativo (`/android`),
 * preservando a Clean Architecture, MVVM e Repository Pattern da Fase 1.
 */

import {
  AnalysisWindow,
  HistoricalSyncState,
  INITIAL_PRODUCT_CONFIG,
  NumberCategory,
  StrategyType,
} from '../../core/AppConfig';
import { DomainValidators } from '../../domain/validators/DomainValidators';

export enum MainBottomTab {
  INICIO = 'INICIO',
  ESTATISTICAS = 'ESTATISTICAS',
  GERAR_JOGOS = 'GERAR_JOGOS',
  MEUS_JOGOS = 'MEUS_JOGOS',
  FINANCEIRO = 'FINANCEIRO',
}

export enum SecondaryOverlayRoute {
  NONE = 'NONE',
  CONFIGURACOES = 'CONFIGURACOES',
  HISTORICO_CONCURSOS = 'HISTORICO_CONCURSOS',
  SIMULACOES = 'SIMULACOES',
  IA_EXPLICATIVA = 'IA_EXPLICATIVA',
}

export enum ScreenViewStateMode {
  CONTENT_READY = 'CONTENT_READY',
  EMPTY_STATE = 'EMPTY_STATE',
  LOADING_STATE = 'LOADING_STATE',
  ERROR_STATE = 'ERROR_STATE',
}

export interface BottomTabItemDescriptor {
  readonly tab: MainBottomTab;
  readonly label: string;
  readonly ariaDescription: string;
}

export const MAIN_BOTTOM_TABS: readonly BottomTabItemDescriptor[] = Object.freeze([
  {
    tab: MainBottomTab.INICIO,
    label: 'Início',
    ariaDescription: 'Aba Início e Dashboard Principal',
  },
  {
    tab: MainBottomTab.ESTATISTICAS,
    label: 'Estatísticas',
    ariaDescription: 'Aba Estatísticas das 60 Dezenas',
  },
  {
    tab: MainBottomTab.GERAR_JOGOS,
    label: 'Gerar jogos',
    ariaDescription: 'Aba Configurar Geração de Jogos',
  },
  {
    tab: MainBottomTab.MEUS_JOGOS,
    label: 'Meus jogos',
    ariaDescription: 'Aba Jogos Salvos Locais',
  },
  {
    tab: MainBottomTab.FINANCEIRO,
    label: 'Financeiro',
    ariaDescription: 'Aba Orçamento e Controle Financeiro em Centavos',
  },
]);

export interface DemoVisualNumberIndicator {
  readonly number: number;
  readonly demoCategory: NumberCategory | null;
  readonly demoFrequencyText: string;
  readonly demoDelayText: string;
  readonly isDemonstrationVisualOnly: boolean;
}

export interface SavedDemoGameItem {
  readonly id: string;
  readonly createdAtLabel: string;
  readonly targetContestLabel: string;
  readonly numbers: readonly [number, number, number, number, number, number];
  readonly estimatedCostCents: number;
  readonly statusLabel: string;
  readonly strategy: StrategyType;
  readonly isDemonstrationRecord: boolean;
}

export interface Phase2UiState {
  readonly selectedBottomTab: MainBottomTab;
  readonly navigationBackStack: readonly MainBottomTab[];
  readonly activeOverlay: SecondaryOverlayRoute;
  readonly isDarkTheme: boolean; // Tema escuro como principal
  readonly fontScaleMode: 'normal' | 'large';
  readonly viewStateMode: ScreenViewStateMode;
  readonly showDemoVisualIndicators: boolean;
  readonly selectedAnalysisWindow: AnalysisWindow;

  // Parâmetros de geração (Estratégia MISTA — soma obrigatória = 6)
  readonly selectedStrategy: StrategyType;
  readonly numbersPerGame: number;
  readonly requestedGamesCount: number;
  readonly hotCountTarget: number;
  readonly intermediateCountTarget: number;
  readonly coldCountTarget: number;
  readonly generationBannerNotice: string | null;

  // Controle financeiro estrito em centavos inteiros
  readonly budgetPerContestCents: number; // 3000 = R$ 30,00
  readonly unitBetPriceCents: number; // 500 = R$ 5,00
  readonly reservedAmountCents: number;
  readonly financialValidationError: string | null;

  // Jogos salvos apenas em estado local demonstrativo
  readonly savedGames: readonly SavedDemoGameItem[];
  readonly selectedGameForDetail: SavedDemoGameItem | null;

  // Diálogo de confirmação
  readonly isLogoutDialogVisible: boolean;
  readonly statusFeedbackBanner: string | null;
  readonly historicalSyncState: HistoricalSyncState;
}

export function createInitialPhase2UiState(): Phase2UiState {
  return {
    selectedBottomTab: MainBottomTab.INICIO,
    navigationBackStack: [MainBottomTab.INICIO],
    activeOverlay: SecondaryOverlayRoute.NONE,
    isDarkTheme: true, // Tema escuro como opção visual principal
    fontScaleMode: 'normal',
    viewStateMode: ScreenViewStateMode.CONTENT_READY,
    showDemoVisualIndicators: false,
    selectedAnalysisWindow: AnalysisWindow.LAST_100,
    selectedStrategy: StrategyType.MISTA,
    numbersPerGame: INITIAL_PRODUCT_CONFIG.numbersPerGame,
    requestedGamesCount: 2,
    hotCountTarget: 3,
    intermediateCountTarget: 2,
    coldCountTarget: 1,
    generationBannerNotice: null,
    budgetPerContestCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents, // 3000 centavos
    unitBetPriceCents: 500, // Configuração financeira da Fase 2 preservada sem alteração silenciosa (Seção 12)
    reservedAmountCents: 0,
    financialValidationError: null,
    savedGames: [],
    selectedGameForDetail: null,
    isLogoutDialogVisible: false,
    statusFeedbackBanner: null,
    historicalSyncState: HistoricalSyncState.AWAITING_OFFICIAL_IMPORT,
  };
}

export function computeDerivedPhase2Metrics(state: Phase2UiState) {
  const availableBalanceCents = Math.max(0, state.budgetPerContestCents - state.reservedAmountCents);
  const maxAffordableGamesInBudget =
    state.unitBetPriceCents > 0
      ? Math.floor(state.budgetPerContestCents / state.unitBetPriceCents)
      : 0;
  const estimatedGenerationCostCents = state.requestedGamesCount * state.unitBetPriceCents;
  const isGenerationWithinBudget = estimatedGenerationCostCents <= availableBalanceCents;
  const distributionCheck = DomainValidators.validateMixedComposition(
    state.hotCountTarget,
    state.intermediateCountTarget,
    state.coldCountTarget
  );
  const canNavigateBack =
    state.selectedGameForDetail !== null ||
    state.isLogoutDialogVisible ||
    state.activeOverlay !== SecondaryOverlayRoute.NONE ||
    state.navigationBackStack.length > 1 ||
    state.selectedBottomTab !== MainBottomTab.INICIO;

  return {
    availableBalanceCents,
    maxAffordableGamesInBudget,
    estimatedGenerationCostCents,
    isGenerationWithinBudget,
    isMixedDistributionValid: distributionCheck.valid,
    distributionErrors: distributionCheck.errors,
    totalSelectedNumbers:
      state.hotCountTarget + state.intermediateCountTarget + state.coldCountTarget,
    canNavigateBack,
  };
}

export class Phase2StateController {
  public static selectBottomTab(state: Phase2UiState, tab: MainBottomTab): Phase2UiState {
    const updatedStack =
      state.selectedBottomTab !== tab
        ? [...state.navigationBackStack, tab].slice(-10)
        : state.navigationBackStack;
    return {
      ...state,
      selectedBottomTab: tab,
      navigationBackStack: updatedStack,
      activeOverlay: SecondaryOverlayRoute.NONE,
      generationBannerNotice: null,
      statusFeedbackBanner: null,
    };
  }

  public static openOverlay(
    state: Phase2UiState,
    overlay: SecondaryOverlayRoute
  ): Phase2UiState {
    return {
      ...state,
      activeOverlay: overlay,
      statusFeedbackBanner: null,
    };
  }

  public static handleBackPress(state: Phase2UiState): {
    readonly nextState: Phase2UiState;
    readonly consumed: boolean;
  } {
    if (state.selectedGameForDetail !== null) {
      return {
        nextState: { ...state, selectedGameForDetail: null },
        consumed: true,
      };
    }
    if (state.isLogoutDialogVisible) {
      return {
        nextState: { ...state, isLogoutDialogVisible: false },
        consumed: true,
      };
    }
    if (state.activeOverlay !== SecondaryOverlayRoute.NONE) {
      return {
        nextState: { ...state, activeOverlay: SecondaryOverlayRoute.NONE },
        consumed: true,
      };
    }
    if (state.navigationBackStack.length > 1) {
      const nextStack = state.navigationBackStack.slice(0, -1);
      const previousTab = nextStack[nextStack.length - 1];
      return {
        nextState: {
          ...state,
          selectedBottomTab: previousTab,
          navigationBackStack: nextStack,
        },
        consumed: true,
      };
    }
    if (state.selectedBottomTab !== MainBottomTab.INICIO) {
      return {
        nextState: {
          ...state,
          selectedBottomTab: MainBottomTab.INICIO,
          navigationBackStack: [MainBottomTab.INICIO],
        },
        consumed: true,
      };
    }
    return { nextState: state, consumed: false };
  }

  public static updateMixedDistribution(
    state: Phase2UiState,
    hot: number,
    intermediate: number,
    cold: number
  ): Phase2UiState {
    const check = DomainValidators.validateMixedComposition(hot, intermediate, cold);
    return {
      ...state,
      hotCountTarget: hot,
      intermediateCountTarget: intermediate,
      coldCountTarget: cold,
      generationBannerNotice: check.valid ? null : check.errors.join(' '),
    };
  }

  public static updateBudgetInCents(
    state: Phase2UiState,
    newBudgetCents: number,
    newUnitPriceCents: number
  ): Phase2UiState {
    if (
      !Number.isInteger(newBudgetCents) ||
      !Number.isInteger(newUnitPriceCents) ||
      newBudgetCents <= 0 ||
      newUnitPriceCents <= 0
    ) {
      return {
        ...state,
        financialValidationError:
          'Valores negativos, zero ou decimais flutuantes não são permitidos. Informe valores positivos em centavos inteiros.',
      };
    }

    const validation = DomainValidators.validateBudgetConfiguration(
      newBudgetCents,
      newUnitPriceCents
    );
    if (!validation.valid) {
      return {
        ...state,
        financialValidationError: validation.errors.join(' '),
      };
    }

    if (state.reservedAmountCents > newBudgetCents) {
      return {
        ...state,
        financialValidationError: `O orçamento (${newBudgetCents} centavos) não pode ser menor que o valor já reservado (${state.reservedAmountCents} centavos).`,
      };
    }

    return {
      ...state,
      budgetPerContestCents: newBudgetCents,
      unitBetPriceCents: newUnitPriceCents,
      financialValidationError: null,
      statusFeedbackBanner: `Orçamento atualizado com sucesso: ${newBudgetCents} centavos.`,
    };
  }

  public static loadDemoGames(state: Phase2UiState): Phase2UiState {
    const unitCost = state.unitBetPriceCents;
    if (unitCost * 2 > state.budgetPerContestCents) {
      return {
        ...state,
        financialValidationError:
          'Orçamento configurado insuficiente para reservar os 2 jogos demonstrativos.',
      };
    }

    const demoGames: readonly SavedDemoGameItem[] = [
      {
        id: 'DEMO-01',
        createdAtLabel: 'Demonstração Visual (Fase 2)',
        targetContestLabel: 'Concurso Demonstrativo (Não Oficial)',
        numbers: [4, 12, 23, 38, 45, 59],
        estimatedCostCents: unitCost,
        statusLabel: 'DEMONSTRAÇÃO LOCAL',
        strategy: StrategyType.MISTA,
        isDemonstrationRecord: true,
      },
      {
        id: 'DEMO-02',
        createdAtLabel: 'Demonstração Visual (Fase 2)',
        targetContestLabel: 'Concurso Demonstrativo (Não Oficial)',
        numbers: [7, 19, 28, 34, 47, 56],
        estimatedCostCents: unitCost,
        statusLabel: 'DEMONSTRAÇÃO LOCAL',
        strategy: StrategyType.MISTA,
        isDemonstrationRecord: true,
      },
    ];

    return {
      ...state,
      savedGames: demoGames,
      reservedAmountCents: unitCost * demoGames.length,
      financialValidationError: null,
      viewStateMode: ScreenViewStateMode.CONTENT_READY,
    };
  }

  public static clearDemoGames(state: Phase2UiState): Phase2UiState {
    return {
      ...state,
      savedGames: [],
      reservedAmountCents: 0,
      selectedGameForDetail: null,
    };
  }
}
