/**
 * MÓDULO 6: TESTES AUTOMATIZADOS DA FASE 5 — Motor Combinatório e Geração Inteligente de Jogos
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Cobertura integral da Seção 14:
 * - 14.1 Testes estruturais (6 dezenas inteiras 1..60, sem duplicatas, ordenadas crescentemente, chave canônica).
 * - 14.2 Testes combinatórios (sem jogos idênticos no lote, sem duplicação com salvos, interseção máxima I(A,B),
 *        categorias QUENTE/INTERMEDIÁRIA/FRIA nas 3 estratégias EQUILIBRADA, MISTA e DIVERSIFICADA, paridade, faixas, soma, sequências).
 * - 14.3 Testes financeiros (orçamento padrão 3000 centavos, unitário 600 centavos, máx 5 jogos, custo 3000, saldo 0,
 *        bloqueio do 6º jogo, orçamento 6000 permite 10 jogos, rejeição de float/negativo/menor que unitário).
 * - 14.4 Testes estatísticos (consumo real do snapshot da Fase 4, bloqueio se ausente/inválido, bloqueio se inputHistoryHash divergir,
 *        bloqueio se classificação != 60 dezenas ou != 20/20/20).
 * - 14.5 Testes de persistência e API (POST /generate, GET /generations/:id, POST /games, GET /games, PATCH /games/:id,
 *        DELETE /games/:id, bloqueio de duplicidade persistida, regeneração sem apagar jogos salvos).
 * - 14.6 Testes de segurança (Zod, rejeição de parâmetros fora de faixa, valores monetários inválidos, isolamento entre usuários,
 *        bloqueio de campos de pagamento/aposta automática).
 */

import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { NumberCategory, StrategyType } from './core/AppConfig';
import { CombinatorialGameEngine } from './domain/combinatorial/CombinatorialGameEngine';
import {
  DEFAULT_CONTEST_BUDGET_CENTS,
  DEFAULT_UNIT_BET_PRICE_CENTS,
  GameGenerationResult,
} from './domain/combinatorial/CombinatorialModels';
import { GameBudgetValidator } from './domain/combinatorial/GameBudgetValidator';
import { GameCompositionValidator } from './domain/combinatorial/GameCompositionValidator';
import { GameDiversityEvaluator } from './domain/combinatorial/GameDiversityEvaluator';
import { GameDuplicateDetector } from './domain/combinatorial/GameDuplicateDetector';
import { StatisticalAnalysisSnapshot } from './domain/statistics/StatisticalModels';

describe('FASE 5 — Motor Combinatório e Geração Inteligente de Jogos (MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1)', () => {
  let server: http.Server;
  let baseUrl: string;
  let officialSnapshot: StatisticalAnalysisSnapshot;

  beforeAll(async () => {
    const { app, statisticalService } = createLotteryExpressApp();
    officialSnapshot = statisticalService.getOrGenerateSnapshot('all', null);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // ============================================================================
  // 14.1 TESTES ESTRUTURAIS
  // ============================================================================
  describe('14.1 Testes Estruturais de Jogo Individual', () => {
    it('valida que cada jogo gerado possui exatamente 6 dezenas inteiras distintas entre 1 e 60 em ordem estritamente crescente', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const result = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'test-structural-seed-01',
        },
      });

      expect(result.games).toHaveLength(5);

      for (const game of result.games) {
        expect(game.numbers).toHaveLength(6);
        expect(game.formattedNumbers).toHaveLength(6);

        const unique = new Set(game.numbers);
        expect(unique.size).toBe(6);

        for (let i = 0; i < game.numbers.length; i++) {
          const n = game.numbers[i];
          expect(Number.isInteger(n)).toBe(true);
          expect(n).toBeGreaterThanOrEqual(1);
          expect(n).toBeLessThanOrEqual(60);
          if (i > 0) {
            expect(n).toBeGreaterThan(game.numbers[i - 1]);
          }
        }

        expect(game.canonicalKey).toMatch(/^\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/);
        expect(game.canonicalKey).toBe(GameCompositionValidator.toCanonicalGameKey(game.numbers));
      }
    });

    it('rejeita estruturas inválidas (menos/mais de 6 dezenas, fora de 1..60, duplicadas, fora de ordem ou não inteiras)', () => {
      expect(GameCompositionValidator.analyzeGameStructure([1, 2, 3, 4, 5]).isValidStructure).toBe(
        false
      );
      expect(
        GameCompositionValidator.analyzeGameStructure([1, 2, 3, 4, 5, 6, 7]).isValidStructure
      ).toBe(false);
      expect(
        GameCompositionValidator.analyzeGameStructure([0, 10, 20, 30, 40, 50]).isValidStructure
      ).toBe(false);
      expect(
        GameCompositionValidator.analyzeGameStructure([5, 10, 20, 30, 40, 61]).isValidStructure
      ).toBe(false);
      expect(
        GameCompositionValidator.analyzeGameStructure([5, 5, 20, 30, 40, 50]).isValidStructure
      ).toBe(false);
      expect(
        GameCompositionValidator.analyzeGameStructure([10, 5, 20, 30, 40, 50]).isValidStructure
      ).toBe(false);
      expect(
        GameCompositionValidator.analyzeGameStructure([3.5, 10, 20, 30, 40, 50]).isValidStructure
      ).toBe(false);
    });
  });

  // ============================================================================
  // 14.2 TESTES COMBINATÓRIOS E DE REPRODUTIBILIDADE
  // ============================================================================
  describe('14.2 Testes Combinatórios, Estratégias, Interseção e Determinismo', () => {
    it('garante determinismo total: mesmo snapshot + mesmo orçamento + mesma estratégia + mesmos filtros + mesma seed produzem exatamente os mesmos jogos e hash SHA-256', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const fixedTime = '2026-11-08T12:00:00.000Z';

      const run1 = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: fixedTime,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'repro-seed-v5-exact',
        },
      });

      const run2 = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: fixedTime,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'repro-seed-v5-exact',
        },
      });

      expect(run1.resultIntegrityHash).toBe(run2.resultIntegrityHash);
      expect(run1.generationId).toBe(run2.generationId);
      expect(run1.games.map((g) => g.canonicalKey)).toEqual(
        run2.games.map((g) => g.canonicalKey)
      );
    });

    it('respeita a distribuição de categorias nas 3 estratégias (EQUILIBRADA 2-2-2, MISTA 3-2-1 e DIVERSIFICADA)', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();

      // 1. EQUILIBRADA (2Q + 2I + 2F)
      const resBalanced = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-strategy-balanced',
        },
      });

      for (const g of resBalanced.games) {
        const hot = g.numberDetails.filter((d) => d.category === NumberCategory.QUENTE).length;
        const inter = g.numberDetails.filter(
          (d) => d.category === NumberCategory.INTERMEDIARIA
        ).length;
        const cold = g.numberDetails.filter((d) => d.category === NumberCategory.FRIA).length;
        expect(hot).toBe(2);
        expect(inter).toBe(2);
        expect(cold).toBe(2);
      }

      // 2. MISTA padrão (3Q + 2I + 1F)
      const resMixed = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.MISTA,
          requestedGamesCount: 5,
          generationSeed: 'seed-strategy-mixed',
        },
      });

      for (const g of resMixed.games) {
        const hot = g.numberDetails.filter((d) => d.category === NumberCategory.QUENTE).length;
        const inter = g.numberDetails.filter(
          (d) => d.category === NumberCategory.INTERMEDIARIA
        ).length;
        const cold = g.numberDetails.filter((d) => d.category === NumberCategory.FRIA).length;
        expect(hot).toBe(3);
        expect(inter).toBe(2);
        expect(cold).toBe(1);
      }

      // 3. DIVERSIFICADA (rotação de composições + cobertura ampla sem repetição excessiva)
      const resDiv = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.DIVERSIFICADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-strategy-diversified',
        },
      });

      expect(resDiv.games).toHaveLength(5);
      const distinctNumbersAcross5Games = new Set<number>();
      for (const g of resDiv.games) {
        expect(
          g.categoryComposition.hotCount +
            g.categoryComposition.intermediateCount +
            g.categoryComposition.coldCount
        ).toBe(6);
        for (const n of g.numbers) {
          distinctNumbersAcross5Games.add(n);
        }
      }
      // Na estratégia DIVERSIFICADA, 5 jogos de 6 dezenas (30 slots) cobrem pelo menos 24 dezenas distintas
      expect(distinctNumbersAcross5Games.size).toBeGreaterThanOrEqual(24);
    });

    it('impede jogos idênticos no mesmo lote, bloqueia duplicação com jogos já salvos no concurso e respeita interseção máxima I(A, B) <= 2', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const firstBatch = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          filters: { maxSharedNumbersBetweenGames: 2 },
          generationSeed: 'seed-intersection-check',
        },
      });

      const dupCheck = GameDuplicateDetector.findDuplicatesInList(
        firstBatch.games.map((g) => g.numbers)
      );
      expect(dupCheck.hasDuplicates).toBe(false);
      expect(firstBatch.diversitySummary.maxSharedObserved).toBeLessThanOrEqual(2);
      expect(firstBatch.diversitySummary.allPairsWithinLimit).toBe(true);

      for (const pair of firstBatch.diversitySummary.pairwiseIntersections) {
        expect(pair.sharedCount).toBeLessThanOrEqual(2);
        expect(pair.sharedCount).toBe(
          GameDiversityEvaluator.computeIntersectionSize(
            firstBatch.games[pair.gameAIndex - 1].numbers,
            firstBatch.games[pair.gameBIndex - 1].numbers
          )
        );
      }

      // Gera segundo lote passando as chaves do primeiro lote como já salvas no concurso
      const existingKeys = firstBatch.games.map((g) => g.canonicalKey);
      const secondBatch = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          existingCanonicalKeysForContest: existingKeys,
          generationSeed: 'seed-intersection-check', // Mesma seed, mas deve evitar os jogos já existentes!
        },
      });

      for (const g of secondBatch.games) {
        expect(existingKeys).not.toContain(g.canonicalKey);
      }
    });

    it('respeita todos os filtros de paridade, faixas numéricas, soma e sequências consecutivas', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const res = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          filters: {
            allowedEvenCounts: [2, 3, 4],
            minOccupiedBands: 4,
            maxNumbersPerBand: 2,
            minSum: 130,
            maxSum: 230,
            maxConsecutiveRun: 2,
            maxConsecutivePairs: 1,
            maxSharedNumbersBetweenGames: 2,
          },
          generationSeed: 'seed-strict-filters',
        },
      });

      for (const g of res.games) {
        expect([2, 3, 4]).toContain(g.evenCount);
        expect(g.occupiedBandsCount).toBeGreaterThanOrEqual(4);
        expect(g.maxInSingleBand).toBeLessThanOrEqual(2);
        expect(g.sumOfNumbers).toBeGreaterThanOrEqual(130);
        expect(g.sumOfNumbers).toBeLessThanOrEqual(230);
        expect(g.maxConsecutiveRun).toBeLessThanOrEqual(2);
        expect(g.consecutivePairsCount).toBeLessThanOrEqual(1);
        expect(g.hasRunOfThreeOrMore).toBe(false);
      }
    });
  });

  // ============================================================================
  // 14.3 TESTES FINANCEIROS (CENTAVOS INTEIROS)
  // ============================================================================
  describe('14.3 Testes Financeiros e de Orçamento por Concurso', () => {
    it('valida orçamento padrão (3000 centavos = R$ 30,00), valor unitário (600 centavos = R$ 6,00), máximo de 5 jogos, custo total 3000 e saldo remanescente 0', () => {
      const config = GameBudgetValidator.createContestBudgetConfig();
      expect(config.budgetCents).toBe(DEFAULT_CONTEST_BUDGET_CENTS);
      expect(config.budgetCents).toBe(3000);
      expect(config.unitBetPriceCents).toBe(DEFAULT_UNIT_BET_PRICE_CENTS);
      expect(config.unitBetPriceCents).toBe(600);
      expect(config.maxGames).toBe(5);
      expect(config.currency).toBe('BRL');

      const eval5 = GameBudgetValidator.validateGenerationBudget({
        config,
        requestedGamesCount: 5,
        alreadyCommittedCents: 0,
      });

      expect(eval5.isValid).toBe(true);
      expect(eval5.totalGenerationCostCents).toBe(3000);
      expect(eval5.remainingBalanceAfterGenerationCents).toBe(0);
    });

    it('bloqueia o 6º jogo com orçamento de 3000 centavos e permite até 10 jogos quando alterado para 6000 centavos', () => {
      const config3000 = GameBudgetValidator.createContestBudgetConfig({
        budgetCents: 3000,
        unitBetPriceCents: 600,
      });

      const eval6 = GameBudgetValidator.validateGenerationBudget({
        config: config3000,
        requestedGamesCount: 6,
      });
      expect(eval6.isValid).toBe(false);
      expect(eval6.errors.join(' ')).toContain('excede a capacidade máxima do orçamento');

      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: officialSnapshot,
          budgetConfig: config3000,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.EQUILIBRADA,
            requestedGamesCount: 6,
          },
        })
      ).toThrow(/BUDGET_VALIDATION_FAILED/);

      // Alteração de orçamento para 6000 centavos (R$ 60,00) -> permite até 10 jogos
      const config6000 = GameBudgetValidator.createContestBudgetConfig({
        budgetCents: 6000,
        unitBetPriceCents: 600,
      });
      expect(config6000.maxGames).toBe(10);

      const res10 = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig: config6000,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.DIVERSIFICADA,
          requestedGamesCount: 10,
          generationSeed: 'seed-budget-6000-10games',
        },
      });
      expect(res10.generatedGamesCount).toBe(10);
      expect(res10.totalCostCents).toBe(6000);
      expect(res10.remainingBalanceCents).toBe(0);
    });

    it('rejeita valores monetários não inteiros (Float/Double), negativos ou menores que o valor unitário', () => {
      expect(() =>
        GameBudgetValidator.createContestBudgetConfig({
          budgetCents: 3000.5,
          unitBetPriceCents: 600,
        })
      ).toThrow(/BUDGET_INVALID_INTEGER_CENTS/);

      expect(() =>
        GameBudgetValidator.createContestBudgetConfig({
          budgetCents: 3000,
          unitBetPriceCents: 599.99,
        })
      ).toThrow(/BUDGET_INVALID_UNIT_PRICE_CENTS/);

      expect(() =>
        GameBudgetValidator.createContestBudgetConfig({
          budgetCents: -600,
          unitBetPriceCents: 600,
        })
      ).toThrow(/BUDGET_INVALID_INTEGER_CENTS/);

      const configTooSmall = GameBudgetValidator.createContestBudgetConfig({
        budgetCents: 500,
        unitBetPriceCents: 600,
      });
      const evalTooSmall = GameBudgetValidator.validateGenerationBudget({
        config: configTooSmall,
        requestedGamesCount: 1,
      });
      expect(evalTooSmall.isValid).toBe(false);
    });
  });

  // ============================================================================
  // 14.4 TESTES DE INTEGRAÇÃO E VALIDAÇÃO DO SNAPSHOT ESTATÍSTICO (FASE 4)
  // ============================================================================
  describe('14.4 Testes de Consumo e Validação do Snapshot Estatístico da Fase 4', () => {
    it('valida o snapshot oficial real da Fase 4 (3.080 concursos, 60 dezenas, 20Q/20I/20F) e registra metadados completos', () => {
      const report = CombinatorialGameEngine.validatePhase4Snapshot(officialSnapshot);
      expect(report.isValid).toBe(true);
      expect(report.totalClassificationItems).toBe(60);
      expect(report.hotCount).toBe(20);
      expect(report.intermediateCount).toBe(20);
      expect(report.coldCount).toBe(20);
      expect(report.classifierVersion).toBe('4.0.0');
      expect(report.inputHistoryHash).toMatch(/^[a-f0-9]{64}$/);
      expect(report.parameterHash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('bloqueia a geração se o snapshot estiver ausente, se o inputHistoryHash divergir ou se a classificação não tiver 60 dezenas (20/20/20)', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();

      // 1. Snapshot ausente
      expect(CombinatorialGameEngine.validatePhase4Snapshot(null).isValid).toBe(false);

      // 2. inputHistoryHash divergente
      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: officialSnapshot,
          budgetConfig,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.EQUILIBRADA,
            expectedInputHistoryHash:
              '0000000000000000000000000000000000000000000000000000000000000000',
          },
        })
      ).toThrow(/SNAPSHOT_HASH_MISMATCH/);

      // 3. Classificação corrompida (59 dezenas em vez de 60)
      const corruptedSnapshot: StatisticalAnalysisSnapshot = {
        ...officialSnapshot,
        classification: {
          ...officialSnapshot.classification,
          items: officialSnapshot.classification.items.slice(0, 59),
        },
      };
      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: corruptedSnapshot,
          budgetConfig,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.EQUILIBRADA,
          },
        })
      ).toThrow(/CLASSIFICATION_COUNT_INVALID/);
    });
  });

  // ============================================================================
  // 14.5 TESTES DE PERSISTÊNCIA E API (/api/combinatorial/*)
  // ============================================================================
  describe('14.5 Testes de Persistência e Endpoints da API Combinatória', () => {
    it('executa fluxo completo via API: gerar lote, consultar lote por ID, salvar jogos selecionados, listar por concurso, bloquear duplicata, regenerar sem apagar salvos e remover jogo', async () => {
      const token = CombinatorialAuthGuard.issueServerSignedToken('user-integration-test-01');
      const userHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      // 1. Gerar 3 jogos via POST /api/combinatorial/generate
      const genRes = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: userHeaders,
        body: JSON.stringify({
          contestNumber: 3081,
          strategy: StrategyType.MISTA,
          requestedGamesCount: 3,
          generationSeed: 'api-flow-seed-01',
        }),
      });
      expect(genRes.status).toBe(200);
      const genData = (await genRes.json()) as GameGenerationResult;
      expect(genData.generatedGamesCount).toBe(3);
      expect(genData.totalCostCents).toBe(1800);
      expect(genData.remainingBalanceCents).toBe(1200);

      // 2. Consultar geração por ID via GET /api/combinatorial/generations/:id
      const getGenRes = await fetch(
        `${baseUrl}/api/combinatorial/generations/${genData.generationId}`,
        { headers: userHeaders }
      );
      expect(getGenRes.status).toBe(200);
      const fetchedGen = (await getGenRes.json()) as GameGenerationResult;
      expect(fetchedGen.resultIntegrityHash).toBe(genData.resultIntegrityHash);

      // 3. Salvar apenas os jogos #1 e #2 em "Meus Jogos" via POST /api/combinatorial/games
      const saveRes = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: userHeaders,
        body: JSON.stringify({
          generationId: genData.generationId,
          selectedGameIndices: [1, 2],
        }),
      });
      expect(saveRes.status).toBe(201);
      const savePayload = await saveRes.json();
      expect(savePayload.savedCount).toBe(2);
      expect(savePayload.updatedPortfolio.totalSavedGames).toBe(2);
      expect(savePayload.updatedPortfolio.totalCommittedCents).toBe(1200);
      expect(savePayload.updatedPortfolio.remainingBalanceCents).toBe(1800);

      // 4. Impedir salvamento duplicado do mesmo jogo no mesmo concurso (HTTP 409)
      const duplicateSaveRes = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: userHeaders,
        body: JSON.stringify({
          generationId: genData.generationId,
          selectedGameIndices: [1],
        }),
      });
      expect(duplicateSaveRes.status).toBe(409);

      // 5. Regenerar novo lote sem apagar os 2 jogos já salvos
      const regenRes = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: userHeaders,
        body: JSON.stringify({
          contestNumber: 3081,
          strategy: StrategyType.DIVERSIFICADA,
          requestedGamesCount: 2,
          generationSeed: 'api-flow-seed-02',
        }),
      });
      expect(regenRes.status).toBe(200);

      // 6. Verificar que os 2 jogos salvos continuam intactos em GET /api/combinatorial/games
      const listRes = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: userHeaders,
      });
      expect(listRes.status).toBe(200);
      const listPayload = await listRes.json();
      expect(listPayload.totalSavedGames).toBe(2);

      // 7. Atualizar status/seleção de um jogo salvo via PATCH /api/combinatorial/games/:id
      const firstSavedId = listPayload.items[0].id as string;
      const patchRes = await fetch(`${baseUrl}/api/combinatorial/games/${firstSavedId}`, {
        method: 'PATCH',
        headers: userHeaders,
        body: JSON.stringify({ isManuallySelected: false }),
      });
      expect(patchRes.status).toBe(200);
      const patchedPayload = await patchRes.json();
      expect(patchedPayload.updatedGame.isManuallySelected).toBe(false);

      // 8. Remover 1 jogo salvo via DELETE /api/combinatorial/games/:id
      const delRes = await fetch(`${baseUrl}/api/combinatorial/games/${firstSavedId}`, {
        method: 'DELETE',
        headers: userHeaders,
      });
      expect(delRes.status).toBe(200);
      const delPayload = await delRes.json();
      expect(delPayload.updatedPortfolio.totalSavedGames).toBe(1);
      expect(delPayload.updatedPortfolio.totalCommittedCents).toBe(600);
    });
  });

  // ============================================================================
  // 14.6 TESTES DE SEGURANÇA E ISOLAMENTO DE USUÁRIOS
  // ============================================================================
  describe('14.6 Testes de Segurança, Validação Zod e Isolamento entre Usuários', () => {
    it('rejeita payloads inválidos, valores monetários fracionários, composições com soma != 6 e campos proibidos de pagamento/aposta automática', async () => {
      const secToken = CombinatorialAuthGuard.issueServerSignedToken('security-audit-user');
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secToken}`,
      };

      // Soma de categorias != 6
      const badComp = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          strategy: StrategyType.MISTA,
          customCategoryComposition: { hotCount: 4, intermediateCount: 2, coldCount: 2 },
        }),
      });
      expect(badComp.status).toBe(400);

      // Valor monetário não inteiro (float)
      const badMoney = await fetch(`${baseUrl}/api/combinatorial/config`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          budgetCents: 3000.75,
        }),
      });
      expect(badMoney.status).toBe(400);

      // Campo proibido de pagamento / aposta automática
      const forbiddenField = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          strategy: StrategyType.EQUILIBRADA,
          autoBet: true,
        }),
      });
      expect(forbiddenField.status).toBe(400);
    });

    it('impede que um usuário acesse, altere ou exclua gerações e jogos privados de outro usuário (HTTP 403)', async () => {
      const aliceToken = CombinatorialAuthGuard.issueServerSignedToken('user-private-alice');
      const bobToken = CombinatorialAuthGuard.issueServerSignedToken('user-private-bob');
      const userAHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      };
      const userBHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      };

      // Alice gera e salva 1 jogo
      const genAlice = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: userAHeaders,
        body: JSON.stringify({
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 1,
          generationSeed: 'alice-private-seed',
        }),
      });
      const aliceGenData = (await genAlice.json()) as GameGenerationResult;

      const saveAlice = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: userAHeaders,
        body: JSON.stringify({
          generationId: aliceGenData.generationId,
          selectedGameIndices: [1],
        }),
      });
      const aliceSaveData = await saveAlice.json();
      const aliceSavedGameId = aliceSaveData.savedRecords[0].id as string;

      // Bob tenta ler a geração privada de Alice -> HTTP 403
      const bobReadGen = await fetch(
        `${baseUrl}/api/combinatorial/generations/${aliceGenData.generationId}`,
        { headers: userBHeaders }
      );
      expect(bobReadGen.status).toBe(403);

      // Bob lista seus próprios jogos -> lista vazia (não vê os jogos de Alice)
      const bobListGames = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: userBHeaders,
      });
      const bobListData = await bobListGames.json();
      expect(bobListData.totalSavedGames).toBe(0);

      // Bob tenta alterar o jogo salvo de Alice -> HTTP 403
      const bobPatchAliceGame = await fetch(
        `${baseUrl}/api/combinatorial/games/${aliceSavedGameId}`,
        {
          method: 'PATCH',
          headers: userBHeaders,
          body: JSON.stringify({ isManuallySelected: false }),
        }
      );
      expect(bobPatchAliceGame.status).toBe(403);

      // Bob tenta excluir o jogo salvo de Alice -> HTTP 403
      const bobDeleteAliceGame = await fetch(
        `${baseUrl}/api/combinatorial/games/${aliceSavedGameId}`,
        {
          method: 'DELETE',
          headers: userBHeaders,
        }
      );
      expect(bobDeleteAliceGame.status).toBe(403);
    });
  });
});
