/**
 * MÓDULO 3: DOMAIN / STATISTICS — Validador de Entrada e Funções Matemáticas Auxiliares (Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Responsabilidades:
 * - Validar os concursos recebidos antes de qualquer cálculo estatístico (exigindo status VALIDATED,
 *   6 dezenas distintas entre 1 e 60 em ordem crescente, datas válidas e ausência de duplicidade de concurso).
 * - Tratar explicitamente histórico vazio, histórico incompleto (com lacunas) ou entrada inválida.
 * - Calcular estatísticas descritivas exatas (média, mediana, variância populacional, desvio-padrão, percentis)
 *   e coeficientes binomiais exatos C(n, k).
 */

import { ValidationStatus } from '../../core/AppConfig';
import { Contest } from '../models/Entities';
import { computeSha256Hex } from '../../data/importers/OfficialCaixaSyncEngine';
import {
  DescriptiveStatisticsSummary,
  StatisticalInputIntegrityState,
  StatisticalWindowParam,
} from './StatisticalModels';

export interface ValidatedStatisticalInput {
  readonly isValid: boolean;
  readonly integrityState: StatisticalInputIntegrityState;
  readonly isCompleteSequenceFromOne: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly allValidatedSortedAsc: readonly Contest[];
  readonly windowedContestsAsc: readonly Contest[];
  readonly inputHistoryHash: string;
  readonly windowLabel: string;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Calcula o coeficiente binomial exato C(n, k) usando aritmética inteira segura.
 */
export function binomialCoefficient(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) {
    return 0;
  }
  if (k === 0 || k === n) {
    return 1;
  }
  const symK = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= symK; i++) {
    result = Math.round((result * (n - symK + i)) / i);
  }
  return result;
}

/**
 * Arredonda número para `decimals` casas decimais de forma determinística.
 */
export function roundDeterministic(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Calcula estatísticas descritivas (média, mediana, variância, desvio-padrão, mínimo, máximo, P25 e P75).
 */
export function computeDescriptiveStatistics(values: readonly number[]): DescriptiveStatisticsSummary {
  if (values.length === 0) {
    return {
      count: 0,
      min: 0,
      max: 0,
      mean: 0,
      median: 0,
      variance: 0,
      standardDeviation: 0,
      percentile25: 0,
      percentile75: 0,
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;

  const variance =
    sorted.reduce((acc, v) => {
      const diff = v - mean;
      return acc + diff * diff;
    }, 0) / n;
  const standardDeviation = Math.sqrt(variance);

  const percentileAt = (p: number): number => {
    if (n === 1) return sorted[0];
    const pos = p * (n - 1);
    const lower = Math.floor(pos);
    const upper = Math.ceil(pos);
    if (lower === upper) return sorted[lower];
    const weight = pos - lower;
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  };

  return {
    count: n,
    min: roundDeterministic(sorted[0], 4),
    max: roundDeterministic(sorted[n - 1], 4),
    mean: roundDeterministic(mean, 4),
    median: roundDeterministic(percentileAt(0.5), 4),
    variance: roundDeterministic(variance, 4),
    standardDeviation: roundDeterministic(standardDeviation, 4),
    percentile25: roundDeterministic(percentileAt(0.25), 4),
    percentile75: roundDeterministic(percentileAt(0.75), 4),
  };
}

export class StatisticalValidator {
  /**
   * Valida, filtra (respeitando `contestCutoff` se informado) e seleciona a janela solicitada (`all`, `50`, `100`, `200`).
   * Rejeita entradas com concursos duplicados, dezenas fora de 1..60, dezenas repetidas no mesmo concurso
   * ou quantidade de dezenas diferente de 6.
   */
  public static validateAndSliceContests(
    rawContests: readonly Contest[],
    windowParam: StatisticalWindowParam = 'all',
    contestCutoff: number | null = null
  ): ValidatedStatisticalInput {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!Array.isArray(rawContests)) {
      return {
        isValid: false,
        integrityState: 'INVALID_INPUT',
        isCompleteSequenceFromOne: false,
        errors: ['A lista de concursos de entrada não é um array válido.'],
        warnings: [],
        allValidatedSortedAsc: [],
        windowedContestsAsc: [],
        inputHistoryHash: computeSha256Hex('INVALID_INPUT'),
        windowLabel: 'Entrada inválida',
      };
    }

    const cutoffFiltered =
      contestCutoff !== null
        ? rawContests.filter((c) => c && typeof c.contestNumber === 'number' && c.contestNumber <= contestCutoff)
        : rawContests;

    if (cutoffFiltered.length === 0) {
      return {
        isValid: true,
        integrityState: 'EMPTY_HISTORY',
        isCompleteSequenceFromOne: false,
        errors: [],
        warnings: ['Nenhum concurso oficial disponível para o corte/janela solicitados.'],
        allValidatedSortedAsc: [],
        windowedContestsAsc: [],
        inputHistoryHash: computeSha256Hex('EMPTY_HISTORY'),
        windowLabel: 'Histórico vazio (0 concursos)',
      };
    }

    const seenContestNumbers = new Set<number>();
    const validatedContests: Contest[] = [];

    for (const c of cutoffFiltered) {
      if (!c || typeof c.contestNumber !== 'number' || !Number.isInteger(c.contestNumber) || c.contestNumber < 1) {
        errors.push(`Concurso com número inválido detectado: ${String(c?.contestNumber)}.`);
        continue;
      }

      if (c.validationStatus !== ValidationStatus.VALIDATED) {
        errors.push(
          `Concurso #${c.contestNumber} possui status '${c.validationStatus}' (apenas registros VALIDATED são aceitos no motor estatístico).`
        );
        continue;
      }

      if (seenContestNumbers.has(c.contestNumber)) {
        errors.push(`Concurso duplicado detectado na entrada: #${c.contestNumber}.`);
        continue;
      }
      seenContestNumbers.add(c.contestNumber);

      if (!ISO_DATE_REGEX.test(c.drawDate) || Number.isNaN(Date.parse(`${c.drawDate}T00:00:00Z`))) {
        errors.push(`Data inválida no concurso #${c.contestNumber}: '${c.drawDate}'.`);
        continue;
      }

      const nums = Array.isArray(c.numbers) && c.numbers.length > 0 ? c.numbers : c.drawnNumbers;
      if (!Array.isArray(nums) || nums.length !== 6) {
        errors.push(
          `Concurso #${c.contestNumber} deve conter exatamente 6 dezenas (encontrado: ${nums?.length ?? 0}).`
        );
        continue;
      }

      const uniqueNums = new Set<number>();
      let numsValid = true;
      for (let i = 0; i < 6; i++) {
        const n = nums[i];
        if (!Number.isInteger(n) || n < 1 || n > 60) {
          errors.push(`Dezena fora do intervalo [1, 60] no concurso #${c.contestNumber}: ${n}.`);
          numsValid = false;
          break;
        }
        if (uniqueNums.has(n)) {
          errors.push(`Dezena repetida dentro do concurso #${c.contestNumber}: ${n}.`);
          numsValid = false;
          break;
        }
        if (i > 0 && n <= nums[i - 1]) {
          errors.push(`Dezenas não estão em ordem estritamente crescente no concurso #${c.contestNumber}.`);
          numsValid = false;
          break;
        }
        uniqueNums.add(n);
      }

      if (numsValid) {
        validatedContests.push(c);
      }
    }

    if (errors.length > 0) {
      return {
        isValid: false,
        integrityState: 'INVALID_INPUT',
        isCompleteSequenceFromOne: false,
        errors,
        warnings,
        allValidatedSortedAsc: [],
        windowedContestsAsc: [],
        inputHistoryHash: computeSha256Hex(`INVALID:${errors.join('|')}`),
        windowLabel: 'Entrada rejeitada pela validação',
      };
    }

    validatedContests.sort((a, b) => a.contestNumber - b.contestNumber);

    const firstNum = validatedContests[0].contestNumber;
    const lastNum = validatedContests[validatedContests.length - 1].contestNumber;
    const expectedSequentialCount = lastNum - firstNum + 1;
    const hasGaps = validatedContests.length !== expectedSequentialCount;
    const isCompleteFromOne = firstNum === 1 && !hasGaps;

    if (!isCompleteFromOne) {
      warnings.push(
        `Histórico parcial/incompleto: ${validatedContests.length} concursos presentes no intervalo #${firstNum}..#${lastNum} (${expectedSequentialCount - validatedContests.length} lacuna(s)).`
      );
    }

    let windowedContestsAsc: readonly Contest[] = validatedContests;
    let windowLabel = `Todo o histórico validado (#${firstNum} a #${lastNum} · ${validatedContests.length} concursos)`;

    if (windowParam !== 'all') {
      const requestedSize = Number.parseInt(windowParam, 10);
      windowedContestsAsc =
        validatedContests.length > requestedSize
          ? validatedContests.slice(validatedContests.length - requestedSize)
          : validatedContests;
      const wFirst = windowedContestsAsc[0].contestNumber;
      const wLast = windowedContestsAsc[windowedContestsAsc.length - 1].contestNumber;
      windowLabel = `Últimos ${windowedContestsAsc.length} concursos (#${wFirst} a #${wLast})`;
    }

    // Calcula hash determinístico SHA-256 sobre a sequência de concursos analisada
    const canonicalDigestInput = validatedContests
      .map((c) => `${c.contestNumber}:${c.drawDate}:${(c.numbers ?? c.drawnNumbers).join(',')}:${c.payloadHash}`)
      .join('|');
    const inputHistoryHash = computeSha256Hex(canonicalDigestInput);

    return {
      isValid: true,
      integrityState: isCompleteFromOne ? 'READY_COMPLETE' : 'READY_PARTIAL_HISTORY',
      isCompleteSequenceFromOne: isCompleteFromOne,
      errors: [],
      warnings,
      allValidatedSortedAsc: validatedContests,
      windowedContestsAsc,
      inputHistoryHash,
      windowLabel,
    };
  }

  public static validateAndNormalizeHistory(rawContests: readonly Contest[]) {
    const res = StatisticalValidator.validateAndSliceContests(rawContests, 'all', null);
    return {
      isValid: res.isValid,
      integrityState: res.integrityState,
      isCompleteSequentialFromOne: res.isCompleteSequenceFromOne,
      errors: res.errors,
      warnings: res.warnings,
      validatedContests: res.allValidatedSortedAsc,
      inputHistoryHash: res.inputHistoryHash,
    };
  }
}

export const StatisticalContestValidator = StatisticalValidator;

export function sliceContestsWindow(
  allValidatedSortedAsc: readonly Contest[],
  windowParam: StatisticalWindowParam = 'all'
): readonly Contest[] {
  if (windowParam === 'all') {
    return allValidatedSortedAsc;
  }
  const size = Number.parseInt(windowParam, 10);
  if (!Number.isInteger(size) || size <= 0) {
    return allValidatedSortedAsc;
  }
  return allValidatedSortedAsc.length > size
    ? allValidatedSortedAsc.slice(allValidatedSortedAsc.length - size)
    : allValidatedSortedAsc;
}

export function computeContestsInputHash(contests: readonly Contest[]): string {
  if (contests.length === 0) {
    return computeSha256Hex('EMPTY_HISTORY');
  }
  const canonicalDigestInput = contests
    .map(
      (c) =>
        `${c.contestNumber}:${c.drawDate}:${(c.numbers ?? c.drawnNumbers).join(',')}:${c.payloadHash}`
    )
    .join('|');
  return computeSha256Hex(canonicalDigestInput);
}

