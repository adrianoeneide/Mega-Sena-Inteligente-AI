/**
 * MÓDULO 2: DATA — Implementação dos Repositórios Cloud Firestore (Fases 1 a 3/10)
 *
 * Cumpre rigorosamente as exigências da Fase 3/10 (Seções 8 e 9):
 * - Utiliza explicitamente o banco nomeado `ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff` via `db`.
 * - Prepara todas as consultas com paginação real:
 *   1. Último concurso validado (`getLatestValidatedContest`)
 *   2. Concurso específico (`getValidatedContestByNumber`)
 *   3. Histórico crescente (`getValidatedContestsPaginated` asc)
 *   4. Histórico decrescente (`getValidatedContestsPaginated` desc)
 *   5. Intervalo de concursos (`getValidatedContestsInRange`)
 *   6. Concursos por período (`getValidatedContestsByPeriod`)
 *   7. Quantidade de concursos validados (`getValidatedContestCount`)
 * - Nenhuma gravação administrativa é permitida diretamente pelo cliente Android/Web.
 */

import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  AnalysisWindow,
  INITIAL_PRODUCT_CONFIG,
  ValidationStatus,
} from '../../core/AppConfig';
import {
  BettingSession,
  Concurso,
  Contest,
  GeneratedGame,
  StatisticalSnapshot,
  SystemLotteryDataConfig,
  contestToLegacyConcurso,
} from '../../domain/models/Entities';
import {
  ContestRepositoryContract,
  StatisticalSnapshotRepositoryContract,
  UserBudgetAndGamesRepositoryContract,
} from '../../domain/repositories/RepositoryContracts';
import { DomainValidators } from '../../domain/validators/DomainValidators';
import { db } from '../../firebase/firebaseClient';
import { OperationType, handleFirestoreError } from '../../firebase/firestoreErrorHandler';
import { SecurityGuard } from '../../security/SecurityGuard';

export interface FirestoreCursorPageResult {
  readonly items: readonly Contest[];
  readonly nextCursorContestNumber: number | null;
  readonly hasMore: boolean;
}

export class FirestoreContestRepository implements ContestRepositoryContract {
  /**
   * 1. Consulta o último concurso VALIDATED no Firestore.
   */
  public async getLatestValidatedContestEntity(): Promise<Contest | null> {
    const path = 'contests';
    try {
      const q = query(
        collection(db, path),
        where('validationStatus', '==', ValidationStatus.VALIDATED),
        orderBy('contestNumber', 'desc'),
        limit(1)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        return null;
      }
      return snap.docs[0].data() as Contest;
    } catch {
      return null;
    }
  }

  public async getLatestValidatedContest(): Promise<Concurso | null> {
    const entity = await this.getLatestValidatedContestEntity();
    if (!entity) return null;
    return contestToLegacyConcurso(entity);
  }

  /**
   * 2. Consulta concurso específico por número (`contests/{contestNumber}`).
   */
  public async getValidatedContestByNumber(contestNumber: number): Promise<Contest | null> {
    if (!Number.isInteger(contestNumber) || contestNumber < 1) return null;
    try {
      const ref = doc(db, 'contests', String(contestNumber));
      const snap = await getDoc(ref);
      if (!snap.exists()) return null;
      const data = snap.data() as Contest;
      if (data.validationStatus !== ValidationStatus.VALIDATED) return null;
      return data;
    } catch {
      return null;
    }
  }

  /**
   * 3 e 4. Histórico crescente ou decrescente com paginação real por cursor (`startAfter`),
   * evitando carregar o histórico inteiro em uma única consulta do aplicativo (Seção 9).
   */
  public async getValidatedContestsCursorPage(params: {
    readonly direction: 'asc' | 'desc';
    readonly pageSize: number;
    readonly afterContestNumber?: number | null;
  }): Promise<FirestoreCursorPageResult> {
    const safeLimit = Math.max(1, Math.min(100, params.pageSize));
    try {
      const baseQuery =
        typeof params.afterContestNumber === 'number'
          ? query(
              collection(db, 'contests'),
              where('validationStatus', '==', ValidationStatus.VALIDATED),
              orderBy('contestNumber', params.direction),
              startAfter(params.afterContestNumber),
              limit(safeLimit + 1)
            )
          : query(
              collection(db, 'contests'),
              where('validationStatus', '==', ValidationStatus.VALIDATED),
              orderBy('contestNumber', params.direction),
              limit(safeLimit + 1)
            );

      const snap = await getDocs(baseQuery);
      const allDocs = snap.docs.map((d) => d.data() as Contest);
      const hasMore = allDocs.length > safeLimit;
      const items = hasMore ? allDocs.slice(0, safeLimit) : allDocs;
      const nextCursorContestNumber =
        items.length > 0 ? items[items.length - 1].contestNumber : null;

      return {
        items,
        nextCursorContestNumber,
        hasMore,
      };
    } catch {
      return {
        items: [],
        nextCursorContestNumber: null,
        hasMore: false,
      };
    }
  }

  /**
   * 5. Intervalo de concursos (`minContest <= contestNumber <= maxContest`).
   */
  public async getValidatedContestsInRange(
    minContestNumber: number,
    maxContestNumber: number,
    maxResults = 100
  ): Promise<readonly Contest[]> {
    const safeLimit = Math.max(1, Math.min(200, maxResults));
    try {
      const q = query(
        collection(db, 'contests'),
        where('validationStatus', '==', ValidationStatus.VALIDATED),
        where('contestNumber', '>=', minContestNumber),
        where('contestNumber', '<=', maxContestNumber),
        orderBy('contestNumber', 'desc'),
        limit(safeLimit)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Contest);
    } catch {
      return [];
    }
  }

  /**
   * 6. Concursos por período de datas (`startDateIso <= drawDate <= endDateIso`).
   */
  public async getValidatedContestsByPeriod(
    startDateIso: string,
    endDateIso: string,
    maxResults = 100
  ): Promise<readonly Contest[]> {
    const safeLimit = Math.max(1, Math.min(200, maxResults));
    try {
      const q = query(
        collection(db, 'contests'),
        where('validationStatus', '==', ValidationStatus.VALIDATED),
        where('drawDate', '>=', startDateIso),
        where('drawDate', '<=', endDateIso),
        orderBy('drawDate', 'desc'),
        limit(safeLimit)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Contest);
    } catch {
      return [];
    }
  }

  /**
   * 7. Quantidade de concursos validados via agregação `getCountFromServer` (sem baixar todos os documentos).
   */
  public async getValidatedContestCount(): Promise<number> {
    const path = 'contests';
    try {
      const q = query(
        collection(db, path),
        where('validationStatus', '==', ValidationStatus.VALIDATED)
      );
      const agg = await getCountFromServer(q);
      return agg.data().count;
    } catch {
      return 0;
    }
  }

  public async getSystemLotteryDataConfig(): Promise<SystemLotteryDataConfig | null> {
    try {
      const ref = doc(db, 'system_config', 'lottery_data');
      const snap = await getDoc(ref);
      if (!snap.exists()) return null;
      return snap.data() as SystemLotteryDataConfig;
    } catch {
      return null;
    }
  }

  public async getValidatedContestsUpTo(
    contestCutoff: number,
    maxCount = 200
  ): Promise<readonly Concurso[]> {
    const path = 'contests';
    try {
      const q = query(
        collection(db, path),
        where('validationStatus', '==', ValidationStatus.VALIDATED),
        where('contestNumber', '<=', contestCutoff),
        orderBy('contestNumber', 'desc'),
        limit(maxCount)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => contestToLegacyConcurso(d.data() as Contest));
    } catch {
      return [];
    }
  }
}

export class FirestoreStatisticalSnapshotRepository
  implements StatisticalSnapshotRepositoryContract
{
  public async getLatestSnapshot(window: AnalysisWindow): Promise<StatisticalSnapshot | null> {
    const path = 'statistical_snapshots';
    try {
      const q = query(
        collection(db, path),
        where('analysisWindow', '==', window),
        orderBy('contestCutoff', 'desc'),
        limit(1)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        return null;
      }
      return snap.docs[0].data() as StatisticalSnapshot;
    } catch {
      return null;
    }
  }
}

export class FirestoreUserBudgetRepository implements UserBudgetAndGamesRepositoryContract {
  public async getUserBudgetCents(userId: string | null): Promise<number> {
    if (!userId) {
      return INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents;
    }
    SecurityGuard.assertAuthenticatedOwner(userId, userId);
    const path = `users/${userId}/config/default`;
    try {
      const ref = doc(db, 'users', userId, 'config', 'default');
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        return INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents;
      }
      const data = snap.data();
      if (
        typeof data.budgetPerContestCents === 'number' &&
        Number.isInteger(data.budgetPerContestCents)
      ) {
        return data.budgetPerContestCents;
      }
      return INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  public async updateUserBudgetCents(userId: string, newBudgetCents: number): Promise<void> {
    SecurityGuard.assertAuthenticatedOwner(userId, userId);
    const unitPrice = INITIAL_PRODUCT_CONFIG.currentUnitBetPriceCents ?? 600;
    const validation = DomainValidators.validateBudgetConfiguration(newBudgetCents, unitPrice);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }

    const path = `users/${userId}/config/default`;
    try {
      const ref = doc(db, 'users', userId, 'config', 'default');
      await setDoc(ref, {
        userId,
        budgetPerContestCents: newBudgetCents,
        unitBetPriceCents: unitPrice,
        selectedStrategy: INITIAL_PRODUCT_CONFIG.primaryStrategy,
        hotMin: INITIAL_PRODUCT_CONFIG.experimentalComposition.hotMin,
        hotMax: INITIAL_PRODUCT_CONFIG.experimentalComposition.hotMax,
        midMin: INITIAL_PRODUCT_CONFIG.experimentalComposition.intermediateMin,
        midMax: INITIAL_PRODUCT_CONFIG.experimentalComposition.intermediateMax,
        coldMin: INITIAL_PRODUCT_CONFIG.experimentalComposition.coldMin,
        coldMax: INITIAL_PRODUCT_CONFIG.experimentalComposition.coldMax,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  public async getUserGeneratedGames(userId: string): Promise<readonly GeneratedGame[]> {
    SecurityGuard.assertAuthenticatedOwner(userId, userId);
    const path = `users/${userId}/generated_games`;
    try {
      const q = query(collection(db, path), where('userId', '==', userId));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as GeneratedGame);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  public async getUserBettingSessions(userId: string): Promise<readonly BettingSession[]> {
    SecurityGuard.assertAuthenticatedOwner(userId, userId);
    const path = `users/${userId}/betting_sessions`;
    try {
      const q = query(collection(db, path), where('userId', '==', userId));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as BettingSession);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}
