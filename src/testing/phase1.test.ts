/**
 * MÓDULO 9: TESTING — Suíte de Testes Unitários Iniciais da Fase 1/10 (Seção 11)
 *
 * Cobre obrigatoriamente:
 * 1. Validação de seis dezenas
 * 2. Rejeição de dezenas repetidas
 * 3. Rejeição de números menores que 01
 * 4. Rejeição de números maiores que 60
 * 5. Identificação de concursos duplicados
 * 6. Validação de orçamento
 * 7. Conversão monetária em centavos (inteiros, proibindo Float/Double)
 * 8. Integridade dos modelos de dados
 * 9. Tratamento de dados ausentes
 * 10. Estados de erro, carregamento e idempotência de importação
 */

import { describe, expect, it } from 'vitest';
import {
  AnalysisWindow,
  HistoricalSyncState,
  INITIAL_PRODUCT_CONFIG,
  StrategyType,
  ValidationStatus,
} from '../core/AppConfig';
import { MonetaryCents } from '../core/MonetaryValue';
import { OfficialResultImporterService } from '../data/importers/OfficialResultImporterContract';
import { Concurso } from '../domain/models/Entities';
import { DomainValidators } from '../domain/validators/DomainValidators';
import { SecurityGuard } from '../security/SecurityGuard';

const SAMPLE_HASH_64 =
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('FASE 1/10 — Testes de Domínio, Precisão Monetária e Integridade Estatística', () => {
  it('1. Validação de seis dezenas distintas válidas no intervalo 01..60', () => {
    const result = DomainValidators.validateSixNumbers([1, 12, 23, 34, 45, 60]);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);

    const wrongLength5 = DomainValidators.validateSixNumbers([1, 2, 3, 4, 5]);
    expect(wrongLength5.valid).toBe(false);
    expect(wrongLength5.errors.some((e) => e.includes('exatamente 6'))).toBe(true);

    const wrongLength7 = DomainValidators.validateSixNumbers([1, 2, 3, 4, 5, 6, 7]);
    expect(wrongLength7.valid).toBe(false);
  });

  it('2. Rejeição de dezenas repetidas em uma mesma combinação ou concurso', () => {
    const repeated = DomainValidators.validateSixNumbers([5, 18, 22, 22, 41, 59]);
    expect(repeated.valid).toBe(false);
    expect(repeated.errors.some((e) => e.includes('Dezena repetida detectada'))).toBe(true);
  });

  it('3. Rejeição de números menores que 01 (zero ou negativos)', () => {
    const withZero = DomainValidators.validateSixNumbers([0, 10, 20, 30, 40, 50]);
    expect(withZero.valid).toBe(false);
    expect(withZero.errors.some((e) => e.includes('menores que 01'))).toBe(true);

    const withNegative = DomainValidators.validateSixNumbers([-4, 10, 20, 30, 40, 50]);
    expect(withNegative.valid).toBe(false);
    expect(withNegative.errors.some((e) => e.includes('menores que 01'))).toBe(true);
  });

  it('4. Rejeição de números maiores que 60', () => {
    const with61 = DomainValidators.validateSixNumbers([4, 12, 25, 36, 48, 61]);
    expect(with61.valid).toBe(false);
    expect(with61.errors.some((e) => e.includes('maiores que 60'))).toBe(true);
  });

  it('5. Identificação e rejeição de concursos duplicados e verificação de idempotência', async () => {
    const existingContest: Concurso = {
      contestId: 2500,
      contestDate: '2022-07-16',
      numbers: [2, 14, 21, 33, 44, 58],
      source: 'CAIXA_OFICIAL',
      importedAt: '2026-01-01T00:00:00.000Z',
      validatedAt: '2026-01-01T00:00:00.000Z',
      validationStatus: ValidationStatus.VALIDATED,
      sourceHash: SAMPLE_HASH_64,
    };

    const duplicateOutcome = DomainValidators.validateConcurso(
      {
        ...existingContest,
        contestId: 2500,
      },
      [existingContest]
    );
    expect(duplicateOutcome.valid).toBe(false);
    expect(duplicateOutcome.errors.some((e) => e.includes('Concurso duplicado'))).toBe(true);

    // Teste de importação idempotente
    const importer = new OfficialResultImporterService();
    const report = await importer.validateAndStageImport(
      [
        {
          contestId: 2500,
          contestDate: '2022-07-16',
          numbers: [2, 14, 21, 33, 44, 58],
          sourceUrlOrIdentifier: 'CAIXA_OFICIAL',
          rawPayloadHash: SAMPLE_HASH_64,
        },
      ],
      [existingContest],
      true
    );
    expect(report.skippedDuplicateCount).toBe(1);
    expect(report.importedValidatedCount).toBe(0);
  });

  it('6. Validação de orçamento em centavos inteiros e rejeição de tipos flutuantes ou insuficientes', () => {
    const validBudget = DomainValidators.validateBudgetConfiguration(3000, 500);
    expect(validBudget.valid).toBe(true);

    const floatBudget = DomainValidators.validateBudgetConfiguration(30.5, 500);
    expect(floatBudget.valid).toBe(false);
    expect(floatBudget.errors.some((e) => e.includes('centavos inteiros'))).toBe(true);

    const insufficientBudget = DomainValidators.validateBudgetConfiguration(400, 500);
    expect(insufficientBudget.valid).toBe(false);
    expect(insufficientBudget.errors.some((e) => e.includes('Orçamento insuficiente'))).toBe(
      true
    );
  });

  it('7. Conversão monetária estrita em centavos inteiros (R$ 30,00 = 3000 centavos)', () => {
    expect(INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents).toBe(3000);

    const parsed30 = MonetaryCents.parseBrlStringToCents('R$ 30,00');
    expect(parsed30.toCents()).toBe(3000);
    expect(parsed30.formatBRL()).toBe('R$ 30,00');

    const parsed1234 = MonetaryCents.parseBrlStringToCents('1.234,56');
    expect(parsed1234.toCents()).toBe(123456);
    expect(parsed1234.formatBRL()).toBe('R$ 1.234,56');

    const capacity = MonetaryCents.calculateBudgetCapacity(3000, 500);
    expect(capacity.maxAffordableGames).toBe(6);
    expect(capacity.totalAllocatedCents).toBe(3000);
    expect(capacity.remainingBalanceCents).toBe(0);

    // Rejeita ponto flutuante direto em fromCents
    expect(() => MonetaryCents.fromCents(29.99)).toThrow();
  });

  it('8. Integridade dos modelos de dados, estratégia MISTA e bloqueio de vazamento temporal (Data Leakage)', () => {
    // Composição MISTA válida: 3 quentes + 2 intermediárias + 1 fria = 6
    const validComp = DomainValidators.validateMixedComposition(3, 2, 1);
    expect(validComp.valid).toBe(true);

    // Composição inválida: soma != 6
    const invalidComp = DomainValidators.validateMixedComposition(3, 2, 2);
    expect(invalidComp.valid).toBe(false);

    // Detecção de vazamento temporal (contestCutoff > limite retrospectivo)
    const leakageCheck = DomainValidators.validateStatisticalSnapshot(
      {
        id: 'snap_2600',
        contestCutoff: 2600,
        analysisWindow: AnalysisWindow.LAST_100,
        calculatedAt: '2026-01-01T00:00:00.000Z',
        algorithmVersion: '1.0.0',
      },
      2550 // Limite retrospectivo é 2550, logo 2600 é vazamento do futuro
    );
    expect(leakageCheck.valid).toBe(false);
    expect(leakageCheck.errors.some((e) => e.includes('Data Leakage'))).toBe(true);
  });

  it('9. Tratamento seguro de dados ausentes (null / undefined / campos vazios)', () => {
    expect(DomainValidators.validateConcurso(null).valid).toBe(false);
    expect(DomainValidators.validateConcurso(undefined).valid).toBe(false);
    expect(DomainValidators.validateStatisticalSnapshot(null).valid).toBe(false);
    expect(DomainValidators.validateBettingSession(null).valid).toBe(false);
    expect(DomainValidators.validateSixNumbers(null).valid).toBe(false);
    expect(() => MonetaryCents.parseBrlStringToCents('   ')).toThrow();
  });

  it('10. Estados de carregamento/vazio e isolamento de segurança por UID', () => {
    expect(HistoricalSyncState.AWAITING_OFFICIAL_IMPORT).toBe(
      'AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS'
    );
    expect(INITIAL_PRODUCT_CONFIG.primaryStrategy).toBe(StrategyType.MISTA);

    // Isolamento de UID: bloqueia acesso cruzado
    expect(() => SecurityGuard.assertAuthenticatedOwner(null, 'user_123')).toThrow(
      /ACESSO NEGADO/
    );
    expect(() => SecurityGuard.assertAuthenticatedOwner('user_abc', 'user_xyz')).toThrow(
      /VIOLAÇÃO DE ISOLAMENTO/
    );
    expect(() =>
      SecurityGuard.assertAuthenticatedOwner('user_123', 'user_123')
    ).not.toThrow();
  });
});
