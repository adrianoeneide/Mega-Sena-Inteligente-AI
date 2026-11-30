/**
 * MÓDULO 2: DOMAIN — Validadores Determinísticos de Regras de Negócio e Integridade
 *
 * Cobre:
 * - Validação de exatamente 6 dezenas distintas no intervalo 01..60
 * - Rejeição de dezenas repetidas, menores que 01 ou maiores que 60
 * - Identificação de concursos duplicados e inconsistência histórica
 * - Validação de orçamento e preço unitário em centavos inteiros
 * - Validação de composição experimental mista (2-3 quentes, 1-2 intermediárias, 1-2 frias, total = 6)
 */

import { INITIAL_PRODUCT_CONFIG, ValidationStatus } from '../../core/AppConfig';
import { BettingSession, Concurso, StatisticalSnapshot } from '../models/Entities';

export interface ValidationOutcome {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export class DomainValidators {
  /**
   * Valida um conjunto de dezenas da Mega-Sena:
   * - Deve ser array de exatamente 6 elementos
   * - Todos inteiros entre 01 e 60
   * - Todos estritamente distintos (sem repetições)
   */
  public static validateSixNumbers(numbers: unknown): ValidationOutcome {
    const errors: string[] = [];

    if (!Array.isArray(numbers)) {
      return { valid: false, errors: ['A lista de dezenas deve ser um vetor válido.'] };
    }

    if (numbers.length !== INITIAL_PRODUCT_CONFIG.numbersPerGame) {
      errors.push(
        `Quantidade inválida de dezenas: esperado exatamente ${INITIAL_PRODUCT_CONFIG.numbersPerGame}, recebido ${numbers.length}.`
      );
    }

    const seen = new Set<number>();
    for (let i = 0; i < numbers.length; i++) {
      const value = numbers[i];
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        errors.push(`A dezena na posição ${i + 1} ("${String(value)}") não é um número inteiro.`);
        continue;
      }

      if (value < INITIAL_PRODUCT_CONFIG.minValidNumber) {
        errors.push(
          `Dezena inválida (${value}): não são permitidos números menores que 01.`
        );
      }

      if (value > INITIAL_PRODUCT_CONFIG.maxValidNumber) {
        errors.push(
          `Dezena inválida (${value}): não são permitidos números maiores que 60.`
        );
      }

      if (seen.has(value)) {
        errors.push(`Dezena repetida detectada (${value.toString().padStart(2, '0')}). Todas as 6 dezenas devem ser distintas.`);
      }
      seen.add(value);
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida a integridade completa de uma entidade Concurso e verifica duplicidade contra concursos existentes.
   */
  public static validateConcurso(
    candidate: Partial<Concurso> | null | undefined,
    existingContests: readonly Concurso[] = []
  ): ValidationOutcome {
    const errors: string[] = [];

    if (!candidate) {
      return { valid: false, errors: ['Registro de concurso ausente ou nulo.'] };
    }

    if (
      typeof candidate.contestId !== 'number' ||
      !Number.isInteger(candidate.contestId) ||
      candidate.contestId < 1
    ) {
      errors.push('Identificador do concurso (contestId) deve ser um inteiro positivo.');
    }

    if (!candidate.contestDate || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.contestDate)) {
      errors.push('Data do concurso (contestDate) deve estar no formato ISO YYYY-MM-DD.');
    }

    const numbersValidation = DomainValidators.validateSixNumbers(candidate.numbers);
    if (!numbersValidation.valid) {
      errors.push(...numbersValidation.errors);
    }

    if (!candidate.source || candidate.source.trim().length === 0) {
      errors.push('A fonte de origem dos dados (source) é obrigatória para rastreabilidade.');
    }

    if (!candidate.sourceHash || !/^[a-fA-F0-9]{64}$/.test(candidate.sourceHash)) {
      errors.push('O hash de integridade da origem (sourceHash) deve ser um SHA-256 hexadecimal válido de 64 caracteres.');
    }

    if (!candidate.importedAt || Number.isNaN(Date.parse(candidate.importedAt))) {
      errors.push('Timestamp de importação (importedAt) inválido ou ausente.');
    }

    if (
      candidate.validationStatus !== ValidationStatus.VALIDATED &&
      candidate.validationStatus !== ValidationStatus.PENDING_VALIDATION &&
      candidate.validationStatus !== ValidationStatus.REJECTED
    ) {
      errors.push('Status de validação (validationStatus) inválido.');
    }

    if (
      candidate.validationStatus === ValidationStatus.VALIDATED &&
      (!candidate.validatedAt || Number.isNaN(Date.parse(candidate.validatedAt)))
    ) {
      errors.push('Concursos com status VALIDATED exigem data/hora de validação (validatedAt).');
    }

    // Verificação de duplicidade de identificador ou hash
    if (typeof candidate.contestId === 'number') {
      const duplicateById = existingContests.some((c) => c.contestId === candidate.contestId);
      if (duplicateById) {
        errors.push(`Concurso duplicado: o concurso nº ${candidate.contestId} já está registrado.`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida orçamento e preço unitário em centavos inteiros.
   */
  public static validateBudgetConfiguration(
    budgetCents: unknown,
    unitBetPriceCents: unknown
  ): ValidationOutcome {
    const errors: string[] = [];

    if (typeof budgetCents !== 'number' || !Number.isInteger(budgetCents)) {
      errors.push('O orçamento deve ser representado em centavos inteiros (proibido Float/Double).');
    } else if (budgetCents <= 0) {
      errors.push('O orçamento por concurso deve ser maior que zero.');
    }

    if (typeof unitBetPriceCents !== 'number' || !Number.isInteger(unitBetPriceCents)) {
      errors.push('O preço unitário da aposta simples deve ser representado em centavos inteiros.');
    } else if (unitBetPriceCents <= 0) {
      errors.push('O preço unitário da aposta simples deve ser maior que zero.');
    }

    if (
      typeof budgetCents === 'number' &&
      Number.isInteger(budgetCents) &&
      typeof unitBetPriceCents === 'number' &&
      Number.isInteger(unitBetPriceCents) &&
      budgetCents > 0 &&
      unitBetPriceCents > 0 &&
      budgetCents < unitBetPriceCents
    ) {
      errors.push(
        `Orçamento insuficiente (${budgetCents} centavos) para cobrir ao menos 1 aposta simples (${unitBetPriceCents} centavos).`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida a composição da estratégia MISTA (2..3 quentes, 1..2 intermediárias, 1..2 frias, soma = 6).
   */
  public static validateMixedComposition(
    hotCount: number,
    intermediateCount: number,
    coldCount: number
  ): ValidationOutcome {
    const errors: string[] = [];
    const rules = INITIAL_PRODUCT_CONFIG.experimentalComposition;

    if (!Number.isInteger(hotCount) || hotCount < rules.hotMin || hotCount > rules.hotMax) {
      errors.push(
        `Quantidade de dezenas quentes (${hotCount}) fora da faixa experimental (${rules.hotMin} a ${rules.hotMax}).`
      );
    }
    if (
      !Number.isInteger(intermediateCount) ||
      intermediateCount < rules.intermediateMin ||
      intermediateCount > rules.intermediateMax
    ) {
      errors.push(
        `Quantidade de dezenas intermediárias (${intermediateCount}) fora da faixa experimental (${rules.intermediateMin} a ${rules.intermediateMax}).`
      );
    }
    if (!Number.isInteger(coldCount) || coldCount < rules.coldMin || coldCount > rules.coldMax) {
      errors.push(
        `Quantidade de dezenas frias (${coldCount}) fora da faixa experimental (${rules.coldMin} a ${rules.coldMax}).`
      );
    }

    const total = hotCount + intermediateCount + coldCount;
    if (total !== rules.totalNumbersRequired) {
      errors.push(
        `A soma das categorias (${total}) deve totalizar exatamente ${rules.totalNumbersRequired} dezenas.`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida integridade de um StatisticalSnapshot e impede vazamento temporal.
   */
  public static validateStatisticalSnapshot(
    snapshot: Partial<StatisticalSnapshot> | null | undefined,
    maxAllowedContestCutoff?: number
  ): ValidationOutcome {
    const errors: string[] = [];
    if (!snapshot) {
      return { valid: false, errors: ['Snapshot estatístico nulo ou ausente.'] };
    }

    if (!snapshot.id || snapshot.id.trim() === '') {
      errors.push('Identificador do snapshot é obrigatório.');
    }

    if (
      typeof snapshot.contestCutoff !== 'number' ||
      !Number.isInteger(snapshot.contestCutoff) ||
      snapshot.contestCutoff < 1
    ) {
      errors.push('O concurso de corte (contestCutoff) deve ser um inteiro positivo.');
    }

    if (
      typeof maxAllowedContestCutoff === 'number' &&
      typeof snapshot.contestCutoff === 'number' &&
      snapshot.contestCutoff > maxAllowedContestCutoff
    ) {
      errors.push(
        `Vazamento temporal detectado (Data Leakage): contestCutoff (${snapshot.contestCutoff}) é posterior ao limite retrospectivo permitido (${maxAllowedContestCutoff}).`
      );
    }

    if (!snapshot.analysisWindow) {
      errors.push('A janela temporal analisada (analysisWindow) deve ser informada.');
    }

    if (!snapshot.calculatedAt || Number.isNaN(Date.parse(snapshot.calculatedAt))) {
      errors.push('A data de atualização do cálculo estatístico (calculatedAt) é obrigatória.');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida uma BettingSession garantindo precisão em centavos e respeito ao teto de orçamento.
   */
  public static validateBettingSession(
    session: Partial<BettingSession> | null | undefined
  ): ValidationOutcome {
    const errors: string[] = [];
    if (!session) {
      return { valid: false, errors: ['Sessão de apostas ausente ou nula.'] };
    }

    const budgetCheck = DomainValidators.validateBudgetConfiguration(
      session.budgetLimit,
      session.unitPrice
    );
    if (!budgetCheck.valid) {
      errors.push(...budgetCheck.errors);
    }

    if (!Array.isArray(session.games)) {
      errors.push('A lista de jogos da sessão deve ser um vetor válido.');
    } else if (typeof session.unitPrice === 'number' && typeof session.budgetLimit === 'number') {
      const expectedCost = session.games.length * session.unitPrice;
      if (session.totalCost !== expectedCost) {
        errors.push(
          `Inconsistência contábil: custo total (${session.totalCost}) difere de ${session.games.length} x ${session.unitPrice} (${expectedCost} centavos).`
        );
      }
      if (expectedCost > session.budgetLimit) {
        errors.push(
          `Custo total dos jogos (${expectedCost} centavos) excede o orçamento configurado (${session.budgetLimit} centavos).`
        );
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}
