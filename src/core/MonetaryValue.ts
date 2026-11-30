/**
 * MÓDULO 1: CORE — Controle Monetário Estrito em Centavos Inteiros
 *
 * Proíbe o uso de aritmética de ponto flutuante (Float/Double) para cálculo financeiro.
 * Todos os valores monetários são representados e operados como números inteiros seguros em centavos.
 */

export interface BudgetAllocationSummary {
  readonly budgetLimitCents: number;
  readonly unitBetPriceCents: number;
  readonly maxAffordableGames: number;
  readonly totalAllocatedCents: number;
  readonly remainingBalanceCents: number;
}

export class MonetaryCents {
  private readonly cents: number;

  private constructor(cents: number) {
    if (!Number.isInteger(cents)) {
      throw new Error('VIOLAÇÃO FINANCEIRA: Valor monetário deve ser um número inteiro em centavos.');
    }
    if (!Number.isSafeInteger(cents)) {
      throw new Error('VIOLAÇÃO FINANCEIRA: Valor em centavos excede o limite de inteiro seguro.');
    }
    this.cents = cents;
  }

  public static fromCents(cents: number): MonetaryCents {
    if (!Number.isInteger(cents) || cents < 0) {
      throw new Error(`Valor em centavos inválido: ${cents}. Deve ser inteiro não-negativo.`);
    }
    return new MonetaryCents(cents);
  }

  /**
   * Converte string monetária em reais ("30,00", "R$ 30,00", "30.50", "30") para centavos inteiros
   * usando parsing de strings puro, sem multiplicação de ponto flutuante.
   */
  public static parseBrlStringToCents(brlInput: string): MonetaryCents {
    const cleaned = brlInput.replace(/R\$/gi, '').trim();
    if (!cleaned) {
      throw new Error('Entrada monetária vazia.');
    }

    // Formato brasileiro "1.234,56" ou simples "30,00" ou "30"
    const normalized = cleaned.includes(',')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned;

    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
      throw new Error(`Formato monetário inválido: "${brlInput}". Use inteiros ou até 2 casas decimais.`);
    }

    const parts = normalized.split('.');
    const reaisPart = parseInt(parts[0], 10);
    const centavosPartStr = (parts[1] ?? '00').padEnd(2, '0');
    const centavosPart = parseInt(centavosPartStr, 10);

    const totalCents = reaisPart * 100 + centavosPart;
    return MonetaryCents.fromCents(totalCents);
  }

  public toCents(): number {
    return this.cents;
  }

  public formatBRL(): string {
    const sign = this.cents < 0 ? '-' : '';
    const abs = Math.abs(this.cents);
    const reais = Math.floor(abs / 100);
    const centavos = abs % 100;
    const reaisFormatted = reais.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const centavosFormatted = centavos.toString().padStart(2, '0');
    return `${sign}R$ ${reaisFormatted},${centavosFormatted}`;
  }

  public static calculateBudgetCapacity(
    budgetLimitCents: number,
    unitBetPriceCents: number
  ): BudgetAllocationSummary {
    if (!Number.isInteger(budgetLimitCents) || budgetLimitCents <= 0) {
      throw new Error('Orçamento por concurso deve ser um inteiro positivo em centavos.');
    }
    if (!Number.isInteger(unitBetPriceCents) || unitBetPriceCents <= 0) {
      throw new Error('Preço unitário da aposta simples deve ser um inteiro positivo em centavos.');
    }
    if (budgetLimitCents < unitBetPriceCents) {
      return {
        budgetLimitCents,
        unitBetPriceCents,
        maxAffordableGames: 0,
        totalAllocatedCents: 0,
        remainingBalanceCents: budgetLimitCents,
      };
    }

    const maxAffordableGames = Math.floor(budgetLimitCents / unitBetPriceCents);
    const totalAllocatedCents = maxAffordableGames * unitBetPriceCents;
    const remainingBalanceCents = budgetLimitCents - totalAllocatedCents;

    return {
      budgetLimitCents,
      unitBetPriceCents,
      maxAffordableGames,
      totalAllocatedCents,
      remainingBalanceCents,
    };
  }
}
