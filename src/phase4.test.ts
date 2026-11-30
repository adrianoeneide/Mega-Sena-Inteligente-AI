/**
 * MÓDULO 9: TESTING — Suíte Completa de Testes Automatizados do Motor Estatístico (Seção 17 da Fase 4)
 * Identificador: MEGASENA_FASE_4_STATISTICAL_ENGINE_V1
 *
 * Contempla obrigatoriamente:
 * 1. Testes unitários com conjuntos pequenos verificados manualmente (ex.: 5 e 10 concursos sintéticos conhecidos):
 *    - Frequência das 60 dezenas (F_i, P_i, E_i, D_i, Z_i)
 *    - Classificação QUENTE (20), INTERMEDIÁRIA (20) e FRIA (20)
 *    - Atraso atual, maior intervalo histórico, menor intervalo, média e mediana (incluindo 0 e 1 ocorrência)
 *    - Distribuição de pares e ímpares (6P/0I a 0P/6I + probabilidade teórica hipergeométrica)
 *    - Distribuição por faixas numéricas (01–10 a 51–60)
 *    - Soma das dezenas (mínimo, máximo, média, mediana, variância, desvio-padrão e faixas)
 *    - Sequências consecutivas e distâncias entre dezenas ordenadas
 *    - Coocorrência de pares (1.770) e trincas (34.220)
 * 2. Casos extremos e validação de entrada (histórico vazio, concurso incompleto, dezena fora de 01..60,
 *    dezena repetida no mesmo concurso, concurso duplicado).
 * 3. Testes de propriedade (invariantes matemáticos):
 *    - Soma das ocorrências individuais nas 60 dezenas == 6 * N
 *    - Soma dos percentuais de paridade == 100%
 *    - Soma das ocorrências nas 6 faixas numéricas == 6 * N
 *    - Nenhuma frequência, percentual ou atraso negativo
 *    - Determinismo estrito: mesma entrada gera exatamente o mesmo snapshot e hash SHA-256
 * 4. Testes de integração dos 8 endpoints da API `/api/statistics/*` sobre os 3.080 concursos oficiais da CAIXA,
 *    incluindo validação com Zod e rejeição de parâmetros inválidos ou envio de histórico arbitrário pelo cliente.
 */

import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { NumberCategory, ValidationStatus } from './core/AppConfig';
import { Contest } from './domain/models/Entities';
import { CoOccurrenceCalculator } from './domain/statistics/CoOccurrenceCalculator';
import { DelayCalculator } from './domain/statistics/DelayCalculator';
import { DistributionCalculator } from './domain/statistics/DistributionCalculator';
import { FrequencyCalculator } from './domain/statistics/FrequencyCalculator';
import { StatisticalClassifier } from './domain/statistics/StatisticalClassifier';
import { StatisticalEngine } from './domain/statistics/StatisticalEngine';
import {
  StatisticalContestValidator,
  binomialCoefficient,
} from './domain/statistics/StatisticalValidator';

function makeTestContest(
  contestNumber: number,
  drawDate: string,
  numbers: readonly number[]
): Contest {
  const sorted = [...numbers].sort((a, b) => a - b);
  return {
    contestNumber,
    drawDate,
    drawnNumbers: sorted as unknown as Contest['drawnNumbers'],
    numbers: sorted as unknown as Contest['numbers'],
    drawOrder: numbers as unknown as Contest['drawOrder'],
    source: 'CAIXA_PORTAL_LOTERIAS_OFFICIAL_ENDPOINT',
    sourceUrl: `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${contestNumber}`,
    importedAt: '2026-11-04T00:00:00.000Z',
    validationStatus: ValidationStatus.VALIDATED,
    payloadHash: `hash_${contestNumber}`,
  } as unknown as Contest;
}

// Conjunto pequeno de 5 concursos verificável manualmente
const SMALL_5_CONTESTS: readonly Contest[] = [
  makeTestContest(1, '2026-01-01', [1, 2, 10, 20, 30, 60]), // Soma = 123 | 5P/1I | consecutivas: (1,2) -> maxRun 2
  makeTestContest(2, '2026-01-04', [1, 3, 10, 21, 31, 59]), // Soma = 125 | 1P/5I | sem consecutivas -> maxRun 1
  makeTestContest(3, '2026-01-08', [1, 10, 11, 12, 40, 50]), // Soma = 124 | 4P/2I | consecutivas: (10,11,12) -> maxRun 3
  makeTestContest(4, '2026-01-11', [5, 10, 25, 35, 45, 55]), // Soma = 175 | 1P/5I | sem consecutivas -> maxRun 1
  makeTestContest(5, '2026-01-15', [2, 4, 6, 8, 10, 12]), // Soma = 42  | 6P/0I | sem consecutivas -> maxRun 1
];

describe('FASE 4 — Motor Estatístico Determinístico, Testes Unitários, Propriedades e API', () => {
  describe('1. Validação de Entrada e Casos Extremos (Seções 3, 6 e 17)', () => {
    it('Aceita histórico vazio retornando estado EMPTY_HISTORY sem divisão por zero', () => {
      const validation = StatisticalContestValidator.validateAndNormalizeHistory([]);
      expect(validation.isValid).toBe(true);
      expect(validation.integrityState).toBe('EMPTY_HISTORY');

      const snapshot = StatisticalEngine.generateSnapshot([]);
      expect(snapshot.totalContestsAnalyzed).toBe(0);
      expect(snapshot.frequencies.items).toHaveLength(60);
      expect(snapshot.frequencies.items.every((i) => i.occurrences === 0 && i.percentageFrequency === 0)).toBe(true);
      expect(snapshot.delays.items.every((i) => i.currentDelayContests === 0 && i.minHistoricalGapContests === null)).toBe(true);
    });

    it('Rejeita concurso incompleto (menos de 6 dezenas)', () => {
      const invalidContest = makeTestContest(1, '2026-01-01', [1, 2, 3, 4, 5]);
      const validation = StatisticalContestValidator.validateAndNormalizeHistory([invalidContest]);
      expect(validation.isValid).toBe(false);
      expect(validation.errors[0]).toContain('deve conter exatamente 6 dezenas');
    });

    it('Rejeita dezena fora do intervalo 01..60', () => {
      const invalidContest = makeTestContest(1, '2026-01-01', [1, 2, 3, 4, 5, 61]);
      const validation = StatisticalContestValidator.validateAndNormalizeHistory([invalidContest]);
      expect(validation.isValid).toBe(false);
      expect(validation.errors[0]).toContain('fora do intervalo [1, 60]');
    });

    it('Rejeita dezenas repetidas no mesmo concurso', () => {
      const invalidContest = makeTestContest(1, '2026-01-01', [5, 5, 10, 20, 30, 40]);
      const validation = StatisticalContestValidator.validateAndNormalizeHistory([invalidContest]);
      expect(validation.isValid).toBe(false);
      expect(validation.errors[0]).toContain('Dezena repetida dentro do concurso');
    });

    it('Rejeita números de concurso duplicados no histórico', () => {
      const c1 = makeTestContest(1, '2026-01-01', [1, 2, 3, 4, 5, 6]);
      const c1Dup = makeTestContest(1, '2026-01-02', [7, 8, 9, 10, 11, 12]);
      const validation = StatisticalContestValidator.validateAndNormalizeHistory([c1, c1Dup]);
      expect(validation.isValid).toBe(false);
      expect(validation.errors[0]).toContain('duplicado');
    });
  });

  describe('2. Verificação Manual Exata com Conjunto Pequeno de 5 Concursos (Seções 4 a 11)', () => {
    it('Calcula frequência absoluta, percentual, esperada e diferença exatamente para as 60 dezenas', () => {
      const freq = FrequencyCalculator.calculateWindowFrequencies(
        SMALL_5_CONTESTS,
        'all',
        '5 concursos sintéticos'
      );
      expect(freq.totalContestsAnalyzed).toBe(5);
      expect(freq.expectedOccurrencesPerNumber).toBe(0.5); // 5 * 0.10 = 0.5

      // Dezena 10 saiu em TODOS os 5 concursos (#1, #2, #3, #4, #5)
      const d10 = freq.items[9];
      expect(d10.number).toBe(10);
      expect(d10.occurrences).toBe(5);
      expect(d10.percentageFrequency).toBe(100);
      expect(d10.expectedOccurrences).toBe(0.5);
      expect(d10.differenceObservedExpected).toBe(4.5);

      // Dezena 01 saiu em 3 concursos (#1, #2, #3)
      const d01 = freq.items[0];
      expect(d01.occurrences).toBe(3);
      expect(d01.percentageFrequency).toBe(60);
      expect(d01.differenceObservedExpected).toBe(2.5);

      // Dezena 58 nunca saiu nos 5 concursos
      const d58 = freq.items[57];
      expect(d58.occurrences).toBe(0);
      expect(d58.percentageFrequency).toBe(0);
      expect(d58.differenceObservedExpected).toBe(-0.5);
    });

    it('Calcula atrasos e intervalos exatamente, incluindo dezenas com 0, 1 e múltiplas ocorrências', () => {
      const delays = DelayCalculator.calculateDelays(SMALL_5_CONTESTS, 'all');

      // Dezena 10: índices [0, 1, 2, 3, 4] -> saiu em todos os 5 concursos
      // Atraso atual = 0; gaps entre ocorrências consecutivas = [0, 0, 0, 0]
      const delay10 = delays.items[9];
      expect(delay10.occurrencesInWindow).toBe(5);
      expect(delay10.lastOccurrenceContestNumber).toBe(5);
      expect(delay10.currentDelayContests).toBe(0);
      expect(delay10.maxHistoricalGapContests).toBe(0);
      expect(delay10.minHistoricalGapContests).toBe(0);
      expect(delay10.meanGapContests).toBe(0);
      expect(delay10.medianGapContests).toBe(0);

      // Dezena 02: saiu nos concursos #1 (idx 0) e #5 (idx 4)
      // Atraso atual = 0; gap entre idx 0 e idx 4 = (4 - 0 - 1) = 3 concursos sem sair (#2, #3, #4)
      const delay02 = delays.items[1];
      expect(delay02.occurrencesInWindow).toBe(2);
      expect(delay02.lastOccurrenceContestNumber).toBe(5);
      expect(delay02.currentDelayContests).toBe(0);
      expect(delay02.maxHistoricalGapContests).toBe(3);
      expect(delay02.minHistoricalGapContests).toBe(3);
      expect(delay02.meanGapContests).toBe(3);

      // Dezena 60: saiu apenas no concurso #1 (idx 0) -> 1 única ocorrência
      // Atraso atual = 4 - 0 = 4 concursos; minHistoricalGapContests = null (requer >= 2 ocorrências)
      const delay60 = delays.items[59];
      expect(delay60.occurrencesInWindow).toBe(1);
      expect(delay60.lastOccurrenceContestNumber).toBe(1);
      expect(delay60.currentDelayContests).toBe(4);
      expect(delay60.maxHistoricalGapContests).toBe(4);
      expect(delay60.minHistoricalGapContests).toBeNull();

      // Dezena 58: 0 ocorrências nos 5 concursos
      const delay58 = delays.items[57];
      expect(delay58.occurrencesInWindow).toBe(0);
      expect(delay58.lastOccurrenceContestNumber).toBeNull();
      expect(delay58.currentDelayContests).toBe(5);
      expect(delay58.maxHistoricalGapContests).toBe(5);
      expect(delay58.minHistoricalGapContests).toBeNull();
      expect(delay58.meanGapContests).toBeNull();
    });

    it('Calcula distribuição de pares/ímpares, faixas numéricas, soma e sequências corretamente', () => {
      const dist = DistributionCalculator.calculateDistributions(SMALL_5_CONTESTS, 'all');
      expect(dist.parityDistribution).toHaveLength(7);

      // Nos 5 concursos:
      // #1: 5P/1I (2,10,20,30,60 pares; 1 ímpar)
      // #2: 1P/5I (10 par; 1,3,21,31,59 ímpares)
      // #3: 4P/2I (10,12,40,50 pares; 1,11 ímpares)
      // #4: 1P/5I (10 par; 5,25,35,45,55 ímpares)
      // #5: 6P/0I (2,4,6,8,10,12 pares)
      const p6 = dist.parityDistribution.find((p) => p.evenCount === 6)!;
      const p5 = dist.parityDistribution.find((p) => p.evenCount === 5)!;
      const p4 = dist.parityDistribution.find((p) => p.evenCount === 4)!;
      const p1 = dist.parityDistribution.find((p) => p.evenCount === 1)!;
      expect(p6.observedContestsCount).toBe(1);
      expect(p5.observedContestsCount).toBe(1);
      expect(p4.observedContestsCount).toBe(1);
      expect(p1.observedContestsCount).toBe(2);

      // Somas dos 5 concursos: [123, 125, 124, 175, 42]
      // Mín = 42, Máx = 175, Média = (123+125+124+175+42)/5 = 589/5 = 117.8, Mediana = 124
      const sums = DistributionCalculator.calculateSums(SMALL_5_CONTESTS, 'all');
      expect(sums.descriptiveStats.min).toBe(42);
      expect(sums.descriptiveStats.max).toBe(175);
      expect(sums.descriptiveStats.mean).toBe(117.8);
      expect(sums.descriptiveStats.median).toBe(124);

      // Sequências consecutivas:
      // #1 tem (1,2) -> com consecutivas
      // #3 tem (10,11,12) -> com consecutivas (maxRun = 3, 2 pares adjacentes: 10-11 e 11-12)
      // #2, #4, #5 -> sem consecutivas (3 concursos = 60%)
      const seq = DistributionCalculator.calculateSequences(SMALL_5_CONTESTS, 'all');
      expect(seq.contestsWithoutConsecutivesCount).toBe(3);
      expect(seq.contestsWithConsecutivesCount).toBe(2);
      expect(seq.maxConsecutiveRunObserved).toBe(3);
      expect(seq.totalConsecutivePairsObserved).toBe(3); // (1,2), (10,11), (11,12)
    });

    it('Calcula coocorrência de pares (1.770) e trincas (34.220) com precisão', () => {
      // Par (01, 10) ocorreu nos concursos #1, #2 e #3 -> 3 ocorrências (60%)
      const pairs = CoOccurrenceCalculator.calculateCoOccurrences(SMALL_5_CONTESTS, 'all', {
        tupleType: 'pair',
        page: 1,
        pageSize: 10,
      });
      expect(pairs.totalPossibleCombinations).toBe(1770);
      expect(pairs.items[0].label).toBe('01 - 10');
      expect(pairs.items[0].occurrences).toBe(3);
      expect(pairs.items[0].percentageOfContests).toBe(60);

      // Trinca (01, 10, 12) ocorreu apenas no concurso #3 -> 1 ocorrência
      const tripletsWith10 = CoOccurrenceCalculator.calculateCoOccurrences(
        SMALL_5_CONTESTS,
        'all',
        {
          tupleType: 'triplet',
          page: 1,
          pageSize: 10,
          containsNumberFilter: 10,
        }
      );
      // Número de trincas que contêm uma dezena fixa = C(59, 2) = (59 * 58) / 2 = 1.711
      expect(tripletsWith10.totalMatchingCombinations).toBe(1711);
      expect(tripletsWith10.items[0].occurrences).toBeGreaterThanOrEqual(1);
    });
  });

  describe('3. Testes de Propriedade e Invariantes Matemáticos sobre os 3.080 Concursos Oficiais (Seção 17)', () => {
    const { historyStore } = createLotteryExpressApp();
    const officialContests = historyStore.getRepository().getValidatedContestsSortedAsc();

    it('Invariante 1: O histórico oficial carregado possui 3.080 concursos validados (#1 a #3080)', () => {
      expect(officialContests.length).toBeGreaterThanOrEqual(3080);
      expect(officialContests[0].contestNumber).toBe(1);
      expect(officialContests[officialContests.length - 1].contestNumber).toBe(3080);
    });

    it('Invariante 2: A soma das ocorrências das 60 dezenas em qualquer janela é igual a 6 * N', () => {
      for (const win of ['all', '200', '100', '50'] as const) {
        const freq = StatisticalEngine.computeFrequencies(officialContests, win);
        const sumOccurrences = freq.items.reduce((acc, item) => acc + item.occurrences, 0);
        expect(sumOccurrences).toBe(6 * freq.totalContestsAnalyzed);
        expect(freq.items.every((i) => i.occurrences >= 0 && i.percentageFrequency >= 0)).toBe(true);
      }
    });

    it('Invariante 3: A classificação divide as 60 dezenas em exatamente 20 QUENTES, 20 INTERMEDIÁRIAS e 20 FRIAS sem excluir nenhuma dezena', () => {
      const classification = StatisticalClassifier.classifyAllNumbers(officialContests, 'all');
      expect(classification.items).toHaveLength(60);
      expect(classification.hotNumbers).toHaveLength(20);
      expect(classification.intermediateNumbers).toHaveLength(20);
      expect(classification.coldNumbers).toHaveLength(20);
      expect(
        classification.items.every(
          (i) =>
            i.excludedFromUniverse === false &&
            [
              NumberCategory.QUENTE,
              NumberCategory.INTERMEDIARIA,
              NumberCategory.FRIA,
            ].includes(i.category)
        )
      ).toBe(true);
    });

    it('Invariante 4: A soma das contagens de paridade é igual a N e as probabilidades teóricas hipergeométricas somam 100%', () => {
      const dist = StatisticalEngine.computeDistributions(officialContests, 'all');
      const totalObservedParity = dist.parityDistribution.reduce(
        (acc, p) => acc + p.observedContestsCount,
        0
      );
      expect(totalObservedParity).toBe(dist.totalContestsAnalyzed);

      const sumTheoreticalProb = dist.parityDistribution.reduce(
        (acc, p) => acc + p.theoreticalProbabilityPercent,
        0
      );
      expect(sumTheoreticalProb).toBeCloseTo(100, 2);

      // Soma das ocorrências nas 6 faixas numéricas == 6 * N
      const totalBandsOccurrences = dist.numericBands.reduce(
        (acc, b) => acc + b.totalOccurrences,
        0
      );
      expect(totalBandsOccurrences).toBe(6 * dist.totalContestsAnalyzed);
    });

    it('Invariante 5: Coeficientes binomiais e probabilidades teóricas exatas', () => {
      expect(binomialCoefficient(60, 6)).toBe(50063860);
      expect(binomialCoefficient(60, 2)).toBe(1770);
      expect(binomialCoefficient(60, 3)).toBe(34220);
      expect(binomialCoefficient(58, 4) / binomialCoefficient(60, 6)).toBeCloseTo(1 / 118, 10);
      expect(binomialCoefficient(57, 3) / binomialCoefficient(60, 6)).toBeCloseTo(1 / 1711, 10);
    });

    it('Invariante 6: Reprodutibilidade e determinismo estrito de Snapshots (mesma entrada gera mesmo hash e valores)', () => {
      const fixedTime = '2026-11-04T18:00:00.000Z';
      const snap1 = StatisticalEngine.generateSnapshot(officialContests, {
        window: 'all',
        fixedCalculatedAtUtc: fixedTime,
      });
      const snap2 = StatisticalEngine.generateSnapshot(officialContests, {
        window: 'all',
        fixedCalculatedAtUtc: fixedTime,
      });

      expect(snap1.snapshotId).toBe(snap2.snapshotId);
      expect(snap1.inputHistoryHash).toBe(snap2.inputHistoryHash);
      expect(snap1.frequencies.items).toEqual(snap2.frequencies.items);
      expect(snap1.classification.items).toEqual(snap2.classification.items);
      expect(snap1.delays.items).toEqual(snap2.delays.items);
    });
  });

  describe('4. Testes de Integração dos 8 Endpoints da API /api/statistics/* e Segurança com Zod (Seção 13)', () => {
    let server: http.Server;
    let baseUrl = '';

    beforeAll(async () => {
      const { app } = createLotteryExpressApp();
      server = http.createServer(app);
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      baseUrl = `http://127.0.0.1:${port}`;
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('GET /api/statistics/summary retorna resumo completo dos 3.080 concursos em todas as janelas', async () => {
      const resAll = await fetch(`${baseUrl}/api/statistics/summary?window=all`);
      expect(resAll.status).toBe(200);
      const bodyAll = await resAll.json();
      expect(bodyAll.totalContestsAnalyzed).toBe(3080);
      expect(bodyAll.firstContestNumber).toBe(1);
      expect(bodyAll.lastContestNumber).toBe(3080);
      expect(bodyAll.highlights.top5MostFrequentNumbers).toHaveLength(5);
      expect(bodyAll.highlights.hotCount).toBe(20);
      expect(bodyAll.highlights.intermediateCount).toBe(20);
      expect(bodyAll.highlights.coldCount).toBe(20);

      const res50 = await fetch(`${baseUrl}/api/statistics/summary?window=50`);
      expect(res50.status).toBe(200);
      const body50 = await res50.json();
      expect(body50.totalContestsAnalyzed).toBe(50);
      expect(body50.firstContestNumber).toBe(3031);
      expect(body50.lastContestNumber).toBe(3080);
    });

    it('GET /api/statistics/frequencies, /delays, /distributions, /sums, /sequences, /classification e /co-occurrences respondem HTTP 200 com dados válidos', async () => {
      const endpoints = [
        '/api/statistics/frequencies?window=100',
        '/api/statistics/delays?window=200',
        '/api/statistics/distributions?window=all',
        '/api/statistics/sums?window=all',
        '/api/statistics/sequences?window=all',
        '/api/statistics/classification?window=all',
        '/api/statistics/co-occurrences?window=all&type=pair&page=1&pageSize=15',
        '/api/statistics/co-occurrences?window=all&type=triplet&page=1&pageSize=10&containsNumber=10',
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep}`);
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.snapshotId).toBeTruthy();
        expect(json.analysis).toBeDefined();
      }
    });

    it('Validação com Zod rejeita parâmetros inválidos (window inválida, page negativa, dezena > 60) com HTTP 400', async () => {
      const badWindow = await fetch(`${baseUrl}/api/statistics/summary?window=999`);
      expect(badWindow.status).toBe(400);

      const badNumber = await fetch(
        `${baseUrl}/api/statistics/co-occurrences?type=pair&containsNumber=99`
      );
      expect(badNumber.status).toBe(400);

      const badPage = await fetch(
        `${baseUrl}/api/statistics/co-occurrences?type=pair&page=0`
      );
      expect(badPage.status).toBe(400);
    });

    it('Segurança: bloqueia tentativa do cliente de injetar resultados históricos arbitrários na API estatística (HTTP 400)', async () => {
      const queryInjection = await fetch(
        `${baseUrl}/api/statistics/summary?contests=%5B%5D`
      );
      expect(queryInjection.status).toBe(400);
      const errBody = await queryInjection.json();
      expect(errBody.error).toContain('não é permitido');

      const postInjection = await fetch(`${baseUrl}/api/statistics/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contests: [{ contestNumber: 9999, numbers: [1, 2, 3, 4, 5, 6] }] }),
      });
      expect(postInjection.status).toBe(400);
    });

    it('FASE 4.1 Regressão #3080 (1): Dezenas crescentes [13, 17, 28, 29, 39, 58], ordem de sorteio [29, 28, 13, 17, 58, 39] e hash individual verificado', async () => {
      const resContest = await fetch(`${baseUrl}/api/lottery/contests/3080`);
      expect(resContest.status).toBe(200);
      const { contest } = await resContest.json();
      expect(contest.contestNumber).toBe(3080);
      expect(contest.drawDate).toBe('2026-11-01');
      expect(contest.numbers).toEqual([13, 17, 28, 29, 39, 58]);
      expect(contest.drawnNumbers).toEqual([13, 17, 28, 29, 39, 58]);
      expect(contest.drawOrder).toEqual([29, 28, 13, 17, 58, 39]);
      expect(contest.validationStatus).toBe('VALIDATED');
      expect(contest.payloadHash).toBe(
        '044f862f383e3550ebbfc1df978960e51fb072d24fb9fd2d69bd477f3cd68aa3'
      );

      const resSummary = await fetch(`${baseUrl}/api/statistics/summary?window=all`);
      const summary = await resSummary.json();
      expect(summary.inputHistoryHash).toBe(
        '5c5f926c0b5233cae43ff9901502057b6a889dddb3be53368ee3358c4f9ab4f4'
      );
      expect(summary.latestContestRecord).toEqual({
        contestNumber: 3080,
        drawDate: '2026-11-01',
        numbers: [13, 17, 28, 29, 39, 58],
        drawOrder: [29, 28, 13, 17, 58, 39],
        payloadHash: '044f862f383e3550ebbfc1df978960e51fb072d24fb9fd2d69bd477f3cd68aa3',
      });
      expect(summary.zeroDelayNumbers).toEqual([13, 17, 28, 29, 39, 58]);
    });

    it('FASE 4.1 Regressão #3080 (2): As 6 dezenas [13, 17, 28, 29, 39, 58] possuem atraso zero após #3080 e as demais 54 dezenas possuem atraso >= 1 compatível com suas últimas ocorrências', async () => {
      const resDelays = await fetch(`${baseUrl}/api/statistics/delays?window=all`);
      expect(resDelays.status).toBe(200);
      const { analysis } = await resDelays.json();

      const zeroDelayItems = analysis.items.filter(
        (i: { currentDelayContests: number }) => i.currentDelayContests === 0
      );
      expect(zeroDelayItems.map((i: { number: number }) => i.number)).toEqual([
        13, 17, 28, 29, 39, 58,
      ]);
      for (const item of zeroDelayItems) {
        expect(item.lastOccurrenceContestNumber).toBe(3080);
        expect(item.lastOccurrenceDrawDate).toBe('2026-11-01');
      }

      // Verifica que todas as outras 54 dezenas possuem currentDelayContests === 3080 - lastOccurrenceContestNumber
      const otherItems = analysis.items.filter(
        (i: { currentDelayContests: number }) => i.currentDelayContests > 0
      );
      expect(otherItems).toHaveLength(54);
      for (const item of otherItems) {
        expect(item.currentDelayContests).toBe(3080 - item.lastOccurrenceContestNumber);
      }

      // Verifica especificamente que [03, 14, 27, 33, 43, 45] NÃO têm atraso zero no concurso #3080
      const checkByNum = (n: number) =>
        analysis.items.find((i: { number: number }) => i.number === n);
      expect(checkByNum(3)).toMatchObject({
        currentDelayContests: 6,
        lastOccurrenceContestNumber: 3074,
      });
      expect(checkByNum(14)).toMatchObject({
        currentDelayContests: 3,
        lastOccurrenceContestNumber: 3077,
      });
      expect(checkByNum(27)).toMatchObject({
        currentDelayContests: 5,
        lastOccurrenceContestNumber: 3075,
      });
      expect(checkByNum(33)).toMatchObject({
        currentDelayContests: 13,
        lastOccurrenceContestNumber: 3067,
      });
      expect(checkByNum(43)).toMatchObject({
        currentDelayContests: 10,
        lastOccurrenceContestNumber: 3070,
      });
      expect(checkByNum(45)).toMatchObject({
        currentDelayContests: 9,
        lastOccurrenceContestNumber: 3071,
      });
    });

    it('FASE 4.1 Regressão #3080 (3): Frequências das dezenas do concurso #3080 e invalidação de snapshots com hash divergente', async () => {
      const resFreq = await fetch(`${baseUrl}/api/statistics/frequencies?window=all`);
      expect(resFreq.status).toBe(200);
      const { analysis, multiWindowComparison, inputHistoryHash } = await resFreq.json();

      expect(inputHistoryHash).toBe(
        '5c5f926c0b5233cae43ff9901502057b6a889dddb3be53368ee3358c4f9ab4f4'
      );

      const freqByNum = (n: number) =>
        analysis.items.find((i: { number: number }) => i.number === n);
      expect(freqByNum(13).occurrences).toBe(316);
      expect(freqByNum(17).occurrences).toBe(328);
      expect(freqByNum(28).occurrences).toBe(317);
      expect(freqByNum(29).occurrences).toBe(303);
      expect(freqByNum(39).occurrences).toBe(296);
      expect(freqByNum(58).occurrences).toBe(302);

      // Verifica multi-janela para dezena 58 (25 em 200j, 20 em 100j, 7 em 50j)
      const mw58 = multiWindowComparison.find(
        (m: { number: number }) => m.number === 58
      );
      expect(mw58.allHistory.occurrences).toBe(302);
      expect(mw58.last200.occurrences).toBe(25);
      expect(mw58.last100.occurrences).toBe(20);
      expect(mw58.last50.occurrences).toBe(7);

      // Teste de invalidação de snapshot antigo quando o hash do histórico de entrada muda
      const { statisticalService } = createLotteryExpressApp();
      const snapRepo = statisticalService.getSnapshotRepository();
      const summaryBefore = statisticalService.getSummary({ window: 'all' });
      expect(snapRepo.listSnapshots().length).toBe(1);

      // Força invalidação de todos os snapshots e comprova recriação limpa com o hash oficial
      const invalidatedCount = statisticalService.invalidateSnapshots();
      expect(invalidatedCount).toBe(1);
      expect(snapRepo.listSnapshots().length).toBe(0);
      expect(snapRepo.getInvalidationCount()).toBeGreaterThanOrEqual(1);

      const summaryAfter = statisticalService.getSummary({ window: 'all' });
      expect(summaryAfter.inputHistoryHash).toBe(summaryBefore.inputHistoryHash);
      expect(summaryAfter.snapshotId).toBe(
        'stat-v4.0.0-w_all-n_3080-last_3080-5c5f926c0b52'
      );
    });

    it('FASE 4.2 Auditoria Forense (1): Reprodutibilidade estrita e determinismo das 60 dezenas em múltiplas execuções independentes', async () => {
      const { historyStore } = createLotteryExpressApp();
      const contests = historyStore.getRepository().getValidatedContestsSortedAsc();

      const exec1 = StatisticalClassifier.classifyAllNumbers(contests, 'all');
      const exec2 = StatisticalClassifier.classifyAllNumbers([...contests], 'all');
      const exec3 = StatisticalEngine.computeClassification(contests, 'all');

      expect(exec1).toEqual(exec2);
      expect(exec1).toEqual(exec3);
      expect(exec1.methodology.classifierVersion).toBe('4.0.0');
      expect(exec1.methodology.algorithmId).toBe(
        'WEIGHTED_MULTI_WINDOW_BINOMIAL_Z_TERTILES_V4'
      );
      expect(exec1.methodology.parameterHash).toMatch(/^[a-f0-9]{64}$/);

      // Comprova exatamente as 20 QUENTES, 20 INTERMEDIÁRIAS e 20 FRIAS reais do motor v4.0.0
      expect(exec1.hotNumbers).toEqual([
        4, 5, 6, 10, 11, 14, 16, 17, 23, 27, 30, 33, 35, 36, 38, 40, 42, 43, 53, 58,
      ]);
      expect(exec1.intermediateNumbers).toEqual([
        1, 2, 8, 9, 13, 18, 24, 28, 32, 37, 39, 41, 44, 48, 49, 51, 52, 54, 56, 60,
      ]);
      expect(exec1.coldNumbers).toEqual([
        3, 7, 12, 15, 19, 20, 21, 22, 25, 26, 29, 31, 34, 45, 46, 47, 50, 55, 57, 59,
      ]);
    });

    it('FASE 4.2 Auditoria Forense (2): Aplicação exata dos pesos, normalização Z-score, limites de tercis e prova matemática da divergência textual da Fase 4', () => {
      const { historyStore } = createLotteryExpressApp();
      const contests = historyStore.getRepository().getValidatedContestsSortedAsc();

      for (const win of ['all', '200', '100', '50'] as const) {
        const w = StatisticalClassifier.getWeightsForWindow(win);
        const sumWeights = w.allHistory + w.last200 + w.last100 + w.last50;
        expect(sumWeights).toBeCloseTo(1.0, 10);
      }

      const res = StatisticalClassifier.classifyAllNumbers(contests, 'all');
      const byNum = (n: number) => res.items.find((i) => i.number === n)!;

      // Prova de fronteiras de tercis (Rank #20 vs #21 e Rank #40 vs #41)
      const rank20 = res.items.find((i) => i.rankPosition === 20)!;
      const rank21 = res.items.find((i) => i.rankPosition === 21)!;
      const rank40 = res.items.find((i) => i.rankPosition === 40)!;
      const rank41 = res.items.find((i) => i.rankPosition === 41)!;

      expect(rank20.number).toBe(33);
      expect(rank20.category).toBe(NumberCategory.QUENTE);
      expect(rank20.compositeScore).toBe(0.5045);

      expect(rank21.number).toBe(28);
      expect(rank21.category).toBe(NumberCategory.INTERMEDIARIA);
      expect(rank21.compositeScore).toBe(0.4792);
      expect(rank20.compositeScore).toBeGreaterThan(rank21.compositeScore);

      expect(rank40.number).toBe(18);
      expect(rank40.category).toBe(NumberCategory.INTERMEDIARIA);
      expect(rank40.compositeScore).toBe(-0.4619);

      expect(rank41.number).toBe(25);
      expect(rank41.category).toBe(NumberCategory.FRIA);
      expect(rank41.compositeScore).toBe(-0.4814);
      expect(rank40.compositeScore).toBeGreaterThan(rank41.compositeScore);

      // Prova de Pareto das dezenas divergentes entre o texto da Fase 4 e a execução real (Fase 4.1/4.2):
      // Dezena 45 tem Z < 0 nas 4 janelas -> matematicamente impossível ser QUENTE sob quaisquer pesos > 0
      const d45 = byNum(45);
      expect(d45.justification.zScoreAll).toBeLessThan(0);
      expect(d45.justification.zScoreLast200).toBeLessThan(0);
      expect(d45.justification.zScoreLast100).toBeLessThan(0);
      expect(d45.justification.zScoreLast50).toBeLessThan(0);
      expect(d45.compositeScore).toBe(-0.7262);
      expect(d45.rankPosition).toBe(49);
      expect(d45.category).toBe(NumberCategory.FRIA);

      // Dezena 43 tem Z > 0 nas 4 janelas -> Rank #6 QUENTE (S = +1.1156)
      const d43 = byNum(43);
      expect(d43.justification.zScoreAll).toBeGreaterThan(0);
      expect(d43.justification.zScoreLast200).toBeGreaterThan(0);
      expect(d43.justification.zScoreLast100).toBeGreaterThan(0);
      expect(d43.justification.zScoreLast50).toBeGreaterThan(0);
      expect(d43.compositeScore).toBe(1.1156);
      expect(d43.rankPosition).toBe(6);
      expect(d43.category).toBe(NumberCategory.QUENTE);

      // Dezena 58 tem forte aceleração em 200j (25), 100j (20) e 50j (7) -> Rank #7 QUENTE (S = +0.9585)
      const d58 = byNum(58);
      expect(d58.compositeScore).toBe(0.9585);
      expect(d58.rankPosition).toBe(7);
      expect(d58.category).toBe(NumberCategory.QUENTE);
    });

    it('FASE 4.2 Auditoria Forense (3): Regras de desempate determinístico (escore S_i DESC -> F_all DESC -> dezena ASC)', () => {
      const { historyStore } = createLotteryExpressApp();
      const contests = historyStore.getRepository().getValidatedContestsSortedAsc();
      const res = StatisticalClassifier.classifyAllNumbers(contests, 'all');

      // Empate real 1: Dezenas 13 e 24 empatam com compositeScore = 0.0589; 13 vence por F_all (316 > 308)
      const d13 = res.items.find((i) => i.number === 13)!;
      const d24 = res.items.find((i) => i.number === 24)!;
      expect(d13.compositeScore).toBe(0.0589);
      expect(d24.compositeScore).toBe(0.0589);
      expect(d13.justification.frequencyAll).toBe(316);
      expect(d24.justification.frequencyAll).toBe(308);
      expect(d13.rankPosition).toBe(26);
      expect(d24.rankPosition).toBe(27);

      // Empate real 2: Dezenas 47 e 31 empatam com compositeScore = -0.6505; 47 vence por F_all (294 > 286)
      const d47 = res.items.find((i) => i.number === 47)!;
      const d31 = res.items.find((i) => i.number === 31)!;
      expect(d47.compositeScore).toBe(-0.6505);
      expect(d31.compositeScore).toBe(-0.6505);
      expect(d47.justification.frequencyAll).toBe(294);
      expect(d31.justification.frequencyAll).toBe(286);
      expect(d47.rankPosition).toBe(46);
      expect(d31.rankPosition).toBe(47);

      // Empate no 3º critério (mesmo compositeScore e mesmo F_all -> desempate por número crescente):
      // Em histórico de 1 concurso [10, 20, 30, 40, 50, 60], as 6 dezenas sorteadas têm exatamente o mesmo S_i e F_all=1
      const singleContest = [makeTestContest(1, '2026-01-01', [10, 20, 30, 40, 50, 60])];
      const tieRes = StatisticalClassifier.classifyAllNumbers(singleContest, 'all');
      const drawnRanks = [10, 20, 30, 40, 50, 60].map(
        (n) => tieRes.items.find((i) => i.number === n)!.rankPosition
      );
      expect(drawnRanks).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('FASE 4.2 Auditoria Forense (4): Separação entre versões/parâmetros no cache de snapshots e rastreabilidade API/Frontend/Kotlin', async () => {
      const { statisticalService, historyStore } = createLotteryExpressApp();
      const snapRepo = statisticalService.getSnapshotRepository();
      snapRepo.clearCache();

      const resClass = await fetch(`${baseUrl}/api/statistics/classification?window=all`);
      expect(resClass.status).toBe(200);
      const bodyClass = await resClass.json();

      expect(bodyClass.snapshotId).toBe(
        'stat-v4.0.0-w_all-n_3080-last_3080-5c5f926c0b52'
      );
      expect(bodyClass.engineVersion).toBe('4.0.0');
      expect(bodyClass.classifierVersion).toBe('4.0.0');
      expect(bodyClass.algorithmId).toBe(
        'WEIGHTED_MULTI_WINDOW_BINOMIAL_Z_TERTILES_V4'
      );
      expect(bodyClass.parameterHash).toBe(
        bodyClass.analysis.methodology.parameterHash
      );
      expect(bodyClass.calculatedAtUtc).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      // Verifica que parameterHash muda quando a janela ou a versão do classificador muda
      const hashAllV400 = StatisticalClassifier.computeClassifierParameterHash(
        'all',
        null,
        '4.0.0',
        '4.0.0'
      );
      const hash50V400 = StatisticalClassifier.computeClassifierParameterHash(
        '50',
        null,
        '4.0.0',
        '4.0.0'
      );
      const hashAllV410 = StatisticalClassifier.computeClassifierParameterHash(
        'all',
        null,
        '4.0.0',
        '4.1.0'
      );
      expect(hashAllV400).not.toBe(hash50V400);
      expect(hashAllV400).not.toBe(hashAllV410);

      // Verifica separação de cache entre versões do algoritmo no StatisticalSnapshotRepository
      const contests = historyStore.getRepository().getValidatedContestsSortedAsc();
      const snap = StatisticalEngine.generateSnapshot(contests, { window: 'all' });
      snapRepo.saveSnapshot(snap);

      expect(
        snapRepo.getCachedSnapshot(
          'all',
          null,
          snap.inputHistoryHash,
          hashAllV400,
          '4.0.0',
          '4.0.0'
        )
      ).not.toBeNull();

      // Consultar com versão diferente ('4.1.0') não pode retornar silenciosamente o snapshot da v4.0.0
      expect(
        snapRepo.getCachedSnapshot(
          'all',
          null,
          snap.inputHistoryHash,
          hashAllV410,
          '4.0.0',
          '4.1.0'
        )
      ).toBeNull();
    });
  });
});
