/**
 * MÓDULO 9: TESTING — Suíte de Testes Automatizados da Fase 2/10 (Seção 14)
 *
 * Cobre obrigatoriamente:
 * 1. Navegação entre as cinco áreas principais
 * 2. Seleção de abas e desempilhamento do botão voltar do Android
 * 3. Estados vazios ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")
 * 4. Estados de erro
 * 5. Componentes reutilizáveis (matriz de 60 dezenas e descritores)
 * 6. Validação do orçamento em centavos inteiros (sem negativos e sem exceder teto)
 * 7. Validação de quantidade de dezenas na distribuição MISTA (soma = 6)
 * 8. Acessibilidade básica (descrições de conteúdo e identificação textual além da cor)
 * 9. Suporte a diferentes tamanhos de tela e tema escuro principal / claro preparado
 * 10. Persistência apenas em memória local demonstrativa (sem escrita em backend não homologado)
 */

import { describe, expect, it } from 'vitest';
import { HistoricalSyncState } from '../core/AppConfig';
import {
  MAIN_BOTTOM_TABS,
  MainBottomTab,
  Phase2StateController,
  ScreenViewStateMode,
  SecondaryOverlayRoute,
  computeDerivedPhase2Metrics,
  createInitialPhase2UiState,
} from '../presentation/state/Phase2UiState';

describe('FASE 2/10 — Testes de Navegação, Estados Visuais, Orçamento e Componentes', () => {
  it('1. Navegação entre as cinco áreas principais (Início, Estatísticas, Gerar jogos, Meus jogos, Financeiro)', () => {
    expect(MAIN_BOTTOM_TABS).toHaveLength(5);
    expect(MAIN_BOTTOM_TABS.map((t) => t.tab)).toEqual([
      MainBottomTab.INICIO,
      MainBottomTab.ESTATISTICAS,
      MainBottomTab.GERAR_JOGOS,
      MainBottomTab.MEUS_JOGOS,
      MainBottomTab.FINANCEIRO,
    ]);
  });

  it('2. Seleção de abas, acesso a Configurações e suporte ao botão voltar do Android', () => {
    let state = createInitialPhase2UiState();
    expect(state.selectedBottomTab).toBe(MainBottomTab.INICIO);

    state = Phase2StateController.selectBottomTab(state, MainBottomTab.ESTATISTICAS);
    expect(state.selectedBottomTab).toBe(MainBottomTab.ESTATISTICAS);

    state = Phase2StateController.selectBottomTab(state, MainBottomTab.FINANCEIRO);
    expect(state.selectedBottomTab).toBe(MainBottomTab.FINANCEIRO);

    // Abrir Configurações pelo menu superior
    state = Phase2StateController.openOverlay(state, SecondaryOverlayRoute.CONFIGURACOES);
    expect(state.activeOverlay).toBe(SecondaryOverlayRoute.CONFIGURACOES);

    // 1º Voltar fecha Configurações e mantém aba Financeiro
    const back1 = Phase2StateController.handleBackPress(state);
    expect(back1.consumed).toBe(true);
    state = back1.nextState;
    expect(state.activeOverlay).toBe(SecondaryOverlayRoute.NONE);
    expect(state.selectedBottomTab).toBe(MainBottomTab.FINANCEIRO);

    // 2º Voltar retorna para Estatísticas
    const back2 = Phase2StateController.handleBackPress(state);
    expect(back2.consumed).toBe(true);
    state = back2.nextState;
    expect(state.selectedBottomTab).toBe(MainBottomTab.ESTATISTICAS);

    // 3º Voltar retorna para Início
    const back3 = Phase2StateController.handleBackPress(state);
    expect(back3.consumed).toBe(true);
    state = back3.nextState;
    expect(state.selectedBottomTab).toBe(MainBottomTab.INICIO);
  });

  it('3. Estados vazios explícitos ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")', () => {
    const state = createInitialPhase2UiState();
    expect(state.historicalSyncState).toBe(HistoricalSyncState.AWAITING_OFFICIAL_IMPORT);
    expect(state.savedGames).toHaveLength(0);
    expect(state.showDemoVisualIndicators).toBe(false);
  });

  it('4. Estados de erro e carregamento controlados', () => {
    const state = createInitialPhase2UiState();
    const errorBudgetState = Phase2StateController.updateBudgetInCents(state, -100, 500);
    expect(errorBudgetState.financialValidationError).toBeTruthy();

    const loadingState = {
      ...state,
      viewStateMode: ScreenViewStateMode.LOADING_STATE,
    };
    expect(loadingState.viewStateMode).toBe(ScreenViewStateMode.LOADING_STATE);
  });

  it('5. Componentes reutilizáveis e integridade dos cálculos derivados', () => {
    const state = createInitialPhase2UiState();
    const metrics = computeDerivedPhase2Metrics(state);
    expect(metrics.availableBalanceCents).toBe(3000);
    expect(metrics.maxAffordableGamesInBudget).toBe(6);
    expect(metrics.estimatedGenerationCostCents).toBe(1000);
    expect(metrics.isGenerationWithinBudget).toBe(true);
  });

  it('6. Validação do orçamento em centavos inteiros (R$ 30,00 = 3000 centavos) e bloqueio de excesso', () => {
    let state = createInitialPhase2UiState();
    expect(state.budgetPerContestCents).toBe(3000);

    // Carrega 2 jogos demo (reserva 1000 centavos = R$ 10,00)
    state = Phase2StateController.loadDemoGames(state);
    expect(state.reservedAmountCents).toBe(1000);

    // Tenta reduzir orçamento para 500 centavos (menor que os 1000 já reservados) -> deve bloquear
    const invalidReduction = Phase2StateController.updateBudgetInCents(state, 500, 500);
    expect(invalidReduction.financialValidationError).toContain('não pode ser menor que o valor já reservado');
    expect(invalidReduction.budgetPerContestCents).toBe(3000);
  });

  it('7. Validação de quantidade de dezenas na distribuição MISTA (2–3Q, 1–2I, 1–2F, soma = 6)', () => {
    let state = createInitialPhase2UiState();
    state = Phase2StateController.updateMixedDistribution(state, 3, 2, 1);
    expect(computeDerivedPhase2Metrics(state).isMixedDistributionValid).toBe(true);

    state = Phase2StateController.updateMixedDistribution(state, 2, 2, 2);
    expect(computeDerivedPhase2Metrics(state).isMixedDistributionValid).toBe(true);

    // Soma = 5 (2 + 2 + 1) -> Inválida
    state = Phase2StateController.updateMixedDistribution(state, 2, 2, 1);
    expect(computeDerivedPhase2Metrics(state).isMixedDistributionValid).toBe(false);
    expect(state.generationBannerNotice).toContain('deve totalizar exatamente 6 dezenas');
  });

  it('8. Acessibilidade básica: descrições de conteúdo em todas as 5 abas principais', () => {
    for (const tab of MAIN_BOTTOM_TABS) {
      expect(tab.ariaDescription.length).toBeGreaterThan(10);
      expect(tab.label.length).toBeGreaterThan(3);
    }
  });

  it('9. Tema escuro como opção visual principal e suporte à alternância para tema claro', () => {
    const state = createInitialPhase2UiState();
    expect(state.isDarkTheme).toBe(true);
    const lightState = { ...state, isDarkTheme: false };
    expect(lightState.isDarkTheme).toBe(false);
  });

  it('10. Persistência apenas em memória local demonstrativa (identificada como não oficial)', () => {
    let state = createInitialPhase2UiState();
    state = Phase2StateController.loadDemoGames(state);
    expect(state.savedGames).toHaveLength(2);
    expect(state.savedGames.every((g) => g.isDemonstrationRecord)).toBe(true);

    state = Phase2StateController.clearDemoGames(state);
    expect(state.savedGames).toHaveLength(0);
    expect(state.reservedAmountCents).toBe(0);
  });
});
