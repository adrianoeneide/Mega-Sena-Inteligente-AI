/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Gerador Determinístico de Jogos Candidatos (Seção 5, Seção 10 e Seção 12 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Responsabilidades:
 * - Implementar PRNG determinístico auditável baseado em semente explícita (`generationSeed`).
 * - Suportar as 3 estratégias obrigatórias (Seção 5):
 *   5.1 EQUILIBRADA: 2 QUENTES + 2 INTERMEDIÁRIAS + 2 FRIAS (padrão fixo balanceado = 6).
 *   5.2 MISTA: 3 QUENTES + 2 INTERMEDIÁRIAS + 1 FRIA (padrão configurável com soma = 6).
 *   5.3 DIVERSIFICADA: rotação de composições válidas entre as 3 categorias priorizando cobertura
 *       de dezenas ainda não utilizadas na carteira, sem privilegiar automaticamente uma dezena
 *       apenas por maior frequência bruta.
 * - Garantir desempate determinístico por assinatura canônica (`canonicalKey`).
 */

import { NumberCategory, StrategyType } from '../../core/AppConfig';
import {
  NumberClassificationItem,
  NumberDelayItem,
  StatisticalAnalysisSnapshot,
} from '../statistics/StatisticalModels';
import {
  CategoryCompositionRule,
  CombinatorialFilterCriteria,
  GeneratedNumberDetail,
} from './CombinatorialModels';
import {
  GameCompositionValidator,
  GameStructuralMetrics,
} from './GameCompositionValidator';

export interface CandidateGameProposal {
  readonly numbers: readonly number[];
  readonly canonicalKey: string;
  readonly categoryComposition: CategoryCompositionRule;
  readonly metrics: GameStructuralMetrics;
  readonly numberDetails: readonly GeneratedNumberDetail[];
  readonly descriptiveCompositeScoreAverage: number;
  readonly descriptiveRankAverage: number;
}

/**
 * PRNG determinístico de 32 bits (xmur3 + mulberry32) para reprodutibilidade exata (Seção 12).
 */
export class SeededDeterministicPrng {
  private state: number;

  public constructor(seedText: string) {
    let h = 1779033703 ^ seedText.length;
    for (let i = 0; i < seedText.length; i++) {
      h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    this.state = (h ^= h >>> 16) >>> 0;
    if (this.state === 0) {
      this.state = 0x9e3779b9;
    }
  }

  /**
   * Retorna número pseudoaleatório determinístico em [0, 1).
   */
  public nextFloat(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Retorna inteiro determinístico em [0, maxExclusive - 1].
   */
  public nextInt(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    return Math.floor(this.nextFloat() * maxExclusive);
  }

  /**
   * Embaralha uma cópia do array de forma determinística (Fisher-Yates).
   */
  public shuffleCopy<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }
}

export class GameCandidateGenerator {
  private static readonly DIVERSIFIED_ROTATION_RULES: readonly CategoryCompositionRule[] = [
    { hotCount: 2, intermediateCount: 2, coldCount: 2 },
    { hotCount: 3, intermediateCount: 2, coldCount: 1 },
    { hotCount: 1, intermediateCount: 2, coldCount: 3 },
    { hotCount: 2, intermediateCount: 3, coldCount: 1 },
    { hotCount: 1, intermediateCount: 3, coldCount: 2 },
  ];

  /**
   * Resolve a distribuição de categorias padrão ou customizada para a estratégia escolhida (Seção 5).
   */
  public static resolveTargetCategoryComposition(
    strategy: StrategyType,
    customComposition?: CategoryCompositionRule
  ): CategoryCompositionRule {
    if (strategy === StrategyType.EQUILIBRADA) {
      if (customComposition) {
        const check = GameCompositionValidator.validateCategoryCompositionRule(customComposition);
        if (!check.isValid) {
          throw new Error(`COMPOSITION_INVALID: ${check.error}`);
        }
        return customComposition;
      }
      return { hotCount: 2, intermediateCount: 2, coldCount: 2 };
    }

    if (strategy === StrategyType.MISTA) {
      const target = customComposition ?? {
        hotCount: 3,
        intermediateCount: 2,
        coldCount: 1,
      };
      const check = GameCompositionValidator.validateCategoryCompositionRule(target);
      if (!check.isValid) {
        throw new Error(`COMPOSITION_INVALID: ${check.error}`);
      }
      return target;
    }

    // DIVERSIFICADA
    if (customComposition) {
      const check = GameCompositionValidator.validateCategoryCompositionRule(customComposition);
      if (!check.isValid) {
        throw new Error(`COMPOSITION_INVALID: ${check.error}`);
      }
      return customComposition;
    }
    return { hotCount: 2, intermediateCount: 2, coldCount: 2 };
  }

  /**
   * Para a estratégia DIVERSIFICADA, rotaciona a composição de categorias por índice de jogo
   * caso o usuário não tenha fixado uma composição única customizada.
   */
  public static resolveCompositionForGameSlot(
    strategy: StrategyType,
    slotIndexZeroBased: number,
    baseTarget: CategoryCompositionRule,
    hasCustomOverride: boolean
  ): CategoryCompositionRule {
    if (strategy !== StrategyType.DIVERSIFICADA || hasCustomOverride) {
      return baseTarget;
    }
    const idx =
      slotIndexZeroBased % GameCandidateGenerator.DIVERSIFIED_ROTATION_RULES.length;
    return GameCandidateGenerator.DIVERSIFIED_ROTATION_RULES[idx];
  }

  /**
   * Seleciona `count` dezenas distintas de um pool categorizado.
   * Na estratégia DIVERSIFICADA, prioriza dezenas menos utilizadas no lote atual para maximizar a cobertura
   * do espaço de 60 dezenas, sem privilegiar uma dezena apenas por ter maior frequência bruta (Seção 5.3).
   */
  private static pickNumbersFromPool(
    pool: readonly number[],
    count: number,
    prng: SeededDeterministicPrng,
    strategy: StrategyType,
    usageCountByNumber: ReadonlyMap<number, number>
  ): number[] {
    if (count <= 0) return [];
    const shuffled = prng.shuffleCopy(pool);

    if (strategy === StrategyType.DIVERSIFICADA) {
      // Ordena pelo menor uso atual na carteira; em empate, mantém a ordem pseudoaleatória determinística da seed
      shuffled.sort((a, b) => {
        const useA = usageCountByNumber.get(a) ?? 0;
        const useB = usageCountByNumber.get(b) ?? 0;
        return useA - useB;
      });
    }

    return shuffled.slice(0, count);
  }

  /**
   * Constrói um pool de candidatos válidos que passam pelos filtros estruturais e de composição (Seção 7).
   */
  public static generateFilteredCandidatesForSlot(params: {
    readonly snapshot: StatisticalAnalysisSnapshot;
    readonly strategy: StrategyType;
    readonly categoryComposition: CategoryCompositionRule;
    readonly filters: CombinatorialFilterCriteria;
    readonly prng: SeededDeterministicPrng;
    readonly usageCountByNumber: ReadonlyMap<number, number>;
    readonly maxAttempts?: number;
    readonly desiredCandidatePoolSize?: number;
  }): readonly CandidateGameProposal[] {
    const {
      snapshot,
      strategy,
      categoryComposition,
      filters,
      prng,
      usageCountByNumber,
    } = params;
    const maxAttempts = params.maxAttempts ?? 1500;
    const desiredPoolSize = params.desiredCandidatePoolSize ?? 40;

    const hotPool = [...snapshot.classification.hotNumbers].sort((a, b) => a - b);
    const intermediatePool = [...snapshot.classification.intermediateNumbers].sort(
      (a, b) => a - b
    );
    const coldPool = [...snapshot.classification.coldNumbers].sort((a, b) => a - b);

    const classificationByNumber = new Map<number, NumberClassificationItem>();
    for (const item of snapshot.classification.items) {
      classificationByNumber.set(item.number, item);
    }

    const delayByNumber = new Map<number, NumberDelayItem>();
    for (const d of snapshot.delays.items) {
      delayByNumber.set(d.number, d);
    }

    const seenKeys = new Set<string>();
    const candidates: CandidateGameProposal[] = [];

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const pickedHot = GameCandidateGenerator.pickNumbersFromPool(
        hotPool,
        categoryComposition.hotCount,
        prng,
        strategy,
        usageCountByNumber
      );
      const pickedIntermediate = GameCandidateGenerator.pickNumbersFromPool(
        intermediatePool,
        categoryComposition.intermediateCount,
        prng,
        strategy,
        usageCountByNumber
      );
      const pickedCold = GameCandidateGenerator.pickNumbersFromPool(
        coldPool,
        categoryComposition.coldCount,
        prng,
        strategy,
        usageCountByNumber
      );

      const combined = [...pickedHot, ...pickedIntermediate, ...pickedCold].sort(
        (a, b) => a - b
      );
      const metrics = GameCompositionValidator.analyzeGameStructure(combined);
      if (!metrics.isValidStructure) {
        continue;
      }

      if (seenKeys.has(metrics.canonicalKey)) {
        continue;
      }

      const filterEval = GameCompositionValidator.evaluateGameAgainstFilters(
        metrics,
        filters
      );
      if (!filterEval.passesAllFilters) {
        continue;
      }

      seenKeys.add(metrics.canonicalKey);

      const numberDetails: GeneratedNumberDetail[] = metrics.sortedNumbers.map((num) => {
        const cls = classificationByNumber.get(num);
        const dly = delayByNumber.get(num);
        return {
          number: num,
          formattedNumber: GameCompositionValidator.formatTwoDigits(num),
          category: cls?.category ?? NumberCategory.INTERMEDIARIA,
          compositeScore: cls?.compositeScore ?? 0,
          rankPosition: cls?.rankPosition ?? 30,
          frequencyAll: cls?.justification.frequencyAll ?? 0,
          currentDelayContests: dly?.currentDelayContests ?? 0,
        };
      });

      const scoreSum = numberDetails.reduce((acc, item) => acc + item.compositeScore, 0);
      const rankSum = numberDetails.reduce((acc, item) => acc + item.rankPosition, 0);

      candidates.push({
        numbers: metrics.sortedNumbers,
        canonicalKey: metrics.canonicalKey,
        categoryComposition,
        metrics,
        numberDetails,
        descriptiveCompositeScoreAverage: Number((scoreSum / 6).toFixed(6)),
        descriptiveRankAverage: Number((rankSum / 6).toFixed(2)),
      });

      if (candidates.length >= desiredPoolSize) {
        break;
      }
    }

    // Ordenação determinística de candidatos:
    // - Para DIVERSIFICADA: prioriza maior dispersão de faixas ocupadas e desempata por canonicalKey
    // - Para EQUILIBRADA / MISTA: preserva a ordem de amostragem determinística com desempate estável por canonicalKey
    if (strategy === StrategyType.DIVERSIFICADA) {
      candidates.sort((a, b) => {
        if (b.metrics.occupiedBandsCount !== a.metrics.occupiedBandsCount) {
          return b.metrics.occupiedBandsCount - a.metrics.occupiedBandsCount;
        }
        return a.canonicalKey.localeCompare(b.canonicalKey);
      });
    }

    return candidates;
  }
}
