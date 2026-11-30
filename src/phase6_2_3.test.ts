import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { StrategyType } from './core/AppConfig';
import {
  AuthenticatedSessionClient,
  type FirebaseAuthSource,
  type FirebaseUserTokenProvider,
} from './security/AuthenticatedSessionClient';
import { FirebaseIdTokenVerifier } from './security/FirebaseIdTokenVerifier';

const TEST_PROJECT_ID = 'mega-sena-623-test';
const TEST_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');

interface RsaTestFixture {
  kid: string;
  privateKey: crypto.KeyObject;
  certPem: string;
}

function createRsaTestFixture(kid = 'kid-phase-623-1'): RsaTestFixture {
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

describe('FASE 6.2.3 — Integração End-to-End de Sessão Firebase no Frontend e Persistência Autenticada', () => {
  let rsaFixture: RsaTestFixture;
  let verifier: FirebaseIdTokenVerifier;
  let server: http.Server | undefined;
  let baseUrl: string;
  let tempDir: string;
  let previousHmacSecret: string | undefined;

  beforeAll(async () => {
    previousHmacSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET = TEST_HMAC_SECRET;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-phase623-'));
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

    const { app } = createLotteryExpressApp(undefined, undefined, {
      firebaseIdTokenVerifier: verifier,
      combinatorialStorageFilePath: path.join(tempDir, 'combinatorial_store.json'),
      aiStorageFilePath: path.join(tempDir, 'ai_audit_store.json'),
    });

    const activeServer = http.createServer(app);
    server = activeServer;
    await new Promise<void>((resolve) => {
      activeServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = activeServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test HTTP server');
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

  it('1. Troca Firebase ID Token (RS256) por msia_tok em POST /api/combinatorial/auth/session, deduplica chamadas concorrentes e mantém zero escrita em localStorage/sessionStorage', async () => {
    const uid = 'user_623_exchange_01';
    const nowSec = Math.floor(Date.now() / 1000);
    const getIdTokenCalls: boolean[] = [];

    const mockUser: FirebaseUserTokenProvider = {
      uid,
      email: `${uid}@example.com`,
      getIdToken: async (forceRefresh = false) => {
        getIdTokenCalls.push(forceRefresh);
        return signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(uid, nowSec));
      },
    };

    const authSource = new ControllableFirebaseAuthSource();
    authSource.setUser(mockUser);

    let sessionExchangeNetworkCount = 0;
    const trackedFetch: typeof fetch = async (input, init) => {
      const urlStr = String(input);
      if (urlStr.endsWith('/api/combinatorial/auth/session')) {
        sessionExchangeNetworkCount += 1;
      }
      return fetch(input, init);
    };

    const localStorageSetSpy = vi.fn();
    const sessionStorageSetSpy = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: localStorageSetSpy,
      removeItem: () => undefined,
      clear: () => undefined,
    });
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      setItem: sessionStorageSetSpy,
      removeItem: () => undefined,
      clear: () => undefined,
    });

    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
      fetchImpl: trackedFetch,
    });

    try {
      // Dispara 5 requisições autenticadas simultâneas: deve ocorrer apenas 1 troca de sessão
      const [configRes, gamesRes, convRes, numExplainRes, portfolioExplainRes] =
        await Promise.all([
          client.fetchWithAuth('/api/combinatorial/config', { expectedUserId: uid }),
          client.fetchWithAuth('/api/combinatorial/games', { expectedUserId: uid }),
          client.fetchWithAuth('/api/ai/conversations', { expectedUserId: uid }),
          client.fetchWithAuth('/api/ai/explain/number', {
            expectedUserId: uid,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ number: 10 }),
          }),
          client.fetchWithAuth('/api/ai/explain/portfolio', {
            expectedUserId: uid,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        ]);

      expect(configRes.status).toBe(200);
      expect(gamesRes.status).toBe(200);
      expect(convRes.status).toBe(200);
      expect(numExplainRes.status).toBe(200);
      expect(portfolioExplainRes.status).toBe(200);

      expect(sessionExchangeNetworkCount).toBe(1);
      expect(getIdTokenCalls).toEqual([false]);
      expect(client.hasCachedSession(uid)).toBe(true);

      // Verifica que localStorage e sessionStorage jamais foram utilizados para armazenar tokens
      expect(localStorageSetSpy).not.toHaveBeenCalled();
      expect(sessionStorageSetSpy).not.toHaveBeenCalled();
    } finally {
      client.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('2. Executa ciclo completo autenticado ponta a ponta (/api/combinatorial/* e /api/ai/*) e remove cabeçalhos legados x-user-id', async () => {
    const uid = 'user_623_e2e_portfolio';
    const nowSec = Math.floor(Date.now() / 1000);

    const authSource = new ControllableFirebaseAuthSource();
    authSource.setUser({
      uid,
      email: `${uid}@example.com`,
      getIdToken: async () =>
        signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(uid, nowSec)),
    });

    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
    });

    try {
      // Mesmo se alguém passar x-user-id acidentalmente em headers extras, o cliente deve filtrá-lo
      const genRes = await client.fetchWithAuth('/api/combinatorial/generate', {
        expectedUserId: uid,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'spoofed-legacy-header',
        },
        body: JSON.stringify({
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 2,
          budgetCents: 3000,
          unitBetPriceCents: 600,
          generationSeed: 'seed-phase-623-e2e',
          window: 'all',
        }),
      });
      expect(genRes.status).toBe(200);
      const genData = await genRes.json();
      expect(genData.games).toHaveLength(2);

      // Salva os 2 jogos na carteira autenticada
      const saveRes = await client.fetchWithAuth('/api/combinatorial/games', {
        expectedUserId: uid,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          generationId: genData.generationId,
          selectedGameIndices: [1, 2],
          status: 'CONFIRMED_SAVED',
        }),
      });
      expect(saveRes.status).toBe(201);
      const saveData = await saveRes.json();
      expect(saveData.savedCount).toBe(2);

      // Consulta IA Explicativa sobre a carteira e via Chat
      const chatRes = await client.fetchWithAuth('/api/ai/chat', {
        expectedUserId: uid,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Qual é o saldo e a cobertura da minha carteira atual?',
          allowPrivatePortfolioContext: true,
        }),
      });
      expect(chatRes.status).toBe(200);
      const chatData = await chatRes.json();
      expect(typeof chatData.conversationId).toBe('string');
      expect(chatData.structuredSections.officialFacts.length).toBeGreaterThan(0);
    } finally {
      client.dispose();
    }
  });

  it('3. Intercepta HTTP 401 automaticamente, chama user.getIdToken(true), negocia novo msia_tok e conclui a requisição em 1 único retry', async () => {
    const uid = 'user_623_autorefresh_401';
    const nowSec = Math.floor(Date.now() / 1000);
    const getIdTokenForceFlags: boolean[] = [];

    const authSource = new ControllableFirebaseAuthSource();
    authSource.setUser({
      uid,
      email: `${uid}@example.com`,
      getIdToken: async (forceRefresh = false) => {
        getIdTokenForceFlags.push(forceRefresh);
        return signFirebaseJwt(
          rsaFixture,
          buildValidFirebaseClaims(uid, nowSec + getIdTokenForceFlags.length)
        );
      },
    });

    let injectExpiredTokenOnFirstProtectedCall = true;
    const interceptingFetch: typeof fetch = async (input, init) => {
      const urlStr = String(input);
      if (
        injectExpiredTokenOnFirstProtectedCall &&
        urlStr.endsWith('/api/combinatorial/config')
      ) {
        injectExpiredTokenOnFirstProtectedCall = false;
        // Simula um msia_tok corrompido/expirado na primeira chamada ao endpoint protegido
        const headers = new Headers(init?.headers);
        headers.set('Authorization', 'Bearer msia_tok.invalid_or_expired.signature');
        return fetch(input, { ...init, headers });
      }
      return fetch(input, init);
    };

    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
      fetchImpl: interceptingFetch,
    });

    try {
      const res = await client.fetchWithAuth('/api/combinatorial/config', {
        expectedUserId: uid,
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.userId).toBe(uid);

      // 1ª emissão usou forceRefresh=false; após o 401, a renovação usou obrigatoriamente forceRefresh=true
      expect(getIdTokenForceFlags).toEqual([false, true]);
    } finally {
      client.dispose();
    }
  });

  it('4. Impede loop infinito quando o HTTP 401 persiste após o refresh (máximo de 1 retry com getIdToken(true))', async () => {
    const uid = 'user_623_bounded_retry';
    const nowSec = Math.floor(Date.now() / 1000);
    const getIdTokenForceFlags: boolean[] = [];
    let protectedEndpointCalls = 0;

    const authSource = new ControllableFirebaseAuthSource();
    authSource.setUser({
      uid,
      email: `${uid}@example.com`,
      getIdToken: async (forceRefresh = false) => {
        getIdTokenForceFlags.push(forceRefresh);
        return signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(uid, nowSec));
      },
    });

    const always401OnProtectedFetch: typeof fetch = async (input, init) => {
      const urlStr = String(input);
      if (urlStr.endsWith('/api/combinatorial/config')) {
        protectedEndpointCalls += 1;
        const headers = new Headers(init?.headers);
        headers.set('Authorization', 'Bearer msia_tok.permanently_rejected.sig');
        return fetch(input, { ...init, headers });
      }
      return fetch(input, init);
    };

    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
      fetchImpl: always401OnProtectedFetch,
    });

    try {
      const res = await client.fetchWithAuth('/api/combinatorial/config', {
        expectedUserId: uid,
      });

      expect(res.status).toBe(401);
      // Exatamente 2 chamadas ao endpoint protegido (1 original + 1 retry) — zero loop infinito
      expect(protectedEndpointCalls).toBe(2);
      expect(getIdTokenForceFlags).toEqual([false, true]);
      // O cache deve ser limpo após falha persistente de autorização
      expect(client.hasCachedSession(uid)).toBe(false);
    } finally {
      client.dispose();
    }
  });

  it('5. Bloqueia requisições sem sessão Firebase e rejeita local-default-user ou divergência de UID (fail-closed)', async () => {
    const authSource = new ControllableFirebaseAuthSource();
    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
    });

    try {
      // Sem usuário logado
      await expect(
        client.fetchWithAuth('/api/combinatorial/config')
      ).rejects.toThrow('AUTH_FIREBASE_LOGIN_REQUIRED');

      // Tentativa de usar 'local-default-user' como expectedUserId
      await expect(
        client.fetchWithAuth('/api/combinatorial/config', {
          expectedUserId: 'local-default-user',
        })
      ).rejects.toThrow('INVALID_USER_ID');

      // Usuário logado com UID 'local-default-user' inválido
      authSource.setUser({
        uid: 'local-default-user',
        getIdToken: async () => 'unused',
      });
      await expect(
        client.fetchWithAuth('/api/combinatorial/config')
      ).rejects.toThrow('INVALID_USER_ID');

      // Divergência entre expectedUserId e currentUser.uid
      authSource.setUser({
        uid: 'user_623_real',
        getIdToken: async () => 'unused',
      });
      await expect(
        client.fetchWithAuth('/api/combinatorial/config', {
          expectedUserId: 'user_623_other',
        })
      ).rejects.toThrow('AUTH_SESSION_USER_MISMATCH');
    } finally {
      client.dispose();
    }
  });

  it('6. Limpa deterministicamente a sessão em memória no logout e na troca de conta Firebase, isolando carteiras e conversas entre usuários A e B', async () => {
    const userAUid = 'user_alpha_623';
    const userBUid = 'user_bravo_623';
    const nowSec = Math.floor(Date.now() / 1000);

    const authSource = new ControllableFirebaseAuthSource();
    const client = new AuthenticatedSessionClient({
      authSource,
      baseUrl,
    });

    try {
      // 1. Login como Usuário A
      authSource.setUser({
        uid: userAUid,
        email: 'alpha@example.com',
        getIdToken: async () =>
          signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(userAUid, nowSec)),
      });

      const tokenA = await client.getSessionBearerToken(userAUid);
      expect(tokenA.startsWith('msia_tok.')).toBe(true);
      expect(client.hasCachedSession(userAUid)).toBe(true);

      // Usuário A gera e salva 1 jogo
      const genARes = await client.fetchWithAuth('/api/combinatorial/generate', {
        expectedUserId: userAUid,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy: StrategyType.EQUILIBRADA,
          requestedGamesCount: 1,
          budgetCents: 3000,
          unitBetPriceCents: 600,
          generationSeed: 'seed-alpha-isolation',
          window: 'all',
        }),
      });
      const genAData = await genARes.json();
      await client.fetchWithAuth('/api/combinatorial/games', {
        expectedUserId: userAUid,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          generationId: genAData.generationId,
          selectedGameIndices: [1],
          status: 'CONFIRMED_SAVED',
        }),
      });

      // 2. Troca de conta direta para Usuário B: o cache de A deve ser limpo imediatamente
      authSource.setUser({
        uid: userBUid,
        email: 'bravo@example.com',
        getIdToken: async () =>
          signFirebaseJwt(rsaFixture, buildValidFirebaseClaims(userBUid, nowSec)),
      });

      expect(client.hasCachedSession(userAUid)).toBe(false);

      const tokenB = await client.getSessionBearerToken(userBUid);
      expect(tokenB.startsWith('msia_tok.')).toBe(true);
      expect(tokenB).not.toBe(tokenA);

      // Usuário B consulta Meus Jogos: deve estar vazio (isolamento estrito de carteira)
      const gamesBRes = await client.fetchWithAuth('/api/combinatorial/games', {
        expectedUserId: userBUid,
      });
      expect(gamesBRes.status).toBe(200);
      const gamesBData = await gamesBRes.json();
      expect(gamesBData.userId).toBe(userBUid);
      expect(gamesBData.totalSavedGames).toBe(0);
      expect(gamesBData.items).toHaveLength(0);

      // 3. Logout completo: limpa toda a memória de sessão
      authSource.setUser(null);
      expect(client.hasCachedSession(userBUid)).toBe(false);
    } finally {
      client.dispose();
    }
  });
});
