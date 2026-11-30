/**
 * SUÍTE DE TESTES — CONFERÊNCIA DE RESULTADOS EM "MEUS JOGOS"
 * (Base Oficial CAIXA #1..#3080 + Conferência Manual Isolada #3081+)
 *
 * Cobre integralmente:
 * 1. Domínio determinístico (`evaluateSavedTicket`):
 *    - PENDING_DRAW, NO_PRIZE (0, 1, 2, 3 acertos), QUADRA (4), QUINA (5), SENA (6).
 *    - Prioridade absoluta da base oficial CAIXA sobre entradas manuais.
 *    - Rejeição estrita de entradas inválidas (duplicatas, <1, >60, quantidade != 6, não-inteiros).
 * 2. API HTTP & Isolamento por UID (`msia_tok`):
 *    - HTTP 401 sem autenticação, HTTP 403 em spoofing `x-user-id`, rejeição de `local-default-user`.
 *    - Conferência contra concurso oficial (#3080) e conferência manual isolada (#3081).
 *    - Isolamento rigoroso entre Usuário A e Usuário B (sorteio manual de A nunca afeta B).
 *    - Proteção da base oficial contra sobrescrita manual (`contestNumber <= 3080` bloqueado).
 * 3. Persistência HMAC-SHA256 e Detecção de Adulteração em Disco (`MANUAL_DRAW_PERSISTENCE_TAMPERED`).
 * 4. Prova de Não Contaminação da Base Oficial Congelada (3.080 concursos + SHA-256 exato).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { ManualDrawPersistenceRepository } from './data/combinatorial/ManualDrawPersistenceRepository';
import {
  evaluateSavedTicket,
  OfficialContestRecord,
  validateSixDistinctLotteryNumbers,
} from './domain/combinatorial/TicketResultChecker';

const OFFICIAL_CACHE_SHA256 =
  'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a';
const TEST_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');

describe('TicketResultChecker — Domínio Determinístico (Base Oficial + Manual Isolada)', () => {
  const sampleOfficialContests: readonly OfficialContestRecord[] = [
    {
      contestNumber: 3080,
      drawDate: '2026-11-01',
      drawnNumbers: [4, 15, 22, 37, 48, 59],
    },
    {
      contestNumber: 1500,
      drawDate: '2013-06-05',
      drawnNumbers: [10, 18, 31, 43, 57, 59],
    },
  ];

  it('retorna PENDING_DRAW quando o concurso não existe na base oficial nem em conferência manual', () => {
    const result = evaluateSavedTicket([1, 2, 3, 4, 5, 6], 3081, sampleOfficialContests);
    expect(result.status).toBe('PENDING_DRAW');
    expect(result.source).toBeNull();
    expect(result.prizeTier).toBeNull();
    expect(result.hitsCount).toBe(0);
    expect(result.matchedNumbers).toEqual([]);
    expect(result.statusLabel).toBe('Aguardando Sorteio (#3081)');
  });

  it('classifica corretamente 0, 1, 2 e 3 acertos como NO_PRIZE contra base oficial', () => {
    const cases: Array<{ ticket: number[]; expectedHits: number; expectedMatched: number[] }> = [
      { ticket: [1, 2, 3, 5, 6, 7], expectedHits: 0, expectedMatched: [] },
      { ticket: [4, 2, 3, 5, 6, 7], expectedHits: 1, expectedMatched: [4] },
      { ticket: [4, 15, 3, 5, 6, 7], expectedHits: 2, expectedMatched: [4, 15] },
      { ticket: [59, 4, 15, 5, 6, 7], expectedHits: 3, expectedMatched: [4, 15, 59] },
    ];

    for (const tc of cases) {
      const res = evaluateSavedTicket(tc.ticket, 3080, sampleOfficialContests);
      expect(res.status).toBe('CHECKED');
      expect(res.source).toBe('OFFICIAL_CAIXA_VERIFIED');
      expect(res.sourceLabel).toBe('Base Oficial CAIXA');
      expect(res.prizeTier).toBe('NO_PRIZE');
      expect(res.hitsCount).toBe(tc.expectedHits);
      expect(res.matchedNumbers).toEqual(tc.expectedMatched);
    }
  });

  it('classifica corretamente QUADRA (4), QUINA (5) e SENA (6) com interseção ordenada', () => {
    const quadra = evaluateSavedTicket([4, 15, 22, 37, 1, 2], 3080, sampleOfficialContests);
    expect(quadra.status).toBe('CHECKED');
    expect(quadra.hitsCount).toBe(4);
    expect(quadra.prizeTier).toBe('QUADRA');
    expect(quadra.statusLabel).toBe('Quadra (4 acertos)');
    expect(quadra.matchedNumbers).toEqual([4, 15, 22, 37]);

    const quina = evaluateSavedTicket([59, 48, 37, 22, 15, 1], 3080, sampleOfficialContests);
    expect(quina.status).toBe('CHECKED');
    expect(quina.hitsCount).toBe(5);
    expect(quina.prizeTier).toBe('QUINA');
    expect(quina.statusLabel).toBe('Quina (5 acertos)');
    expect(quina.matchedNumbers).toEqual([15, 22, 37, 48, 59]);

    const sena = evaluateSavedTicket([59, 4, 48, 15, 37, 22], 3080, sampleOfficialContests);
    expect(sena.status).toBe('CHECKED');
    expect(sena.hitsCount).toBe(6);
    expect(sena.prizeTier).toBe('SENA');
    expect(sena.statusLabel).toBe('Sena (6 acertos)');
    expect(sena.matchedNumbers).toEqual([4, 15, 22, 37, 48, 59]);
  });

  it('prioriza SEMPRE a base oficial CAIXA mesmo se existir manualDraw com o mesmo concurso', () => {
    const res = evaluateSavedTicket(
      [1, 2, 3, 4, 5, 6],
      3080,
      sampleOfficialContests,
      {
        contestNumber: 3080,
        drawnNumbers: [1, 2, 3, 4, 5, 6],
        drawDate: '2026-11-01',
      }
    );
    expect(res.source).toBe('OFFICIAL_CAIXA_VERIFIED');
    expect(res.hitsCount).toBe(1); // apenas a dezena 04 coincide com [4, 15, 22, 37, 48, 59]
    expect(res.matchedNumbers).toEqual([4]);
    expect(res.prizeTier).toBe('NO_PRIZE');
  });

  it('utiliza manualDraw rotulado como UNOFFICIAL_MANUAL_USER_INPUT quando o concurso não está na base oficial', () => {
    const res = evaluateSavedTicket(
      [5, 12, 23, 34, 45, 56],
      3081,
      sampleOfficialContests,
      {
        contestNumber: 3081,
        drawnNumbers: [56, 45, 34, 23, 12, 5],
        drawDate: '2026-11-05',
      }
    );
    expect(res.status).toBe('CHECKED');
    expect(res.source).toBe('UNOFFICIAL_MANUAL_USER_INPUT');
    expect(res.sourceLabel).toBe('Conferência Manual (Não Oficial)');
    expect(res.hitsCount).toBe(6);
    expect(res.prizeTier).toBe('SENA');
    expect(res.drawDate).toBe('2026-11-05');
  });

  it('rejeita dezenas inválidas (duplicadas, fora de 1..60, quantidade != 6)', () => {
    expect(() => validateSixDistinctLotteryNumbers([1, 2, 3, 4, 5])).toThrow(/INVALID_DRAW_NUMBERS/);
    expect(() => validateSixDistinctLotteryNumbers([1, 2, 3, 4, 5, 6, 7])).toThrow(/INVALID_DRAW_NUMBERS/);
    expect(() => validateSixDistinctLotteryNumbers([1, 2, 3, 4, 5, 5])).toThrow(/INVALID_DRAW_NUMBERS/);
    expect(() => validateSixDistinctLotteryNumbers([0, 2, 3, 4, 5, 6])).toThrow(/INVALID_DRAW_NUMBERS/);
    expect(() => validateSixDistinctLotteryNumbers([1, 2, 3, 4, 5, 61])).toThrow(/INVALID_DRAW_NUMBERS/);
    expect(() =>
      evaluateSavedTicket([1, 2, 3, 4, 5, 6], 3081, sampleOfficialContests, {
        contestNumber: 3081,
        drawnNumbers: [10, 10, 20, 30, 40, 50],
      })
    ).toThrow(/INVALID_DRAW_NUMBERS/);
  });
});

describe('API HTTP Meus Jogos + Conferência Manual Isolada + HMAC + Integridade', () => {
  let previousHmacSecret: string | undefined;
  let server: http.Server;
  let baseUrl: string;
  let tempDir: string;
  let manualDrawsPath: string;
  let combinatorialPath: string;

  let tokenUserA: string;
  let tokenUserB: string;
  const userA = 'uid-ticket-checker-user-a';
  const userB = 'uid-ticket-checker-user-b';

  let historyTotalContestsBefore = 0;

  async function apiJson(
    method: string,
    urlPath: string,
    options: {
      readonly token?: string;
      readonly headers?: Record<string, string>;
      readonly body?: Record<string, unknown>;
    } = {}
  ): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers ?? {}),
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { raw: text };
    }
    return { status: res.status, body: parsed };
  }

  beforeAll(async () => {
    previousHmacSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET = TEST_HMAC_SECRET;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-ticket-checker-'));
    combinatorialPath = path.join(tempDir, 'combinatorial.json');
    manualDrawsPath = path.join(tempDir, 'manual_draws.json');

    const bundle = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: combinatorialPath,
      manualDrawsStorageFilePath: manualDrawsPath,
    });
    historyTotalContestsBefore = bundle.historyStore.getSummaryResponse().totalContests;

    tokenUserA = CombinatorialAuthGuard.issueServerSignedToken(userA);
    tokenUserB = CombinatorialAuthGuard.issueServerSignedToken(userB);

    await new Promise<void>((resolve) => {
      server = bundle.app.listen(0, '127.0.0.1', () => {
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
    if (previousHmacSecret === undefined) {
      delete process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    } else {
      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = previousHmacSecret;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('bloqueia acesso sem autenticação (HTTP 401), spoofing x-user-id (HTTP 403) e local-default-user', async () => {
    const unauthCheck = await apiJson('GET', '/api/combinatorial/my-games/check');
    expect(unauthCheck.status).toBe(401);

    const unauthManual = await apiJson('POST', '/api/combinatorial/manual-draws', {
      body: { contestNumber: 3081, drawnNumbers: [1, 2, 3, 4, 5, 6] },
    });
    expect(unauthManual.status).toBe(401);

    const spoofed = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserA,
      headers: { 'x-user-id': userB },
    });
    expect(spoofed.status).toBe(403);
    expect(String(spoofed.body.error)).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');

    const localDefaultSpoof = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserA,
      headers: { 'x-user-id': 'local-default-user' },
    });
    expect(localDefaultSpoof.status).toBe(403);
  });

  it('valida estritamente POST /api/combinatorial/manual-draws e impede sobrescrita de concursos oficiais (#1..#3080)', async () => {
    // Tentativa de sobrescrever concurso oficial #3080
    const overwriteOfficial = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: { contestNumber: 3080, drawnNumbers: [1, 2, 3, 4, 5, 6] },
    });
    expect(overwriteOfficial.status).toBe(400);
    expect(String(overwriteOfficial.body.error)).toContain('MANUAL_DRAW_OFFICIAL_CONTEST_PROTECTED');

    // Duplicatas
    const duplicateNums = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: { contestNumber: 3081, drawnNumbers: [10, 10, 20, 30, 40, 50] },
    });
    expect(duplicateNums.status).toBe(400);

    // Fora de faixa [1, 60]
    const outOfRange = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: { contestNumber: 3081, drawnNumbers: [1, 2, 3, 4, 5, 61] },
    });
    expect(outOfRange.status).toBe(400);

    // Quantidade inválida
    const wrongLength = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: { contestNumber: 3081, drawnNumbers: [1, 2, 3, 4, 5] },
    });
    expect(wrongLength.status).toBe(400);

    // Campo proibido
    const forbiddenField = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: {
        contestNumber: 3081,
        drawnNumbers: [1, 2, 3, 4, 5, 6],
        overrideHistory: true,
      },
    });
    expect(forbiddenField.status).toBe(400);
  });

  it('executa fluxo completo: PENDING_DRAW -> conferência oficial #3080 -> conferência manual #3081 (SENA) com isolamento estrito por UID', async () => {
    // 1. Usuário A gera e salva 2 jogos para #3081
    const genA = await apiJson('POST', '/api/combinatorial/generate', {
      token: tokenUserA,
      body: {
        contestNumber: 3081,
        strategy: 'EQUILIBRADA',
        requestedGamesCount: 2,
        generationSeed: 'seed-ticket-checker-user-a',
      },
    });
    expect(genA.status).toBe(200);
    const generationIdA = String(genA.body.generationId);

    const saveA = await apiJson('POST', '/api/combinatorial/games', {
      token: tokenUserA,
      body: {
        generationId: generationIdA,
        selectedGameIndices: [1, 2],
      },
    });
    expect(saveA.status).toBe(201);

    // 2. Usuário B gera e salva 1 jogo para #3081
    const genB = await apiJson('POST', '/api/combinatorial/generate', {
      token: tokenUserB,
      body: {
        contestNumber: 3081,
        strategy: 'MISTA',
        requestedGamesCount: 1,
        generationSeed: 'seed-ticket-checker-user-b',
      },
    });
    expect(genB.status).toBe(200);
    const saveB = await apiJson('POST', '/api/combinatorial/games', {
      token: tokenUserB,
      body: {
        generationId: String(genB.body.generationId),
        selectedGameIndices: [1],
      },
    });
    expect(saveB.status).toBe(201);

    // 3. Antes da conferência manual, ambos recebem PENDING_DRAW em /my-games/check
    const pendingA = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserA,
    });
    expect(pendingA.status).toBe(200);
    const itemsPendingA = pendingA.body.items as Array<{
      game: { numbers: number[] };
      checkResult: { status: string; source: string | null; statusLabel: string };
    }>;
    expect(itemsPendingA).toHaveLength(2);
    expect(itemsPendingA[0].checkResult.status).toBe('PENDING_DRAW');
    expect(itemsPendingA[0].checkResult.source).toBeNull();
    expect(itemsPendingA[0].checkResult.statusLabel).toBe('Aguardando Sorteio (#3081)');

    // 4. Usuário A confere os jogos salvos contra o concurso oficial #3080 (Base Oficial CAIXA)
    const officialCheckA = await apiJson(
      'GET',
      '/api/combinatorial/my-games/check?checkAgainstContestNumber=3080',
      { token: tokenUserA }
    );
    expect(officialCheckA.status).toBe(200);
    const itemsOfficialA = officialCheckA.body.items as Array<{
      checkResult: {
        status: string;
        source: string;
        evaluatedContestNumber: number;
        isHistoricalSimulation: boolean;
      };
    }>;
    expect(itemsOfficialA[0].checkResult.status).toBe('CHECKED');
    expect(itemsOfficialA[0].checkResult.source).toBe('OFFICIAL_CAIXA_VERIFIED');
    expect(itemsOfficialA[0].checkResult.evaluatedContestNumber).toBe(3080);
    expect(itemsOfficialA[0].checkResult.isHistoricalSimulation).toBe(true);

    // 5. Usuário A registra conferência manual para #3081 exatamente com as 6 dezenas do seu Jogo #1
    const winningNumbers = itemsPendingA[0].game.numbers;
    const postManualA = await apiJson('POST', '/api/combinatorial/manual-draws', {
      token: tokenUserA,
      body: {
        contestNumber: 3081,
        drawnNumbers: winningNumbers,
        drawDate: '2026-11-05',
      },
    });
    expect(postManualA.status).toBe(201);

    // 6. Usuário A consulta /my-games/check -> Jogo #1 agora é SENA (6 acertos) sob UNOFFICIAL_MANUAL_USER_INPUT
    const manualCheckA = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserA,
    });
    expect(manualCheckA.status).toBe(200);
    const itemsManualA = manualCheckA.body.items as Array<{
      checkResult: {
        status: string;
        source: string;
        prizeTier: string;
        hitsCount: number;
        matchedNumbers: number[];
      };
    }>;
    expect(itemsManualA[0].checkResult.status).toBe('CHECKED');
    expect(itemsManualA[0].checkResult.source).toBe('UNOFFICIAL_MANUAL_USER_INPUT');
    expect(itemsManualA[0].checkResult.prizeTier).toBe('SENA');
    expect(itemsManualA[0].checkResult.hitsCount).toBe(6);
    expect(itemsManualA[0].checkResult.matchedNumbers).toEqual([...winningNumbers].sort((a, b) => a - b));

    // 7. ISOLAMENTO ESTRITO POR UID: Usuário B NÃO vê a conferência manual de Usuário A!
    const checkUserB = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserB,
    });
    expect(checkUserB.status).toBe(200);
    const itemsB = checkUserB.body.items as Array<{
      checkResult: { status: string; source: string | null };
    }>;
    expect(itemsB).toHaveLength(1);
    expect(itemsB[0].checkResult.status).toBe('PENDING_DRAW');
    expect(itemsB[0].checkResult.source).toBeNull();
    expect(checkUserB.body.manualDraws).toEqual([]);

    // 8. Usuário B não consegue deletar a conferência manual de Usuário A (404 isolado)
    const crossDelete = await apiJson('DELETE', '/api/combinatorial/manual-draws/3081', {
      token: tokenUserB,
    });
    expect(crossDelete.status).toBe(404);

    // 9. Persistência assinada com HMAC-SHA256 em disco detecta adulteração imediatamente
    expect(fs.existsSync(manualDrawsPath)).toBe(true);
    const rawStoreJson = fs.readFileSync(manualDrawsPath, 'utf8');
    const tamperedPath = path.join(tempDir, 'manual_draws_tampered.json');
    const parsedStore = JSON.parse(rawStoreJson) as {
      records: Array<{ drawnNumbers: number[] }>;
    };
    parsedStore.records[0].drawnNumbers[0] = parsedStore.records[0].drawnNumbers[0] === 60 ? 59 : 60;
    fs.writeFileSync(tamperedPath, JSON.stringify(parsedStore, null, 2), 'utf8');

    expect(
      () => new ManualDrawPersistenceRepository({ storageFilePath: tamperedPath })
    ).toThrow(/MANUAL_DRAW_PERSISTENCE_TAMPERED/);

    // 10. Usuário A remove sua conferência manual e volta a PENDING_DRAW
    const delA = await apiJson('DELETE', '/api/combinatorial/manual-draws/3081', {
      token: tokenUserA,
    });
    expect(delA.status).toBe(200);
    const afterDelA = await apiJson('GET', '/api/combinatorial/my-games/check', {
      token: tokenUserA,
    });
    const itemsAfterDelA = afterDelA.body.items as Array<{
      checkResult: { status: string };
    }>;
    expect(itemsAfterDelA[0].checkResult.status).toBe('PENDING_DRAW');
  });

  it('preserva intacta a base oficial congelada (3.080 concursos e SHA-256 inalterado)', async () => {
    const summaryRes = await apiJson('GET', '/api/lottery/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.totalContests).toBe(3080);
    expect(historyTotalContestsBefore).toBe(3080);

    const cachePath = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');
    const actualHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(cachePath))
      .digest('hex');
    expect(actualHash).toBe(OFFICIAL_CACHE_SHA256);
  });
});
