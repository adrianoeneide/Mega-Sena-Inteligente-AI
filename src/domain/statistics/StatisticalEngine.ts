/**
 * MÓDULO 3: DOMAIN / STATISTICS — Motor Estatístico Determinístico (Seções 3 a 16 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Responsabilidades:
 * - Orquestrar de forma 100% pura, determinística, reproduzível e auditável todas as calculadoras
 *   estatísticas da Fase 4 sobre o conjunto validado de concursos oficiais da CAIXA.
 * - Garantir que para o mesmo conjunto de concursos e parâmetros o resultado seja idêntico.
 * - Suportar janelas "all", "50", "100", "200" e corte opcional por número de concurso (contestCutoff).
 */

import { Contest } from '../models/Entities';
import { CoOccurrenceCalculator, CoOccurrenceQueryOptions } from './CoOccurrenceCalculator';
import { DelayCalculator } from './DelayCalculator';
import { DistributionCalculator } from './DistributionCalculator';
import { FrequencyCalculator } from './FrequencyCalculator';
import { StatisticalClassifier } from './StatisticalClassifier';
import {
  ClassificationAnalysisResult,
  CoOccurrenceAnalysisResult,
  DelayAnalysisResult,
  DistributionsAnalysisResult,
  FrequencyAnalysisResult,
  STATISTICAL_ENGINE_VERSION,
  SequencesAnalysisResult,
  StatisticalAnalysisSnapshot,
  StatisticalWindowParam,
  SumAnalysisResult,
} from './StatisticalModels';
import {
  StatisticalContestValidator,
  sliceContestsWindow,
} from './StatisticalValidator';

export interface StatisticalEngineOptions {
  readonly window?: StatisticalWindowParam;
  readonly contestCutoff?: number | null;
  readonly fixedCalculatedAtUtc?: string;
}

export class StatisticalEngine {
  /**
   * Prepara e valida o histórico de entrada, aplicando corte de concurso se informado.
   */
  public static prepareValidatedHistory(
    rawContests: readonly Contest[],
    contestCutoff?: number | null
  ) {
    const filtered =
      typeof contestCutoff === 'number' && Number.isInteger(contestCutoff) && contestCutoff >= 1
        ? rawContests.filter((c) => c.contestNumber <= contestCutoff)
        : rawContests;

    const validation = StatisticalContestValidator.validateAndNormalizeHistory(filtered);
    if (!validation.isValid) {
      throw new Error(
        `HISTÓRICO INVÁLIDO PARA MOTOR ESTATÍSTICO: ${validation.errors.join(' | ')}`
      );
    }
    return validation;
  }

  /**
   * Gera um Snapshot Estatístico completo e reproduzível (Seção 14).
   */
  public static generateSnapshot(
    rawContests: readonly Contest[],
    options: StatisticalEngineOptions = {}
  ): StatisticalAnalysisSnapshot {
    const window: StatisticalWindowParam = options.window ?? 'all';
    const contestCutoff = options.contestCutoff ?? null;

    const validation = StatisticalEngine.prepareValidatedHistory(rawContests, contestCutoff);
    const allContests = validation.validatedContests;
    const windowedContests = sliceContestsWindow(allContests, window);

    const periodLabel = StatisticalEngine.buildPeriodLabel(windowedContests, window);

    const frequencies = FrequencyCalculator.calculateWindowFrequencies(
      windowedContests,
      window,
      periodLabel
    );
    const multiWindow = FrequencyCalculator.calculateMultiWindowComparison(allContests);
    const classification = StatisticalClassifier.classifyAllNumbers(allContests, window);
    const delays = DelayCalculator.calculateDelays(windowedContests, window);
    const distributions = DistributionCalculator.calculateDistributions(windowedContests, window);
    const sums = DistributionCalculator.calculateSums(windowedContests, window);
    const sequences = DistributionCalculator.calculateSequences(windowedContests, window);

    const topPairsPreview = CoOccurrenceCalculator.calculateCoOccurrences(
      windowedContests,
      window,
      {
        tupleType: 'pair',
        page: 1,
        pageSize: 20,
        containsNumberFilter: null,
      }
    );

    const topTripletsPreview = CoOccurrenceCalculator.calculateCoOccurrences(
      windowedContests,
      window,
      {
        tupleType: 'triplet',
        page: 1,
        pageSize: 20,
        containsNumberFilter: null,
      }
    );

    const firstContest =
      windowedContests.length > 0 ? windowedContests[0] : null;
    const lastContest =
      windowedContests.length > 0 ? windowedContests[windowedContests.length - 1] : null;

    const snapshotId = `stat-v${STATISTICAL_ENGINE_VERSION}-w_${window}-n_${windowedContests.length}-last_${lastContest?.contestNumber ?? 0}-${validation.inputHistoryHash.slice(0, 12)}`;
    const parameterHash = StatisticalClassifier.computeClassifierParameterHash(
      window,
      contestCutoff,
      STATISTICAL_ENGINE_VERSION,
      classification.methodology.classifierVersion
    );

    return {
      snapshotId,
      engineVersion: STATISTICAL_ENGINE_VERSION,
      calculatedAtUtc: options.fixedCalculatedAtUtc ?? new Date().toISOString(),
      integrityState: validation.integrityState,
      isCompleteHistory: validation.isCompleteSequentialFromOne,
      window,
      totalContestsAvailable: allContests.length,
      totalContestsAnalyzed: windowedContests.length,
      firstContestNumber: firstContest?.contestNumber ?? null,
      lastContestNumber: lastContest?.contestNumber ?? null,
      firstDrawDate: firstContest?.drawDate ?? null,
      lastDrawDate: lastContest?.drawDate ?? null,
      inputHistoryHash: validation.inputHistoryHash,
      parameters: {
        window,
        contestCutoff,
        classifierVersion: classification.methodology.classifierVersion,
        algorithmId: classification.methodology.algorithmId,
        parameterHash,
      },
      frequencies,
      multiWindowComparison: multiWindow.comparisonByNumber,
      classification,
      delays,
      distributions,
      sums,
      sequences,
      topPairsPreview,
      topTripletsPreview,
      mathematicalInvariants: {
        totalCombinationsC60_6: 50063860,
        singleGameProbabilityFraction: '1 / 50.063.860',
        singleNumberMarginalProbabilityFraction: '6 / 60 (10,00%)',
        pairProbabilityFraction: '424.270 / 50.063.860 (1 / 118 ≈ 0,8475%)',
        tripletProbabilityFraction: '29.260 / 50.063.860 (1 / 1.711 ≈ 0,0584%)',
      },
    };
  }

  public static computeFrequencies(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): FrequencyAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return FrequencyCalculator.calculateWindowFrequencies(
      windowed,
      window,
      StatisticalEngine.buildPeriodLabel(windowed, window)
    );
  }

  public static computeClassification(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): ClassificationAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    return StatisticalClassifier.classifyAllNumbers(validation.validatedContests, window);
  }

  public static computeDelays(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): DelayAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return DelayCalculator.calculateDelays(windowed, window);
  }

  public static computeDistributions(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): DistributionsAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return DistributionCalculator.calculateDistributions(windowed, window);
  }

  public static computeSums(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): SumAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return DistributionCalculator.calculateSums(windowed, window);
  }

  public static computeSequences(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all'
  ): SequencesAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return DistributionCalculator.calculateSequences(windowed, window);
  }

  public static computeCoOccurrences(
    rawContests: readonly Contest[],
    window: StatisticalWindowParam = 'all',
    options: CoOccurrenceQueryOptions
  ): CoOccurrenceAnalysisResult {
    const validation = StatisticalEngine.prepareValidatedHistory(rawContests);
    const windowed = sliceContestsWindow(validation.validatedContests, window);
    return CoOccurrenceCalculator.calculateCoOccurrences(windowed, window, options);
  }

  public static buildPeriodLabel(
    windowedContestsAsc: readonly Contest[],
    window: StatisticalWindowParam
  ): string {
    if (windowedContestsAsc.length === 0) {
      return 'Histórico vazio (0 concursos)';
    }
    const first = windowedContestsAsc[0].contestNumber;
    const last = windowedContestsAsc[windowedContestsAsc.length - 1].contestNumber;
    if (window === 'all') {
      return `Todo o histórico (${windowedContestsAsc.length} concursos: #${first} a #${last})`;
    }
    return `Últimos ${windowedContestsAsc.length} concursos (janela solicitada: ${window}, #${first} a #${last})`;
  }
}
