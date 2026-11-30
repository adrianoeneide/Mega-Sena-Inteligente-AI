package br.com.megasenainteligente.ai.testing

import br.com.megasenainteligente.ai.core.AppConfig
import br.com.megasenainteligente.ai.core.MonetaryCents
import br.com.megasenainteligente.ai.domain.DomainValidators
import br.com.megasenainteligente.ai.firebase.AndroidAuthManager
import org.junit.Assert.*
import org.junit.Test

/**
 * MÓDULO 9: TESTING — Testes Unitários JUnit4 Android (Fase 1.1)
 */
class Phase1UnitTest {
    @Test
    fun `deve aceitar 6 dezenas distintas entre 01 e 60`() {
        val result = DomainValidators.validateSixNumbers(listOf(1, 15, 23, 38, 49, 60))
        assertTrue(result.isValid)
    }

    @Test
    fun `deve rejeitar dezenas repetidas`() {
        val result = DomainValidators.validateSixNumbers(listOf(4, 12, 12, 30, 45, 59))
        assertFalse(result.isValid)
    }

    @Test
    fun `deve rejeitar dezenas menores que 01 ou maiores que 60`() {
        assertFalse(DomainValidators.validateSixNumbers(listOf(0, 10, 20, 30, 40, 50)).isValid)
        assertFalse(DomainValidators.validateSixNumbers(listOf(5, 10, 20, 30, 40, 61)).isValid)
    }

    @Test
    fun `deve manter orcamento inicial em 3000 centavos (R$ 30,00)`() {
        val budget = MonetaryCents(AppConfig.INITIAL_BUDGET_CENTS)
        assertEquals(3000L, budget.cents)
        assertEquals("R$ 30,00", budget.formatBRL())
        assertEquals(6, MonetaryCents.maxAffordableGames(3000L, 500L))
    }

    @Test
    fun `deve validar formato de certificados SHA-1 e SHA-256 para homologacao Credential Manager`() {
        val validSha1 = "DA:39:A3:EE:5E:6B:4B:0D:32:55:BF:EF:95:60:18:90:AF:D8:07:09"
        val validSha256 =
            "E3:B0:C4:42:98:FC:1C:14:9A:FB:F4:C8:99:6F:B9:24:27:AE:41:E4:64:9B:93:4C:A4:95:99:1B:78:52:B8:55"
        assertTrue(AndroidAuthManager.isValidSha1Fingerprint(validSha1))
        assertTrue(AndroidAuthManager.isValidSha256Fingerprint(validSha256))
        assertFalse(AndroidAuthManager.isValidSha1Fingerprint("INVALID_SHA1"))
    }
}
