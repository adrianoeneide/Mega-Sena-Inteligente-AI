/**
 * MÓDULO 2: DOMAIN — Contratos dos Repositórios (Repository Pattern)
 *
 * Define as interfaces de acesso a dados sem acoplar a camada de domínio
 * à implementação do Firestore ou armazenamento local.
 */

import { AnalysisWindow } from '../../core/AppConfig';
import {
  BettingSession,
  Concurso,
  GeneratedGame,
  StatisticalSnapshot,
} from '../models/Entities';

export interface ContestRepositoryContract {
  /**
   * Retorna o último concurso com status VALIDATED, ou null se nenhum concurso oficial
   * tiver sido importado ainda.
   */
  getLatestValidatedContest(): Promise<Concurso | null>;

  /**
   * Retorna a quantidade total de concursos oficiais validados no banco.
   */
  getValidatedContestCount(): Promise<number>;

  /**
   * Lista concursos validados até um concurso de corte (para evitar vazamento temporal).
   */
  getValidatedContestsUpTo(contestCutoff: number, limit?: number): Promise<readonly Concurso[]>;
}

export interface StatisticalSnapshotRepositoryContract {
  /**
   * Obtém o snapshot estatístico determinístico para a janela e concurso de corte informados.
   * Retorna null caso ainda não haja base histórica oficial importada.
   */
  getLatestSnapshot(window: AnalysisWindow): Promise<StatisticalSnapshot | null>;
}

export interface UserBudgetAndGamesRepositoryContract {
  /**
   * Obtém o orçamento configurado em centavos para o usuário autenticado
   * (ou a configuração padrão de 3000 centavos = R$ 30,00).
   */
  getUserBudgetCents(userId: string | null): Promise<number>;

  /**
   * Atualiza o orçamento por concurso em centavos inteiros para o usuário autenticado.
   */
  updateUserBudgetCents(userId: string, newBudgetCents: number): Promise<void>;

  /**
   * Lista jogos experimentais salvos pelo usuário autenticado.
   */
  getUserGeneratedGames(userId: string): Promise<readonly GeneratedGame[]>;

  /**
   * Lista sessões de apostas registradas pelo usuário autenticado.
   */
  getUserBettingSessions(userId: string): Promise<readonly BettingSession[]>;
}
