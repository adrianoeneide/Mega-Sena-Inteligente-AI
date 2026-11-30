/**
 * MÓDULO DE AUDITORIA COMPLEMENTAR — FASE 5.1
 * Identificador: MEGASENA_FASE_5_1_SECURITY_PERSISTENCE_AND_ANDROID_VERIFICATION
 *
 * Cobertura integral da Auditoria Complementar da Fase 5.1:
 * - Seção 1: Preservação inalterada dos jogos e hashes gerados na Fase 5 (EQUILIBRADA, MISTA e DIVERSIFICADA).
 * - Seção 2: Auditoria de Autenticação Real (HMAC-SHA256 Bearer token validado no servidor) e Isolamento entre Usuários (8 cenários obrigatórios).
 * - Seção 3: Auditoria de Persistência Durável (recuperação após reinício de serviço, separação entre geração temporária e jogos salvos, idempotência, prevenção contra sobrescrita e integridade SHA-256 por registro).
 * - Seção 4: Auditoria de Integridade do Resultado (detecção de adulteração em qualquer jogo, dezena ou parâmetro relevante via verifyResultIntegrity).
 * - Seção 6: Revalidação Combinatória (erro explícito sem relaxamento silencioso de filtros e métricas separadas de cobertura de dezenas, pares e trincas).
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { GameGenerationService } from './application/combinatorial/GameGenerationService';
import { StrategyType } from './core/AppConfig';
import { CombinatorialPersistenceRepository } from './data/combinatorial/CombinatorialPersistenceRepository';
import { CombinatorialGameEngine } from './domain/combinatorial/CombinatorialGameEngine';
import { GameGenerationResult } from './domain/combinatorial/CombinatorialModels';
import { GameBudgetValidator } from './domain/combinatorial/GameBudgetValidator';
import { GameDiversityEvaluator } from './domain/combinatorial/GameDiversityEvaluator';
import { StatisticalAnalysisSnapshot } from './domain/statistics/StatisticalModels';

describe('FASE 5.1 — Auditoria Complementar: Segurança, Persistência, Integridade e Revalidação (MEGASENA_FASE_5_1_SECURITY_PERSISTENCE_AND_ANDROID_VERIFICATION)', () => {
  let server: http.Server;
  let baseUrl: string;
  let officialSnapshot: StatisticalAnalysisSnapshot;
  let tempDir: string;
  let durableStoragePath: string;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megasena-fase5-1-audit-'));
    durableStoragePath = path.join(tempDir, 'combinatorial_audit_store.json');

    const { app, statisticalService } = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: durableStoragePath,
    });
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
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // ============================================================================
  // SEÇÃO 1: PRESERVAÇÃO DOS JOGOS E HASHES GERADOS NA FASE 5
  // ============================================================================
  describe('Seção 1 — Preservação Inalterada dos Jogos Gerados na Fase 5', () => {
    it('preserva bit a bit os 3 lotes oficiais homologados na Fase 5 (EQUILIBRADA, MISTA e DIVERSIFICADA)', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const fixedTimestamp = '2026-11-08T12:00:00.000Z';

      const eq = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: fixedTimestamp,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-fase5-auditavel-01',
        },
      });
      expect(eq.generationId).toBe('gen-v5-c3081-97ed90a2911e');
      expect(eq.resultIntegrityHash).toBe(
        '97ed90a2911ed80354fe985d8abf97e4b63f76ad46fad30bfefb7dbd4d140d41'
      );
      expect(eq.games.map((g) => g.canonicalKey)).toEqual([
        '11-29-32-43-46-51',
        '02-27-29-34-39-42',
        '03-06-24-29-32-42',
        '01-10-15-16-34-48',
        '12-29-36-37-42-51',
      ]);

      const mista = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: fixedTimestamp,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.MISTA,
          requestedGamesCount: 5,
          generationSeed: 'seed-fase5-auditavel-01',
        },
      });
      expect(mista.generationId).toBe('gen-v5-c3081-03321b5551c0');
      expect(mista.resultIntegrityHash).toBe(
        '03321b5551c07de5a909fca66c17035f7ac2369d9a76bf84ca31d9ba081a36af'
      );
      expect(mista.games.map((g) => g.canonicalKey)).toEqual([
        '21-27-35-38-44-49',
        '17-28-35-38-50-54',
        '17-26-30-41-54-58',
        '04-08-17-47-56-58',
        '14-18-22-35-43-54',
      ]);

      const div = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: fixedTimestamp,
        request: {
          contestNumber: 3081,
          strategy: StrategyType.DIVERSIFICADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-fase5-auditavel-01',
        },
      });
      expect(div.generationId).toBe('gen-v5-c3081-ed3cde29a828');
      expect(div.resultIntegrityHash).toBe(
        'ed3cde29a828212d4b5107a0d5124f2beb7a74847e076cecbe3d5e0c61a56760'
      );
      expect(div.games.map((g) => g.canonicalKey)).toEqual([
        '08-12-29-33-41-58',
        '09-11-24-31-42-53',
        '01-10-19-22-37-57',
        '04-13-30-39-50-51',
        '06-15-21-32-49-52',
      ]);
    });
  });

  // ============================================================================
  // SEÇÃO 2: AUDITORIA DE AUTENTICAÇÃO E ISOLAMENTO DE USUÁRIOS (8 CENÁRIOS)
  // ============================================================================
  describe('Seção 2 — Auditoria de Autenticação Real Validada no Servidor e Isolamento (8 Cenários)', () => {
    const tokenUserA = CombinatorialAuthGuard.issueServerSignedToken('audit-user-A');
    const tokenUserB = CombinatorialAuthGuard.issueServerSignedToken('audit-user-B');
    let userAGenerationId = '';
    let userASavedGameId = '';
    let userBGenerationId = '';
    let userBSavedGameId = '';

    it('Cenário 1: Usuário A autenticado gera, salva e acessa seus próprios jogos com token validado no servidor', async () => {
      const headersA = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenUserA}`,
      };

      const genRes = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 2,
          generationSeed: 'audit-user-a-seed',
        }),
      });
      expect(genRes.status).toBe(200);
      const genData = (await genRes.json()) as GameGenerationResult;
      userAGenerationId = genData.generationId;

      const saveRes = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          generationId: userAGenerationId,
          selectedGameIndices: [1, 2],
        }),
      });
      expect(saveRes.status).toBe(201);
      const saveData = await saveRes.json();
      expect(saveData.savedCount).toBe(2);
      userASavedGameId = saveData.savedRecords[0].id;

      const listRes = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: headersA,
      });
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.userId).toBe('audit-user-A');
      expect(listData.totalSavedGames).toBe(2);
    });

    it('Cenário 2: Usuário B autenticado gera, salva e acessa seus próprios jogos de forma totalmente isolada de A', async () => {
      const headersB = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenUserB}`,
      };

      const genRes = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({
          contestNumber: 3081,
          strategy: StrategyType.MISTA,
          requestedGamesCount: 1,
          generationSeed: 'audit-user-b-seed',
        }),
      });
      expect(genRes.status).toBe(200);
      const genData = (await genRes.json()) as GameGenerationResult;
      userBGenerationId = genData.generationId;

      const saveRes = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({
          generationId: userBGenerationId,
          selectedGameIndices: [1],
        }),
      });
      expect(saveRes.status).toBe(201);
      const saveData = await saveRes.json();
      expect(saveData.savedCount).toBe(1);
      userBSavedGameId = saveData.savedRecords[0].id;

      const listRes = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: headersB,
      });
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.userId).toBe('audit-user-B');
      expect(listData.totalSavedGames).toBe(1);
      expect(listData.items[0].id).toBe(userBSavedGameId);
    });

    it('Cenário 3: Usuário A tentando acessar geração ou salvar a partir de geração de B recebe HTTP 403', async () => {
      const headersA = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenUserA}`,
      };

      const readBGenRes = await fetch(
        `${baseUrl}/api/combinatorial/generations/${userBGenerationId}`,
        { headers: headersA }
      );
      expect(readBGenRes.status).toBe(403);

      const saveFromBGenRes = await fetch(`${baseUrl}/api/combinatorial/games`, {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          generationId: userBGenerationId,
          selectedGameIndices: [1],
        }),
      });
      expect(saveFromBGenRes.status).toBe(403);
    });

    it('Cenário 4: Usuário A tentando alterar (PATCH) jogos de B recebe HTTP 403 e o registro de B permanece intacto', async () => {
      const headersA = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenUserA}`,
      };

      const patchRes = await fetch(`${baseUrl}/api/combinatorial/games/${userBSavedGameId}`, {
        method: 'PATCH',
        headers: headersA,
        body: JSON.stringify({ isManuallySelected: false, status: 'SELECTED_DRAFT' }),
      });
      expect(patchRes.status).toBe(403);

      // Confirma que o jogo de B não foi modificado
      const listB = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      const dataB = await listB.json();
      expect(dataB.items[0].isManuallySelected).toBe(true);
      expect(dataB.items[0].status).toBe('CONFIRMED_SAVED');
    });

    it('Cenário 5: Usuário A tentando excluir (DELETE) jogos de B recebe HTTP 403 e o jogo de B não é removido', async () => {
      const headersA = {
        Authorization: `Bearer ${tokenUserA}`,
      };

      const delRes = await fetch(`${baseUrl}/api/combinatorial/games/${userBSavedGameId}`, {
        method: 'DELETE',
        headers: headersA,
      });
      expect(delRes.status).toBe(403);

      const listB = await fetch(`${baseUrl}/api/combinatorial/games?contestNumber=3081`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      const dataB = await listB.json();
      expect(dataB.totalSavedGames).toBe(1);
    });

    it('Cenário 6: Usuário não autenticado (sem Authorization: Bearer) é bloqueado com HTTP 401 em todas as rotas /api/combinatorial/*', async () => {
      const r1 = await fetch(`${baseUrl}/api/combinatorial/config`);
      expect(r1.status).toBe(401);

      const r2 = await fetch(`${baseUrl}/api/combinatorial/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategy: StrategyType.EQUILIBRADA }),
      });
      expect(r2.status).toBe(401);

      const r3 = await fetch(`${baseUrl}/api/combinatorial/games`);
      expect(r3.status).toBe(401);

      const r4 = await fetch(`${baseUrl}/api/combinatorial/games/${userASavedGameId}`, {
        method: 'DELETE',
      });
      expect(r4.status).toBe(401);
    });

    it('Cenário 7: Token inválido, adulterado na assinatura HMAC-SHA256 ou expirado é rejeitado com HTTP 401', async () => {
      // Token com assinatura HMAC adulterada
      const tamperedToken = `${tokenUserA.slice(0, -4)}ffff`;
      const resTampered = await fetch(`${baseUrl}/api/combinatorial/games`, {
        headers: { Authorization: `Bearer ${tamperedToken}` },
      });
      expect(resTampered.status).toBe(401);
      const bodyTampered = await resTampered.json();
      expect(bodyTampered.error).toContain('AUTH_INVALID_TOKEN');

      // Token malformado
      const resMalformed = await fetch(`${baseUrl}/api/combinatorial/config`, {
        headers: { Authorization: 'Bearer token-invalido-forjado' },
      });
      expect(resMalformed.status).toBe(401);

      // Token expirado
      const expiredToken = CombinatorialAuthGuard.issueServerSignedToken(
        'audit-user-A',
        60_000,
        Date.now() - 120_000
      );
      const resExpired = await fetch(`${baseUrl}/api/combinatorial/games`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      expect(resExpired.status).toBe(401);
    });

    it('Cenário 8: Tentativa de falsificação de x-user-id (enviando x-user-id sem token ou divergente do token autenticado) é bloqueada', async () => {
      // 8a. Enviando apenas x-user-id: audit-user-B sem Authorization Bearer -> HTTP 401
      const spoofNoToken = await fetch(`${baseUrl}/api/combinatorial/games`, {
        headers: { 'x-user-id': 'audit-user-B' },
      });
      expect(spoofNoToken.status).toBe(401);

      // 8b. Enviando token válido de Usuário A mas tentando injetar x-user-id: audit-user-B -> HTTP 403 SECURITY_USER_ID_SPOOFING_DETECTED
      const spoofWithAToken = await fetch(`${baseUrl}/api/combinatorial/games`, {
        headers: {
          Authorization: `Bearer ${tokenUserA}`,
          'x-user-id': 'audit-user-B',
        },
      });
      expect(spoofWithAToken.status).toBe(403);
      const spoofPayload = await spoofWithAToken.json();
      expect(spoofPayload.error).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');
    });
  });

  // ============================================================================
  // SEÇÃO 3: AUDITORIA DE PERSISTÊNCIA DURÁVEL E RECUPERAÇÃO APÓS REINÍCIO
  // ============================================================================
  describe('Seção 3 — Auditoria de Persistência Durável, Recuperação, Idempotência e Integridade', () => {
    it('comprova persistência em arquivo durável, recuperação integral após reinício do serviço, separação entre geração temporária e jogos salvos, idempotência e integridade SHA-256 por registro', () => {
      const storageFile = path.join(tempDir, 'restart_recovery_test.json');
      const { statisticalService } = createLotteryExpressApp();

      // Instância 1 do serviço (antes do reinício)
      const repoInstance1 = new CombinatorialPersistenceRepository({
        targetContestNumber: 3081,
        storageFilePath: storageFile,
      });
      const serviceInstance1 = new GameGenerationService(statisticalService, repoInstance1);

      // Configura orçamento personalizado para user-persist-01 (R$ 48,00 = 4800 centavos -> 8 jogos)
      serviceInstance1.updateBudgetConfig('user-persist-01', {
        contestNumber: 3081,
        budgetCents: 4800,
        unitBetPriceCents: 600,
      });

      // Gera 4 jogos temporários (apenas 2 serão salvos)
      const genResult = serviceInstance1.generateGames('user-persist-01', {
        contestNumber: 3081,
        strategy: StrategyType.EQUILIBRADA,
        requestedGamesCount: 4,
        generationSeed: 'durable-persistence-seed-01',
      });
      expect(genResult.generatedGamesCount).toBe(4);

      // Antes de salvar: "Meus Jogos" está separado da geração temporária (0 jogos salvos)
      const beforeSave = serviceInstance1.listSavedGames('user-persist-01', 3081);
      expect(beforeSave.totalSavedGames).toBe(0);

      // Salva apenas os jogos #1 e #3 com chave de idempotência
      const save1 = serviceInstance1.saveGamesFromGeneration('user-persist-01', {
        generationId: genResult.generationId,
        selectedGameIndices: [1, 3],
        idempotencyKey: 'idem-save-batch-001',
      });
      expect(save1.savedCount).toBe(2);
      expect(save1.idempotentReplay).toBe(false);
      expect(save1.savedRecords[0].recordIntegrityHash).toMatch(/^[a-f0-9]{64}$/);
      expect(
        CombinatorialPersistenceRepository.verifySavedRecordIntegrity(save1.savedRecords[0])
      ).toBe(true);

      // Repetição idempotente da mesma operação não duplica registros nem cobra novamente o orçamento
      const saveReplay = serviceInstance1.saveGamesFromGeneration('user-persist-01', {
        generationId: genResult.generationId,
        selectedGameIndices: [1, 3],
        idempotencyKey: 'idem-save-batch-001',
      });
      expect(saveReplay.idempotentReplay).toBe(true);
      expect(saveReplay.updatedPortfolio.totalSavedGames).toBe(2);
      expect(saveReplay.updatedPortfolio.totalCommittedCents).toBe(1200);

      // Simula REINÍCIO DO SERVIÇO criando uma nova instância de repositório apontando para o mesmo arquivo em disco
      expect(fs.existsSync(storageFile)).toBe(true);
      const repoInstanceAfterRestart = new CombinatorialPersistenceRepository({
        targetContestNumber: 3081,
        storageFilePath: storageFile,
      });
      const serviceAfterRestart = new GameGenerationService(
        statisticalService,
        repoInstanceAfterRestart
      );

      // Verifica recuperação integral após reinício
      const recoveredPortfolio = serviceAfterRestart.listSavedGames('user-persist-01', 3081);
      expect(recoveredPortfolio.totalSavedGames).toBe(2);
      expect(recoveredPortfolio.budgetConfig.budgetCents).toBe(4800);
      expect(recoveredPortfolio.totalCommittedCents).toBe(1200);
      expect(recoveredPortfolio.remainingBalanceCents).toBe(3600);
      expect(recoveredPortfolio.items.map((i) => i.game.canonicalKey)).toEqual(
        save1.savedRecords.map((r) => r.game.canonicalKey)
      );

      // Verifica que os 2 jogos temporários não selecionados (#2 e #4) permaneceram restritos ao lote temporário da sessão anterior e nunca foram misturados aos jogos salvos persistidos
      const sessionGenerationBeforeRestart = serviceInstance1.getGenerationById(
        'user-persist-01',
        genResult.generationId
      );
      expect(sessionGenerationBeforeRestart.games).toHaveLength(4);
      expect(recoveredPortfolio.items).toHaveLength(2);
      expect(() =>
        serviceAfterRestart.getGenerationById('user-persist-01', genResult.generationId)
      ).toThrow(/GENERATION_NOT_FOUND/);

      // Detecta adulteração física no arquivo persistido (proteção de integridade SHA-256)
      const rawDiskJson = JSON.parse(fs.readFileSync(storageFile, 'utf8'));
      rawDiskJson.savedGames[0].record.unitCostCents = 100; // Adulteração indevida no disco
      fs.writeFileSync(storageFile, JSON.stringify(rawDiskJson, null, 2), 'utf8');

      expect(() =>
        new CombinatorialPersistenceRepository({
          targetContestNumber: 3081,
          storageFilePath: storageFile,
        })
      ).toThrow(/PERSISTENCE_RECORD_INTEGRITY_VIOLATION/);
    });
  });

  // ============================================================================
  // SEÇÃO 4: AUDITORIA DE INTEGRIDADE (resultIntegrityHash)
  // ============================================================================
  describe('Seção 4 — Auditoria de Integridade do Resultado (resultIntegrityHash)', () => {
    it('valida resultado íntegro e detecta imediatamente qualquer alteração em dezenas, jogos, composição, soma, paridade, faixas, custo ou metadados', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const authentic = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: '2026-11-08T12:00:00.000Z',
        request: {
          contestNumber: 3081,
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-fase5-auditavel-01',
        },
      });

      const validReport = CombinatorialGameEngine.verifyResultIntegrity(authentic);
      expect(validReport.isValid).toBe(true);
      expect(validReport.tamperedFields).toHaveLength(0);
      expect(validReport.computedHash).toBe(authentic.resultIntegrityHash);

      // 1. Adulterar uma dezena do Jogo #1 (sem alterar o resto)
      const tamperedNumber: GameGenerationResult = {
        ...authentic,
        games: authentic.games.map((g, idx) =>
          idx === 0 ? { ...g, numbers: [10, 16, 24, 39, 43, 50] } : g
        ),
      };
      const report1 = CombinatorialGameEngine.verifyResultIntegrity(tamperedNumber);
      expect(report1.isValid).toBe(false);
      expect(report1.tamperedFields).toContain('games[0].canonicalKey');

      // 2. Adulterar a chave canônica e dezenas do Jogo #2 mantendo estrutura válida, mas divergindo do resultIntegrityHash
      const tamperedGame2: GameGenerationResult = {
        ...authentic,
        games: authentic.games.map((g, idx) =>
          idx === 1
            ? {
                ...g,
                numbers: [11, 27, 35, 38, 42, 52],
                formattedNumbers: ['11', '27', '35', '38', '42', '52'],
                canonicalKey: '11-27-35-38-42-52',
                sumOfNumbers: 205,
              }
            : g
        ),
      };
      const report2 = CombinatorialGameEngine.verifyResultIntegrity(tamperedGame2);
      expect(report2.isValid).toBe(false);
      expect(report2.tamperedFields).toContain('resultIntegrityHash');

      // 3. Adulterar parâmetro relevante (totalCostCents ou generationSeed)
      const tamperedCost: GameGenerationResult = {
        ...authentic,
        totalCostCents: 600,
      };
      const report3 = CombinatorialGameEngine.verifyResultIntegrity(tamperedCost);
      expect(report3.isValid).toBe(false);
      expect(report3.tamperedFields).toContain('totalCostCents');
      expect(report3.tamperedFields).toContain('resultIntegrityHash');

      const tamperedSeed: GameGenerationResult = {
        ...authentic,
        generationSeed: 'seed-adulterada',
      };
      const report4 = CombinatorialGameEngine.verifyResultIntegrity(tamperedSeed);
      expect(report4.isValid).toBe(false);
      expect(report4.tamperedFields).toContain('resultIntegrityHash');
    });
  });

  // ============================================================================
  // SEÇÃO 6: REVALIDAÇÃO COMBINATÓRIA E COBERTURA SEPARADA (DEZENAS, PARES E TRINCAS)
  // ============================================================================
  describe('Seção 6 — Revalidação Combinatória: Proibição de Relaxamento Silencioso e Cobertura Separada', () => {
    it('retorna erro explícito quando os filtros estruturais ou limites de interseção tornam a geração impossível (zero relaxamento silencioso)', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig({
        budgetCents: 7200,
        unitBetPriceCents: 600,
      });

      // 1. Filtro estrutural impossível: 6 dezenas pares distintas têm soma mínima 2+4+6+8+10+12 = 42 > 35
      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: officialSnapshot,
          budgetConfig,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.EQUILIBRADA,
            requestedGamesCount: 1,
            filters: {
              allowedEvenCounts: [6],
              minSum: 21,
              maxSum: 35,
            },
          },
        })
      ).toThrow(/COMBINATORIAL_IMPOSSIBLE_FILTERS/);

      // 2. Filtro estrutural impossível: exigir 6 faixas ocupadas com no máximo 1 dezena por faixa e soma >= 340 (máximo matemático = 10+20+30+40+50+60 = 210)
      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: officialSnapshot,
          budgetConfig,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.EQUILIBRADA,
            requestedGamesCount: 1,
            filters: {
              minOccupiedBands: 6,
              maxNumbersPerBand: 1,
              minSum: 340,
              maxSum: 345,
            },
          },
        })
      ).toThrow(/COMBINATORIAL_IMPOSSIBLE_FILTERS/);

      // 3. Limite de interseção impossível (Princípio da Casa dos Pombos: 11 jogos * 6 dezenas = 66 > 60 dezenas do universo, logo I(A,B) <= 0 é impossível)
      expect(() =>
        CombinatorialGameEngine.generateGames({
          snapshot: officialSnapshot,
          budgetConfig,
          request: {
            contestNumber: 3081,
            strategy: StrategyType.DIVERSIFICADA,
            requestedGamesCount: 11,
            filters: {
              maxSharedNumbersBetweenGames: 0,
            },
          },
        })
      ).toThrow(/COMBINATORIAL_INTERSECTION_LIMIT_IMPOSSIBLE/);
    });

    it('calcula separadamente a cobertura de dezenas (60), pares C(60,2)=1770 e trincas C(60,3)=34220 sem prometer aumento de probabilidade individual', () => {
      const budgetConfig = GameBudgetValidator.createContestBudgetConfig();
      const result = CombinatorialGameEngine.generateGames({
        snapshot: officialSnapshot,
        budgetConfig,
        fixedTimestampUtc: '2026-11-08T12:00:00.000Z',
        request: {
          contestNumber: 3081,
          strategy: StrategyType.DIVERSIFICADA,
          requestedGamesCount: 5,
          generationSeed: 'seed-fase5-auditavel-01',
        },
      });

      const cov = result.coverageMetrics;
      expect(cov).toBeDefined();
      expect(cov.totalUniverseNumbers).toBe(60);
      expect(cov.totalPossiblePairs).toBe(1770);
      expect(cov.totalPossibleTriplets).toBe(34220);

      // Na estratégia DIVERSIFICADA com 5 jogos disjuntos (interseção 0), temos:
      // - 30 dezenas distintas (50% de 60)
      // - 5 * C(6,2) = 5 * 15 = 75 pares distintos (4,24% de 1.770)
      // - 5 * C(6,3) = 5 * 20 = 100 trincas distintas (0,29% de 34.220)
      expect(cov.distinctNumbersCount).toBe(30);
      expect(cov.distinctNumbersRatioPercent).toBe(50);
      expect(cov.distinctPairsCount).toBe(75);
      expect(cov.distinctPairsRatioPercent).toBe(4.24);
      expect(cov.distinctTripletsCount).toBe(100);
      expect(cov.distinctTripletsRatioPercent).toBe(0.29);
      expect(cov.scientificCoverageNote).toContain('1 / 50.063.860');

      const directCov = GameDiversityEvaluator.computePortfolioCoverageMetrics(
        result.games.map((g) => g.numbers)
      );
      expect(directCov).toEqual(cov);
    });
  });
});
