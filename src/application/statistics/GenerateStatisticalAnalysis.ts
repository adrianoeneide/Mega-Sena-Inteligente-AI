/**
 * MÓDULO 4: APPLICATION / STATISTICS — Caso de Uso de Geração de Análise Estatística (Seção 3 e 14 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 */

import { HistoricalStatisticsRepository } from '../../data/statistics/HistoricalStatisticsRepository';
import { StatisticalSnapshotRepository } from '../../data/statistics/StatisticalSnapshotRepository';
import { StatisticalEngine, StatisticalEngineOptions } from '../../domain/statistics/StatisticalEngine';
import { StatisticalAnalysisSnapshot } from '../../domain/statistics/StatisticalModels';
import { computeContestsInputHash } from '../../domain/statistics/StatisticalValidator';

export class GenerateStatisticalAnalysis {
  private readonly historyRepository: HistoricalStatisticsRepository;
  private readonly snapshotRepository: StatisticalSnapshotRepository;

  public constructor(
    historyRepository: HistoricalStatisticsRepository,
    snapshotRepository?: StatisticalSnapshotRepository
  ) {
    this.historyRepository = historyRepository;
    this.snapshotRepository = snapshotRepository ?? new StatisticalSnapshotRepository();
  }

  /**
   * Executa ou recupera do cache controlado o snapshot estatístico para a janela solicitada.
   */
  public execute(options: StatisticalEngineOptions = {}): StatisticalAnalysisSnapshot {
    const window = options.window ?? 'all';
    const contestCutoff = options.contestCutoff ?? null;

    const rawContests = this.historyRepository.getValidatedContestsSortedAsc();
    const filteredContests =
      typeof contestCutoff === 'number' && Number.isInteger(contestCutoff) && contestCutoff >= 1
        ? rawContests.filter((c) => c.contestNumber <= contestCutoff)
        : rawContests;

    const inputHistoryHash = computeContestsInputHash(filteredContests);

    if (!options.fixedCalculatedAtUtc) {
      const cached = this.snapshotRepository.getCachedSnapshot(
        window,
        contestCutoff,
        inputHistoryHash
      );
      if (cached) {
        return cached;
      }
    }

    const generated = StatisticalEngine.generateSnapshot(rawContests, options);
    if (!options.fixedCalculatedAtUtc) {
      this.snapshotRepository.saveSnapshot(cachedOrNew(generated));
    }
    return generated;
  }
}

function cachedOrNew(snapshot: StatisticalAnalysisSnapshot): StatisticalAnalysisSnapshot {
  return snapshot;
}
