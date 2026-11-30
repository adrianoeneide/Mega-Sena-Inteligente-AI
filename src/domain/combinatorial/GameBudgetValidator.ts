/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Validador Orçamentário e Financeiro (Seção 4 e Seção 10 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Regras Obrigatórias (Seção 4):
 * 1. Representar valores monetários exclusivamente em centavos inteiros (`Number.isSafeInteger`).
 * 2. Proibir uso de `Float`/`Double` não inteiro para cálculos monetários.
 * 3. Calcular `maxGames = Math.floor(budgetCents / unitBetPriceCents)`.
 * 4. Bloquear qualquer geração que ultrapasse o orçamento total ou o saldo remanescente do concurso.
 * 5. Preservar histórico já salvo caso o usuário altere o orçamento para futuras gerações.
 */

import {
  ContestBudgetConfig,
  DEFAULT_BUDGET_CONFIG_VERSION,
  DEFAULT_CONTEST_BUDGET_CENTS,
  DEFAULT_UNIT_BET_PRICE_CENTS,
} from './CombinatorialModels';

export interface BudgetValidationOutcome {
  readonly isValid: boolean;
  readonly budgetCents: number;
  readonly unitBetPriceCents: number;
  readonly maxTotalGamesInContest: number;
  readonly alreadyCommittedCents: number;
  readonly alreadySavedGamesCount: number;
  readonly availableBalanceBeforeGenerationCents: number;
  readonly maxAdditionalGamesAllowed: number;
  readonly requestedGamesCount: number;
  readonly totalGenerationCostCents: number;
  readonly remainingBalanceAfterGenerationCents: number;
  readonly errors: readonly string[];
}

export class GameBudgetValidator {
  /**
   * Verifica se um valor monetário está estritamente em centavos inteiros seguros.
   */
  public static isStrictIntegerCents(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && Number.isSafeInteger(value);
  }

  /**
   * Cria e valida uma configuração financeira do concurso (`ContestBudgetConfig`).
   */
  public static createContestBudgetConfig(params?: {
    readonly budgetCents?: number;
    readonly unitBetPriceCents?: number;
    readonly contestNumber?: number;
    readonly configurationVersion?: string;
  }): ContestBudgetConfig {
    const budgetCents = params?.budgetCents ?? DEFAULT_CONTEST_BUDGET_CENTS;
    const unitBetPriceCents = params?.unitBetPriceCents ?? DEFAULT_UNIT_BET_PRICE_CENTS;
    const contestNumber = params?.contestNumber ?? 3081;
    const configurationVersion = params?.configurationVersion ?? DEFAULT_BUDGET_CONFIG_VERSION;

    if (!GameBudgetValidator.isStrictIntegerCents(budgetCents) || budgetCents < 0) {
      throw new Error(
        'BUDGET_INVALID_INTEGER_CENTS: budgetCents deve ser um número inteiro não negativo em centavos.'
      );
    }

    if (!GameBudgetValidator.isStrictIntegerCents(unitBetPriceCents) || unitBetPriceCents <= 0) {
      throw new Error(
        'BUDGET_INVALID_UNIT_PRICE_CENTS: unitBetPriceCents deve ser um número inteiro positivo em centavos.'
      );
    }

    if (!GameBudgetValidator.isStrictIntegerCents(contestNumber) || contestNumber < 1) {
      throw new Error(
        'BUDGET_INVALID_CONTEST_NUMBER: contestNumber deve ser um número inteiro positivo.'
      );
    }

    const maxGames = Math.floor(budgetCents / unitBetPriceCents);

    return {
      budgetCents,
      unitBetPriceCents,
      maxGames,
      currency: 'BRL',
      contestNumber,
      configurationVersion,
    };
  }

  /**
   * Valida se uma solicitação de geração ou salvamento de jogos respeita o orçamento total
   * e o saldo remanescente do concurso.
   */
  public static validateGenerationBudget(params: {
    readonly config: ContestBudgetConfig;
    readonly requestedGamesCount?: number;
    readonly alreadyCommittedCents?: number;
  }): BudgetValidationOutcome {
    const errors: string[] = [];
    const { config } = params;

    if (!GameBudgetValidator.isStrictIntegerCents(config.budgetCents) || config.budgetCents < 0) {
      errors.push('O orçamento do concurso (budgetCents) deve ser um inteiro não negativo em centavos.');
    }

    if (
      !GameBudgetValidator.isStrictIntegerCents(config.unitBetPriceCents) ||
      config.unitBetPriceCents <= 0
    ) {
      errors.push(
        'O valor unitário da aposta simples (unitBetPriceCents) deve ser um inteiro positivo em centavos.'
      );
    }

    const alreadyCommittedCents = params.alreadyCommittedCents ?? 0;
    if (
      !GameBudgetValidator.isStrictIntegerCents(alreadyCommittedCents) ||
      alreadyCommittedCents < 0
    ) {
      errors.push('O valor já comprometido (alreadyCommittedCents) deve ser um inteiro não negativo em centavos.');
    }

    if (errors.length > 0) {
      return {
        isValid: false,
        budgetCents: config.budgetCents,
        unitBetPriceCents: config.unitBetPriceCents,
        maxTotalGamesInContest: 0,
        alreadyCommittedCents: 0,
        alreadySavedGamesCount: 0,
        availableBalanceBeforeGenerationCents: 0,
        maxAdditionalGamesAllowed: 0,
        requestedGamesCount: params.requestedGamesCount ?? 0,
        totalGenerationCostCents: 0,
        remainingBalanceAfterGenerationCents: 0,
        errors,
      };
    }

    const maxTotalGamesInContest = Math.floor(config.budgetCents / config.unitBetPriceCents);
    const alreadySavedGamesCount = Math.floor(alreadyCommittedCents / config.unitBetPriceCents);
    const availableBalanceBeforeGenerationCents = Math.max(
      0,
      config.budgetCents - alreadyCommittedCents
    );
    const maxAdditionalGamesAllowed = Math.floor(
      availableBalanceBeforeGenerationCents / config.unitBetPriceCents
    );

    const requestedGamesCount =
      params.requestedGamesCount !== undefined
        ? params.requestedGamesCount
        : maxAdditionalGamesAllowed;

    if (!GameBudgetValidator.isStrictIntegerCents(requestedGamesCount) || requestedGamesCount < 1) {
      errors.push(
        `A quantidade solicitada de jogos (${String(requestedGamesCount)}) deve ser um número inteiro maior ou igual a 1.`
      );
    }

    if (config.budgetCents < config.unitBetPriceCents) {
      errors.push(
        `Orçamento insuficiente: o orçamento configurado (${config.budgetCents} centavos) é inferior ao preço unitário de 1 jogo simples (${config.unitBetPriceCents} centavos).`
      );
    }

    const SafeRequested =
      GameBudgetValidator.isStrictIntegerCents(requestedGamesCount) && requestedGamesCount > 0
        ? requestedGamesCount
        : 0;
    const totalGenerationCostCents = SafeRequested * config.unitBetPriceCents;
    const remainingBalanceAfterGenerationCents =
      availableBalanceBeforeGenerationCents - totalGenerationCostCents;

    if (SafeRequested > maxTotalGamesInContest) {
      errors.push(
        `Quantidade solicitada (${SafeRequested} jogos = ${totalGenerationCostCents} centavos) excede a capacidade máxima do orçamento do concurso (${maxTotalGamesInContest} jogos = ${config.budgetCents} centavos).`
      );
    } else if (totalGenerationCostCents > availableBalanceBeforeGenerationCents) {
      errors.push(
        `Saldo remanescente insuficiente no concurso #${config.contestNumber}: custo da operação (${totalGenerationCostCents} centavos para ${SafeRequested} jogo(s)) excede o saldo disponível (${availableBalanceBeforeGenerationCents} centavos; já comprometido: ${alreadyCommittedCents} centavos).`
      );
    }

    return {
      isValid: errors.length === 0,
      budgetCents: config.budgetCents,
      unitBetPriceCents: config.unitBetPriceCents,
      maxTotalGamesInContest,
      alreadyCommittedCents,
      alreadySavedGamesCount,
      availableBalanceBeforeGenerationCents,
      maxAdditionalGamesAllowed,
      requestedGamesCount: SafeRequested,
      totalGenerationCostCents,
      remainingBalanceAfterGenerationCents,
      errors,
    };
  }

  /**
   * Formata centavos inteiros para exibição humana ("R$ 30,00") sem usar ponto flutuante impreciso.
   */
  public static formatBrlFromCents(cents: number): string {
    const safeInt = Math.trunc(cents);
    const sign = safeInt < 0 ? '-' : '';
    const abs = Math.abs(safeInt);
    const reais = Math.floor(abs / 100);
    const centavos = String(abs % 100).padStart(2, '0');
    const reaisFormatted = reais.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}R$ ${reaisFormatted},${centavos}`;
  }
}
