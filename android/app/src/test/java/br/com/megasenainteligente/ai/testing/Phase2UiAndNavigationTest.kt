package br.com.megasenainteligente.ai.testing

import br.com.megasenainteligente.ai.core.AnalysisWindow
import br.com.megasenainteligente.ai.presentation.state.MainBottomTab
import br.com.megasenainteligente.ai.presentation.state.ScreenViewStateMode
import br.com.megasenainteligente.ai.presentation.state.SecondaryOverlayRoute
import br.com.megasenainteligente.ai.presentation.viewmodel.MainUiViewModel
import org.junit.Assert.*
import org.junit.Test

/**
 * MÓDULO 9: TESTING — Testes Unitários JUnit4 da Fase 2/10 (Interface, Navegação, Estados e Validações)
 */
class Phase2UiAndNavigationTest {

    @Test
    fun `deve navegar entre as 5 abas inferiores e desempilhar corretamente no botao voltar`() {
        val vm = MainUiViewModel()
        assertEquals(MainBottomTab.INICIO, vm.uiState.value.selectedBottomTab)
        assertTrue(vm.uiState.value.isDarkTheme) // Tema escuro como principal

        vm.selectBottomTab(MainBottomTab.ESTATISTICAS)
        assertEquals(MainBottomTab.ESTATISTICAS, vm.uiState.value.selectedBottomTab)

        vm.selectBottomTab(MainBottomTab.GERAR_JOGOS)
        assertEquals(MainBottomTab.GERAR_JOGOS, vm.uiState.value.selectedBottomTab)

        // Pressionar voltar deve retornar para ESTATISTICAS
        assertTrue(vm.handleBackPress())
        assertEquals(MainBottomTab.ESTATISTICAS, vm.uiState.value.selectedBottomTab)

        // Pressionar voltar novamente deve retornar para INICIO
        assertTrue(vm.handleBackPress())
        assertEquals(MainBottomTab.INICIO, vm.uiState.value.selectedBottomTab)
    }

    @Test
    fun `deve abrir Configuracoes pelo menu superior e fechar ao acionar voltar`() {
        val vm = MainUiViewModel()
        vm.openOverlay(SecondaryOverlayRoute.CONFIGURACOES)
        assertEquals(SecondaryOverlayRoute.CONFIGURACOES, vm.uiState.value.activeOverlay)

        assertTrue(vm.handleBackPress())
        assertEquals(SecondaryOverlayRoute.NONE, vm.uiState.value.activeOverlay)
    }

    @Test
    fun `deve validar soma obrigatoria de 6 dezenas na distribuicao mista`() {
        val vm = MainUiViewModel()
        vm.updateMixedDistribution(3, 2, 1)
        assertTrue(vm.uiState.value.isMixedDistributionValid)

        vm.updateMixedDistribution(3, 2, 2) // Soma = 7 (Inválida)
        assertFalse(vm.uiState.value.isMixedDistributionValid)
        assertNotNull(vm.uiState.value.generationBannerNotice)
    }

    @Test
    fun `deve validar orcamento em centavos inteiros e rejeitar valores negativos ou excesso`() {
        val vm = MainUiViewModel()
        assertEquals(3000L, vm.uiState.value.budgetPerContestCents)

        vm.updateBudgetInCents(-500L, 500L)
        assertNotNull(vm.uiState.value.financialValidationError)
        assertEquals(3000L, vm.uiState.value.budgetPerContestCents)

        vm.updateBudgetInCents(5000L, 500L)
        assertNull(vm.uiState.value.financialValidationError)
        assertEquals(5000L, vm.uiState.value.budgetPerContestCents)
    }

    @Test
    fun `deve alternar estados de visualizacao vazio, carregamento, erro e demonstracao local`() {
        val vm = MainUiViewModel()
        vm.setViewStateMode(ScreenViewStateMode.LOADING_STATE)
        assertEquals(ScreenViewStateMode.LOADING_STATE, vm.uiState.value.viewStateMode)

        vm.setViewStateMode(ScreenViewStateMode.ERROR_STATE)
        assertEquals(ScreenViewStateMode.ERROR_STATE, vm.uiState.value.viewStateMode)

        vm.loadDemonstrationSavedGames()
        assertEquals(2, vm.uiState.value.savedGames.size)
        assertEquals(1000L, vm.uiState.value.reservedAmountCents)
        assertEquals(2000L, vm.uiState.value.availableBalanceCents)

        vm.clearDemonstrationSavedGames()
        assertTrue(vm.uiState.value.savedGames.isEmpty())
        assertEquals(0L, vm.uiState.value.reservedAmountCents)

        vm.selectAnalysisWindow(AnalysisWindow.LAST_200)
        assertEquals(AnalysisWindow.LAST_200, vm.uiState.value.selectedAnalysisWindow)
    }
}
