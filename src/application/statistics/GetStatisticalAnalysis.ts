/**
 * MÓDULO 4: APPLICATION / STATISTICS — Caso de Uso de Consulta e Validação com Zod da API Estatística (Seção 3 e 13 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Responsabilidades:
 * - Validar com Zod todos os parâmetros recebidos nas rotas `/api/statistics/*`.
 * - Rejeitar qualquer tentativa do cliente de injetar concursos arbitrários (`contests`, `records`, `payload`, `rawHistory`, etc.).
 * - Servir respostas estruturadas para os 8 endpoints da Fase 4:
 *   1. GET /api/statistics/summary
 *   2. GET /api/statistics/frequencies
 *   3. GET /api/statistics/delays
 *   4. GET /api/statistics/distributions
 *   5. GET /api/statistics/sums
 *   6. GET /api/statistics/sequences
 *   7. GET /api/statistics/co-occurrences
 *   8. GET /api/statistics/classification
 */

import { z } from 'zod';
import { HistoricalStatisticsRepository } from '../../data/statistics/HistoricalStatisticsRepository';
import { StatisticalSnapshotRepository } from '../../data/statistics/StatisticalSnapshotRepository';
import { CoOccurrenceCalculator } from '../../domain/statistics/CoOccurrenceCalculator';
import {
  ClassificationAnalysisResult,
  CoOccurrenceAnalysisResult,
  DelayAnalysisResult,
  DistributionsAnalysisResult,
  FrequencyAnalysisResult,
  MultiWindowNumberFrequencyComparison,
  STATISTICAL_ENGINE_VERSION,
  SequencesAnalysisResult,
  StatisticalAnalysisSnapshot,
  StatisticalWindowParam,
  SumAnalysisResult,
} from '../../domain/statistics/StatisticalModels';
import { sliceContestsWindow } from '../../domain/statistics/StatisticalValidator';
import { GenerateStatisticalAnalysis } from './GenerateStatisticalAnalysis';

export const StatisticalWindowSchema = z.enum(['all', '50', '100', '200']).default('all');

const ForbiddenClientDataFields = [
  'contests',
  'records',
  'payload',
  'rawHistory',
  'injectContests',
  'overrideHistory',
  'drawnNumbers',
] as const;

export const BaseStatisticalQuerySchema = z
  .object({
    window: StatisticalWindowSchema.optional().default('all'),
    contestCutoff: z
      .union([z.string(), z.number()])
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return null;
        const parsed = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['contestCutoff'],
              message: 'contestCutoff deve ser um número inteiro positivo válido.',
            },
          ]);
        }
        return parsed;
      }),
  })
  .strict();

export const CoOccurrenceQuerySchema = z
  .object({
    window: StatisticalWindowSchema.optional().default('all'),
    type: z.enum(['pair', 'triplet']).optional().default('pair'),
    page: z
      .union([z.string(), z.number()])
      .optional()
      .default(1)
      .transform((val) => {
        const parsed = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['page'],
              message: 'page deve ser um número inteiro entre 1 e 10000.',
            },
          ]);
        }
        return parsed;
      }),
    pageSize: z
      .union([z.string(), z.number()])
      .optional()
      .default(25)
      .transform((val) => {
        const parsed = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['pageSize'],
              message: 'pageSize deve ser um número inteiro entre 1 e 200.',
            },
          ]);
        }
        return parsed;
      }),
    containsNumber: z
      .union([z.string(), z.number()])
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return null;
        const parsed = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 60) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['containsNumber'],
              message: 'containsNumber deve ser uma dezena inteira entre 1 e 60.',
            },
          ]);
        }
        return parsed;
      }),
    contestCutoff: z
      .union([z.string(), z.number()])
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return null;
        const parsed = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['contestCutoff'],
              message: 'contestCutoff deve ser um número inteiro positivo válido.',
            },
          ]);
        }
        return parsed;
      }),
  })
  .strict();

export interface StatisticalSummaryEndpointResponse {
  readonly snapshotId: string;
  readonly engineVersion: typeof STATISTICAL_ENGINE_VERSION;
  readonly calculatedAtUtc: string;
  readonly integrityState: StatisticalAnalysisSnapshot['integrityState'];
  readonly isCompleteHistory: boolean;
  readonly window: StatisticalWindowParam;
  readonly totalContestsAvailable: number;
  readonly totalContestsAnalyzed: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly firstDrawDate: string | null;
  readonly lastDrawDate: string | null;
  readonly inputHistoryHash: string;
  readonly classifierVersion: string;
  readonly algorithmId: string;
  readonly parameterHash: string;
  readonly latestContestRecord: {
    readonly contestNumber: number;
    readonly drawDate: string;
    readonly numbers: readonly number[];
    readonly drawOrder: readonly number[];
    readonly payloadHash: string;
  } | null;
  readonly zeroDelayNumbers: readonly number[];
  readonly mathematicalInvariants: StatisticalAnalysisSnapshot['mathematicalInvariants'];
  readonly highlights: {
    readonly top5MostFrequentNumbers: ReadonlyArray<{
      readonly number: number;
      readonly formattedNumber: string;
      readonly occurrences: number;
      readonly percentageFrequency: number;
      readonly differenceObservedExpected: number;
    }>;
    readonly top5LeastFrequentNumbers: ReadonlyArray<{
      readonly number: number;
      readonly formattedNumber: string;
      readonly occurrences: number;
      readonly percentageFrequency: number;
      readonly differenceObservedExpected: number;
    }>;
    readonly top5MostDelayedNumbers: ReadonlyArray<{
      readonly number: number;
      readonly formattedNumber: string;
      readonly currentDelayContests: number;
      readonly maxHistoricalGapContests: number;
      readonly lastOccurrenceContestNumber: number | null;
    }>;
    readonly sumSummary: {
      readonly min: number;
      readonly max: number;
      readonly mean: number;
      readonly median: number;
      readonly standardDeviation: number;
      readonly theoreticalMean: 183;
    };
    readonly parityMostFrequent: {
      readonly label: string;
      readonly observedContestsCount: number;
      readonly observedPercentage: number;
      readonly theoreticalProbabilityPercent: number;
    } | null;
    readonly sequencesNoConsecutivePercent: number;
    readonly sequencesWithConsecutivePercent: number;
    readonly topPair: {
      readonly label: string;
      readonly occurrences: number;
      readonly percentageOfContests: number;
    } | null;
    readonly topTriplet: {
      readonly label: string;
      readonly occurrences: number;
      readonly percentageOfContests: number;
    } | null;
    readonly hotCount: number;
    readonly intermediateCount: number;
    readonly coldCount: number;
  };
  readonly scientificDisclaimer: string;
}

export class GetStatisticalAnalysis {
  private readonly historyRepository: HistoricalStatisticsRepository;
  private readonly snapshotRepository: StatisticalSnapshotRepository;
  private readonly generateUseCase: GenerateStatisticalAnalysis;

  public constructor(
    historyRepository: HistoricalStatisticsRepository,
    snapshotRepository?: StatisticalSnapshotRepository
  ) {
    this.historyRepository = historyRepository;
    this.snapshotRepository = snapshotRepository ?? new StatisticalSnapshotRepository();
    this.generateUseCase = new GenerateStatisticalAnalysis(
      this.historyRepository,
      this.snapshotRepository
    );
  }

  public getSnapshotRepository(): StatisticalSnapshotRepository {
    return this.snapshotRepository;
  }

  public invalidateSnapshots(): number {
    return this.snapshotRepository.invalidateAllSnapshots();
  }

  public getOrGenerateSnapshot(
    window: StatisticalWindowParam = 'all',
    contestCutoff: number | null = null
  ): StatisticalAnalysisSnapshot {
    return this.generateUseCase.execute({
      window,
      contestCutoff,
    });
  }

  /**
   * Verifica que o query/body não tenta enviar histórico arbitrário pelo cliente (Seção 13).
   */
  public static assertNoArbitraryClientHistory(rawQuery: Record<string, unknown>): void {
    for (const field of ForbiddenClientDataFields) {
      if (Object.prototype.hasOwnProperty.call(rawQuery, field)) {
        throw new Error(
          `SECURITY_REJECTED_CLIENT_HISTORY: O campo '${field}' não é permitido. A API estatística utiliza exclusivamente o histórico oficial validado no servidor.`
        );
      }
    }
  }

  public getSummary(rawQuery: Record<string, unknown> = {}): StatisticalSummaryEndpointResponse {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });

    const rawContests = this.historyRepository.getValidatedContestsSortedAsc();
    const filteredContests =
      typeof parsed.contestCutoff === 'number'
        ? rawContests.filter((c) => c.contestNumber <= parsed.contestCutoff!)
        : rawContests;
    const latestContest =
      filteredContests.length > 0 ? filteredContests[filteredContests.length - 1] : null;

    const sortedFreqDesc = [...snapshot.frequencies.items].sort(
      (a, b) => b.occurrences - a.occurrences || a.number - b.number
    );
    const sortedFreqAsc = [...snapshot.frequencies.items].sort(
      (a, b) => a.occurrences - b.occurrences || a.number - b.number
    );
    const sortedDelaysDesc = [...snapshot.delays.items].sort(
      (a, b) => b.currentDelayContests - a.currentDelayContests || a.number - b.number
    );
    const zeroDelayNumbers = snapshot.delays.items
      .filter((d) => d.currentDelayContests === 0)
      .map((d) => d.number);
    const sortedParityDesc = [...snapshot.distributions.parityDistribution].sort(
      (a, b) => b.observedContestsCount - a.observedContestsCount
    );

    const topPair = snapshot.topPairsPreview.items[0] ?? null;
    const topTriplet = snapshot.topTripletsPreview.items[0] ?? null;

    return {
      snapshotId: snapshot.snapshotId,
      engineVersion: snapshot.engineVersion,
      calculatedAtUtc: snapshot.calculatedAtUtc,
      integrityState: snapshot.integrityState,
      isCompleteHistory: snapshot.isCompleteHistory,
      window: snapshot.window,
      totalContestsAvailable: snapshot.totalContestsAvailable,
      totalContestsAnalyzed: snapshot.totalContestsAnalyzed,
      firstContestNumber: snapshot.firstContestNumber,
      lastContestNumber: snapshot.lastContestNumber,
      firstDrawDate: snapshot.firstDrawDate,
      lastDrawDate: snapshot.lastDrawDate,
      inputHistoryHash: snapshot.inputHistoryHash,
      classifierVersion: snapshot.parameters.classifierVersion,
      algorithmId: snapshot.parameters.algorithmId,
      parameterHash: snapshot.parameters.parameterHash,
      latestContestRecord: latestContest
        ? {
            contestNumber: latestContest.contestNumber,
            drawDate: latestContest.drawDate,
            numbers: latestContest.numbers ?? latestContest.drawnNumbers,
            drawOrder: latestContest.drawOrder ?? [],
            payloadHash: latestContest.payloadHash,
          }
        : null,
      zeroDelayNumbers,
      mathematicalInvariants: snapshot.mathematicalInvariants,
      highlights: {
        top5MostFrequentNumbers: sortedFreqDesc.slice(0, 5).map((item) => ({
          number: item.number,
          formattedNumber: item.formattedNumber,
          occurrences: item.occurrences,
          percentageFrequency: item.percentageFrequency,
          differenceObservedExpected: item.differenceObservedExpected,
        })),
        top5LeastFrequentNumbers: sortedFreqAsc.slice(0, 5).map((item) => ({
          number: item.number,
          formattedNumber: item.formattedNumber,
          occurrences: item.occurrences,
          percentageFrequency: item.percentageFrequency,
          differenceObservedExpected: item.differenceObservedExpected,
        })),
        top5MostDelayedNumbers: sortedDelaysDesc.slice(0, 5).map((item) => ({
          number: item.number,
          formattedNumber: item.formattedNumber,
          currentDelayContests: item.currentDelayContests,
          maxHistoricalGapContests: item.maxHistoricalGapContests,
          lastOccurrenceContestNumber: item.lastOccurrenceContestNumber,
        })),
        sumSummary: {
          min: snapshot.sums.descriptiveStats.min,
          max: snapshot.sums.descriptiveStats.max,
          mean: snapshot.sums.descriptiveStats.mean,
          median: snapshot.sums.descriptiveStats.median,
          standardDeviation: snapshot.sums.descriptiveStats.standardDeviation,
          theoreticalMean: snapshot.sums.theoreticalMeanSum,
        },
        parityMostFrequent: sortedParityDesc[0]
          ? {
              label: sortedParityDesc[0].label,
              observedContestsCount: sortedParityDesc[0].observedContestsCount,
              observedPercentage: sortedParityDesc[0].observedPercentage,
              theoreticalProbabilityPercent: sortedParityDesc[0].theoreticalProbabilityPercent,
            }
          : null,
        sequencesNoConsecutivePercent: snapshot.sequences.contestsWithoutConsecutivesPercent,
        sequencesWithConsecutivePercent: snapshot.sequences.contestsWithConsecutivesPercent,
        topPair: topPair
          ? {
              label: topPair.label,
              occurrences: topPair.occurrences,
              percentageOfContests: topPair.percentageOfContests,
            }
          : null,
        topTriplet: topTriplet
          ? {
              label: topTriplet.label,
              occurrences: topTriplet.occurrences,
              percentageOfContests: topTriplet.percentageOfContests,
            }
          : null,
        hotCount: snapshot.classification.hotNumbers.length,
        intermediateCount: snapshot.classification.intermediateNumbers.length,
        coldCount: snapshot.classification.coldNumbers.length,
      },
      scientificDisclaimer:
        'A análise estatística descreve exclusivamente padrões observados no histórico oficial da CAIXA. Sob o modelo de sorteios independentes e equiprováveis, qualquer combinação de 6 dezenas permanece com probabilidade exata de 1 em 50.063.860 e cada dezena individual mantém probabilidade marginal de 6/60 = 10,00%.',
    };
  }

  public getFrequencies(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: FrequencyAnalysisResult;
    readonly multiWindowComparison: readonly MultiWindowNumberFrequencyComparison[];
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.frequencies,
      multiWindowComparison: snapshot.multiWindowComparison,
    };
  }

  public getDelays(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: DelayAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.delays,
    };
  }

  public getDistributions(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: DistributionsAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.distributions,
    };
  }

  public getSums(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: SumAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.sums,
    };
  }

  public getSequences(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: SequencesAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.sequences,
    };
  }

  public getClassification(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly engineVersion: string;
    readonly classifierVersion: string;
    readonly algorithmId: string;
    readonly parameterHash: string;
    readonly calculatedAtUtc: string;
    readonly inputHistoryHash: string;
    readonly analysis: ClassificationAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = BaseStatisticalQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });
    return {
      snapshotId: snapshot.snapshotId,
      engineVersion: snapshot.engineVersion,
      classifierVersion: snapshot.parameters.classifierVersion,
      algorithmId: snapshot.parameters.algorithmId,
      parameterHash: snapshot.parameters.parameterHash,
      calculatedAtUtc: snapshot.calculatedAtUtc,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis: snapshot.classification,
    };
  }

  public getCoOccurrences(rawQuery: Record<string, unknown> = {}): {
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly analysis: CoOccurrenceAnalysisResult;
  } {
    GetStatisticalAnalysis.assertNoArbitraryClientHistory(rawQuery);
    const parsed = CoOccurrenceQuerySchema.parse(rawQuery);
    const snapshot = this.generateUseCase.execute({
      window: parsed.window,
      contestCutoff: parsed.contestCutoff,
    });

    const rawContests = this.historyRepository.getValidatedContestsSortedAsc();
    const filteredContests =
      typeof parsed.contestCutoff === 'number'
        ? rawContests.filter((c) => c.contestNumber <= parsed.contestCutoff!)
        : rawContests;
    const windowed = sliceContestsWindow(filteredContests, parsed.window);

    const analysis = CoOccurrenceCalculator.calculateCoOccurrences(windowed, parsed.window, {
      tupleType: parsed.type,
      page: parsed.page,
      pageSize: parsed.pageSize,
      containsNumberFilter: parsed.containsNumber ?? null,
    });

    return {
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      analysis,
    };
  }
}
