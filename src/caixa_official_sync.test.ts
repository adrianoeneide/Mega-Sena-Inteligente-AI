import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CaixaOfficialSyncService,
  OFFICIAL_CAIXA_MEGASENA_API_URL,
  SECONDARY_LOTERIASCAIXA_API_URL,
  TERTIARY_GUIDI_API_URL,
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
    expect(attempts).toBe(9); // 3 tentativas com backoff em cada um dos 3 provedores antes do fallback local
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

  it('5. Contorna HTTP 403 no endpoint primário CAIXA (enviando cabeçalhos completos de navegador) acionando fallback secundário do mais recente (#3092) para o mais antigo (#3081)', async () => {
    const { tmpDir, primaryPath, backupPath, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    const observedPrimaryHeaders: Record<string, string>[] = [];
    const requestedUrls: string[] = [];

    const makeSecondaryJson = (num: number, day: number, nums: readonly number[]) =>
      JSON.stringify({
        loteria: 'megasena',
        concurso: num,
        data: `${String(day).padStart(2, '0')}/11/2026`,
        dezenas: nums.map((n) => String(n).padStart(2, '0')),
        dezenasOrdemSorteio: [...nums].reverse().map((n) => String(n).padStart(2, '0')),
        acumulou: true,
        premiacoes: [
          { descricao: '6 acertos', faixa: 1, ganhadores: 0, valorPremio: 0 },
          { descricao: '5 acertos', faixa: 2, ganhadores: 46, valorPremio: 40340.53 },
          { descricao: '4 acertos', faixa: 3, ganhadores: 3240, valorPremio: 818.19 },
        ],
        valorArrecadado: 60537774,
        valorEstimadoProximoConcurso: 88000000,
      });

    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);

      if (url.startsWith(OFFICIAL_CAIXA_MEGASENA_API_URL)) {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        observedPrimaryHeaders.push(hdrs);
        return new Response('<html>403 Forbidden WAF</html>', {
          status: 403,
          headers: { 'content-type': 'text/html' },
        });
      }

      if (url === `${SECONDARY_LOTERIASCAIXA_API_URL}/latest`) {
        return new Response(makeSecondaryJson(3092, 29, [3, 29, 30, 39, 44, 51]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      const secMatch = new RegExp(`^${SECONDARY_LOTERIASCAIXA_API_URL.replace(/\//g, '\\/')}/(\\d+)$`).exec(url);
      if (secMatch) {
        const n = Number.parseInt(secMatch[1], 10);
        const offset = n - 3080; // 1..11
        const nums = [offset, offset + 10, offset + 20, offset + 30, offset + 40, offset + 48];
        return new Response(makeSecondaryJson(n, Math.min(28, 3 + offset * 2), nums), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    const syncService = new CaixaOfficialSyncService(store, {
      fetchImpl: mockFetch,
      sleepFn: async () => undefined,
      maxRetries: 2,
    });

    const result = await syncService.syncLatestToLocalMax();

    // Verifica que os cabeçalhos completos de navegador foram enviados ao endpoint primário CAIXA
    expect(observedPrimaryHeaders.length).toBeGreaterThanOrEqual(1);
    expect(observedPrimaryHeaders[0]['User-Agent']).toContain('Mozilla/5.0');
    expect(observedPrimaryHeaders[0]['Accept']).toContain('application/json');
    expect(observedPrimaryHeaders[0]['Accept-Language']).toContain('pt-BR');
    expect(observedPrimaryHeaders[0]['Origin']).toBe('https://loterias.caixa.gov.br');
    expect(observedPrimaryHeaders[0]['Referer']).toBe('https://loterias.caixa.gov.br/');

    // Verifica sucesso via provedor secundário em ordem estritamente decrescente (#3092 -> #3081)
    expect(result.status).toBe('SYNCHRONIZED');
    expect(result.usedFallbackCache).toBe(false);
    expect(result.sourceProvider).toBe('SECONDARY_LOTERIASCAIXA_API');
    expect(result.usedSecondaryProvider).toBe(true);
    expect(result.newlyImportedCount).toBe(12);
    expect(result.currentLastContestNumber).toBe(3092);
    expect(result.fetchedOrderDesc).toEqual([
      3092, 3091, 3090, 3089, 3088, 3087, 3086, 3085, 3084, 3083, 3082, 3081,
    ]);

    // Confirma esquema validado e base final em ordem ascendente (#1..#3092)
    const latest = store.getRepository().getLatestValidatedContest();
    expect(latest?.contestNumber).toBe(3092);
    expect(latest?.drawDate).toBe('2026-11-29');
    expect(latest?.numbers).toEqual([3, 29, 30, 39, 44, 51]);

    const reloaded = new PersistentOfficialHistoryStore({
      primaryFilePath: primaryPath,
      backupFilePath: backupPath,
    });
    expect(reloaded.getSummaryResponse().validatedContestsCount).toBe(3092);
    expect(reloaded.getSummaryResponse().missingGapsCount).toBe(0);
  });

  it('6. Aciona provedor terciário (Guidi API) quando primário retorna HTTP 403 e secundário sofre timeout/503', async () => {
    const { tmpDir, store } = makeTempStoreCopy();
    createdTempDirs.push(tmpDir);

    const mockFetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.startsWith(OFFICIAL_CAIXA_MEGASENA_API_URL)) {
        return new Response('<html>403</html>', { status: 403 });
      }
      if (url.startsWith(SECONDARY_LOTERIASCAIXA_API_URL)) {
        return new Response('Service Unavailable', { status: 503 });
      }
      if (url === `${TERTIARY_GUIDI_API_URL}/ultimo`) {
        return new Response(makeCaixaApiJson(3082, '06/11/2026', [5, 11, 22, 33, 44, 55]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === `${TERTIARY_GUIDI_API_URL}/3081`) {
        return new Response(makeCaixaApiJson(3081, '04/11/2026', [10, 17, 42, 43, 57, 59]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    const syncService = new CaixaOfficialSyncService(store, {
      fetchImpl: mockFetch,
      sleepFn: async () => undefined,
      maxRetries: 2,
    });

    const result = await syncService.syncLatestToLocalMax();
    expect(result.status).toBe('SYNCHRONIZED');
    expect(result.sourceProvider).toBe('TERTIARY_GUIDI_API');
    expect(result.fetchedOrderDesc).toEqual([3082, 3081]);
    expect(store.getLatestValidatedContestNumber()).toBe(3082);
  });

  it('7. Contingência determinística: POST /api/lottery/register-official-contest autenticado valida esquema, preserva artefato base congelado via overlay e confere bilhete em Meus Jogos', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-contingency-reg-'));
    createdTempDirs.push(tmpDir);
    const basePrimaryPath = path.join(tmpDir, 'official_caixa_contests_cache.json');
    const baseBackupPath = path.join(tmpDir, 'official_caixa_contests_cache.backup.json');
    const overlayPath = path.join(tmpDir, 'official_caixa_runtime_overlay.json');
    fs.copyFileSync(ORIGINAL_CACHE_PATH, basePrimaryPath);
    fs.copyFileSync(ORIGINAL_CACHE_PATH, baseBackupPath);
    const originalBaseHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(basePrimaryPath))
      .digest('hex');

    const store = new PersistentOfficialHistoryStore({
      primaryFilePath: basePrimaryPath,
      backupFilePath: baseBackupPath,
      runtimeOverlayFilePath: overlayPath,
    });

    const prevSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET =
      'msia_unit_ephemeral_key_k9x2m7q4p8w1v5z3b6n0c2f4h8j1r7t9y3u6';

    let server: http.Server | null = null;
    try {
      const { app } = createLotteryExpressApp(store, undefined, {
        combinatorialStorageFilePath: path.join(tmpDir, 'combinatorial.json'),
        manualDrawsStorageFilePath: path.join(tmpDir, 'manual_draws.json'),
        aiStorageFilePath: path.join(tmpDir, 'ai.json'),
        backtestStorageFilePath: path.join(tmpDir, 'backtest.json'),
      });

      server = http.createServer(app);
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Porta inválida');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const userToken = CombinatorialAuthGuard.issueServerSignedToken('firebase-uid-contingency-01');

      // Bloqueia sem autenticação (401)
      const unauth = await sendHttpJson(baseUrl, 'POST', '/api/lottery/register-official-contest', {
        body: { contestNumber: 3092, drawDate: '2026-11-29', drawnNumbers: [3, 29, 30, 39, 44, 51] },
      });
      expect(unauth.status).toBe(401);

      // Bloqueia campos arbitrários/desconhecidos (400)
      const badField = await sendHttpJson(baseUrl, 'POST', '/api/lottery/register-official-contest', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: {
          contestNumber: 3092,
          drawDate: '2026-11-29',
          drawnNumbers: [3, 29, 30, 39, 44, 51],
          sourceUrl: 'http://127.0.0.1/ssrf',
        },
      });
      expect(badField.status).toBe(400);

      // Bloqueia sobrescrita de concurso já homologado (#3080 -> 409)
      const dupExisting = await sendHttpJson(
        baseUrl,
        'POST',
        '/api/lottery/register-official-contest',
        {
          headers: { Authorization: `Bearer ${userToken}` },
          body: {
            contestNumber: 3080,
            drawDate: '2026-11-01',
            drawnNumbers: [13, 17, 28, 29, 39, 58],
          },
        }
      );
      expect(dupExisting.status).toBe(409);

      // Bloqueia esquema inválido (dezena duplicada / fora do intervalo -> 400)
      const invalidNums = await sendHttpJson(
        baseUrl,
        'POST',
        '/api/lottery/register-official-contest',
        {
          headers: { Authorization: `Bearer ${userToken}` },
          body: {
            contestNumber: 3092,
            drawDate: '2026-11-29',
            drawnNumbers: [3, 29, 30, 30, 44, 65],
          },
        }
      );
      expect(invalidNums.status).toBe(400);

      // Registra concurso oficial #3092 (2026-11-29) [03, 29, 30, 39, 44, 51]
      const regRes = await sendHttpJson(baseUrl, 'POST', '/api/lottery/register-official-contest', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: {
          contestNumber: 3092,
          drawDate: '2026-11-29',
          drawnNumbers: [51, 3, 44, 29, 39, 30], // desordenado -> deve ser normalizado crescente
        },
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.registeredContest.contestNumber).toBe(3092);
      expect(regRes.body.registeredContest.drawDate).toBe('2026-11-29');
      expect(regRes.body.registeredContest.numbers).toEqual([3, 29, 30, 39, 44, 51]);
      expect(regRes.body.lastContestNumber).toBe(3092);

      // Comprova que o artefato base congelado (#1..#3080) permaneceu 100% intacto bit a bit!
      const afterBaseHash = crypto
        .createHash('sha256')
        .update(fs.readFileSync(basePrimaryPath))
        .digest('hex');
      expect(afterBaseHash).toBe(originalBaseHash);
      expect(fs.existsSync(overlayPath)).toBe(true);

      // Recarrega store com o mesmo overlay e verifica persistência durável do #3092
      const reloadedStore = new PersistentOfficialHistoryStore({
        primaryFilePath: basePrimaryPath,
        backupFilePath: baseBackupPath,
        runtimeOverlayFilePath: overlayPath,
      });
      expect(reloadedStore.getLatestValidatedContestNumber()).toBe(3092);
      expect(reloadedStore.getRepository().getValidatedContestByNumber(3092)?.numbers).toEqual([
        3, 29, 30, 39, 44, 51,
      ]);

      // Gera e salva jogo para #3092 e comprova conferência imediata em Meus Jogos
      const genRes = await sendHttpJson(baseUrl, 'POST', '/api/combinatorial/generate', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: {
          strategy: 'DIVERSIFICADA',
          requestedGamesCount: 1,
          budgetCents: 6000,
          unitBetPriceCents: 600,
          generationSeed: 'seed-contingency-3092',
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

      const checkRes = await sendHttpJson(
        baseUrl,
        'GET',
        '/api/combinatorial/my-games/check?checkAgainstContestNumber=3092',
        {
          headers: { Authorization: `Bearer ${userToken}` },
        }
      );
      expect(checkRes.status).toBe(200);
      expect(checkRes.body.checkSummary.activeDrawSource).toBe('OFFICIAL_CAIXA_VERIFIED');
      expect(checkRes.body.items[0].checkResult.status).toBe('CHECKED');
      expect(checkRes.body.items[0].checkResult.source).toBe('OFFICIAL_CAIXA_VERIFIED');
      expect(checkRes.body.items[0].checkResult.evaluatedContestNumber).toBe(3092);
      expect(checkRes.body.items[0].checkResult.hitsCount).toBeGreaterThanOrEqual(0);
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
