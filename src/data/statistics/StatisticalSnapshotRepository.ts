/**
 * MÓDULO 2: DATA / STATISTICS — Repositório e Cache Controlado de Snapshots Estatísticos (Seção 14 da Fase 4 e Fase 4.1)
 * Identificador: MEGASENA_FASE_4_1_OFFICIAL_HISTORY_RECONCILIATION_AND_STATISTICAL_REVALIDATION_V1
 *
 * Responsabilidades:
 * - Armazenar em cache controlado em memória os snapshots estatísticos calculados sob demanda,
 *   indexados pela chave determinística `(engineVersion, window, contestCutoff, inputHistoryHash)`.
 * - Invalidar automaticamente qualquer snapshot cujo `inputHistoryHash` divirja do hash SHA-256
 *   canônico do histórico oficial validado atual.
 * - Registrar contador de invalidações para auditoria forense.
 */

import { StatisticalClassifier } from '../../domain/statistics/StatisticalClassifier';
import {
  CLASSIFIER_VERSION,
  STATISTICAL_ENGINE_VERSION,
  StatisticalAnalysisSnapshot,
  StatisticalWindowParam,
} from '../../domain/statistics/StatisticalModels';

export class StatisticalSnapshotRepository {
  private readonly cache = new Map<string, StatisticalAnalysisSnapshot>();
  private lastKnownHistoryHash: string | null = null;
  private invalidationCount = 0;

  public static buildCacheKey(
    window: StatisticalWindowParam,
    contestCutoff: number | null,
    inputHistoryHash: string,
    parameterHash?: string,
    engineVersion: string = STATISTICAL_ENGINE_VERSION,
    classifierVersion: string = CLASSIFIER_VERSION
  ): string {
    const resolvedParamHash =
      parameterHash ??
      StatisticalClassifier.computeClassifierParameterHash(
        window,
        contestCutoff,
        engineVersion,
        classifierVersion
      );
    return `${engineVersion}:${classifierVersion}:${window}:${contestCutoff ?? 'latest'}:${resolvedParamHash}:${inputHistoryHash}`;
  }

  public getCachedSnapshot(
    window: StatisticalWindowParam,
    contestCutoff: number | null,
    expectedInputHistoryHash: string,
    expectedParameterHash?: string,
    expectedEngineVersion: string = STATISTICAL_ENGINE_VERSION,
    expectedClassifierVersion: string = CLASSIFIER_VERSION
  ): StatisticalAnalysisSnapshot | null {
    if (this.lastKnownHistoryHash && this.lastKnownHistoryHash !== expectedInputHistoryHash) {
      this.invalidateAllSnapshots();
    }
    const resolvedParamHash =
      expectedParameterHash ??
      StatisticalClassifier.computeClassifierParameterHash(
        window,
        contestCutoff,
        expectedEngineVersion,
        expectedClassifierVersion
      );
    const key = StatisticalSnapshotRepository.buildCacheKey(
      window,
      contestCutoff,
      expectedInputHistoryHash,
      resolvedParamHash,
      expectedEngineVersion,
      expectedClassifierVersion
    );
    const found = this.cache.get(key) ?? null;
    if (
      found &&
      (found.inputHistoryHash !== expectedInputHistoryHash ||
        found.engineVersion !== expectedEngineVersion ||
        found.parameters.classifierVersion !== expectedClassifierVersion ||
        found.parameters.parameterHash !== resolvedParamHash)
    ) {
      this.cache.delete(key);
      this.invalidationCount++;
      return null;
    }
    return found;
  }

  public saveSnapshot(snapshot: StatisticalAnalysisSnapshot): StatisticalAnalysisSnapshot {
    if (
      this.lastKnownHistoryHash &&
      this.lastKnownHistoryHash !== snapshot.inputHistoryHash
    ) {
      this.invalidateAllSnapshots();
    }
    this.lastKnownHistoryHash = snapshot.inputHistoryHash;
    const key = StatisticalSnapshotRepository.buildCacheKey(
      snapshot.window,
      snapshot.parameters.contestCutoff,
      snapshot.inputHistoryHash,
      snapshot.parameters.parameterHash,
      snapshot.engineVersion,
      snapshot.parameters.classifierVersion
    );
    this.cache.set(key, snapshot);
    return snapshot;
  }

  public invalidateAllSnapshots(): number {
    const removed = this.cache.size;
    this.cache.clear();
    this.lastKnownHistoryHash = null;
    this.invalidationCount++;
    return removed;
  }

  public getInvalidationCount(): number {
    return this.invalidationCount;
  }

  public listSnapshots(): readonly StatisticalAnalysisSnapshot[] {
    return Array.from(this.cache.values());
  }

  public clearCache(): void {
    this.invalidateAllSnapshots();
  }
}
