/**
 * BATERIA DE TESTES DA FASE 7 — MOTOR DE SIMULAÇÕES RETROSPECTIVAS E BACKTESTING CAUSAL
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Cobre integralmente:
 * 1. Zero Data Leakage (Canário Futuro): mutação de concursos k >= t não altera 1 único bit dos jogos
 *    gerados para t nem o `causalWindowSha256`.
 * 2. Determinismo Bit-a-Bit: execuções repetidas com mesma configuração e seed geram jogos, métricas
 *    financeiras (centavos exatos via BigInt) e `reportSha256` idênticos em modos EXPANDING e ROLLING.
 * 3. Limites e Validação: rejeição de startContest < 2, endContest > 3080, startContest > endContest,
 *    faixa > 500 concursos, rollingWindowSize < 30, orçamento inválido, numbersPerGame != 6 e seed inválida.
 * 4. Isolamento de Sessão, Segurança, Persistência HMAC e Integração AuthenticatedSessionClient:
 *    HTTP 401 sem token, HTTP 403 em spoofing x-user-id e acesso cruzado entre UIDs, HTTP 404 para ID inexistente,
 *    renovação transparente em 401 via getIdToken(true) e detecção de adulteração HMAC em disco.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { StrategyType } from './core/AppConfig';
import { BacktestHistoryRepository } from './data/backtesting/BacktestHistoryRepository';
import { computeSha256Hex } from './data/importers/OfficialCaixaSyncEngine';
import { PersistentOfficialHistoryStore } from './data/importers/PersistentOfficialHistoryStore';
import {
  BACKTEST_MAX_CONTESTS_PER_RUN,
  PHASE7_SCIENTIFIC_DISCLAIMER,
} from './domain/backtesting/BacktestTypes';
import { WalkForwardBacktestEngine } from './domain/backtesting/WalkForwardBacktestEngine';
import { Contest } from './domain/models/Entities';
import {
  AuthenticatedSessionClient,
  type FirebaseAuthSource,
  type FirebaseUserTokenProvider,
} from './security/AuthenticatedSessionClient';
import { FirebaseIdTokenVerifier } from './security/FirebaseIdTokenVerifier';

const TEST_PROJECT_ID = 'mega-sena-phase7-test';
const TEST_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');

interface RsaTestFixture {
  kid: string;
  privateKey: crypto.KeyObject;
  certPem: string;
}

function createRsaTestFixture(kid = 'kid-phase7-1'): RsaTestFixture {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const spkiPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return { kid, privateKey, certPem: spkiPem };
}

function signFirebaseJwt(
  fixture: RsaTestFixture,
  claims: Record<string, unknown>
): string {
  const header = { alg: 'RS256', kid: fixture.kid, typ: 'JWT' };
  const encodeSegment = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const signingInput = `${encodeSegment(header)}.${encodeSegment(claims)}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(signingInput)
    .end()
    .sign(fixture.privateKey)
    .toString('base64url');
  return `${signingInput}.${signature}`;
}

function buildValidFirebaseClaims(uid: string, nowSec: number): Record<string, unknown> {
  return {
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    aud: TEST_PROJECT_ID,
    sub: uid,
    user_id: uid,
    email: `${uid}@example.com`,
    email_verified: true,
    auth_time: nowSec - 30,
    iat: nowSec - 10,
    exp: nowSec + 3600,
    firebase: {
      sign_in_provider: 'google.com',
    },
  };
}

class ControllableFirebaseAuthSource implements FirebaseAuthSource {
  public currentUser: FirebaseUserTokenProvider | null = null;
  private readonly listeners = new Set<(user: FirebaseUserTokenProvider | null) => void>();

  public subscribeToAuthChanges(
    callback: (user: FirebaseUserTokenProvider | null) => void
  ): () => void {
    this.listeners.add(callback);
    callback(this.currentUser);
    return () => {
      this.listeners.delete(callback);
    };
  }

  public setUser(user: FirebaseUserTokenProvider | null): void {
    this.currentUser = user;
    for (const listener of this.listeners) {
      listener(user);
    }
  }
}

describe('FASE 7 — Motor de Simulações Retrospectivas e Backtesting Causal (Zero Data Leakage)', () => {
  let officialContests: readonly Contest[];
  let rsaFixture: RsaTestFixture;
  let verifier: FirebaseIdTokenVerifier;
  let server: http.Server | undefined;
  let baseUrl: string;
  let tempDir: string;
  let backtestStorePath: string;
  let previousHmacSecret: string | undefined;

  beforeAll(async () => {
    previousHmacSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET = TEST_HMAC_SECRET;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-phase7-'));
    backtestStorePath = path.join(tempDir, 'backtest_history_store.json');

    const store = new PersistentOfficialHistoryStore();
    officialContests = store.getRepository().getValidatedContestsSortedAsc();
    expect(officialContests.length).toBe(3080);

    rsaFixture = createRsaTestFixture();
    verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: TEST_PROJECT_ID,
      certificatesProvider: async () => ({
        certsByKid: {
          [rsaFixture.kid]: rsaFixture.certPem,
        },
        maxAgeSeconds: 3600,
        certValidityByKid: {
          [rsaFixture.kid]: {
            validFromMs: Date.now() - 3_600_000,
            validToMs: Date.now() + 86_400_000,
          },
        },
      }),
      revocationChecker: async () => ({ revoked: false }),
    });

    const { app } = createLotteryExpressApp(store, undefined, {
      firebaseIdTokenVerifier: verifier,
      combinatorialStorageFilePath: path.join(tempDir, 'combinatorial_store.json'),
      aiStorageFilePath: path.join(tempDir, 'ai_audit_store.json'),
      backtestStorageFilePath: backtestStorePath,
    });

    const activeServer = http.createServer(app);
    server = activeServer;
    await new Promise<void>((resolve) => {
      activeServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = activeServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind Phase 7 test server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      const srv = server;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
      });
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

  it('1. Teste de Zero Data Leakage (Canário Futuro): alterar concursos futuros k >= t em cópia de teste mantém jogos gerados para t e causalWindowSha256 100% idênticos bit a bit', () => {
    const targetContest = 3070;

    // Cria cópia mutada em memória alterando radicalmente todos os concursos k >= targetContest
    const canaryMutatedContests: Contest[] = officialContests.map((c) => {
      if (c.contestNumber < targetContest) {
        return c;
      }
      const mutatedNumbers: [number, number, number, number, number, number] = [1, 2, 3, 4, 5, 6];
      const mutatedOrder: [number, number, number, number, number, number] = [6, 5, 4, 3, 2, 1];
      const mutatedHash = computeSha256Hex(`canary-mutated-${c.contestNumber}`);
      return {
        ...c,
        numbers: mutatedNumbers,
        drawnNumbers: mutatedNumbers,
        drawOrder: mutatedOrder,
        payloadHash: mutatedHash,
        sourceHash: mutatedHash,
      };
    });

    const config = {
      startContest: targetContest,
      endContest: targetContest,
      windowMode: 'EXPANDING' as const,
      strategy: StrategyType.MISTA,
      gamesPerContest: 4,
      numbersPerGame: 6,
      budgetPerContestCents: 3000,
      unitBetPriceCents: 600,
      seed: 'canary-zero-leakage-seed',
    };

    const reportOriginal = WalkForwardBacktestEngine.run({
      officialContests,
      config,
      fixedGeneratedAtUtc: '2026-11-28T00:00:00.000Z',
    });

    const reportMutatedFuture = WalkForwardBacktestEngine.run({
      officialContests: canaryMutatedContests,
      config,
      fixedGeneratedAtUtc: '2026-11-28T00:00:00.000Z',
    });

    const stepOrig = reportOriginal.steps[0];
    const stepMut = reportMutatedFuture.steps[0];

    // Prova estrita de causalidade H_{t-1}
    expect(stepOrig.cutoffContestNumber).toBe(targetContest - 1);
    expect(stepMut.cutoffContestNumber).toBe(targetContest - 1);
    expect(stepOrig.trainingContestsCount).toBe(targetContest - 1);
    expect(stepMut.trainingContestsCount).toBe(targetContest - 1);
    expect(stepOrig.causalWindowSha256).toBe(stepMut.causalWindowSha256);
    expect(stepOrig.strategySnapshotId).toBe(stepMut.strategySnapshotId);

    // Jogos selados da estratégia e do baseline para o concurso t são 100% idênticos bit a bit
    expect(stepOrig.strategyGames.map((g) => g.canonicalKey)).toEqual(
      stepMut.strategyGames.map((g) => g.canonicalKey)
    );
    expect(stepOrig.strategyGames.map((g) => g.numbers)).toEqual(
      stepMut.strategyGames.map((g) => g.numbers)
    );
    expect(stepOrig.baselineGames.map((g) => g.canonicalKey)).toEqual(
      stepMut.baselineGames.map((g) => g.canonicalKey)
    );

    // Somente na avaliação pós-selagem o sorteio oficial (mutado no canário) aparece diferente
    expect(stepMut.officialNumbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(stepOrig.officialNumbers).not.toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('2. Teste de Determinismo Bit-a-Bit: duas execuções com mesma configuração e seed geram jogos, métricas financeiras e reportSha256 idênticos (EXPANDING e ROLLING)', () => {
    const expandingConfig = {
      startContest: 3074,
      endContest: 3078,
      windowMode: 'EXPANDING' as const,
      strategy: StrategyType.EQUILIBRADA,
      gamesPerContest: 3,
      numbersPerGame: 6,
      budgetPerContestCents: 3000,
      unitBetPriceCents: 600,
      seed: 'deterministic-seed-alpha',
    };

    const runA = WalkForwardBacktestEngine.run({
      officialContests,
      config: expandingConfig,
      fixedGeneratedAtUtc: '2026-11-28T00:00:00.000Z',
    });
    const runB = WalkForwardBacktestEngine.run({
      officialContests,
      config: expandingConfig,
      fixedGeneratedAtUtc: '2026-11-28T00:05:00.000Z', // timestamp diferente não altera reportSha256!
    });

    expect(runA.reportSha256).toBe(runB.reportSha256);
    expect(runA.zeroDataLeakageProof.causalChainSha256).toBe(
      runB.zeroDataLeakageProof.causalChainSha256
    );
    expect(runA.strategySummary).toEqual(runB.strategySummary);
    expect(runA.baselineSummary).toEqual(runB.baselineSummary);
    expect(runA.steps).toEqual(runB.steps);
    expect(runA.scientificDisclaimer).toBe(PHASE7_SCIENTIFIC_DISCLAIMER);

    // Invariantes contábeis e distribuição de acertos exatos
    expect(runA.strategySummary.totalContestsSimulated).toBe(5);
    expect(runA.strategySummary.totalGamesGenerated).toBe(15);
    expect(runA.strategySummary.totalCostCents).toBe(15 * 600);
    expect(runA.strategySummary.netBalanceCents).toBe(
      runA.strategySummary.totalGrossReturnCents - runA.strategySummary.totalCostCents
    );
    const stratHitsTotal =
      runA.strategySummary.hitsDistribution.hits0 +
      runA.strategySummary.hitsDistribution.hits1 +
      runA.strategySummary.hitsDistribution.hits2 +
      runA.strategySummary.hitsDistribution.hits3 +
      runA.strategySummary.hitsDistribution.hits4 +
      runA.strategySummary.hitsDistribution.hits5 +
      runA.strategySummary.hitsDistribution.hits6;
    expect(stratHitsTotal).toBe(15);

    // Modo ROLLING determinístico
    const rollingConfig = {
      startContest: 3076,
      endContest: 3080,
      windowMode: 'ROLLING' as const,
      rollingWindowSize: 50,
      strategy: StrategyType.DIVERSIFICADA,
      gamesPerContest: 2,
      numbersPerGame: 6,
      budgetPerContestCents: 1800,
      unitBetPriceCents: 600,
      seed: 'deterministic-rolling-seed',
    };

    const roll1 = WalkForwardBacktestEngine.run({ officialContests, config: rollingConfig });
    const roll2 = WalkForwardBacktestEngine.run({ officialContests, config: rollingConfig });
    expect(roll1.reportSha256).toBe(roll2.reportSha256);
    expect(roll1.steps.every((s) => s.trainingContestsCount === 50)).toBe(true);
    expect(roll1.steps[0].trainingWindowStartContest).toBe(3026);
    expect(roll1.steps[0].trainingWindowEndContest).toBe(3075);

    // Seed distinta produz jogos e hash distintos
    const diffSeedRun = WalkForwardBacktestEngine.run({
      officialContests,
      config: { ...rollingConfig, seed: 'deterministic-rolling-seed-other' },
    });
    expect(diffSeedRun.reportSha256).not.toBe(roll1.reportSha256);
  });

  it('3. Teste de Limites e Validação: rejeita startContest < 2, endContest > 3080, startContest > endContest, janela > 500, rollingWindowSize < 30 e orçamento inválido', () => {
    const baseConfig = {
      startContest: 3070,
      endContest: 3075,
      windowMode: 'EXPANDING' as const,
      strategy: StrategyType.EQUILIBRADA,
      gamesPerContest: 2,
      numbersPerGame: 6,
      budgetPerContestCents: 1800,
      unitBetPriceCents: 600,
      seed: 'validation-seed-01',
    };

    // startContest < 2
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({ ...baseConfig, startContest: 1 })
    ).toThrow(/BACKTEST_INVALID_CONTEST_RANGE/);

    // endContest > 3080
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({ ...baseConfig, endContest: 3081 })
    ).toThrow(/BACKTEST_INVALID_CONTEST_RANGE/);

    // startContest > endContest
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        startContest: 3076,
        endContest: 3075,
      })
    ).toThrow(/BACKTEST_INVALID_CONTEST_RANGE/);

    // Janela acima do limite máximo de segurança (501 > 500)
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        startContest: 2580,
        endContest: 2580 + BACKTEST_MAX_CONTESTS_PER_RUN,
      })
    ).toThrow(/BACKTEST_LIMIT_EXCEEDED/);

    // ROLLING com tamanho < 30
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        windowMode: 'ROLLING',
        rollingWindowSize: 29,
      })
    ).toThrow(/BACKTEST_INVALID_ROLLING_WINDOW/);

    // ROLLING sem histórico suficiente antes de startContest
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        startContest: 25,
        endContest: 30,
        windowMode: 'ROLLING',
        rollingWindowSize: 30,
      })
    ).toThrow(/BACKTEST_INSUFFICIENT_CAUSAL_HISTORY/);

    // Orçamento menor que custo dos jogos solicitados
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        gamesPerContest: 5,
        budgetPerContestCents: 1800, // 5 * 600 = 3000 > 1800
      })
    ).toThrow(/BACKTEST_BUDGET_EXCEEDED/);

    // Orçamento acima do teto por concurso
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        budgetPerContestCents: 200_000,
      })
    ).toThrow(/BACKTEST_INVALID_BUDGET/);

    // numbersPerGame != 6
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        numbersPerGame: 7,
      })
    ).toThrow(/BACKTEST_INVALID_NUMBERS_PER_GAME/);

    // Seed curta demais
    expect(() =>
      WalkForwardBacktestEngine.validateAndNormalizeConfig({
        ...baseConfig,
        seed: 'ab',
      })
    ).toThrow(/BACKTEST_INVALID_SEED/);
  });

  it('4. Teste de Isolamento de Sessão, Segurança, Persistência HMAC e Integração AuthenticatedSessionClient (HTTP 401/403/404 e refresh automático em 401)', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const uidAlpha = 'user_phase7_alpha';
    const uidBravo = 'user_phase7_bravo';

    // 4.1 Acesso sem token retorna HTTP 401
    const unauthRun = await fetch(`${baseUrl}/api/backtesting/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startContest: 3078,
        endContest: 3080,
        windowMode: 'EXPANDING',
        strategy: StrategyType.EQUILIBRADA,
        gamesPerContest: 2,
        budgetPerContestCents: 1800,
        seed: 'unauth-test',
      }),
    });
    expect(unauthRun.status).toBe(401);

    const unauthHist = await fetch(`${baseUrl}/api/backtesting/history`);
    expect(unauthHist.status).toBe(401);

    // 4.2 Autenticação via AuthenticatedSessionClient para Usuário Alpha
    const authSource = new ControllableFirebaseAuthSource();
    const refreshFlagsAlpha: boolean[] = [];
    const alphaUser: FirebaseUserTokenProvider = {
      uid: uidAlpha,
      email: `${uidAlpha}@example.com`,
      getIdToken: async (forceRefresh = false) => {
        refreshFlagsAlpha.push(forceRefresh);
        return signFirebaseJwt(
          rsaFixture,
          buildValidFirebaseClaims(uidAlpha, nowSec + refreshFlagsAlpha.length)
        );
      },
    };
    authSource.setUser(alphaUser);

    // Injeta 1 falha 401 na primeira chamada a /api/backtesting/history para comprovar auto-refresh
    let forceOne401OnHistory = true;
    const clientAlpha = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
      fetchImpl: async (input, init) => {
        const urlStr = String(input);
        if (forceOne401OnHistory && urlStr.includes('/api/backtesting/history')) {
          forceOne401OnHistory = false;
          const headers = new Headers(init?.headers);
          headers.set('Authorization', 'Bearer msia_tok.expired_for_phase7_test.sig');
          return fetch(input, { ...init, headers });
        }
        return fetch(input, init);
      },
    });

    try {
      // Executa backtest via POST /api/backtesting/run
      const runRes = await clientAlpha.fetchWithAuth('/api/backtesting/run', {
        expectedUserId: uidAlpha,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startContest: 3078,
          endContest: 3080,
          windowMode: 'EXPANDING',
          strategy: StrategyType.EQUILIBRADA,
          gamesPerContest: 2,
          numbersPerGame: 6,
          budgetPerContestCents: 1800,
          unitBetPriceCents: 600,
          seed: 'api-e2e-alpha-seed',
        }),
      });
      expect(runRes.status).toBe(201);
      const reportAlpha = await runRes.json();
      expect(reportAlpha.userId).toBe(uidAlpha);
      expect(reportAlpha.zeroDataLeakageProof.verified).toBe(true);
      expect(reportAlpha.steps).toHaveLength(3);
      expect(reportAlpha.reportSha256).toMatch(/^[a-f0-9]{64}$/);

      // Testa rejeição de payload inválido na API (HTTP 400)
      const badPayloadRes = await clientAlpha.fetchWithAuth('/api/backtesting/run', {
        expectedUserId: uidAlpha,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startContest: 1,
          endContest: 3081,
          windowMode: 'EXPANDING',
          strategy: StrategyType.EQUILIBRADA,
          gamesPerContest: 2,
          budgetPerContestCents: 1800,
          seed: 'bad-range',
        }),
      });
      expect(badPayloadRes.status).toBe(400);

      // Testa spoofing x-user-id diretamente contra a API -> HTTP 403
      const validTokenAlpha = await clientAlpha.getSessionBearerToken(uidAlpha);
      const spoofRes = await fetch(`${baseUrl}/api/backtesting/history`, {
        headers: {
          Authorization: `Bearer ${validTokenAlpha}`,
          'x-user-id': uidBravo,
        },
      });
      expect(spoofRes.status).toBe(403);

      // Consulta histórico de Alpha (intercepta 401 simulado -> chama getIdToken(true) -> sucesso 200)
      const histAlphaRes = await clientAlpha.fetchWithAuth('/api/backtesting/history', {
        expectedUserId: uidAlpha,
      });
      expect(histAlphaRes.status).toBe(200);
      const histAlpha = await histAlphaRes.json();
      expect(histAlpha.total).toBe(1);
      expect(histAlpha.items[0].simulationId).toBe(reportAlpha.simulationId);
      expect(refreshFlagsAlpha).toEqual([false, true]);

      // Detalhe do próprio relatório -> HTTP 200
      const detailAlphaRes = await clientAlpha.fetchWithAuth(
        `/api/backtesting/history/${encodeURIComponent(reportAlpha.simulationId)}`,
        { expectedUserId: uidAlpha }
      );
      expect(detailAlphaRes.status).toBe(200);
      const detailAlpha = await detailAlphaRes.json();
      expect(detailAlpha.reportSha256).toBe(reportAlpha.reportSha256);

      // Troca para Usuário Bravo: isolamento estrito de histórico e bloqueio cruzado (HTTP 403)
      authSource.setUser({
        uid: uidBravo,
        email: `${uidBravo}@example.com`,
        getIdToken: async () =>
          signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(uidBravo, nowSec + 10)),
      });

      const histBravoRes = await clientAlpha.fetchWithAuth('/api/backtesting/history', {
        expectedUserId: uidBravo,
      });
      expect(histBravoRes.status).toBe(200);
      const histBravo = await histBravoRes.json();
      expect(histBravo.total).toBe(0);

      // Tentativa de ler simulação de Alpha autenticado como Bravo -> HTTP 403
      const crossUserRes = await clientAlpha.fetchWithAuth(
        `/api/backtesting/history/${encodeURIComponent(reportAlpha.simulationId)}`,
        { expectedUserId: uidBravo }
      );
      expect(crossUserRes.status).toBe(403);

      // Simulação inexistente -> HTTP 404
      const notFoundRes = await clientAlpha.fetchWithAuth(
        '/api/backtesting/history/bt-v7-nonexistent-id',
        { expectedUserId: uidBravo }
      );
      expect(notFoundRes.status).toBe(404);

      // Verifica persistência durável HMAC-SHA256 em disco e detecção de adulteração
      expect(fs.existsSync(backtestStorePath)).toBe(true);
      const reloadedRepo = new BacktestHistoryRepository({
        storageFilePath: backtestStorePath,
      });
      expect(reloadedRepo.listHistoryForUser(uidAlpha)).toHaveLength(1);

      // Adultera arquivo em disco e confirma bloqueio fail-closed BACKTEST_PERSISTENCE_TAMPERED
      const tamperedCopyPath = path.join(tempDir, 'tampered_backtest_store.json');
      const rawJson = JSON.parse(fs.readFileSync(backtestStorePath, 'utf8'));
      rawJson.records[0].record.userId = 'attacker_uid';
      fs.writeFileSync(tamperedCopyPath, JSON.stringify(rawJson, null, 2), 'utf8');

      expect(
        () =>
          new BacktestHistoryRepository({
            storageFilePath: tamperedCopyPath,
          })
      ).toThrow(/BACKTEST_PERSISTENCE_TAMPERED/);
    } finally {
      clientAlpha.dispose();
    }
  });
});
