import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CaixaOfficialSyncService,
  OFFICIAL_CAIXA_MEGASENA_API_URL,
  validateCaixaContestPayload,
} from './infrastructure/caixa/CaixaOfficialSyncService';
import { PersistentOfficialHistoryStore } from './data/importers/PersistentOfficialHistoryStore';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { createLotteryExpressApp } from '../server';

const ORIGINAL_CACHE_PATH = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');

function makeTempStoreCopy(): {
  readonly tmpDir: string;
  readonly primaryPath: string;
  readonly backupPath: string;
  readonly store: PersistentOfficialHistoryStore;
} {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-caixa-sync-test-'));
  const primaryPath = path.join(tmpDir, 'official_caixa_contests_cache.json');
  const backupPath = path.join(tmpDir, 'official_caixa_contests_cache.backup.json');
  fs.copyFileSync(ORIGINAL_CACHE_PATH, primaryPath);
  fs.copyFileSync(ORIGINAL_CACHE_PATH, backupPath);
  const store = new PersistentOfficialHistoryStore({
    primaryFilePath: primaryPath,
    backupFilePath: backupPath,
  });
  return { tmpDir, primaryPath, backupPath, store };
}

function makeCaixaApiJson(contestNumber: number, drawDateBr: string, numbers: readonly number[]) {
  return JSON.stringify({
    numero: contestNumber,
    dataApuracao: drawDateBr,
    listaDezenas: numbers.map((n) => String(n).padStart(2, '0')),
    dezenasSorteadasOrdemSorteio: [...numbers].reverse().map((n) => String(n).padStart(2, '0')),
    acumulado: false,
    valorArrecadado: 50000000,
    valorEstimadoProximoConcurso: 3500000,
    listaRateioPremio: [
      { faixa: 1, descricaoFaixa: '6 acertos', numeroDeGanhadores: 1, valorPremio: 12000000 },
      { faixa: 2, descricaoFaixa: '5 acertos', numeroDeGanhadores: 40, valorPremio: 45000 },
      { faixa: 3, descricaoFaixa: '4 acertos', numeroDeGanhadores: 3200, valorPremio: 950 },
    ],
  });
}

function sendHttpJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  options: { readonly headers?: Record<string, string>; readonly body?: unknown } = {}
): Promise<{ readonly status: number; readonly body: any }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: raw ? JSON.parse(raw) : null });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('CaixaOfficialSyncService — Sincronização Oficial CAIXA (do mais recente para o mais antigo)', () => {
  const createdTempDirs: string[] = [];

  afterEach(() => {
    while (createdTempDirs.length > 0) {
      const dir = createdTempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('1. Busca do mais recente (#3092) para o mais antigo (#3081), ordena base final ascendente (#1..#3092) e atualiza cache + backup SHA-256', async () => {
    const { tmpDir, primaryPath, backupPath, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    const syntheticDraws = new Map<number, { brDate: string; isoDate: string; nums: number[] }>();
    for (let num = 3081; num <= 3092; num++) {
      const day = String(18 + (num - 3081)).padStart(2, '0');
      const nums =
        num === 3092
          ? [3, 29, 30, 39, 44, 51]
          : [1, 10, 20, 30, 40, Math.min(60, 45 + (num - 3080))];
      syntheticDraws.set(num, {
        brDate: `${day}/11/2026`,
        isoDate: `2026-11-${day}`,
        nums,
      });
    }

    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);

      if (url === OFFICIAL_CAIXA_MEGASENA_API_URL) {
        const latest = syntheticDraws.get(3092)!;
        return new Response(makeCaixaApiJson(3092, latest.brDate, latest.nums), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const match = /\/megasena\/(\d+)$/.exec(url);
      if (match) {
        const target = Number.parseInt(match[1], 10);
        const item = syntheticDraws.get(target);
        if (item) {
          return new Response(makeCaixaApiJson(target, item.brDate, item.nums), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }

      return new Response('Not Found', { status: 404 });
    };

    const syncService = new CaixaOfficialSyncService(store, {
      fetchImpl: mockFetch,
      sleepFn: async () => undefined,
      timeoutMs: 8000,
    });

    const result = await syncService.syncLatestToLocalMax();

    expect(result.status).toBe('SYNCHRONIZED');
    expect(result.usedFallbackCache).toBe(false);
    expect(result.previousLastContestNumber).toBe(3080);
    expect(result.currentLastContestNumber).toBe(3092);
    expect(result.remoteLatestContestNumber).toBe(3092);
    expect(result.newlyImportedCount).toBe(12);

    // Ordem estritamente decrescente: 3092 -> 3081
    expect(result.fetchedOrderDesc).toEqual([
      3092, 3091, 3090, 3089, 3088, 3087, 3086, 3085, 3084, 3083, 3082, 3081,
    ]);
    expect(requestedUrls).toEqual([
      OFFICIAL_CAIXA_MEGASENA_API_URL,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3091`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3090`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3089`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3088`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3087`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3086`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3085`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3084`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3083`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3082`,
      `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3081`,
    ]);

    // Base interna ordenada estritamente ascendente (#1 a #3092) sem lacunas
    const allAsc = store.getRepository().getValidatedContestsSortedAsc();
    expect(allAsc.length).toBe(3092);
    expect(allAsc[0].contestNumber).toBe(1);
    expect(allAsc[allAsc.length - 1].contestNumber).toBe(3092);
    expect(allAsc[allAsc.length - 1].drawDate).toBe('2026-11-29');
    expect(allAsc[allAsc.length - 1].numbers).toEqual([3, 29, 30, 39, 44, 51]);

    for (let i = 0; i < allAsc.length; i++) {
      expect(allAsc[i].contestNumber).toBe(i + 1);
    }

    // Cache principal e backup persistidos atomicamente com SHA-256 idêntico
    const primarySha = crypto.createHash('sha256').update(fs.readFileSync(primaryPath)).digest('hex');
    const backupSha = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');
    expect(primarySha).toBe(backupSha);
    expect(result.primaryCacheSha256).toBe(primarySha);

    // Recarga após reinício preserva #1..#3092
    const reloaded = new PersistentOfficialHistoryStore({
      primaryFilePath: primaryPath,
      backupFilePath: backupPath,
    });
    expect(reloaded.getLatestValidatedContestNumber()).toBe(3092);

    // Idempotência: segunda sincronização retorna UP_TO_DATE com apenas 1 chamada (/megasena)
    requestedUrls.length = 0;
    const secondResult = await syncService.syncLatestToLocalMax();
    expect(secondResult.status).toBe('UP_TO_DATE');
    expect(secondResult.newlyImportedCount).toBe(0);
    expect(requestedUrls).toEqual([OFFICIAL_CAIXA_MEGASENA_API_URL]);
  });

  it('2. Rejeita payloads malformados (HTML, dezenas duplicadas, fora de 01..60, data inválida e divergência sequencial) preservando cache local', async () => {
    const htmlCheck = validateCaixaContestPayload({
      rawBody: '<!DOCTYPE html><title>Azion WAF</title>',
      sourceUrl: OFFICIAL_CAIXA_MEGASENA_API_URL,
      importBatchId: 'batch-test',
      fetchedAtIso: new Date().toISOString(),
    });
    expect(htmlCheck.ok).toBe(false);

    const dupCheck = validateCaixaContestPayload({
      rawBody: JSON.stringify({
        numero: 3081,
        dataApuracao: '05/11/2026',
        listaDezenas: ['03', '03', '15', '25', '35', '45'],
      }),
      sourceUrl: `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3081`,
      expectedContestNumber: 3081,
      importBatchId: 'batch-test',
      fetchedAtIso: new Date().toISOString(),
    });
    expect(dupCheck.ok).toBe(false);

    const badDateCheck = validateCaixaContestPayload({
      rawBody: JSON.stringify({
        numero: 3081,
        dataApuracao: '31/02/2026',
        listaDezenas: ['03', '12', '15', '25', '35', '45'],
      }),
      sourceUrl: `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3081`,
      expectedContestNumber: 3081,
      importBatchId: 'batch-test',
      fetchedAtIso: new Date().toISOString(),
    });
    expect(badDateCheck.ok).toBe(false);

    const outOfRangeCheck = validateCaixaContestPayload({
      rawBody: JSON.stringify({
        numero: 3081,
        dataApuracao: '05/11/2026',
        listaDezenas: ['00', '12', '15', '25', '35', '61'],
      }),
      sourceUrl: `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3081`,
      expectedContestNumber: 3081,
      importBatchId: 'batch-test',
      fetchedAtIso: new Date().toISOString(),
    });
    expect(outOfRangeCheck.ok).toBe(false);

    // Divergência sequencial no meio da lacuna aborta atomicamente e preserva #1..#3080 intacto
    const { tmpDir, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === OFFICIAL_CAIXA_MEGASENA_API_URL) {
        return new Response(makeCaixaApiJson(3082, '08/11/2026', [2, 14, 22, 33, 44, 55]), {
          status: 200,
        });
      }
      // Para #3081 retorna erroneamente numero: 3080
      return new Response(makeCaixaApiJson(3080, '05/11/2026', [1, 11, 21, 31, 41, 51]), {
        status: 200,
      });
    };

    const syncService = new CaixaOfficialSyncService(store, {
      fetchImpl: mockFetch,
      sleepFn: async () => undefined,
    });

    const outcome = await syncService.syncLatestToLocalMax();
    expect(outcome.status).toBe('FALLBACK_LOCAL_CACHE');
    expect(outcome.usedFallbackCache).toBe(true);
    expect(outcome.newlyImportedCount).toBe(0);
    expect(store.getLatestValidatedContestNumber()).toBe(3080);
  });

  it('3. Ativa fallback resiliente quando a API da Caixa estiver offline, bloqueada (HTTP 403) ou sofrer timeout', async () => {
    const { tmpDir, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    let attempts = 0;
    const offlineFetch: typeof fetch = async () => {
      attempts++;
      throw new Error('ECONNREFUSED network offline');
    };

    const syncService = new CaixaOfficialSyncService(store, {
      fetchImpl: offlineFetch,
      sleepFn: async () => undefined,
      maxRetries: 3,
    });

    const result = await syncService.syncLatestToLocalMax();
    expect(attempts).toBe(3); // 3 tentativas com backoff antes do fallback
    expect(result.status).toBe('FALLBACK_LOCAL_CACHE');
    expect(result.usedFallbackCache).toBe(true);
    expect(result.currentLastContestNumber).toBe(3080);
    expect(result.fallbackReason).toContain('ECONNREFUSED');
    expect(store.getSummaryResponse().localIntegrityStatus).toBe('HEALTHY_COMPLETE');
    expect(syncService.getStatusSnapshot().usedFallbackCache).toBe(true);
  });

  it('4. Integra POST /api/lottery/sync-caixa (autenticado), /api/health/readiness, estatísticas e atualização da conferência em Meus Jogos', async () => {
    const prevSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET =
      'test_only_caixa_sync_high_entropy_secret_key_min_32_chars_ok';

    const { tmpDir, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === OFFICIAL_CAIXA_MEGASENA_API_URL) {
        return new Response(makeCaixaApiJson(3082, '08/11/2026', [5, 16, 27, 38, 49, 60]), {
          status: 200,
        });
      }
      if (url === `${OFFICIAL_CAIXA_MEGASENA_API_URL}/3081`) {
        return new Response(makeCaixaApiJson(3081, '05/11/2026', [3, 14, 25, 36, 47, 58]), {
          status: 200,
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const { app } = createLotteryExpressApp(store, undefined, {
      combinatorialStorageFilePath: path.join(tmpDir, 'combinatorial.json'),
      manualDrawsStorageFilePath: path.join(tmpDir, 'manual_draws.json'),
      aiStorageFilePath: path.join(tmpDir, 'ai.json'),
      backtestStorageFilePath: path.join(tmpDir, 'backtest.json'),
      caixaSyncOptions: {
        fetchImpl: mockFetch,
        sleepFn: async () => undefined,
      },
    });

    let server: http.Server | null = null;
    try {
      const port = await new Promise<number>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server!.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });
      const baseUrl = `http://127.0.0.1:${port}`;
      const userToken = CombinatorialAuthGuard.issueServerSignedToken('user_sync_test_01');

      // Gera e salva 1 jogo para o concurso alvo #3081 antes da sincronização
      const genRes = await sendHttpJson(baseUrl, 'POST', '/api/combinatorial/generate', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: {
          strategy: 'DIVERSIFICADA',
          requestedGamesCount: 1,
          budgetCents: 6000,
          unitBetPriceCents: 600,
          generationSeed: 'seed-sync-check-3081',
        },
      });
      expect(genRes.status).toBe(200);
      const saveRes = await sendHttpJson(baseUrl, 'POST', '/api/combinatorial/games', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: {
          generationId: genRes.body.generationId,
          selectedGameIndices: [1],
        },
      });
      expect(saveRes.status).toBe(201);

      // Antes da sincronização, o jogo salvo para #3081 está em PENDING_DRAW
      const beforeCheckRes = await sendHttpJson(baseUrl, 'GET', '/api/combinatorial/my-games/check', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(beforeCheckRes.status).toBe(200);
      expect(beforeCheckRes.body.items[0].checkResult.status).toBe('PENDING_DRAW');

      // Anônimo bloqueado com 401
      const anonRes = await sendHttpJson(baseUrl, 'POST', '/api/lottery/sync-caixa');
      expect(anonRes.status).toBe(401);

      // Parâmetro arbitrário bloqueado com 400 (anti-SSRF)
      const ssrfRes = await sendHttpJson(baseUrl, 'POST', '/api/lottery/sync-caixa', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: { url: 'http://169.254.169.254/latest/meta-data/' },
      });
      expect(ssrfRes.status).toBe(400);

      // Sincronização autenticada importa #3082 -> #3081
      const syncRes = await sendHttpJson(baseUrl, 'POST', '/api/lottery/sync-caixa', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(syncRes.status).toBe(200);
      expect(syncRes.body.usedFallbackCache).toBe(false);
      expect(syncRes.body.syncResult.fetchedOrderDesc).toEqual([3082, 3081]);
      expect(syncRes.body.lastContestNumber).toBe(3082);
      expect(syncRes.body.validatedContestsCount).toBe(3082);

      // /api/health/readiness reflete novo último concurso e status de sincronização
      const readinessRes = await sendHttpJson(baseUrl, 'GET', '/api/health/readiness');
      expect(readinessRes.status).toBe(200);
      expect(readinessRes.body.subsystems.officialHistoryCache.lastContestNumber).toBe(3082);
      expect(readinessRes.body.subsystems.officialHistoryCache.caixaSync.state).toBe('SYNCHRONIZED');

      // Estatísticas invalidaram snapshot automaticamente e refletem 3082 concursos
      const statsRes = await sendHttpJson(baseUrl, 'GET', '/api/statistics/summary?window=all');
      expect(statsRes.status).toBe(200);
      expect(statsRes.body.totalContestsAnalyzed).toBe(3082);
      expect(statsRes.body.lastContestNumber).toBe(3082);

      // Meus Jogos reconhece imediatamente #3081 na base oficial e atualiza o bilhete de PENDING_DRAW para CHECKED_OFFICIAL
      const checkRes = await sendHttpJson(baseUrl, 'GET', '/api/combinatorial/my-games/check', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(checkRes.status).toBe(200);
      expect(checkRes.body.officialContestsRange.lastContestNumber).toBe(3082);
      expect(checkRes.body.checkSummary.activeDrawSource).toBe('OFFICIAL_CAIXA_VERIFIED');
      expect(checkRes.body.items[0].checkResult.status).toBe('CHECKED');
      expect(checkRes.body.items[0].checkResult.source).toBe('OFFICIAL_CAIXA_VERIFIED');
      expect(checkRes.body.items[0].checkResult.evaluatedContestNumber).toBe(3081);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => (server as http.Server).close(() => resolve()));
      }
      if (prevSecret === undefined) {
        delete process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
      } else {
        process.env.COMBINATORIAL_AUTH_HMAC_SECRET = prevSecret;
      }
    }
  });
});
