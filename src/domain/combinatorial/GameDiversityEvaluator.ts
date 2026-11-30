/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Avaliador de Diversidade e Interseção entre Jogos (Seção 8 e Seção 10 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Definição Matemática (Seção 8):
 * Para dois jogos A e B (cada um com 6 dezenas distintas):
 *   I(A, B) = |A ∩ B|
 *
 * Regras Obrigatórias:
 * 1. Impedir jogos idênticos: I(A, B) == 6 é estritamente proibido.
 * 2. Limitar interseção máxima configurável (ex.: no máximo 2 ou 3 dezenas em comum entre jogos gerados).
 * 3. Priorizar maior diversidade de cobertura dentro do orçamento.
 * 4. Emitir aviso explícito caso o espaço de candidatos filtrados seja insuficiente para o limite estrito.
 */

import { GameCompositionValidator } from './GameCompositionValidator';
import {
  BatchDiversitySummary,
  PairwiseGameIntersection,
  PortfolioCoverageMetrics,
} from './CombinatorialModels';

export interface CandidateIntersectionEvaluation {
  readonly passesLimit: boolean;
  readonly maxSharedWithExisting: number;
  readonly sharedCountsPerPeer: readonly number[];
}

export class GameDiversityEvaluator {
  /**
   * Calcula a interseção exata I(A, B) = |A ∩ B| entre dois jogos.
   */
  public static computeSharedNumbers(
    gameA: readonly number[],
    gameB: readonly number[]
  ): readonly number[] {
    const setB = new Set<number>(gameB);
    return gameA.filter((n) => setB.has(n)).sort((a, b) => a - b);
  }

  /**
   * Calcula a cardinalidade da interseção I(A, B) = |A ∩ B|.
   */
  public static computeIntersectionSize(
    gameA: readonly number[],
    gameB: readonly number[]
  ): number {
    let count = 0;
    for (let i = 0; i < gameA.length; i++) {
      for (let j = 0; j < gameB.length; j++) {
        if (gameA[i] === gameB[j]) {
          count++;
          break;
        }
      }
    }
    return count;
  }

  /**
   * Avalia um jogo candidato contra os jogos já selecionados no lote atual.
   */
  public static evaluateCandidateAgainstBatch(
    candidateNumbers: readonly number[],
    selectedBatchGames: ReadonlyArray<readonly number[]>,
    maxSharedNumbersAllowed: number
  ): CandidateIntersectionEvaluation {
    if (selectedBatchGames.length === 0) {
      return {
        passesLimit: true,
        maxSharedWithExisting: 0,
        sharedCountsPerPeer: [],
      };
    }

    let maxSharedWithExisting = 0;
    const sharedCountsPerPeer: number[] = [];

    for (const peer of selectedBatchGames) {
      const sharedCount = GameDiversityEvaluator.computeIntersectionSize(
        candidateNumbers,
        peer
      );
      sharedCountsPerPeer.push(sharedCount);
      if (sharedCount > maxSharedWithExisting) {
        maxSharedWithExisting = sharedCount;
      }
    }

    return {
      passesLimit:
        maxSharedWithExisting < 6 && maxSharedWithExisting <= maxSharedNumbersAllowed,
      maxSharedWithExisting,
      sharedCountsPerPeer,
    };
  }

  /**
   * Constrói o sumário completo de diversidade e matriz de interseções par-a-par I(A, B) = |A ∩ B| (Seção 8).
   */
  public static summarizeBatchDiversity(
    gamesNumbers: ReadonlyArray<readonly number[]>,
    maxSharedNumbersAllowed: number,
    relaxedWarningMessage: string | null = null
  ): BatchDiversitySummary {
    const pairwiseIntersections: PairwiseGameIntersection[] = [];
    let maxSharedObserved = 0;
    let totalSharedSum = 0;

    for (let i = 0; i < gamesNumbers.length; i++) {
      for (let j = i + 1; j < gamesNumbers.length; j++) {
        const sharedNumbers = GameDiversityEvaluator.computeSharedNumbers(
          gamesNumbers[i],
          gamesNumbers[j]
        );
        const sharedCount = sharedNumbers.length;
        if (sharedCount > maxSharedObserved) {
          maxSharedObserved = sharedCount;
        }
        totalSharedSum += sharedCount;

        pairwiseIntersections.push({
          gameAIndex: i + 1,
          gameACanonicalKey: GameCompositionValidator.toCanonicalGameKey(gamesNumbers[i]),
          gameBIndex: j + 1,
          gameBCanonicalKey: GameCompositionValidator.toCanonicalGameKey(gamesNumbers[j]),
          sharedNumbers,
          sharedCount,
        });
      }
    }

    const pairsCount = pairwiseIntersections.length;
    const meanSharedObserved =
      pairsCount > 0 ? Number((totalSharedSum / pairsCount).toFixed(4)) : 0;
    const allPairsWithinLimit = maxSharedObserved <= maxSharedNumbersAllowed;

    const warningMessage =
      relaxedWarningMessage ??
      (!allPairsWithinLimit
        ? `Aviso de interseção: a interseção máxima observada entre jogos do lote foi ${maxSharedObserved} dezena(s), acima do alvo configurado (${maxSharedNumbersAllowed}), devido a restrições simultâneas no espaço de candidatos.`
        : null);

    return {
      maxSharedNumbersAllowed,
      maxSharedObserved,
      meanSharedObserved,
      pairwiseIntersections,
      allPairsWithinLimit,
      warningMessage,
    };
  }

  /**
   * Seção 6 da Fase 5.1: Calcula separadamente a cobertura combinatória de dezenas (60),
   * pares C(60,2)=1.770 e trincas C(60,3)=34.220 da carteira, sem afirmar que qualquer
   * dessas métricas aumenta a probabilidade individual de vitória de um jogo simples (1 / 50.063.860).
   */
  public static computePortfolioCoverageMetrics(
    gamesNumbers: ReadonlyArray<readonly number[]>
  ): PortfolioCoverageMetrics {
    const distinctNumbers = new Set<number>();
    const distinctPairs = new Set<string>();
    const distinctTriplets = new Set<string>();

    for (const game of gamesNumbers) {
      const sorted = [...game].sort((a, b) => a - b);
      for (const n of sorted) {
        distinctNumbers.add(n);
      }
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const pKey = `${GameCompositionValidator.formatTwoDigits(sorted[i])}-${GameCompositionValidator.formatTwoDigits(sorted[j])}`;
          distinctPairs.add(pKey);
          for (let k = j + 1; k < sorted.length; k++) {
            const tKey = `${pKey}-${GameCompositionValidator.formatTwoDigits(sorted[k])}`;
            distinctTriplets.add(tKey);
          }
        }
      }
    }

    const distinctNumbersCount = distinctNumbers.size;
    const distinctPairsCount = distinctPairs.size;
    const distinctTripletsCount = distinctTriplets.size;
    const numberCoveragePercent = Number(((distinctNumbersCount / 60) * 100).toFixed(2));
    const pairCoveragePercent = Number(((distinctPairsCount / 1770) * 100).toFixed(2));
    const tripletCoveragePercent = Number(((distinctTripletsCount / 34220) * 100).toFixed(2));
    const disclaimer =
      'Métricas de cobertura de dezenas (universo 60), pares (C(60,2)=1.770) e trincas (C(60,3)=34.220) medem apenas a dispersão estrutural e a redução de sobreposições entre os jogos da carteira; não alteram a probabilidade individual de acerto da Sena em cada jogo simples (1 / 50.063.860).';

    return {
      distinctNumbersCount,
      totalUniverseNumbers: 60,
      numberCoveragePercent,
      distinctNumbersRatioPercent: numberCoveragePercent,
      distinctPairsCount,
      totalPossiblePairsC60_2: 1770,
      totalPossiblePairs: 1770,
      pairCoveragePercent,
      distinctPairsRatioPercent: pairCoveragePercent,
      distinctTripletsCount,
      totalPossibleTripletsC60_3: 34220,
      totalPossibleTriplets: 34220,
      tripletCoveragePercent,
      distinctTripletsRatioPercent: tripletCoveragePercent,
      scientificCoverageDisclaimer: disclaimer,
      scientificCoverageNote: disclaimer,
    };
  }
}

