/**
 * MÓDULO 3: DOMAIN / AI — Construtor de Contexto Verificado e Minimizado (Seções 5 e 9 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Construir o contexto estruturado exclusivamente a partir de dados verificados das Fases 3, 4 e 5.
 * - Aplicar minimização de dados (Seção 9): o contexto privado da carteira (`portfolioSummary`)
 *   só é incluído quando `allowPrivatePortfolioContext === true` e vinculado estritamente ao `authenticatedUserId`.
 * - Nunca incluir credenciais, tokens, chaves de API ou registros pertencentes a outros usuários.
 */

import { PHASE5_ENGINE_VERSION, SavedUserGameRecord, ContestBudgetConfig } from '../combinatorial/CombinatorialModels';
import {
  STATISTICAL_ENGINE_VERSION,
  StatisticalAnalysisSnapshot,
} from '../statistics/StatisticalModels';
import { CombinatorialExplanationAdapter } from './CombinatorialExplanationAdapter';
import { GroundedAiContext } from './ExplainableAiModels';

export class AiContextBuilder {
  public static buildGroundedContext(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly authenticatedUserId: string;
    readonly contestNumber?: number;
    readonly allowPrivatePortfolioContext?: boolean;
    readonly budgetConfig?: ContestBudgetConfig;
    readonly savedGames?: readonly SavedUserGameRecord[];
  }): GroundedAiContext {
    const { snapshot, authenticatedUserId } = params;
    const contestNumber = params.contestNumber ?? (snapshot.lastContestNumber ?? 3080) + 1;
    const allowPrivatePortfolioContext = Boolean(params.allowPrivatePortfolioContext);

    let portfolioSummary = null;
    if (allowPrivatePortfolioContext && params.budgetConfig && params.savedGames) {
      // Garante que apenas jogos cujo userId coincide exatamente com authenticatedUserId entrem no contexto
      const isolatedSavedGames = params.savedGames.filter(
        (g) => g.userId === authenticatedUserId
      );
      portfolioSummary = CombinatorialExplanationAdapter.buildPortfolioStructuredExplanation({
        snapshot,
        userId: authenticatedUserId,
        contestNumber,
        budgetConfig: params.budgetConfig,
        savedGames: isolatedSavedGames,
      }).factSheet;
    }

    return {
      contestNumber,
      snapshotId: snapshot.snapshotId,
      inputHistoryHash: snapshot.inputHistoryHash,
      statisticalEngineVersion: STATISTICAL_ENGINE_VERSION,
      classifierVersion: snapshot.parameters.classifierVersion,
      parameterHash: snapshot.parameters.parameterHash,
      combinatorialEngineVersion: PHASE5_ENGINE_VERSION,
      totalContestsAnalyzed: snapshot.totalContestsAnalyzed,
      firstContestNumber: snapshot.firstContestNumber,
      lastContestNumber: snapshot.lastContestNumber,
      firstDrawDate: snapshot.firstDrawDate,
      lastDrawDate: snapshot.lastDrawDate,
      expectedOccurrencesPerNumberAll: snapshot.frequencies.expectedOccurrencesPerNumber,
      hotNumbers: snapshot.classification.hotNumbers,
      intermediateNumbers: snapshot.classification.intermediateNumbers,
      coldNumbers: snapshot.classification.coldNumbers,
      chiSquareGoodnessOfFitStat:
        snapshot.frequencies.hypothesisMetadata.chiSquareGoodnessOfFitStat,
      degreesOfFreedom: snapshot.frequencies.hypothesisMetadata.degreesOfFreedom,
      allowPrivatePortfolioContext,
      userId: authenticatedUserId,
      portfolioSummary,
    };
  }
}
