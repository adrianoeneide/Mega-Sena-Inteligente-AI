/**
 * MÓDULO 4: APPLICATION / BACKTESTING — Serviço de Orquestração de Simulações Retrospectivas (Fase 7)
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Responsabilidades:
 * - Validar estritamente `userId` autenticado (fail-closed com `INVALID_USER_ID`, sem fallback anônimo).
 * - Validar rigorosamente a carga de entrada com Zod (faixa de concursos, janela causal, orçamento, seed, filtros).
 * - Invocar o motor puro `WalkForwardBacktestEngine` sobre o histórico oficial validado sem mutá-lo.
 * - Persistir e consultar histórico de simulações isolado por `uid` via `BacktestHistoryRepository`.
 */

import { z } from 'zod';
import { StrategyType } from '../../core/AppConfig';
import { computeSha256Hex } from '../../data/importers/OfficialCaixaSyncEngine';
import type { PersistentOfficialHistoryStore } from '../../data/importers/PersistentOfficialHistoryStore';
import { BacktestHistoryRepository } from '../../data/backtesting/BacktestHistoryRepository';
import {
  BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS,
  BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS,
  BACKTEST_MAX_CONTEST_NUMBER,
  BACKTEST_MAX_GAMES_PER_CONTEST,
  BACKTEST_MIN_CONTEST_NUMBER,
  BACKTEST_MIN_ROLLING_WINDOW,
  BACKTEST_NUMBERS_PER_GAME,
  BacktestConfigInput,
  BacktestHistorySummaryItem,
  BacktestReport,
} from '../../domain/backtesting/BacktestTypes';
import { WalkForwardBacktestEngine } from '../../domain/backtesting/WalkForwardBacktestEngine';
import { GameGenerationService } from '../combinatorial/GameGenerationService';

const BacktestFiltersSchema = z
  .object({
    allowedEvenCounts: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    minOccupiedBands: z.number().int().min(1).max(6).optional(),
    maxNumbersPerBand: z.number().int().min(1).max(6).optional(),
    minSum: z.number().int().min(21).max(345).optional(),
    maxSum: z.number().int().min(21).max(345).optional(),
    maxConsecutiveRun: z.number().int().min(1).max(6).optional(),
    maxConsecutivePairs: z.number().int().min(0).max(5).optional(),
    maxSharedNumbersBetweenGames: z.number().int().min(0).max(5).optional(),
  })
  .strict()
  .optional();

const BacktestPrizeTableSchema = z
  .object({
    quadraCents: z.number().int().min(0).max(10_000_000_000).optional(),
    quinaCents: z.number().int().min(0).max(100_000_000_000).optional(),
    senaCents: z.number().int().min(0).max(1_000_000_000_000).optional(),
  })
  .strict()
  .optional();

export const RunBacktestRequestSchema = z
  .object({
    startContest: z.number().int().min(BACKTEST_MIN_CONTEST_NUMBER).max(BACKTEST_MAX_CONTEST_NUMBER),
    endContest: z.number().int().min(BACKTEST_MIN_CONTEST_NUMBER).max(BACKTEST_MAX_CONTEST_NUMBER),
    windowMode: z.enum(['EXPANDING', 'ROLLING']),
    rollingWindowSize: z.number().int().min(BACKTEST_MIN_ROLLING_WINDOW).max(BACKTEST_MAX_CONTEST_NUMBER).optional(),
    strategy: z.enum([
      StrategyType.EQUILIBRADA,
      StrategyType.MISTA,
      StrategyType.DIVERSIFICADA,
    ]),
    gamesPerContest: z.number().int().min(1).max(BACKTEST_MAX_GAMES_PER_CONTEST),
    numbersPerGame: z.number().int().optional().default(BACKTEST_NUMBERS_PER_GAME),
    budgetPerContestCents: z
      .number()
      .int()
      .min(100)
      .max(BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS),
    unitBetPriceCents: z
      .number()
      .int()
      .min(100)
      .max(50_000)
      .optional()
      .default(BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS),
    seed: z.string().trim().min(3).max(128),
    filters: BacktestFiltersSchema,
    prizeTableCents: BacktestPrizeTableSchema,
  })
  .strict();

export class BacktestService {
  private readonly historyStore: PersistentOfficialHistoryStore;
  private readonly historyRepository: BacktestHistoryRepository;
  private runSequence = 0;

  public constructor(
    historyStore: PersistentOfficialHistoryStore,
    historyRepository?: BacktestHistoryRepository
  ) {
    this.historyStore = historyStore;
    this.historyRepository = historyRepository ?? new BacktestHistoryRepository();
  }

  public runBacktest(rawUserId: string, rawPayload: unknown): BacktestReport {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const parsed = RunBacktestRequestSchema.parse(rawPayload);

    const config: BacktestConfigInput = {
      startContest: parsed.startContest,
      endContest: parsed.endContest,
      windowMode: parsed.windowMode,
      rollingWindowSize: parsed.rollingWindowSize,
      strategy: parsed.strategy,
      gamesPerContest: parsed.gamesPerContest,
      numbersPerGame: parsed.numbersPerGame,
      budgetPerContestCents: parsed.budgetPerContestCents,
      unitBetPriceCents: parsed.unitBetPriceCents,
      seed: parsed.seed,
      filters: parsed.filters,
      prizeTableCents: parsed.prizeTableCents,
    };

    const officialContests = this.historyStore.getRepository().getValidatedContestsSortedAsc();
    const rawReport = WalkForwardBacktestEngine.run({
      officialContests,
      config,
    });

    this.runSequence += 1;
    const uniqueSuffix = computeSha256Hex(
      `${userId}|${rawReport.reportSha256}|${rawReport.generatedAtUtc}|${this.runSequence}`
    ).slice(0, 12);
    const scopedSimulationId = `bt-v7-c${config.startContest}_${config.endContest}-${uniqueSuffix}`;

    const scopedReport: BacktestReport = {
      ...rawReport,
      simulationId: scopedSimulationId,
      userId,
    };

    this.historyRepository.saveReport(userId, scopedReport);
    return scopedReport;
  }

  public listHistory(
    rawUserId: string,
    limit = 20
  ): {
    readonly userId: string;
    readonly total: number;
    readonly items: readonly BacktestHistorySummaryItem[];
  } {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    const items = this.historyRepository.listHistoryForUser(userId, limit);
    return {
      userId,
      total: items.length,
      items,
    };
  }

  public getHistoryById(rawUserId: string, simulationId: string): BacktestReport {
    const userId = GameGenerationService.sanitizeUserId(rawUserId);
    return this.historyRepository.getReportByIdForUser(userId, simulationId);
  }
}
