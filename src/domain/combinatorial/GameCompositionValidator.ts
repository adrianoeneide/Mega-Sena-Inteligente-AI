/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Validador Estrutural e de Composição de Jogos (Seção 7 e Seção 10 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Responsabilidades:
 * 7.1 Validação estrutural de jogo individual (6 dezenas inteiras distintas em 1..60, ordenadas crescentemente).
 * 7.2 Paridade (pares e ímpares).
 * 7.3 Faixas numéricas (01–10, 11–20, 21–30, 31–40, 41–50, 51–60).
 * 7.4 Soma das dezenas e posição relativa em relação à distribuição histórica da Fase 4.
 * 7.5 Sequências consecutivas (pares consecutivos, sequências de 3 ou mais dezenas).
 */

import { DescriptiveStatisticsSummary } from '../statistics/StatisticalModels';
import {
  CategoryCompositionRule,
  CombinatorialFilterCriteria,
  DEFAULT_COMBINATORIAL_FILTERS,
} from './CombinatorialModels';

export interface GameStructuralMetrics {
  readonly isValidStructure: boolean;
  readonly structuralErrors: readonly string[];
  readonly sortedNumbers: readonly number[];
  readonly formattedNumbers: readonly string[];
  readonly canonicalKey: string; // Ex.: "03-12-21-34-45-58"
  readonly evenCount: number;
  readonly oddCount: number;
  readonly parityLabel: string;
  readonly bandCounts: readonly [number, number, number, number, number, number];
  readonly bandSignature: string;
  readonly occupiedBandsCount: number;
  readonly maxInSingleBand: number;
  readonly sumOfNumbers: number;
  readonly maxConsecutiveRun: number;
  readonly consecutivePairsCount: number;
  readonly hasRunOfThreeOrMore: boolean;
}

export interface GameFilterEvaluation {
  readonly passesAllFilters: boolean;
  readonly failedCriteriaReasons: readonly string[];
  readonly metCriteriaSummaries: readonly string[];
}

export class GameCompositionValidator {
  /**
   * Formata uma dezena inteira (1..60) em dois dígitos ("01".."60").
   */
  public static formatTwoDigits(num: number): string {
    return String(num).padStart(2, '0');
  }

  /**
   * Gera a assinatura canônica ordenada de um jogo: "03-12-21-34-45-58" (Seção 9).
   */
  public static toCanonicalGameKey(numbers: readonly number[]): string {
    const sorted = [...numbers].sort((a, b) => a - b);
    return sorted.map((n) => GameCompositionValidator.formatTwoDigits(n)).join('-');
  }

  /**
   * Valida a regra de distribuição entre categorias (QUENTE + INTERMEDIÁRIA + FRIA == 6).
   */
  public static validateCategoryCompositionRule(rule: CategoryCompositionRule): {
    readonly isValid: boolean;
    readonly error?: string;
  } {
    const { hotCount, intermediateCount, coldCount } = rule;
    if (
      !Number.isInteger(hotCount) ||
      !Number.isInteger(intermediateCount) ||
      !Number.isInteger(coldCount) ||
      hotCount < 0 ||
      intermediateCount < 0 ||
      coldCount < 0
    ) {
      return {
        isValid: false,
        error: 'As quantidades por categoria devem ser números inteiros não negativos.',
      };
    }

    const total = hotCount + intermediateCount + coldCount;
    if (total !== 6) {
      return {
        isValid: false,
        error: `A soma das dezenas por categoria deve ser exatamente 6 (recebido: ${hotCount} + ${intermediateCount} + ${coldCount} = ${total}).`,
      };
    }

    return { isValid: true };
  }

  /**
   * Normaliza e valida os critérios de filtro combinatório (Seção 7).
   */
  public static normalizeAndValidateFilterCriteria(
    partial?: Partial<CombinatorialFilterCriteria>
  ): CombinatorialFilterCriteria {
    const merged: CombinatorialFilterCriteria = {
      allowedEvenCounts:
        partial?.allowedEvenCounts && partial.allowedEvenCounts.length > 0
          ? [...new Set(partial.allowedEvenCounts)].sort((a, b) => a - b)
          : DEFAULT_COMBINATORIAL_FILTERS.allowedEvenCounts,
      minOccupiedBands:
        partial?.minOccupiedBands ?? DEFAULT_COMBINATORIAL_FILTERS.minOccupiedBands,
      maxNumbersPerBand:
        partial?.maxNumbersPerBand ?? DEFAULT_COMBINATORIAL_FILTERS.maxNumbersPerBand,
      minSum: partial?.minSum ?? DEFAULT_COMBINATORIAL_FILTERS.minSum,
      maxSum: partial?.maxSum ?? DEFAULT_COMBINATORIAL_FILTERS.maxSum,
      maxConsecutiveRun:
        partial?.maxConsecutiveRun ?? DEFAULT_COMBINATORIAL_FILTERS.maxConsecutiveRun,
      maxConsecutivePairs:
        partial?.maxConsecutivePairs ?? DEFAULT_COMBINATORIAL_FILTERS.maxConsecutivePairs,
      maxSharedNumbersBetweenGames:
        partial?.maxSharedNumbersBetweenGames ??
        DEFAULT_COMBINATORIAL_FILTERS.maxSharedNumbersBetweenGames,
    };

    for (const e of merged.allowedEvenCounts) {
      if (!Number.isInteger(e) || e < 0 || e > 6) {
        throw new Error('FILTER_INVALID_PARITY: allowedEvenCounts deve conter inteiros entre 0 e 6.');
      }
    }

    if (
      !Number.isInteger(merged.minOccupiedBands) ||
      merged.minOccupiedBands < 1 ||
      merged.minOccupiedBands > 6
    ) {
      throw new Error('FILTER_INVALID_BANDS: minOccupiedBands deve ser um inteiro entre 1 e 6.');
    }

    if (
      !Number.isInteger(merged.maxNumbersPerBand) ||
      merged.maxNumbersPerBand < 1 ||
      merged.maxNumbersPerBand > 6
    ) {
      throw new Error('FILTER_INVALID_BANDS: maxNumbersPerBand deve ser um inteiro entre 1 e 6.');
    }

    if (
      !Number.isInteger(merged.minSum) ||
      !Number.isInteger(merged.maxSum) ||
      merged.minSum < 21 ||
      merged.maxSum > 345 ||
      merged.minSum > merged.maxSum
    ) {
      throw new Error(
        'FILTER_INVALID_SUM_RANGE: minSum e maxSum devem ser inteiros entre 21 e 345 com minSum <= maxSum.'
      );
    }

    if (
      !Number.isInteger(merged.maxConsecutiveRun) ||
      merged.maxConsecutiveRun < 1 ||
      merged.maxConsecutiveRun > 6
    ) {
      throw new Error(
        'FILTER_INVALID_CONSECUTIVE: maxConsecutiveRun deve ser um inteiro entre 1 e 6.'
      );
    }

    if (
      !Number.isInteger(merged.maxConsecutivePairs) ||
      merged.maxConsecutivePairs < 0 ||
      merged.maxConsecutivePairs > 5
    ) {
      throw new Error(
        'FILTER_INVALID_CONSECUTIVE_PAIRS: maxConsecutivePairs deve ser um inteiro entre 0 e 5.'
      );
    }

    if (
      !Number.isInteger(merged.maxSharedNumbersBetweenGames) ||
      merged.maxSharedNumbersBetweenGames < 0 ||
      merged.maxSharedNumbersBetweenGames > 5
    ) {
      throw new Error(
        'FILTER_INVALID_INTERSECTION: maxSharedNumbersBetweenGames deve ser um inteiro entre 0 e 5.'
      );
    }

    return merged;
  }

  /**
   * Seção 7.1 a 7.5: Calcula métricas estruturais completas de um jogo de 6 dezenas.
   */
  public static analyzeGameStructure(numbers: readonly number[]): GameStructuralMetrics {
    const structuralErrors: string[] = [];

    if (!Array.isArray(numbers) || numbers.length !== 6) {
      structuralErrors.push(
        `Um jogo simples deve conter exatamente 6 dezenas (recebido: ${Array.isArray(numbers) ? numbers.length : 0}).`
      );
    } else {
      const seen = new Set<number>();
      for (let i = 0; i < numbers.length; i++) {
        const n = numbers[i];
        if (typeof n !== 'number' || !Number.isInteger(n)) {
          structuralErrors.push(`Dezena na posição ${i + 1} não é um número inteiro (${String(n)}).`);
        } else if (n < 1 || n > 60) {
          structuralErrors.push(
            `Dezena ${n} fora do universo válido da Mega-Sena (deve estar entre 1 e 60).`
          );
        } else if (seen.has(n)) {
          structuralErrors.push(`Dezena duplicada detectada no mesmo jogo: ${n}.`);
        } else {
          seen.add(n);
        }

        if (i > 0 && numbers[i] <= numbers[i - 1]) {
          structuralErrors.push(
            `As dezenas devem estar estritamente em ordem crescente (${numbers[i - 1]} -> ${numbers[i]}).`
          );
        }
      }
    }

    const sortedNumbers = Array.isArray(numbers)
      ? [...numbers]
          .filter((n) => typeof n === 'number' && Number.isInteger(n))
          .sort((a, b) => a - b)
      : [];

    const formattedNumbers = sortedNumbers.map((n) => GameCompositionValidator.formatTwoDigits(n));
    const canonicalKey = formattedNumbers.join('-');

    let evenCount = 0;
    let oddCount = 0;
    const bandCounts: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    let sumOfNumbers = 0;

    for (const n of sortedNumbers) {
      if (n % 2 === 0) {
        evenCount++;
      } else {
        oddCount++;
      }

      if (n >= 1 && n <= 60) {
        const bandIdx = Math.min(5, Math.floor((n - 1) / 10));
        bandCounts[bandIdx]++;
      }

      sumOfNumbers += n;
    }

    const occupiedBandsCount = bandCounts.filter((c) => c > 0).length;
    const maxInSingleBand = Math.max(...bandCounts, 0);
    const bandSignature = bandCounts.join('-');

    let maxConsecutiveRun = sortedNumbers.length > 0 ? 1 : 0;
    let currentRun = sortedNumbers.length > 0 ? 1 : 0;
    let consecutivePairsCount = 0;

    for (let i = 1; i < sortedNumbers.length; i++) {
      if (sortedNumbers[i] - sortedNumbers[i - 1] === 1) {
        consecutivePairsCount++;
        currentRun++;
        if (currentRun > maxConsecutiveRun) {
          maxConsecutiveRun = currentRun;
        }
      } else {
        currentRun = 1;
      }
    }

    const hasRunOfThreeOrMore = maxConsecutiveRun >= 3;

    return {
      isValidStructure: structuralErrors.length === 0,
      structuralErrors,
      sortedNumbers,
      formattedNumbers,
      canonicalKey,
      evenCount,
      oddCount,
      parityLabel: `${evenCount} pares / ${oddCount} ímpares`,
      bandCounts,
      bandSignature,
      occupiedBandsCount,
      maxInSingleBand,
      sumOfNumbers,
      maxConsecutiveRun,
      consecutivePairsCount,
      hasRunOfThreeOrMore,
    };
  }

  /**
   * Classifica a soma de um jogo em relação às estatísticas descritivas históricas da Fase 4 (Seção 7.4).
   */
  public static describeSumHistoricalPosition(
    sumOfNumbers: number,
    historicalSumStats?: DescriptiveStatisticsSummary
  ): string {
    const p25 = historicalSumStats?.percentile25 ?? 155;
    const p75 = historicalSumStats?.percentile75 ?? 211;
    const mean = historicalSumStats?.mean ?? 183.2;

    if (sumOfNumbers >= p25 && sumOfNumbers <= p75) {
      return `Faixa central interquartil histórica (P25=${p25} a P75=${p75}, média=${mean.toFixed(1)})`;
    }
    if (sumOfNumbers < p25) {
      return `Abaixo do 1º quartil histórico (< ${p25}; mínimo teórico 21, média=${mean.toFixed(1)})`;
    }
    return `Acima do 3º quartil histórico (> ${p75}; máximo teórico 345, média=${mean.toFixed(1)})`;
  }

  /**
   * Avalia se as métricas estruturais de um jogo atendem aos filtros combinatórios configurados.
   */
  public static evaluateGameAgainstFilters(
    metrics: GameStructuralMetrics,
    filters: CombinatorialFilterCriteria
  ): GameFilterEvaluation {
    const failedCriteriaReasons: string[] = [];
    const metCriteriaSummaries: string[] = [];

    if (!metrics.isValidStructure) {
      return {
        passesAllFilters: false,
        failedCriteriaReasons: [...metrics.structuralErrors],
        metCriteriaSummaries: [],
      };
    }

    // 7.2 Paridade
    if (!filters.allowedEvenCounts.includes(metrics.evenCount)) {
      failedCriteriaReasons.push(
        `Paridade (${metrics.parityLabel}) fora das configurações permitidas (${filters.allowedEvenCounts.join(', ')} pares).`
      );
    } else {
      metCriteriaSummaries.push(`Paridade equilibrada: ${metrics.parityLabel}`);
    }

    // 7.3 Faixas numéricas
    if (metrics.occupiedBandsCount < filters.minOccupiedBands) {
      failedCriteriaReasons.push(
        `Apenas ${metrics.occupiedBandsCount} faixa(s) ocupada(s), mínimo exigido: ${filters.minOccupiedBands}.`
      );
    } else if (metrics.maxInSingleBand > filters.maxNumbersPerBand) {
      failedCriteriaReasons.push(
        `Concentração máxima em uma única faixa (${metrics.maxInSingleBand}) excede o limite (${filters.maxNumbersPerBand}).`
      );
    } else {
      metCriteriaSummaries.push(
        `Dispersão em ${metrics.occupiedBandsCount}/6 faixas (${metrics.bandSignature})`
      );
    }

    // 7.4 Soma das dezenas
    if (metrics.sumOfNumbers < filters.minSum || metrics.sumOfNumbers > filters.maxSum) {
      failedCriteriaReasons.push(
        `Soma das dezenas (${metrics.sumOfNumbers}) fora do intervalo configurado [${filters.minSum}, ${filters.maxSum}].`
      );
    } else {
      metCriteriaSummaries.push(
        `Soma ${metrics.sumOfNumbers} dentro da faixa [${filters.minSum}–${filters.maxSum}]`
      );
    }

    // 7.5 Sequências consecutivas
    if (metrics.maxConsecutiveRun > filters.maxConsecutiveRun) {
      failedCriteriaReasons.push(
        `Maior sequência consecutiva (${metrics.maxConsecutiveRun}) excede o limite (${filters.maxConsecutiveRun}).`
      );
    } else if (metrics.consecutivePairsCount > filters.maxConsecutivePairs) {
      failedCriteriaReasons.push(
        `Quantidade de pares consecutivos (${metrics.consecutivePairsCount}) excede o limite (${filters.maxConsecutivePairs}).`
      );
    } else {
      metCriteriaSummaries.push(
        metrics.consecutivePairsCount === 0
          ? 'Sem dezenas consecutivas adjacentes'
          : `Sequência máxima controlada (${metrics.maxConsecutiveRun} consecutivas, ${metrics.consecutivePairsCount} par(es))`
      );
    }

    return {
      passesAllFilters: failedCriteriaReasons.length === 0,
      failedCriteriaReasons,
      metCriteriaSummaries,
    };
  }
}
