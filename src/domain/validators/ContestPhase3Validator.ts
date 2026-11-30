/**
 * MÓDULO 2: DOMAIN — Validador Independente de Resultados Oficiais da Fase 3/10 (Seção 5)
 *
 * Implementa todos os controles exigidos na Seção 5:
 * 1. Validação estrutural (contestNumber > 0, data calendário válida, 6 dezenas 1..60 sem repetição, ordem crescente)
 * 2. Validação da ordem do sorteio (drawOrder null quando indisponível, nunca reconstruída da lista crescente; correspondência exata com drawnNumbers)
 * 3. Validação histórica (duplicados, ausentes/lacunas, datas inconsistentes, fora de sequência, divergências em concursos já importados)
 * 4. Validação cruzada entre duas consultas oficiais independentes da CAIXA (encaminha divergências para NEEDS_REVIEW)
 */

import { ValidationStatus } from '../../core/AppConfig';
import { Contest, SixDrawnNumbers } from '../models/Entities';

export interface ContestStructuralValidationResult {
  readonly isValid: boolean;
  readonly assignedStatus: ValidationStatus;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface HistoricalSequenceReport {
  readonly isConsistent: boolean;
  readonly totalEvaluated: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly duplicateContestNumbers: readonly number[];
  readonly missingContestNumbers: readonly number[];
  readonly outOfSequenceContestNumbers: readonly number[];
  readonly inconsistentDateContests: readonly {
    readonly contestNumber: number;
    readonly drawDate: string;
    readonly previousContestNumber: number;
    readonly previousDrawDate: string;
  }[];
  readonly divergentExistingContests: readonly {
    readonly contestNumber: number;
    readonly existingHash: string;
    readonly incomingHash: string;
    readonly reason: string;
  }[];
  readonly alerts: readonly string[];
}

export interface CrossValidationReport {
  readonly matches: boolean;
  readonly recommendedStatus: ValidationStatus;
  readonly divergences: readonly string[];
}

const FIRST_MEGA_SENA_DATE = '1996-03-11';
const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

export class ContestPhase3Validator {
  public static readonly VALIDATION_VERSION = '3.0.0';

  /**
   * Valida se uma string YYYY-MM-DD representa uma data de calendário real (incluindo anos bissextos)
   * e não é anterior ao concurso nº 1 da Mega-Sena (11/03/1996).
   */
  public static isValidCalendarIsoDate(dateStr: unknown): boolean {
    if (typeof dateStr !== 'string') return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return false;

    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const day = Number.parseInt(match[3], 10);

    if (year < 1996 || year > 2100) return false;
    if (month < 1 || month > 12) return false;

    const daysInMonths = [
      31,
      (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28,
      31,
      30,
      31,
      30,
      31,
      31,
      30,
      31,
      30,
      31,
    ];

    if (day < 1 || day > daysInMonths[month - 1]) return false;
    if (dateStr < FIRST_MEGA_SENA_DATE) return false;

    return true;
  }

  /**
   * 1 & 2. Validação Estrutural + Validação da Ordem do Sorteio
   */
  public static validateContestStructure(
    candidate: Partial<Contest> | null | undefined
  ): ContestStructuralValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!candidate) {
      return {
        isValid: false,
        assignedStatus: ValidationStatus.REJECTED,
        errors: ['Registro de concurso ausente ou nulo.'],
        warnings,
      };
    }

    // 1. Número do concurso inteiro e positivo
    if (
      typeof candidate.contestNumber !== 'number' ||
      !Number.isInteger(candidate.contestNumber) ||
      candidate.contestNumber < 1
    ) {
      errors.push(
        `Número do concurso inválido (${String(candidate.contestNumber)}): deve ser um inteiro positivo (>= 1).`
      );
    }

    // 2. Data válida
    if (!ContestPhase3Validator.isValidCalendarIsoDate(candidate.drawDate)) {
      errors.push(
        `Data do sorteio inválida (${String(candidate.drawDate)}): deve ser uma data ISO YYYY-MM-DD válida a partir de 1996-03-11.`
      );
    }

    // 3. Exatamente seis dezenas entre 1 e 60, sem repetição e em ordem estritamente crescente
    const drawn = candidate.drawnNumbers ?? candidate.numbers;
    if (!Array.isArray(drawn)) {
      errors.push('O campo drawnNumbers/numbers deve ser uma lista de 6 dezenas.');
    } else {
      if (drawn.length !== 6) {
        errors.push(`Exatamente 6 dezenas são exigidas em drawnNumbers (recebido: ${drawn.length}).`);
      }

      const seen = new Set<number>();
      for (let i = 0; i < drawn.length; i++) {
        const num = drawn[i];
        if (typeof num !== 'number' || !Number.isInteger(num)) {
          errors.push(`Dezena na posição ${i + 1} não é um inteiro válido: ${String(num)}.`);
          continue;
        }
        if (num < 1) {
          errors.push(`Dezena inferior a 1 rejeitada: ${num}.`);
        }
        if (num > 60) {
          errors.push(`Dezena superior a 60 rejeitada: ${num}.`);
        }
        if (seen.has(num)) {
          errors.push(`Dezena repetida rejeitada em drawnNumbers: ${num}.`);
        }
        seen.add(num);

        if (i > 0 && typeof drawn[i - 1] === 'number' && num <= drawn[i - 1]) {
          errors.push(
            `As dezenas normalizadas (drawnNumbers/numbers) devem estar em ordem estritamente crescente (posição ${i}: ${drawn[i - 1]} >= ${num}).`
          );
        }
      }
    }

    // Se ambos drawnNumbers e numbers estiverem presentes, devem ser idênticos
    if (Array.isArray(candidate.drawnNumbers) && Array.isArray(candidate.numbers)) {
      const sameLen = candidate.drawnNumbers.length === candidate.numbers.length;
      const sameVals =
        sameLen && candidate.drawnNumbers.every((v, idx) => v === candidate.numbers![idx]);
      if (!sameVals) {
        errors.push('Incompatibilidade de schema entre drawnNumbers e numbers.');
      }
    }

    // 4. Validação da ordem do sorteio (drawOrder)
    if (candidate.drawOrder !== null && candidate.drawOrder !== undefined) {
      if (!Array.isArray(candidate.drawOrder)) {
        errors.push('Quando presente, drawOrder deve ser um vetor de 6 dezenas ou null.');
      } else {
        if (candidate.drawOrder.length !== 6) {
          errors.push(
            `Ordem original do sorteio (drawOrder) deve possuir exatamente 6 dezenas (recebido: ${candidate.drawOrder.length}).`
          );
        }
        const orderSeen = new Set<number>();
        for (const n of candidate.drawOrder) {
          if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 60) {
            errors.push(`Dezena inválida em drawOrder: ${String(n)}.`);
          } else if (orderSeen.has(n)) {
            errors.push(`Dezena repetida em drawOrder: ${n}.`);
          } else {
            orderSeen.add(n);
          }
        }

        // Correspondência exata com as dezenas normalizadas
        if (Array.isArray(drawn) && drawn.length === 6 && candidate.drawOrder.length === 6) {
          const sortedOrder = [...candidate.drawOrder].sort((a, b) => a - b);
          const matchesNormalized = sortedOrder.every((val, idx) => val === drawn[idx]);
          if (!matchesNormalized) {
            errors.push(
              `Ordem de sorteio incompatível: as dezenas de drawOrder ([${candidate.drawOrder.join(', ')}]) não correspondem às dezenas sorteadas ([${drawn.join(', ')}]).`
            );
          }
        }
      }
    }

    // 5. Metadados de rastreabilidade obrigatórios (Seção 3 e Fase 3.1 Etapa C)
    if (!candidate.source || typeof candidate.source !== 'string' || candidate.source.trim().length === 0) {
      errors.push('Identificação da fonte (source) é obrigatória.');
    }
    if (
      !candidate.sourceUrl ||
      typeof candidate.sourceUrl !== 'string' ||
      candidate.sourceUrl.trim().length === 0
    ) {
      errors.push('Endereço da fonte consultada (sourceUrl) é obrigatório.');
    }
    const fetchedTimestamp = candidate.sourceFetchedAt ?? candidate.importedAt;
    if (
      !fetchedTimestamp ||
      typeof fetchedTimestamp !== 'string' ||
      Number.isNaN(Date.parse(fetchedTimestamp))
    ) {
      errors.push('Data e hora da coleta/importação (sourceFetchedAt/importedAt) inválida ou ausente.');
    }
    const sha256Hash = candidate.payloadHash ?? candidate.sourceHash;
    if (
      !sha256Hash ||
      typeof sha256Hash !== 'string' ||
      !SHA256_HEX_REGEX.test(sha256Hash)
    ) {
      errors.push('Hash SHA-256 calculado (payloadHash/sourceHash) inválido.');
    }
    if (
      candidate.payloadHash &&
      candidate.sourceHash &&
      candidate.payloadHash !== candidate.sourceHash
    ) {
      errors.push('Divergência de hash detectada entre payloadHash e sourceHash no mesmo documento.');
    }
    if (
      !candidate.importBatchId ||
      typeof candidate.importBatchId !== 'string' ||
      candidate.importBatchId.trim().length === 0
    ) {
      errors.push('Identificador do lote de importação (importBatchId) é obrigatório.');
    }

    const isValid = errors.length === 0;
    return {
      isValid,
      assignedStatus: isValid ? ValidationStatus.VALIDATED : ValidationStatus.REJECTED,
      errors,
      warnings,
    };
  }

  /**
   * Garante que a ordem do sorteio nunca seja reconstruída artificialmente a partir da lista crescente.
   * Se `rawDrawOrder` for ausente ou vazio, retorna `null`.
   */
  public static normalizeDrawOrderWithoutReconstruction(
    rawDrawOrder: readonly number[] | null | undefined
  ): SixDrawnNumbers | null {
    if (!rawDrawOrder || !Array.isArray(rawDrawOrder) || rawDrawOrder.length === 0) {
      return null;
    }
    if (rawDrawOrder.length !== 6) {
      return null;
    }
    return [...rawDrawOrder] as unknown as SixDrawnNumbers;
  }

  /**
   * 3. Validação Histórica Completa (Seção 5)
   * Analisa uma lista de concursos e contra registros já armazenados:
   * - Duplicados
   * - Números de concurso ausentes (lacunas)
   * - Datas inconsistentes
   * - Fora da sequência esperada
   * - Divergência em concursos previamente importados
   */
  public static validateHistoricalSequence(
    incomingContests: readonly Contest[],
    previouslyImportedContests: readonly Contest[] = []
  ): HistoricalSequenceReport {
    const duplicateContestNumbers: number[] = [];
    const missingContestNumbers: number[] = [];
    const outOfSequenceContestNumbers: number[] = [];
    const inconsistentDateContests: {
      contestNumber: number;
      drawDate: string;
      previousContestNumber: number;
      previousDrawDate: string;
    }[] = [];
    const divergentExistingContests: {
      contestNumber: number;
      existingHash: string;
      incomingHash: string;
      reason: string;
    }[] = [];
    const alerts: string[] = [];

    // 1. Verificar registros fora de sequência na lista de entrada e duplicados
    const seenNumbers = new Set<number>();
    let lastSeenNumber = 0;

    for (const c of incomingContests) {
      if (c.contestNumber < lastSeenNumber) {
        outOfSequenceContestNumbers.push(c.contestNumber);
        alerts.push(
          `Concurso nº ${c.contestNumber} recebido fora da sequência crescente esperada (após nº ${lastSeenNumber}).`
        );
      }
      lastSeenNumber = c.contestNumber;

      if (seenNumbers.has(c.contestNumber)) {
        duplicateContestNumbers.push(c.contestNumber);
        alerts.push(`Concurso duplicado detectado no lote: nº ${c.contestNumber}.`);
      }
      seenNumbers.add(c.contestNumber);
    }

    // 2. Comparar com concursos previamente importados para detectar alterações/divergências
    const existingByNumber = new Map<number, Contest>();
    for (const prev of previouslyImportedContests) {
      existingByNumber.set(prev.contestNumber, prev);
    }

    for (const inc of incomingContests) {
      const prev = existingByNumber.get(inc.contestNumber);
      if (prev) {
        const numbersDiffer =
          prev.drawnNumbers.length !== inc.drawnNumbers.length ||
          prev.drawnNumbers.some((v, idx) => v !== inc.drawnNumbers[idx]);
        const dateDiffers = prev.drawDate !== inc.drawDate;
        const hashDiffers = prev.payloadHash !== inc.payloadHash;

        if (numbersDiffer || dateDiffers || hashDiffers) {
          const reasonParts: string[] = [];
          if (numbersDiffer) {
            reasonParts.push(
              `dezenas alteradas de [${prev.drawnNumbers.join(',')}] para [${inc.drawnNumbers.join(',')}]`
            );
          }
          if (dateDiffers) {
            reasonParts.push(`data alterada de ${prev.drawDate} para ${inc.drawDate}`);
          }
          if (hashDiffers && !numbersDiffer && !dateDiffers) {
            reasonParts.push('hash SHA-256 do payload original divergente');
          }
          const reason = reasonParts.join('; ');
          divergentExistingContests.push({
            contestNumber: inc.contestNumber,
            existingHash: prev.payloadHash,
            incomingHash: inc.payloadHash,
            reason,
          });
          alerts.push(
            `Divergência detectada no concurso previamente importado nº ${inc.contestNumber}: ${reason}.`
          );
        }
      }
    }

    // 3. Unificar visão ordenada para checar lacunas (missing numbers) e cronologia de datas
    const mergedMap = new Map<number, Contest>();
    for (const prev of previouslyImportedContests) {
      mergedMap.set(prev.contestNumber, prev);
    }
    for (const inc of incomingContests) {
      if (!mergedMap.has(inc.contestNumber)) {
        mergedMap.set(inc.contestNumber, inc);
      }
    }

    const sortedAll = Array.from(mergedMap.values()).sort(
      (a, b) => a.contestNumber - b.contestNumber
    );

    const firstContestNumber = sortedAll.length > 0 ? sortedAll[0].contestNumber : null;
    const lastContestNumber =
      sortedAll.length > 0 ? sortedAll[sortedAll.length - 1].contestNumber : null;

    if (firstContestNumber !== null && lastContestNumber !== null) {
      // Verifica se começa no concurso 1
      for (let n = 1; n < firstContestNumber; n++) {
        missingContestNumbers.push(n);
      }
      for (let i = 0; i < sortedAll.length; i++) {
        const current = sortedAll[i];
        if (i > 0) {
          const prev = sortedAll[i - 1];
          // Checar lacunas entre prev.contestNumber e current.contestNumber
          for (let gap = prev.contestNumber + 1; gap < current.contestNumber; gap++) {
            missingContestNumbers.push(gap);
          }
          // Checar consistência cronológica de datas
          if (current.drawDate < prev.drawDate) {
            inconsistentDateContests.push({
              contestNumber: current.contestNumber,
              drawDate: current.drawDate,
              previousContestNumber: prev.contestNumber,
              previousDrawDate: prev.drawDate,
            });
            alerts.push(
              `Inconsistência cronológica: concurso nº ${current.contestNumber} (${current.drawDate}) possui data anterior ao concurso nº ${prev.contestNumber} (${prev.drawDate}).`
            );
          }
        }
      }
    }

    if (missingContestNumbers.length > 0) {
      const sample = missingContestNumbers.slice(0, 10).join(', ');
      alerts.push(
        `Alerta de lacuna histórica: ${missingContestNumbers.length} concurso(s) ausente(s) na sequência [ex.: ${sample}]. Nenhum concurso foi inventado.`
      );
    }

    const isConsistent =
      duplicateContestNumbers.length === 0 &&
      missingContestNumbers.length === 0 &&
      outOfSequenceContestNumbers.length === 0 &&
      inconsistentDateContests.length === 0 &&
      divergentExistingContests.length === 0;

    return {
      isConsistent,
      totalEvaluated: sortedAll.length,
      firstContestNumber,
      lastContestNumber,
      duplicateContestNumbers,
      missingContestNumbers,
      outOfSequenceContestNumbers,
      inconsistentDateContests,
      divergentExistingContests,
      alerts,
    };
  }

  /**
   * 4. Validação Cruzada entre duas consultas oficiais independentes da CAIXA (Seção 5)
   * Se houver qualquer divergência entre número do concurso, data, seis dezenas ou ordem original,
   * encaminha obrigatoriamente para `NEEDS_REVIEW`.
   */
  public static validateCrossSource(
    primaryOfficialRecord: Contest,
    secondaryOfficialRecord: Contest,
    areBothOfficialIndependentQueries = true
  ): CrossValidationReport {
    const divergences: string[] = [];

    if (!areBothOfficialIndependentQueries) {
      divergences.push(
        'Validação cruzada inválida: duas APIs de terceiros que consomem a mesma origem não constituem fontes oficiais independentes.'
      );
      return {
        matches: false,
        recommendedStatus: ValidationStatus.NEEDS_REVIEW,
        divergences,
      };
    }

    if (primaryOfficialRecord.contestNumber !== secondaryOfficialRecord.contestNumber) {
      divergences.push(
        `Divergência no número do concurso: fonte A (${primaryOfficialRecord.contestNumber}) vs fonte B (${secondaryOfficialRecord.contestNumber}).`
      );
    }

    if (primaryOfficialRecord.drawDate !== secondaryOfficialRecord.drawDate) {
      divergences.push(
        `Divergência na data do sorteio do concurso #${primaryOfficialRecord.contestNumber}: fonte A (${primaryOfficialRecord.drawDate}) vs fonte B (${secondaryOfficialRecord.drawDate}).`
      );
    }

    const drawnDiffers =
      primaryOfficialRecord.drawnNumbers.length !== secondaryOfficialRecord.drawnNumbers.length ||
      primaryOfficialRecord.drawnNumbers.some(
        (n, idx) => n !== secondaryOfficialRecord.drawnNumbers[idx]
      );
    if (drawnDiffers) {
      divergences.push(
        `Divergência nas seis dezenas sorteadas do concurso #${primaryOfficialRecord.contestNumber}: fonte A ([${primaryOfficialRecord.drawnNumbers.join(', ')}]) vs fonte B ([${secondaryOfficialRecord.drawnNumbers.join(', ')}]).`
      );
    }

    if (primaryOfficialRecord.drawOrder && secondaryOfficialRecord.drawOrder) {
      const orderDiffers =
        primaryOfficialRecord.drawOrder.length !== secondaryOfficialRecord.drawOrder.length ||
        primaryOfficialRecord.drawOrder.some(
          (n, idx) => n !== secondaryOfficialRecord.drawOrder![idx]
        );
      if (orderDiffers) {
        divergences.push(
          `Divergência na ordem original de sorteio (drawOrder) do concurso #${primaryOfficialRecord.contestNumber}: fonte A ([${primaryOfficialRecord.drawOrder.join(', ')}]) vs fonte B ([${secondaryOfficialRecord.drawOrder.join(', ')}]).`
        );
      }
    }

    const matches = divergences.length === 0;
    return {
      matches,
      recommendedStatus: matches ? ValidationStatus.VALIDATED : ValidationStatus.NEEDS_REVIEW,
      divergences,
    };
  }
}
