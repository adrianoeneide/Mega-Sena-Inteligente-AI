/**
 * MÓDULO 3: DOMAIN / BACKTESTING — Motor Walk-Forward Causal (Zero Data Leakage)
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Responsabilidades:
 * 1. Garantir invariante absoluto de Zero Data Leakage: para qualquer concurso t >= 2,
 *    a fatia histórica H_{t-1} contém exclusivamente concursos oficiais com contestNumber < t.
 * 2. Registrar prova criptográfica SHA-256 de cada janela causal (`causalWindowSha256`) e cadeia
 *    completa (`causalChainSha256`).
 * 3. Orquestrar os motores congelados `StatisticalEngine` (Fase 4) e `CombinatorialGameEngine` (Fase 5)
 *    exclusivamente sobre H_{t-1}, comparando lado a lado com um Baseline Aleatório Uniforme Determinístico.
 * 4. Acumular métricas financeiras com precisão decimal exata (BigInt em centavos inteiros),
 *    sem mutar o histórico oficial e com determinismo bit-a-bit (`reportSha256`).
 */

import { StrategyType, ValidationStatus } from '../../core/AppConfig';
import { computeSha256Hex } from '../../data/importers/OfficialCaixaSyncEngine';
import { Contest } from '../models/Entities';
import { CombinatorialGameEngine } from '../combinatorial/CombinatorialGameEngine';
import {
  DEFAULT_BUDGET_CONFIG_VERSION,
  MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
  MEGA_SENA_TOTAL_COMBINATIONS,
} from '../combinatorial/CombinatorialModels';
import { SeededDeterministicPrng } from '../combinatorial/GameCandidateGenerator';
import { GameCompositionValidator } from '../combinatorial/GameCompositionValidator';
import { StatisticalEngine } from '../statistics/StatisticalEngine';
import {
  BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS,
  BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS,
  BACKTEST_MAX_CONTESTS_PER_RUN,
  BACKTEST_MAX_CONTEST_NUMBER,
  BACKTEST_MAX_GAMES_PER_CONTEST,
  BACKTEST_MAX_TOTAL_SIMULATION_BUDGET_CENTS,
  BACKTEST_MIN_CONTEST_NUMBER,
  BACKTEST_MIN_ROLLING_WINDOW,
  BACKTEST_NUMBERS_PER_GAME,
  BacktestArmSummary,
  BacktestConfigInput,
  BacktestContestStepResult,
  BacktestGameEvaluation,
  BacktestReport,
  DEFAULT_SIMULATED_PRIZE_TABLE_CENTS,
  HitRatesPercent,
  HitsDistribution,
  NormalizedBacktestConfig,
  PHASE7_BACKTEST_ENGINE_VERSION,
  PHASE7_SCIENTIFIC_DISCLAIMER,
  SimulatedPrizeTableCents,
} from './BacktestTypes';

interface MutableHitsAccumulator {
  hits0: number;
  hits1: number;
  hits2: number;
  hits3: number;
  hits4: number;
  hits5: number;
  hits6: number;
}

interface MutableArmAccumulator {
  totalContestsSimulated: number;
  totalGamesGenerated: number;
  totalCostCents: bigint;
  totalGrossReturnCents: bigint;
  cumulativeNetCents: bigint;
  peakEquityCents: bigint;
  maxDrawdownCents: bigint;
  totalHitsSum: bigint;
  hits: MutableHitsAccumulator;
}

function createEmptyHitsAccumulator(): MutableHitsAccumulator {
  return {
    hits0: 0,
    hits1: 0,
    hits2: 0,
    hits3: 0,
    hits4: 0,
    hits5: 0,
    hits6: 0,
  };
}

function createEmptyArmAccumulator(): MutableArmAccumulator {
  return {
    totalContestsSimulated: 0,
    totalGamesGenerated: 0,
    totalCostCents: 0n,
    totalGrossReturnCents: 0n,
    cumulativeNetCents: 0n,
    peakEquityCents: 0n,
    maxDrawdownCents: 0n,
    totalHitsSum: 0n,
    hits: createEmptyHitsAccumulator(),
  };
}

function recordHitBucket(acc: MutableHitsAccumulator, hitCount: number): void {
  switch (hitCount) {
    case 0:
      acc.hits0 += 1;
      break;
    case 1:
      acc.hits1 += 1;
      break;
    case 2:
      acc.hits2 += 1;
      break;
    case 3:
      acc.hits3 += 1;
      break;
    case 4:
      acc.hits4 += 1;
      break;
    case 5:
      acc.hits5 += 1;
      break;
    case 6:
      acc.hits6 += 1;
      break;
    default:
      throw new Error(`BACKTEST_INVALID_HIT_COUNT: Contagem de acertos fora de [0..6]: ${hitCount}`);
  }
}

function toReadonlyHitsDistribution(acc: MutableHitsAccumulator): HitsDistribution {
  return {
    hits0: acc.hits0,
    hits1: acc.hits1,
    hits2: acc.hits2,
    hits3: acc.hits3,
    hits4: acc.hits4,
    hits5: acc.hits5,
    hits6: acc.hits6,
  };
}

/**
 * Calcula razão percentual exata com 4 casas decimais usando aritmética inteira BigInt
 * (half-up rounding em 10^-4 %), eliminando erros de ponto flutuante em cálculos financeiros/estatísticos.
 */
function computeExactScaledRatio(numerator: bigint, denominator: bigint, scaleDecimals = 4): number {
  if (denominator <= 0n) {
    return 0;
  }
  const factor = 10n ** BigInt(scaleDecimals);
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  // Arredondamento half-up exato: floor((absNum * factor * 2 + denominator) / (2 * denominator))
  const scaled = (absNum * factor * 2n + denominator) / (2n * denominator);
  const signedScaled = sign * scaled;
  return Number(signedScaled) / Number(factor);
}

function formatScaledPercentPtBr(percentValue: number): string {
  const fixed = percentValue.toFixed(2).replace('.', ',');
  return `${percentValue > 0 ? '+' : ''}${fixed}%`;
}

function toSafeNumber(value: bigint, fieldName: string): number {
  const num = Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`BACKTEST_NUMERIC_OVERFLOW: Campo '${fieldName}' excedeu inteiro seguro.`);
  }
  return num;
}

function computePrizeForHitCountCents(
  hitCount: number,
  prizeTable: SimulatedPrizeTableCents
): bigint {
  if (hitCount === 4) return BigInt(prizeTable.quadraCents);
  if (hitCount === 5) return BigInt(prizeTable.quinaCents);
  if (hitCount === 6) return BigInt(prizeTable.senaCents);
  return 0n;
}

function formatCanonicalKey(numbersAsc: readonly number[]): string {
  return numbersAsc.map((n) => String(n).padStart(2, '0')).join('-');
}

/**
 * Gera jogos do Baseline Aleatório Uniforme Determinístico para o concurso t,
 * utilizando exatamente a mesma quantidade de jogos e orçamento, com sorteio uniforme
 * sobre {1..60} sem reposição e sem duplicidade dentro do concurso.
 */
function generateDeterministicUniformBaselineGames(params: {
  readonly gamesCount: number;
  readonly seedMaterial: string;
}): readonly { readonly gameIndex: number; readonly numbers: readonly number[]; readonly canonicalKey: string }[] {
  const prng = new SeededDeterministicPrng(params.seedMaterial);
  const universe = Array.from({ length: 60 }, (_, idx) => idx + 1);
  const usedKeys = new Set<string>();
  const games: { readonly gameIndex: number; readonly numbers: readonly number[]; readonly canonicalKey: string }[] = [];

  let attempts = 0;
  const maxAttempts = params.gamesCount * 200;

  while (games.length < params.gamesCount && attempts < maxAttempts) {
    attempts += 1;
    const shuffled = prng.shuffleCopy(universe);
    const chosen = shuffled.slice(0, 6).sort((a, b) => a - b);
    const canonicalKey = formatCanonicalKey(chosen);
    if (usedKeys.has(canonicalKey)) {
      continue;
    }
    usedKeys.add(canonicalKey);
    games.push({
      gameIndex: games.length + 1,
      numbers: Object.freeze([...chosen]),
      canonicalKey,
    });
  }

  if (games.length !== params.gamesCount) {
    throw new Error('BACKTEST_BASELINE_GENERATION_FAILED: Falha ao gerar lote uniforme determinístico.');
  }

  return Object.freeze(games);
}

function evaluateSealedGamesAgainstOfficialDraw(params: {
  readonly sealedGames: ReadonlyArray<{
    readonly gameIndex: number;
    readonly numbers: readonly number[];
    readonly canonicalKey: string;
  }>;
  readonly officialNumbers: readonly number[];
  readonly unitBetPriceCents: number;
  readonly prizeTable: SimulatedPrizeTableCents;
}): {
  readonly evaluations: readonly BacktestGameEvaluation[];
  readonly stepCostCents: bigint;
  readonly stepPrizeCents: bigint;
  readonly stepHits: MutableHitsAccumulator;
  readonly stepHitsSum: bigint;
} {
  const officialSet = new Set<number>(params.officialNumbers);
  const unitCostBig = BigInt(params.unitBetPriceCents);
  const stepHits = createEmptyHitsAccumulator();
  let stepCostCents = 0n;
  let stepPrizeCents = 0n;
  let stepHitsSum = 0n;

  const evaluations: BacktestGameEvaluation[] = [];

  for (const game of params.sealedGames) {
    const matchedNumbers = game.numbers.filter((n) => officialSet.has(n));
    const hitCount = matchedNumbers.length;
    const prizeBig = computePrizeForHitCountCents(hitCount, params.prizeTable);

    stepCostCents += unitCostBig;
    stepPrizeCents += prizeBig;
    stepHitsSum += BigInt(hitCount);
    recordHitBucket(stepHits, hitCount);

    evaluations.push({
      gameIndex: game.gameIndex,
      numbers: Object.freeze([...game.numbers]),
      canonicalKey: game.canonicalKey,
      hitCount,
      matchedNumbers: Object.freeze(matchedNumbers),
      costCents: params.unitBetPriceCents,
      prizeCents: toSafeNumber(prizeBig, 'prizeCents'),
    });
  }

  return {
    evaluations: Object.freeze(evaluations),
    stepCostCents,
    stepPrizeCents,
    stepHits,
    stepHitsSum,
  };
}

function computeCausalWindowSha256(causalHistory: readonly Contest[]): string {
  const canonicalPayload = JSON.stringify(
    causalHistory.map((c) => ({
      n: c.contestNumber,
      d: c.drawDate,
      nums: c.numbers,
      h: c.payloadHash,
    }))
  );
  return computeSha256Hex(canonicalPayload);
}

function finalizeArmSummary(label: string, acc: MutableArmAccumulator): BacktestArmSummary {
  const netBalanceBig = acc.totalGrossReturnCents - acc.totalCostCents;
  const roiPercent = computeExactScaledRatio(netBalanceBig * 100n, acc.totalCostCents, 4);

  const totalGamesBig = BigInt(acc.totalGamesGenerated);
  const hitRatesPercent: HitRatesPercent = {
    hits0: computeExactScaledRatio(BigInt(acc.hits.hits0) * 100n, totalGamesBig, 4),
    hits1: computeExactScaledRatio(BigInt(acc.hits.hits1) * 100n, totalGamesBig, 4),
    hits2: computeExactScaledRatio(BigInt(acc.hits.hits2) * 100n, totalGamesBig, 4),
    hits3: computeExactScaledRatio(BigInt(acc.hits.hits3) * 100n, totalGamesBig, 4),
    hits4: computeExactScaledRatio(BigInt(acc.hits.hits4) * 100n, totalGamesBig, 4),
    hits5: computeExactScaledRatio(BigInt(acc.hits.hits5) * 100n, totalGamesBig, 4),
    hits6: computeExactScaledRatio(BigInt(acc.hits.hits6) * 100n, totalGamesBig, 4),
  };

  const averageHitsPerGame = computeExactScaledRatio(acc.totalHitsSum, totalGamesBig, 4);
  const totalPrizeWinningGames = acc.hits.hits4 + acc.hits.hits5 + acc.hits.hits6;

  return {
    label,
    totalContestsSimulated: acc.totalContestsSimulated,
    totalGamesGenerated: acc.totalGamesGenerated,
    totalCostCents: toSafeNumber(acc.totalCostCents, 'totalCostCents'),
    totalGrossReturnCents: toSafeNumber(acc.totalGrossReturnCents, 'totalGrossReturnCents'),
    netBalanceCents: toSafeNumber(netBalanceBig, 'netBalanceCents'),
    roiPercent,
    roiPercentFormatted: formatScaledPercentPtBr(roiPercent),
    maxDrawdownCents: toSafeNumber(acc.maxDrawdownCents, 'maxDrawdownCents'),
    hitsDistribution: toReadonlyHitsDistribution(acc.hits),
    hitRatesPercent,
    quadraCount: acc.hits.hits4,
    quinaCount: acc.hits.hits5,
    senaCount: acc.hits.hits6,
    totalPrizeWinningGames,
    averageHitsPerGame,
  };
}

export class WalkForwardBacktestEngine {
  /**
   * Valida e normaliza a configuração da simulação retrospectiva, aplicando limites
   * estritos de faixa [2, 3080], orçamento, janela causal e proteção contra DoS/exhaustion.
   */
  public static validateAndNormalizeConfig(
    input: BacktestConfigInput,
    availableMaxContestNumber: number = BACKTEST_MAX_CONTEST_NUMBER
  ): NormalizedBacktestConfig {
    if (!input || typeof input !== 'object') {
      throw new Error('BACKTEST_INVALID_CONFIG: Configuração da simulação ausente ou inválida.');
    }

    const upperContestBound = Math.min(BACKTEST_MAX_CONTEST_NUMBER, availableMaxContestNumber);

    if (
      !Number.isInteger(input.startContest) ||
      input.startContest < BACKTEST_MIN_CONTEST_NUMBER ||
      input.startContest > upperContestBound
    ) {
      throw new Error(
        `BACKTEST_INVALID_CONTEST_RANGE: startContest (${String(input.startContest)}) deve ser inteiro entre ${BACKTEST_MIN_CONTEST_NUMBER} e ${upperContestBound}.`
      );
    }

    if (
      !Number.isInteger(input.endContest) ||
      input.endContest < BACKTEST_MIN_CONTEST_NUMBER ||
      input.endContest > upperContestBound
    ) {
      throw new Error(
        `BACKTEST_INVALID_CONTEST_RANGE: endContest (${String(input.endContest)}) deve ser inteiro entre ${BACKTEST_MIN_CONTEST_NUMBER} e ${upperContestBound}.`
      );
    }

    if (input.startContest > input.endContest) {
      throw new Error(
        `BACKTEST_INVALID_CONTEST_RANGE: startContest (${input.startContest}) não pode ser maior que endContest (${input.endContest}).`
      );
    }

    const totalContestsToSimulate = input.endContest - input.startContest + 1;
    if (totalContestsToSimulate > BACKTEST_MAX_CONTESTS_PER_RUN) {
      throw new Error(
        `BACKTEST_LIMIT_EXCEEDED: Máximo permitido por execução síncrona é de ${BACKTEST_MAX_CONTESTS_PER_RUN} concursos (solicitado: ${totalContestsToSimulate}).`
      );
    }

    if (input.windowMode !== 'EXPANDING' && input.windowMode !== 'ROLLING') {
      throw new Error(
        `BACKTEST_INVALID_WINDOW_MODE: windowMode deve ser 'EXPANDING' ou 'ROLLING' (recebido: ${String(input.windowMode)}).`
      );
    }

    let rollingWindowSize: number | null = null;
    if (input.windowMode === 'ROLLING') {
      if (
        typeof input.rollingWindowSize !== 'number' ||
        !Number.isInteger(input.rollingWindowSize) ||
        input.rollingWindowSize < BACKTEST_MIN_ROLLING_WINDOW
      ) {
        throw new Error(
          `BACKTEST_INVALID_ROLLING_WINDOW: Em modo ROLLING, rollingWindowSize deve ser inteiro >= ${BACKTEST_MIN_ROLLING_WINDOW}.`
        );
      }
      if (input.startContest - 1 < input.rollingWindowSize) {
        throw new Error(
          `BACKTEST_INSUFFICIENT_CAUSAL_HISTORY: Para rollingWindowSize=${input.rollingWindowSize}, startContest deve ser >= ${input.rollingWindowSize + 1} (solicitado: ${input.startContest}).`
        );
      }
      rollingWindowSize = input.rollingWindowSize;
    }

    const validStrategies = new Set<string>([
      StrategyType.EQUILIBRADA,
      StrategyType.MISTA,
      StrategyType.DIVERSIFICADA,
    ]);
    if (!validStrategies.has(String(input.strategy))) {
      throw new Error(
        `BACKTEST_INVALID_STRATEGY: Estratégia inválida '${String(input.strategy)}'. Utilize EQUILIBRADA, MISTA ou DIVERSIFICADA.`
      );
    }

    const numbersPerGame = input.numbersPerGame ?? BACKTEST_NUMBERS_PER_GAME;
    if (numbersPerGame !== BACKTEST_NUMBERS_PER_GAME) {
      throw new Error(
        `BACKTEST_INVALID_NUMBERS_PER_GAME: Apenas jogos simples de exatamente ${BACKTEST_NUMBERS_PER_GAME} dezenas são suportados (recebido: ${String(numbersPerGame)}).`
      );
    }

    const unitBetPriceCents = input.unitBetPriceCents ?? BACKTEST_DEFAULT_UNIT_BET_PRICE_CENTS;
    if (
      !Number.isSafeInteger(unitBetPriceCents) ||
      unitBetPriceCents < 100 ||
      unitBetPriceCents > 50_000
    ) {
      throw new Error(
        `BACKTEST_INVALID_BUDGET: unitBetPriceCents (${String(unitBetPriceCents)}) deve ser inteiro em centavos entre 100 e 50000.`
      );
    }

    if (
      !Number.isSafeInteger(input.budgetPerContestCents) ||
      input.budgetPerContestCents < unitBetPriceCents ||
      input.budgetPerContestCents > BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS
    ) {
      throw new Error(
        `BACKTEST_INVALID_BUDGET: budgetPerContestCents (${String(input.budgetPerContestCents)}) deve ser inteiro em centavos entre ${unitBetPriceCents} e ${BACKTEST_MAX_BUDGET_PER_CONTEST_CENTS}.`
      );
    }

    if (
      !Number.isInteger(input.gamesPerContest) ||
      input.gamesPerContest < 1 ||
      input.gamesPerContest > BACKTEST_MAX_GAMES_PER_CONTEST
    ) {
      throw new Error(
        `BACKTEST_INVALID_GAMES_PER_CONTEST: gamesPerContest (${String(input.gamesPerContest)}) deve ser inteiro entre 1 e ${BACKTEST_MAX_GAMES_PER_CONTEST}.`
      );
    }

    const costPerContestCents = input.gamesPerContest * unitBetPriceCents;
    if (costPerContestCents > input.budgetPerContestCents) {
      throw new Error(
        `BACKTEST_BUDGET_EXCEEDED: Custo por concurso (${costPerContestCents} centavos para ${input.gamesPerContest} jogos) excede o orçamento configurado (${input.budgetPerContestCents} centavos).`
      );
    }

    const totalSimulationBudgetCents = totalContestsToSimulate * input.budgetPerContestCents;
    if (totalSimulationBudgetCents > BACKTEST_MAX_TOTAL_SIMULATION_BUDGET_CENTS) {
      throw new Error(
        `BACKTEST_TOTAL_BUDGET_LIMIT_EXCEEDED: Orçamento acumulado da simulação (${totalSimulationBudgetCents} centavos) excede o limite de segurança de ${BACKTEST_MAX_TOTAL_SIMULATION_BUDGET_CENTS} centavos.`
      );
    }

    if (typeof input.seed !== 'string' || input.seed.trim().length < 3 || input.seed.trim().length > 128) {
      throw new Error(
        'BACKTEST_INVALID_SEED: seed determinística obrigatória (texto entre 3 e 128 caracteres).'
      );
    }

    const filters = GameCompositionValidator.normalizeAndValidateFilterCriteria(input.filters);

    const prizeTableCents: SimulatedPrizeTableCents = {
      quadraCents: input.prizeTableCents?.quadraCents ?? DEFAULT_SIMULATED_PRIZE_TABLE_CENTS.quadraCents,
      quinaCents: input.prizeTableCents?.quinaCents ?? DEFAULT_SIMULATED_PRIZE_TABLE_CENTS.quinaCents,
      senaCents: input.prizeTableCents?.senaCents ?? DEFAULT_SIMULATED_PRIZE_TABLE_CENTS.senaCents,
    };

    for (const [k, v] of Object.entries(prizeTableCents)) {
      if (!Number.isSafeInteger(v) || v < 0) {
        throw new Error(
          `BACKTEST_INVALID_PRIZE_TABLE: Prêmio simulado '${k}' inválido (${String(v)}). Deve ser inteiro não-negativo em centavos.`
        );
      }
    }

    return {
      startContest: input.startContest,
      endContest: input.endContest,
      windowMode: input.windowMode,
      rollingWindowSize,
      strategy: input.strategy,
      gamesPerContest: input.gamesPerContest,
      numbersPerGame: BACKTEST_NUMBERS_PER_GAME,
      budgetPerContestCents: input.budgetPerContestCents,
      unitBetPriceCents,
      seed: input.seed.trim(),
      filters,
      prizeTableCents,
    };
  }

  /**
   * Executa a simulação Walk-Forward estritamente causal sobre uma coleção imutável de concursos validados.
   * Não muta o array de entrada nem seus elementos.
   */
  public static run(params: {
    readonly officialContests: readonly Contest[];
    readonly config: BacktestConfigInput;
    readonly fixedGeneratedAtUtc?: string;
  }): BacktestReport {
    const validatedSorted = [...params.officialContests]
      .filter((c) => c && c.validationStatus === ValidationStatus.VALIDATED)
      .sort((a, b) => a.contestNumber - b.contestNumber);

    if (validatedSorted.length < 2) {
      throw new Error(
        'BACKTEST_INSUFFICIENT_HISTORY: São necessários pelo menos 2 concursos oficiais validados para backtesting causal.'
      );
    }

    const maxAvailableContest = validatedSorted[validatedSorted.length - 1].contestNumber;
    const normalized = WalkForwardBacktestEngine.validateAndNormalizeConfig(
      params.config,
      maxAvailableContest
    );

    const contestByNumber = new Map<number, Contest>();
    for (const c of validatedSorted) {
      contestByNumber.set(c.contestNumber, c);
    }

    // Verifica existência contínua de todos os concursos alvo solicitados
    for (let t = normalized.startContest; t <= normalized.endContest; t++) {
      if (!contestByNumber.has(t)) {
        throw new Error(
          `BACKTEST_MISSING_TARGET_CONTEST: Concurso alvo #${t} não encontrado no histórico oficial validado.`
        );
      }
    }

    const strategyAcc = createEmptyArmAccumulator();
    const baselineAcc = createEmptyArmAccumulator();
    const steps: BacktestContestStepResult[] = [];
    const causalHashesChain: string[] = [];

    for (let t = normalized.startContest; t <= normalized.endContest; t++) {
      const cutoff = t - 1;

      // 1. Construção estritamente causal de H_{t-1}: apenas concursos com contestNumber < t
      const allStrictlyPrior = validatedSorted.filter((c) => c.contestNumber <= cutoff);
      const causalHistory =
        normalized.windowMode === 'ROLLING' && normalized.rollingWindowSize !== null
          ? allStrictlyPrior.slice(allStrictlyPrior.length - normalized.rollingWindowSize)
          : allStrictlyPrior;

      if (causalHistory.length === 0) {
        throw new Error(`BACKTEST_EMPTY_CAUSAL_WINDOW: Janela causal vazia para concurso #${t}.`);
      }

      if (
        normalized.windowMode === 'ROLLING' &&
        normalized.rollingWindowSize !== null &&
        causalHistory.length < normalized.rollingWindowSize
      ) {
        throw new Error(
          `BACKTEST_INSUFFICIENT_CAUSAL_HISTORY: Janela ROLLING de ${normalized.rollingWindowSize} concursos indisponível antes do concurso #${t} (disponível: ${causalHistory.length}).`
        );
      }

      // 2. Asserção defensiva de Zero Data Leakage antes de invocar qualquer motor
      const lastTrainingContest = causalHistory[causalHistory.length - 1];
      const firstTrainingContest = causalHistory[0];
      if (lastTrainingContest.contestNumber !== cutoff || causalHistory.some((c) => c.contestNumber >= t)) {
        throw new Error(
          `ZERO_DATA_LEAKAGE_VIOLATION: Janela causal corrompida para concurso #${t} (último treino=#${lastTrainingContest.contestNumber}, cutoff esperado=#${cutoff}).`
        );
      }

      const causalWindowSha256 = computeCausalWindowSha256(causalHistory);
      causalHashesChain.push(`${t}:${cutoff}:${causalHistory.length}:${causalWindowSha256}`);

      // Timestamp determinístico por passo (não depende de clock externo nem de dados do concurso t)
      const deterministicStepTimestampUtc = `${lastTrainingContest.drawDate}T23:59:59.000Z`;

      // 3. Executar StatisticalEngine (CONGELADO) exclusivamente sobre H_{t-1}
      const snapshot = StatisticalEngine.generateSnapshot(causalHistory, {
        window: 'all',
        contestCutoff: cutoff,
        fixedCalculatedAtUtc: deterministicStepTimestampUtc,
      });

      // 4. Executar CombinatorialGameEngine (CONGELADO) com seed derivada e orçamento estrito
      const strategySeedUsed = `${normalized.seed}:contest:${t}:strategy`;
      const baselineSeedUsed = `${normalized.seed}:contest:${t}:baseline`;

      const maxGamesAffordable = Math.floor(
        normalized.budgetPerContestCents / normalized.unitBetPriceCents
      );
      const strategyGen = CombinatorialGameEngine.generateGames({
        snapshot,
        budgetConfig: {
          budgetCents: normalized.budgetPerContestCents,
          unitBetPriceCents: normalized.unitBetPriceCents,
          maxGames: maxGamesAffordable,
          currency: 'BRL',
          contestNumber: t,
          configurationVersion: DEFAULT_BUDGET_CONFIG_VERSION,
        },
        request: {
          contestNumber: t,
          strategy: normalized.strategy,
          requestedGamesCount: normalized.gamesPerContest,
          filters: normalized.filters,
          generationSeed: strategySeedUsed,
          statisticalWindow: 'all',
          expectedInputHistoryHash: snapshot.inputHistoryHash,
        },
        fixedTimestampUtc: deterministicStepTimestampUtc,
      });

      const sealedStrategyGames = Object.freeze(
        strategyGen.games.map((g) =>
          Object.freeze({
            gameIndex: g.gameIndex,
            numbers: Object.freeze([...g.numbers]),
            canonicalKey: g.canonicalKey,
          })
        )
      );

      // 5. Gerar Baseline Aleatório Uniforme Determinístico (mesma quantidade de jogos e orçamento)
      const sealedBaselineGames = generateDeterministicUniformBaselineGames({
        gamesCount: normalized.gamesPerContest,
        seedMaterial: baselineSeedUsed,
      });

      // 6. SOMENTE APÓS SELAGEM DOS JOGOS: revelar o concurso oficial t e confrontar acertos
      const targetContest = contestByNumber.get(t)!;
      const officialNumbers = targetContest.numbers ?? targetContest.drawnNumbers;
      if (!officialNumbers || officialNumbers.length !== 6) {
        throw new Error(
          `BACKTEST_CONTEST_RANGE_MISSING_OFFICIAL_DATA: Concurso #${t} não possui as 6 dezenas oficiais válidas para auditoria.`
        );
      }

      const strategyEval = evaluateSealedGamesAgainstOfficialDraw({
        sealedGames: sealedStrategyGames,
        officialNumbers,
        unitBetPriceCents: normalized.unitBetPriceCents,
        prizeTable: normalized.prizeTableCents,
      });

      const baselineEval = evaluateSealedGamesAgainstOfficialDraw({
        sealedGames: sealedBaselineGames,
        officialNumbers,
        unitBetPriceCents: normalized.unitBetPriceCents,
        prizeTable: normalized.prizeTableCents,
      });

      // 7. Atualizar acumuladores financeiros com precisão exata BigInt
      const strategyStepNet = strategyEval.stepPrizeCents - strategyEval.stepCostCents;
      strategyAcc.totalContestsSimulated += 1;
      strategyAcc.totalGamesGenerated += sealedStrategyGames.length;
      strategyAcc.totalCostCents += strategyEval.stepCostCents;
      strategyAcc.totalGrossReturnCents += strategyEval.stepPrizeCents;
      strategyAcc.cumulativeNetCents += strategyStepNet;
      if (strategyAcc.cumulativeNetCents > strategyAcc.peakEquityCents) {
        strategyAcc.peakEquityCents = strategyAcc.cumulativeNetCents;
      }
      const stratDrawdown = strategyAcc.peakEquityCents - strategyAcc.cumulativeNetCents;
      if (stratDrawdown > strategyAcc.maxDrawdownCents) {
        strategyAcc.maxDrawdownCents = stratDrawdown;
      }
      strategyAcc.totalHitsSum += strategyEval.stepHitsSum;
      strategyAcc.hits.hits0 += strategyEval.stepHits.hits0;
      strategyAcc.hits.hits1 += strategyEval.stepHits.hits1;
      strategyAcc.hits.hits2 += strategyEval.stepHits.hits2;
      strategyAcc.hits.hits3 += strategyEval.stepHits.hits3;
      strategyAcc.hits.hits4 += strategyEval.stepHits.hits4;
      strategyAcc.hits.hits5 += strategyEval.stepHits.hits5;
      strategyAcc.hits.hits6 += strategyEval.stepHits.hits6;

      const baselineStepNet = baselineEval.stepPrizeCents - baselineEval.stepCostCents;
      baselineAcc.totalContestsSimulated += 1;
      baselineAcc.totalGamesGenerated += sealedBaselineGames.length;
      baselineAcc.totalCostCents += baselineEval.stepCostCents;
      baselineAcc.totalGrossReturnCents += baselineEval.stepPrizeCents;
      baselineAcc.cumulativeNetCents += baselineStepNet;
      if (baselineAcc.cumulativeNetCents > baselineAcc.peakEquityCents) {
        baselineAcc.peakEquityCents = baselineAcc.cumulativeNetCents;
      }
      const baseDrawdown = baselineAcc.peakEquityCents - baselineAcc.cumulativeNetCents;
      if (baseDrawdown > baselineAcc.maxDrawdownCents) {
        baselineAcc.maxDrawdownCents = baseDrawdown;
      }
      baselineAcc.totalHitsSum += baselineEval.stepHitsSum;
      baselineAcc.hits.hits0 += baselineEval.stepHits.hits0;
      baselineAcc.hits.hits1 += baselineEval.stepHits.hits1;
      baselineAcc.hits.hits2 += baselineEval.stepHits.hits2;
      baselineAcc.hits.hits3 += baselineEval.stepHits.hits3;
      baselineAcc.hits.hits4 += baselineEval.stepHits.hits4;
      baselineAcc.hits.hits5 += baselineEval.stepHits.hits5;
      baselineAcc.hits.hits6 += baselineEval.stepHits.hits6;

      steps.push({
        contestNumber: t,
        drawDate: targetContest.drawDate,
        officialNumbers: Object.freeze([...officialNumbers]),
        cutoffContestNumber: cutoff,
        trainingWindowStartContest: firstTrainingContest.contestNumber,
        trainingWindowEndContest: lastTrainingContest.contestNumber,
        trainingContestsCount: causalHistory.length,
        causalWindowSha256,
        strategySnapshotId: snapshot.snapshotId,
        strategySeedUsed,
        baselineSeedUsed,
        strategyGames: strategyEval.evaluations,
        baselineGames: baselineEval.evaluations,
        strategyStepCostCents: toSafeNumber(strategyEval.stepCostCents, 'strategyStepCostCents'),
        strategyStepPrizeCents: toSafeNumber(strategyEval.stepPrizeCents, 'strategyStepPrizeCents'),
        strategyStepNetCents: toSafeNumber(strategyStepNet, 'strategyStepNetCents'),
        strategyCumulativeNetCents: toSafeNumber(
          strategyAcc.cumulativeNetCents,
          'strategyCumulativeNetCents'
        ),
        baselineStepCostCents: toSafeNumber(baselineEval.stepCostCents, 'baselineStepCostCents'),
        baselineStepPrizeCents: toSafeNumber(baselineEval.stepPrizeCents, 'baselineStepPrizeCents'),
        baselineStepNetCents: toSafeNumber(baselineStepNet, 'baselineStepNetCents'),
        baselineCumulativeNetCents: toSafeNumber(
          baselineAcc.cumulativeNetCents,
          'baselineCumulativeNetCents'
        ),
        strategyHitsDistribution: toReadonlyHitsDistribution(strategyEval.stepHits),
        baselineHitsDistribution: toReadonlyHitsDistribution(baselineEval.stepHits),
        temporalIntegrityVerified: true,
      });
    }

    const strategySummary = finalizeArmSummary(
      `Estratégia ${normalized.strategy} (Causal)`,
      strategyAcc
    );
    const baselineSummary = finalizeArmSummary(
      'Baseline Aleatório Uniforme Determinístico',
      baselineAcc
    );

    const causalChainSha256 = computeSha256Hex(causalHashesChain.join('|'));
    const zeroDataLeakageProof = {
      verified: true as const,
      invariantDescription:
        'Para cada concurso alvo t, o Motor Estatístico e o Motor Combinatório receberam estritamente H_{t-1} = { c | c.contestNumber < t }, sem acesso ao concurso t ou futuros.',
      firstCutoffContestNumber: normalized.startContest - 1,
      lastCutoffContestNumber: normalized.endContest - 1,
      stepsVerifiedCount: steps.length,
      causalChainSha256,
    };

    const roiDiffScaled = Math.round((strategySummary.roiPercent - baselineSummary.roiPercent) * 10000) / 10000;
    const avgHitsDiffScaled =
      Math.round((strategySummary.averageHitsPerGame - baselineSummary.averageHitsPerGame) * 10000) / 10000;

    const deltaComparison = {
      netBalanceDiffCents: strategySummary.netBalanceCents - baselineSummary.netBalanceCents,
      roiDiffPercent: roiDiffScaled,
      quadraDiff: strategySummary.quadraCount - baselineSummary.quadraCount,
      quinaDiff: strategySummary.quinaCount - baselineSummary.quinaCount,
      senaDiff: strategySummary.senaCount - baselineSummary.senaCount,
      averageHitsDiff: avgHitsDiffScaled,
      interpretationNote:
        'Diferenças observadas em janelas históricas finitas refletem variância amostral em sorteios independentes; nenhuma estratégia combinatória altera a probabilidade matemática real de 1 em 50.063.860 por jogo simples.',
    };

    // Hash criptográfico determinístico bit-a-bit do relatório (exclui generatedAtUtc volátil)
    const reportSha256 = WalkForwardBacktestEngine.computeDeterministicReportSha256({
      engineVersion: PHASE7_BACKTEST_ENGINE_VERSION,
      config: normalized,
      zeroDataLeakageProof,
      strategySummary,
      baselineSummary,
      steps,
    });

    const simulationId = `bt-v7-c${normalized.startContest}_${normalized.endContest}-${reportSha256.slice(0, 12)}`;

    return {
      simulationId,
      engineVersion: PHASE7_BACKTEST_ENGINE_VERSION,
      generatedAtUtc: params.fixedGeneratedAtUtc ?? new Date().toISOString(),
      config: normalized,
      zeroDataLeakageProof,
      strategySummary,
      baselineSummary,
      deltaComparison,
      steps: Object.freeze(steps),
      mathematicalInvariants: {
        totalCombinationsC60_6: MEGA_SENA_TOTAL_COMBINATIONS,
        singleGameProbabilityFraction: MEGA_SENA_SINGLE_GAME_PROBABILITY_FRACTION,
      },
      scientificDisclaimer: PHASE7_SCIENTIFIC_DISCLAIMER,
      reportSha256,
    };
  }

  public static computeDeterministicReportSha256(params: {
    readonly engineVersion: string;
    readonly config: NormalizedBacktestConfig;
    readonly zeroDataLeakageProof: BacktestReport['zeroDataLeakageProof'];
    readonly strategySummary: BacktestArmSummary;
    readonly baselineSummary: BacktestArmSummary;
    readonly steps: readonly BacktestContestStepResult[];
  }): string {
    const canonical = JSON.stringify({
      engineVersion: params.engineVersion,
      config: params.config,
      zeroDataLeakageProof: params.zeroDataLeakageProof,
      strategySummary: params.strategySummary,
      baselineSummary: params.baselineSummary,
      steps: params.steps.map((s) => ({
        contestNumber: s.contestNumber,
        cutoffContestNumber: s.cutoffContestNumber,
        trainingContestsCount: s.trainingContestsCount,
        causalWindowSha256: s.causalWindowSha256,
        strategyGames: s.strategyGames.map((g) => ({
          i: g.gameIndex,
          k: g.canonicalKey,
          h: g.hitCount,
          p: g.prizeCents,
        })),
        baselineGames: s.baselineGames.map((g) => ({
          i: g.gameIndex,
          k: g.canonicalKey,
          h: g.hitCount,
          p: g.prizeCents,
        })),
      })),
    });
    return computeSha256Hex(canonical);
  }
}
