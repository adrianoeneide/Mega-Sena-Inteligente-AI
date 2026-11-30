/**
 * MÓDULO 2: DATA / STATISTICS — Repositório de Concursos Históricos para o Motor Estatístico (Seção 3 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Responsabilidade:
 * - Fornecer exclusivamente os concursos oficiais validados da CAIXA a partir da fonte única de verdade
 *   (`PersistentOfficialHistoryStore`), sem aceitar registros não validados ou enviados arbitrariamente pelo cliente.
 */

import { Contest } from '../../domain/models/Entities';
import type { PersistentOfficialHistoryStore } from '../importers/PersistentOfficialHistoryStore';

export interface OfficialHistoryStoreProvider {
  getRepository(): {
    getValidatedContestsSortedAsc(): readonly Contest[];
  };
  getSummaryResponse(): {
    readonly validatedContestsCount: number;
    readonly firstContestNumber: number | null;
    readonly lastContestNumber: number | null;
    readonly isCompleteHistory: boolean;
    readonly localIntegrityStatus: string;
    readonly caixaUpdateStatus: string;
  };
  getPrimaryIntegritySha256(): string | null;
}

export class HistoricalStatisticsRepository {
  private readonly store: OfficialHistoryStoreProvider;

  public constructor(store: OfficialHistoryStoreProvider | PersistentOfficialHistoryStore) {
    this.store = store;
  }

  /**
   * Retorna todos os concursos validados ordenados de forma crescente (#1 .. #N).
   */
  public getValidatedContestsSortedAsc(): readonly Contest[] {
    return this.store.getRepository().getValidatedContestsSortedAsc();
  }

  /**
   * Retorna metadados resumidos do armazenamento oficial para verificação de integridade.
   */
  public getOfficialStoreMetadata() {
    const summary = this.store.getSummaryResponse();
    return {
      totalValidatedContests: summary.validatedContestsCount,
      firstContestNumber: summary.firstContestNumber,
      lastContestNumber: summary.lastContestNumber,
      isCompleteHistory: summary.isCompleteHistory,
      localIntegrityStatus: summary.localIntegrityStatus,
      caixaUpdateStatus: summary.caixaUpdateStatus,
      artifactSha256: this.store.getPrimaryIntegritySha256(),
    };
  }
}
