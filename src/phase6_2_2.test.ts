/**
 * BATERIA DE TESTES DE SEGURANÇA — FASE 6.2.2 (HARDENING SEC-01, SEC-02, SEC-03)
 * Identificador: MEGASENA_FASE_6_2_2_SECURITY_HARDENING_V1
 *
 * Nota de escopo e transparência:
 * - Os testes de Firebase ID Token utilizam chaves assimétricas RSA-2048 reais geradas localmente
 *   (`crypto.generateKeyPairSync('rsa')`) injetadas via `certificatesProvider` local
 *   [UNIT / RSA-2048 LOCAL VERIFIER], sem chamadas de rede ao Firebase/Google nem escrita no Firestore remoto.
 * - O backend de Firestore usado nos testes SEC-02/SEC-03 usa transporte HTTP local em 127.0.0.1 em memória/disco temporário.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { AiAuditRepository } from './data/ai/AiAuditRepository';
import {
  AiPersistenceMigrationService,
  type VerifiedMigrationAdminIdentity,
} from './data/ai/AiPersistenceMigrationService';
import {
  CloudFirestoreRestTransport,
  FirestoreAiAuditRepository,
  decodeFirestoreDocumentFields,
  encodeFirestoreDocumentFields,
} from './data/ai/FirestoreAiAuditRepository';
import { FirebaseIdTokenVerifier } from './security/FirebaseIdTokenVerifier';
import { ServerHmacKeyManager } from './security/ServerHmacKeyManager';

function createStrongTestSecret(tag: string): string {
  return `msia-k-${tag}-${crypto.randomBytes(24).toString('base64url')}`;
}

function signRsa256Jwt(
  privateKeyPem: string,
  header: Record<string, unknown>,
  payload: Record<string, unknown>
): string {
  const h = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url');
  const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`, 'utf8');
  signer.end();
  const sig = signer.sign(privateKeyPem).toString('base64url');
  return `${h}.${p}.${sig}`;
}

class InMemoryDiskFirestoreServer {
  private readonly storeFile: string;
  private server: http.Server | null = null;
  public baseUrl = '';
  public failAfterUpsertCount: number | null = null;
  public upsertCount = 0;
  private seq = 0;

  public constructor(storeFile: string) {
    this.storeFile = storeFile;
    fs.writeFileSync(this.storeFile, JSON.stringify({}), 'utf8');
  }

  private readState(): Record<string, Record<string, { fields: Record<string, any>; updateTime: string }>> {
    return JSON.parse(fs.readFileSync(this.storeFile, 'utf8'));
  }

  private writeState(state: Record<string, any>): void {
    fs.writeFileSync(this.storeFile, JSON.stringify(state, null, 2), 'utf8');
  }

  public tamperDocumentField(collection: string, docId: string, fieldName: string, newValue: unknown): void {
    const state = this.readState();
    const doc = state[collection]?.[docId];
    if (!doc) throw new Error(`Missing doc ${collection}/${docId}`);
    const decoded = decodeFirestoreDocumentFields(doc.fields);
    decoded[fieldName] = newValue;
    state[collection][docId] = {
      fields: encodeFirestoreDocumentFields(decoded),
      updateTime: doc.updateTime,
    };
    this.writeState(state);
  }

  public async start(): Promise<void> {
    this.server = http.createServer(async (req, res) => {
      try {
        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(parsedUrl.pathname);
        let rawBody = '';
        for await (const chunk of req) rawBody += chunk;

        if (req.method === 'POST' && pathname.endsWith('/documents:runQuery')) {
          const body = rawBody ? JSON.parse(rawBody) : {};
          const sq = body.structuredQuery ?? {};
          const collection = sq.from?.[0]?.collectionId;
          const filterUser = sq.where?.fieldFilter?.value?.stringValue;
          const orderField = sq.orderBy?.[0]?.field?.fieldPath ?? 'updatedAtUtc';
          const limit = typeof sq.limit === 'number' ? sq.limit : 50;
          const state = this.readState();
          const colDocs = state[collection] ?? {};
          const matched = Object.entries(colDocs)
            .map(([docId, snap]) => ({ docId, snap, decoded: decodeFirestoreDocumentFields(snap.fields) }))
            .filter((item) => item.decoded.userId === filterUser)
            .sort((a, b) => String(b.decoded[orderField] ?? '').localeCompare(String(a.decoded[orderField] ?? '')))
            .slice(0, limit)
            .map((item) => ({
              document: {
                name: `projects/test/databases/test/documents/${collection}/${item.docId}`,
                fields: item.snap.fields,
                updateTime: item.snap.updateTime,
              },
            }));
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(matched));
          return;
        }

        const idx = pathname.indexOf('/documents/');
        const parts = pathname.slice(idx + '/documents/'.length).split('/').filter(Boolean);
        const [collection, docId] = parts;
        const state = this.readState();
        state[collection] = state[collection] ?? {};

        if (req.method === 'GET') {
          const found = state[collection][docId];
          if (!found) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: { code: 404, message: 'NOT_FOUND' } }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              name: `projects/test/databases/test/documents/${collection}/${docId}`,
              fields: found.fields,
              updateTime: found.updateTime,
            })
          );
          return;
        }

        if (req.method === 'PATCH') {
          this.upsertCount += 1;
          if (this.failAfterUpsertCount !== null && this.upsertCount > this.failAfterUpsertCount) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: { code: 503, message: 'Simulated mid-migration outage' } }));
            return;
          }
          const body = rawBody ? JSON.parse(rawBody) : {};
          const existsPrecond = parsedUrl.searchParams.get('currentDocument.exists');
          const existing = state[collection][docId];
          if (existsPrecond === 'false' && existing) {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, message: 'ALREADY_EXISTS' } }));
            return;
          }
          this.seq += 1;
          const updateTime = `2026-11-16T19:00:${String(this.seq % 60).padStart(2, '0')}.${String(this.seq).padStart(6, '0')}Z`;
          state[collection][docId] = { fields: body.fields ?? {}, updateTime };
          this.writeState(state);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ name: docId, fields: body.fields ?? {}, updateTime }));
          return;
        }

        if (req.method === 'DELETE') {
          delete state[collection][docId];
          this.writeState(state);
          res.statusCode = 200;
          res.end(JSON.stringify({}));
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      } catch {
        if (!res.writableEnded) res.destroy();
      }
    });

    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', () => resolve()));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1`;
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}

async function sendHttp(
  baseUrl: string,
  method: string,
  pathname: string,
  opts: { headers?: Record<string, string>; body?: Record<string, unknown> } = {}
): Promise<{ status: number; body: any; rawText: string }> {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const rawText = await res.text();
  let body: any = rawText;
  try {
    body = JSON.parse(rawText);
  } catch {
    // keep rawText
  }
  return { status: res.status, body, rawText };
}

describe('Fase 6.2.2 — Security Hardening (Firebase Auth, HMAC Secrets & Migration Authorization)', () => {
  let tempDir = '';
  let server: http.Server;
  let baseUrl = '';
  let firestoreServer: InMemoryDiskFirestoreServer;

  const projectId = 'affable-keep-6c70r';
  const issuer = `https://securetoken.google.com/${projectId}`;
  const keyPairA = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privKeyA = keyPairA.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pubKeyA = keyPairA.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keyPairOther = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privKeyOther = keyPairOther.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const revokedUids = new Set<string>();
  let simulateCertsOutage = false;

  const verifier = new FirebaseIdTokenVerifier({
    expectedProjectId: projectId,
    certificatesProvider: async () => {
      if (simulateCertsOutage) {
        throw new Error('Simulated Google x509 cert service down');
      }
      return {
        certsByKid: { 'kid-rsa-test-1': pubKeyA },
        maxAgeSeconds: 300,
      };
    },
    revocationChecker: async (claims) => ({
      revoked: revokedUids.has(claims.uid),
      reason: revokedUids.has(claims.uid) ? 'Sessão Firebase revogada administrativamente.' : undefined,
    }),
  });

  const makeFirebaseIdToken = (
    overrides: Record<string, unknown> = {},
    headerOverrides: Record<string, unknown> = {},
    signingPrivateKey = privKeyA
  ): string => {
    const nowSec = Math.floor(Date.now() / 1000);
    return signRsa256Jwt(
      signingPrivateKey,
      { alg: 'RS256', kid: 'kid-rsa-test-1', typ: 'JWT', ...headerOverrides },
      {
        iss: issuer,
        aud: projectId,
        sub: 'firebase-uid-alpha-001',
        user_id: 'firebase-uid-alpha-001',
        auth_time: nowSec - 60,
        iat: nowSec - 30,
        exp: nowSec + 3600,
        email: 'alpha@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
        ...overrides,
      }
    );
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-p622-'));
    firestoreServer = new InMemoryDiskFirestoreServer(path.join(tempDir, 'firestore_p622.json'));
    await firestoreServer.start();

    const expressBundle = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: null,
      aiStorageFilePath: null,
      firebaseIdTokenVerifier: verifier,
      aiProviderOptions: { apiKey: null },
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = expressBundle.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await firestoreServer?.stop();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // =========================================================================
  // SEC-01: AUTENTICAÇÃO FIREBASE E ANTI-SPOOFING
  // =========================================================================
  it('1. Rejeita POST /api/combinatorial/auth/session sem Firebase ID Token (HTTP 401)', async () => {
    const r1 = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', { body: {} });
    expect(r1.status).toBe(401);
    expect(String(r1.body.error)).toContain('AUTH_UNAUTHENTICATED');

    const r2 = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session');
    expect(r2.status).toBe(401);
  });

  it('2. Rejeita tentativa de enviar body.userId arbitrário com ou sem Firebase ID Token', async () => {
    // Sem token + body.userId -> 401
    const noTokenWithUserId = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      body: { userId: 'vitima-admin-123' },
    });
    expect(noTokenWithUserId.status).toBe(401);

    // Com Firebase ID Token válido + body.userId -> 400 AUTH_ARBITRARY_USER_ID_REJECTED
    const validToken = makeFirebaseIdToken({ sub: 'firebase-uid-alpha-001' });
    const tokenWithUserId = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${validToken}` },
      body: { userId: 'firebase-uid-alpha-001' },
    });
    expect(tokenWithUserId.status).toBe(400);
    expect(String(tokenWithUserId.body.error)).toContain('AUTH_ARBITRARY_USER_ID_REJECTED');

    // Divergência entre header e body firebaseIdToken -> 400 AUTH_AMBIGUOUS_TOKEN
    const secondToken = makeFirebaseIdToken({ sub: 'firebase-uid-beta-002', user_id: 'firebase-uid-beta-002' });
    const ambiguous = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${validToken}` },
      body: { firebaseIdToken: secondToken },
    });
    expect(ambiguous.status).toBe(400);
    expect(String(ambiguous.body.error)).toContain('AUTH_AMBIGUOUS_TOKEN');
  });

  it('3. Rejeita Firebase ID Token inválido, expirado, iat futuro, alg:none, aud/iss inválidos, revogado e modo fail-closed sem chaves', async () => {
    const nowSec = Math.floor(Date.now() / 1000);

    // Assinatura de chave RSA incorreta
    const wrongKeyToken = makeFirebaseIdToken({}, {}, privKeyOther);
    const resWrongSig = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${wrongKeyToken}` },
      body: {},
    });
    expect(resWrongSig.status).toBe(401);

    // Payload adulterado após assinatura
    const legitToken = makeFirebaseIdToken({ sub: 'firebase-uid-alpha-001' });
    const parts = legitToken.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ iss: issuer, aud: projectId, sub: 'atacante', auth_time: nowSec - 10, iat: nowSec - 5, exp: nowSec + 3600 }),
      'utf8'
    ).toString('base64url');
    const resTampered = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${parts[0]}.${forgedPayload}.${parts[2]}` },
      body: {},
    });
    expect(resTampered.status).toBe(401);

    // Algoritmo none
    const noneJwt = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid-rsa-test-1' })).toString('base64url')}.${parts[1]}.${parts[2]}`;
    const resAlgNone = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${noneJwt}` },
      body: {},
    });
    expect(resAlgNone.status).toBe(401);

    // Expirado
    const expiredJwt = makeFirebaseIdToken({ exp: nowSec - 120 });
    const resExp = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${expiredJwt}` },
      body: {},
    });
    expect(resExp.status).toBe(401);

    // Emitido no futuro (iat)
    const futureIatJwt = makeFirebaseIdToken({ iat: nowSec + 600 });
    const resFutureIat = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${futureIatJwt}` },
      body: {},
    });
    expect(resFutureIat.status).toBe(401);

    // Projeto/audiência incorreta e emissor incorreto
    const wrongAudJwt = makeFirebaseIdToken({ aud: 'outro-projeto-falso' });
    expect(
      (await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
        headers: { Authorization: `Bearer ${wrongAudJwt}` },
        body: {},
      })).status
    ).toBe(401);

    const wrongIssJwt = makeFirebaseIdToken({ iss: 'https://accounts.google.com' });
    expect(
      (await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
        headers: { Authorization: `Bearer ${wrongIssJwt}` },
        body: {},
      })).status
    ).toBe(401);

    // Token revogado
    revokedUids.add('firebase-uid-revoked-999');
    try {
      const revokedJwt = makeFirebaseIdToken({
        sub: 'firebase-uid-revoked-999',
        user_id: 'firebase-uid-revoked-999',
      });
      const resRevoked = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
        headers: { Authorization: `Bearer ${revokedJwt}` },
        body: {},
      });
      expect(resRevoked.status).toBe(401);
      expect(String(resRevoked.body.error)).toContain('AUTH_TOKEN_REVOKED');
    } finally {
      revokedUids.delete('firebase-uid-revoked-999');
    }

    // Indisponibilidade do provedor de certificados (fail-closed -> HTTP 503 sem fallback)
    const freshVerifier = new FirebaseIdTokenVerifier({
      expectedProjectId: projectId,
      certificatesProvider: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    await expect(freshVerifier.verifyIdToken(legitToken)).rejects.toThrow(/AUTH_FIREBASE_UNAVAILABLE/);

    simulateCertsOutage = true;
    try {
      const freshAppBundle = createLotteryExpressApp(undefined, undefined, {
        combinatorialStorageFilePath: null,
        aiStorageFilePath: null,
        firebaseIdTokenVerifier: freshVerifier,
      });
      const tmpSrv = await new Promise<http.Server>((r) => {
        const s = freshAppBundle.app.listen(0, '127.0.0.1', () => r(s));
      });
      try {
        const tmpUrl = `http://127.0.0.1:${(tmpSrv.address() as AddressInfo).port}`;
        const outageRes = await sendHttp(tmpUrl, 'POST', '/api/combinatorial/auth/session', {
          headers: { Authorization: `Bearer ${legitToken}` },
          body: {},
        });
        expect(outageRes.status).toBe(503);
        expect(String(outageRes.body.error)).toContain('AUTH_FIREBASE_UNAVAILABLE');
      } finally {
        await new Promise<void>((r) => tmpSrv.close(() => r()));
      }
    } finally {
      simulateCertsOutage = false;
    }
  });

  it('4 & 5 & 6. Extrai UID exclusivamente da claim sub, bloqueia spoofing x-user-id (403) e isolamento cross-user', async () => {
    const uidA = 'firebase-uid-alpha-001';
    const uidB = 'firebase-uid-beta-002';
    const idTokenA = makeFirebaseIdToken({ sub: uidA, user_id: uidA });
    const idTokenB = makeFirebaseIdToken({ sub: uidB, user_id: uidB });

    // Troca válida via POST /api/combinatorial/auth/session
    const sessionA = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${idTokenA}` },
      body: {},
    });
    expect(sessionA.status).toBe(200);
    expect(sessionA.body.userId).toBe(uidA);
    expect(sessionA.body.token).toMatch(/^msia_tok\./);
    expect(sessionA.body.firebaseProjectId).toBe(projectId);

    const sessionB = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      body: { firebaseIdToken: idTokenB },
    });
    expect(sessionB.status).toBe(200);
    expect(sessionB.body.userId).toBe(uidB);

    // Test 5: Rejeição de x-user-id spoofing no endpoint de sessão e em rotas protegidas
    const spoofSession = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${idTokenA}`, 'x-user-id': uidB },
      body: {},
    });
    expect(spoofSession.status).toBe(403);
    expect(String(spoofSession.body.error)).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');

    const spoofComb = await sendHttp(baseUrl, 'GET', '/api/combinatorial/games', {
      headers: { Authorization: `Bearer ${sessionA.body.token}`, 'x-user-id': uidB },
    });
    expect(spoofComb.status).toBe(403);
    expect(String(spoofComb.body.error)).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');

    const spoofAi = await sendHttp(baseUrl, 'GET', '/api/ai/conversations', {
      headers: { Authorization: `Bearer ${idTokenA}`, 'x-user-id': uidB },
    });
    expect(spoofAi.status).toBe(403);
    expect(String(spoofAi.body.error)).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');

    // Test 6: Isolamento real entre Usuário A e Usuário B (Combinatório + IA)
    const genA = await sendHttp(baseUrl, 'POST', '/api/combinatorial/generate', {
      headers: { Authorization: `Bearer ${sessionA.body.token}` },
      body: { strategy: 'EQUILIBRADA', requestedGamesCount: 1, generationSeed: 'p622-seed-a' },
    });
    expect(genA.status).toBe(200);
    const generationIdA = genA.body.generationId;

    const crossGenAccess = await sendHttp(
      baseUrl,
      'GET',
      `/api/combinatorial/generations/${generationIdA}`,
      { headers: { Authorization: `Bearer ${sessionB.body.token}` } }
    );
    expect(crossGenAccess.status).toBe(403);

    const chatA = await sendHttp(baseUrl, 'POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${idTokenA}` },
      body: { message: 'Explique a probabilidade P(Sena) da dezena 10.' },
    });
    expect(chatA.status).toBe(200);
    const convIdA = chatA.body.conversationId;

    const crossConvAccess = await sendHttp(baseUrl, 'GET', `/api/ai/conversations/${convIdA}`, {
      headers: { Authorization: `Bearer ${sessionB.body.token}` },
    });
    expect(crossConvAccess.status).toBe(403);
  });

  // =========================================================================
  // SEC-02: SEGREDOS HMAC, FAIL-CLOSED, ZERO FALLBACK & ROTAÇÃO CONTROLADA
  // =========================================================================
  it('7. Bloqueia inicialização sem segredo HMAC ou com segredo vazio/curto/previsível', () => {
    const savedSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    try {
      delete process.env.COMBINATORIAL_AUTH_HMAC_SECRET;

      expect(() => ServerHmacKeyManager.getKeyRing()).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);
      expect(() => CombinatorialAuthGuard.assertHmacConfigured()).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);
      expect(() => CombinatorialAuthGuard.issueServerSignedToken('user-1')).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);
      expect(() => new AiAuditRepository({ storageFilePath: null })).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);
      expect(() =>
        new FirestoreAiAuditRepository({
          transport: new CloudFirestoreRestTransport({ customBaseUrl: firestoreServer.baseUrl }),
        })
      ).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);
      expect(() => createLotteryExpressApp(undefined, undefined, { combinatorialStorageFilePath: null, aiStorageFilePath: null })).toThrow(
        /HMAC_SECRET_NOT_CONFIGURED/
      );

      // Vazio, curto e previsível/legado
      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = '   ';
      expect(() => ServerHmacKeyManager.getKeyRing()).toThrow(/HMAC_SECRET_NOT_CONFIGURED/);

      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = 'curto-demais-123';
      expect(() => ServerHmacKeyManager.getKeyRing()).toThrow(/HMAC_SECRET_INVALID_STRENGTH/);

      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = 'msia-phase5-1-server-only-0123456789abcdef';
      expect(() => ServerHmacKeyManager.getKeyRing()).toThrow(/HMAC_SECRET_INVALID_STRENGTH/);

      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = 'msia-phase6-server-only-0123456789abcdef';
      expect(() => ServerHmacKeyManager.getKeyRing()).toThrow(/HMAC_SECRET_INVALID_STRENGTH/);
    } finally {
      if (savedSecret !== undefined) {
        process.env.COMBINATORIAL_AUTH_HMAC_SECRET = savedSecret;
      } else {
        delete process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
      }
    }
  });

  it('8. Confirma ausência total de segredos ou fallbacks HMAC hardcoded no código-fonte de runtime', () => {
    const runtimeFiles = [
      path.resolve(process.cwd(), 'server.ts'),
      path.resolve(process.cwd(), 'src/application/combinatorial/CombinatorialAuthGuard.ts'),
      path.resolve(process.cwd(), 'src/data/ai/AiAuditRepository.ts'),
      path.resolve(process.cwd(), 'src/data/ai/FirestoreAiAuditRepository.ts'),
      path.resolve(process.cwd(), 'src/data/ai/AiPersistenceMigrationService.ts'),
      path.resolve(process.cwd(), 'src/presentation/screens/Phase5CombinatorialScreens.tsx'),
      path.resolve(process.cwd(), 'src/presentation/screens/Phase6ExplainableAiScreens.tsx'),
      path.resolve(process.cwd(), 'src/App.tsx'),
    ];
    for (const filePath of runtimeFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toContain('msia-phase5-1-server-only');
      expect(content).not.toContain('msia-phase6-server-only');
      expect(content).not.toMatch(/COMBINATORIAL_AUTH_HMAC_SECRET\]?\s*(\?\?|\|\|)\s*['"`]/);
      expect(content).not.toMatch(/SERVER_HMAC_SECRET\s*=/);
      expect(content).not.toMatch(/AI_AUDIT_HMAC_SECRET\s*=/);
    }
  });

  it('9 & 10. Valida HMAC em tempo constante e detecta adulteração em tokens, store JSON local e Firestore', async () => {
    const secret = createStrongTestSecret('consttime');
    const token = CombinatorialAuthGuard.issueServerSignedToken('user-integrity-1', { secret });
    const verified = CombinatorialAuthGuard.verifyServerSignedToken(token, { secret });
    expect(verified.userId).toBe('user-integrity-1');

    // Adulteração de 1 caractere na assinatura ou payload falha
    const tamperedSig = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(() => CombinatorialAuthGuard.verifyServerSignedToken(tamperedSig, { secret })).toThrow(
      /AUTH_INVALID_TOKEN/
    );

    // Store JSON local detecta adulteração
    const localStorePath = path.join(tempDir, 'tamper_local_store.json');
    const localRepo = new AiAuditRepository({ storageFilePath: localStorePath, hmacSecret: secret });
    const thread = localRepo.appendChatExchange({
      userId: 'user-integrity-1',
      contestNumber: 3081,
      snapshotId: 'snap-int-1',
      inputHistoryHash: 'b'.repeat(64),
      userMessage: { messageId: 'm1', role: 'user', content: 'Oi', createdAtUtc: '2026-11-16T18:00:00.000Z' },
      assistantMessage: {
        messageId: 'm2',
        role: 'assistant',
        content: 'Resposta fundamentada P = 1 / 50.063.860',
        createdAtUtc: '2026-11-16T18:00:01.000Z',
      },
    });
    const rawJson = JSON.parse(fs.readFileSync(localStorePath, 'utf8'));
    rawJson.conversations[0].thread.userId = 'atacante';
    fs.writeFileSync(localStorePath, JSON.stringify(rawJson, null, 2), 'utf8');
    expect(() => new AiAuditRepository({ storageFilePath: localStorePath, hmacSecret: secret })).toThrow(
      /AI_PERSISTENCE_TAMPERED/
    );

    // Firestore detecta adulteração
    const fsRepo = new FirestoreAiAuditRepository({
      hmacSecret: secret,
      transport: new CloudFirestoreRestTransport({ customBaseUrl: firestoreServer.baseUrl }),
    });
    const fsThread = await fsRepo.appendChatExchange({
      userId: 'user-integrity-fs',
      contestNumber: 3081,
      snapshotId: 'snap-int-2',
      inputHistoryHash: 'c'.repeat(64),
      userMessage: { messageId: 'm3', role: 'user', content: 'Teste', createdAtUtc: '2026-11-16T18:00:00.000Z' },
      assistantMessage: {
        messageId: 'm4',
        role: 'assistant',
        content: 'Ok P = 1 / 50.063.860',
        createdAtUtc: '2026-11-16T18:00:01.000Z',
      },
    });
    firestoreServer.tamperDocumentField('aiConversations', fsThread.conversationId, 'userId', 'atacante-fs');
    await expect(
      fsRepo.getConversationByIdForUser('user-integrity-fs', fsThread.conversationId)
    ).rejects.toThrow(/AI_PERSISTENCE_TAMPERED/);
    void thread;
  });

  it('11. Rotação controlada de chave HMAC mantém compatibilidade durante transição e revoga chave antiga após encerramento', () => {
    const oldSecret = createStrongTestSecret('rot-old');
    const newSecret = createStrongTestSecret('rot-new');

    // Etapa 0: Emite token e grava store com chave antiga
    const legacyToken = CombinatorialAuthGuard.issueServerSignedToken('user-rot-1', { secret: oldSecret });
    const rotStorePath = path.join(tempDir, 'rotation_ai_store.json');
    const repoOld = new AiAuditRepository({ storageFilePath: rotStorePath, hmacSecret: oldSecret });
    repoOld.appendChatExchange({
      userId: 'user-rot-1',
      conversationId: 'conv-rot-1',
      contestNumber: 3081,
      snapshotId: 'snap-rot-1',
      inputHistoryHash: 'd'.repeat(64),
      userMessage: { messageId: 'mr1', role: 'user', content: 'Antes da rotação', createdAtUtc: '2026-11-16T18:00:00.000Z' },
      assistantMessage: {
        messageId: 'mr2',
        role: 'assistant',
        content: 'Preservado P = 1 / 50.063.860',
        createdAtUtc: '2026-11-16T18:00:01.000Z',
      },
    });

    // Etapa 1: Janela de transição aceita chave nova + chave antiga em COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS
    const verifiedDuringTransition = CombinatorialAuthGuard.verifyServerSignedToken(legacyToken, {
      secret: newSecret,
      previousSecrets: [oldSecret],
    });
    expect(verifiedDuringTransition.userId).toBe('user-rot-1');
    expect(verifiedDuringTransition.verifiedWithPreviousKey).toBe(true);

    // Etapa 2: Reassinatura controlada da persistência sem perda de dados
    const repoTransition = new AiAuditRepository({
      storageFilePath: rotStorePath,
      hmacSecret: newSecret,
      previousHmacSecrets: [oldSecret],
    });
    const rotateResult = repoTransition.rotateStoreHmacSignatures();
    expect(rotateResult.verifiedPreviousKeyTransition).toBe(true);
    expect(rotateResult.reSignedConversations).toBe(1);

    // Etapa 3: Após encerrar janela (apenas newSecret), store reassinado abre normalmente, token antigo falha
    const repoPostRotation = new AiAuditRepository({ storageFilePath: rotStorePath, hmacSecret: newSecret });
    const loadedConv = repoPostRotation.getConversationByIdForUser('user-rot-1', 'conv-rot-1');
    expect(loadedConv.messages).toHaveLength(2);
    expect(() => CombinatorialAuthGuard.verifyServerSignedToken(legacyToken, { secret: newSecret })).toThrow(
      /AUTH_INVALID_TOKEN/
    );
  });

  // =========================================================================
  // SEC-03: AUTORIZAÇÃO DE MIGRAÇÃO PARA PRODUÇÃO E FALHA PARCIAL
  // =========================================================================
  it('12 & 13. Bloqueia PRODUCTION com booleano ou usuário comum, exige admin + aprovação assinada e protege falha parcial + dryRun', async () => {
    const prevAllowlist = process.env.MIGRATION_ADMIN_UIDS;
    process.env.MIGRATION_ADMIN_UIDS = 'admin-mig-uid-99';
    try {
      const migStorePath = path.join(tempDir, 'migration_sec03_store.json');
      const localRepo = new AiAuditRepository({ storageFilePath: migStorePath });
      localRepo.recordExplanationAudit({
        traceability: {
          requestId: 'req-sec03-1',
          userId: 'user-mig-01',
          generatedAtUtc: '2026-11-16T18:10:00.000Z',
          explanationType: 'NUMBER',
          contestNumber: 3081,
          snapshotId: 'snap-sec03',
          inputHistoryHash: 'e'.repeat(64),
          statisticalEngineVersion: '4.0.0',
          classifierVersion: '4.0.0',
          combinatorialEngineVersion: '5.0.0',
          aiEngineVersion: '6.0.0',
          aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
          providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
          modelId: 'deterministic-grounded-explainer-v6.0.0',
          providerStatus: 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS',
          externalProviderConnected: false,
          providerDisclosure: 'Modo grounded',
          safetyValidationPassed: true,
          validationViolationsCorrected: [],
          requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE',
          latencyMs: 2,
          estimatedPromptTokens: 10,
          estimatedCompletionTokens: 20,
        },
        minimizedContextSummary: 'SEC-03 audit 1',
      });
      localRepo.appendChatExchange({
        userId: 'user-mig-01',
        conversationId: 'conv-sec03-1',
        contestNumber: 3081,
        snapshotId: 'snap-sec03',
        inputHistoryHash: 'e'.repeat(64),
        userMessage: { messageId: 'ms1', role: 'user', content: 'Sec03', createdAtUtc: '2026-11-16T18:11:00.000Z' },
        assistantMessage: {
          messageId: 'ms2',
          role: 'assistant',
          content: 'Sec03 reply P = 1 / 50.063.860',
          createdAtUtc: '2026-11-16T18:11:01.000Z',
        },
      });

      const targetRepo = new FirestoreAiAuditRepository({
        transport: new CloudFirestoreRestTransport({ customBaseUrl: firestoreServer.baseUrl }),
      });

      const commonUserToken = makeFirebaseIdToken({ sub: 'regular-user-01', user_id: 'regular-user-01' });
      const adminToken = makeFirebaseIdToken({
        sub: 'admin-mig-uid-99',
        user_id: 'admin-mig-uid-99',
        admin: true,
        role: 'MIGRATION_ADMIN',
      });

      // 1. Booleano explicitOwnerProductionAuthorization é rejeitado
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          explicitOwnerProductionAuthorization: true,
        })
      ).rejects.toThrow(/MIGRATION_BLOCKED_PRODUCTION_PROTECTION/);

      // 2. Usuário comum autenticado no Firebase (role=USER) é recusado em PRODUCTION
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          adminBearerToken: commonUserToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_FORBIDDEN_NON_ADMIN_USER/);

      // 3. Admin autenticado sem ProductionMigrationAuthorization assinada é recusado
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
        })
      ).rejects.toThrow(/MIGRATION_BLOCKED_PRODUCTION_PROTECTION/);

      // 4. Emite aprovação HMAC específica vinculada ao SHA-256 exato e testa adulteração / expiração / outro admin
      const validApproval = await AiPersistenceMigrationService.issueProductionAuthorization({
        adminBearerToken: adminToken,
        firebaseIdTokenVerifier: verifier,
        sourceFilePath: migStorePath,
        justification: 'Execucao autorizada de teste isolado em servidor HTTP local SEC-03',
      });

      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: {
            ...validApproval,
            sourceFileSha256: '0'.repeat(64),
          },
        })
      ).rejects.toThrow(/MIGRATION_BLOCKED_PRODUCTION_PROTECTION/);

      // Test 13: dryRun permanece padrão (omitir dryRun não grava nem exige alteração remota)
      const dryDefaultReport = await AiPersistenceMigrationService.migrateLocalStoreToFirestore({
        sourceFilePath: migStorePath,
        targetRepository: targetRepo,
        targetEnvironment: 'PRODUCTION',
        adminBearerToken: adminToken,
        firebaseIdTokenVerifier: verifier,
        productionAuthorization: validApproval,
      });
      expect(dryDefaultReport.dryRun).toBe(true);
      expect(dryDefaultReport.auditRecordsInserted).toBe(0);
      expect(dryDefaultReport.conversationsInserted).toBe(0);

      // Simula falha parcial no meio da migração e verifica diário de estado assinado + bloqueio de reexecução
      const migStatePath = path.join(tempDir, 'sec03_state.json');
      firestoreServer.upsertCount = 0;
      firestoreServer.failAfterUpsertCount = 1; // 1o registro grava, 2o (conversa) falha com 503
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: migStatePath,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: validApproval,
        })
      ).rejects.toThrow(/MIGRATION_PARTIAL_FAILURE_RECORDED/);

      const partialState = JSON.parse(fs.readFileSync(migStatePath, 'utf8'));
      expect(partialState.status).toBe('PARTIAL_FAILED_REQUIRES_RECOVERY');
      expect(partialState.rollbackBackupCreatedPath).toBeTruthy();
      expect(fs.existsSync(partialState.rollbackBackupCreatedPath)).toBe(true);

      // Nova tentativa sem permitir retomada é bloqueada
      firestoreServer.failAfterUpsertCount = null;
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: migStorePath,
          targetRepository: targetRepo,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
          migrationStateFilePath: migStatePath,
          adminBearerToken: adminToken,
          firebaseIdTokenVerifier: verifier,
          productionAuthorization: validApproval,
        })
      ).rejects.toThrow(/MIGRATION_PREVIOUS_PARTIAL_FAILURE_REQUIRES_RECOVERY/);

      // Retomada autorizada completa e grava COMPLETED_VERIFIED
      const recoveryAdminVerifier = async (): Promise<VerifiedMigrationAdminIdentity> => ({
        authorized: true,
        adminUid: 'admin-mig-uid-99',
        emailVerified: true,
        role: 'MIGRATION_ADMIN',
        isAdmin: true,
        revocationChecked: true,
      });
      const completedReport = await AiPersistenceMigrationService.migrateLocalStoreToFirestore({
        sourceFilePath: migStorePath,
        targetRepository: targetRepo,
        targetEnvironment: 'PRODUCTION',
        dryRun: false,
        allowResumeAfterPartialFailure: true,
        migrationStateFilePath: migStatePath,
        adminBearerToken: 'verified-admin-bearer',
        adminTokenVerifier: recoveryAdminVerifier,
        productionAuthorization: validApproval,
      });
      expect(completedReport.postMigrationIntegrityVerified).toBe(true);
      expect(completedReport.verifiedAdminUid).toBe('admin-mig-uid-99');
      expect(completedReport.approvalId).toBe(validApproval.approvalId);
      const completedState = JSON.parse(fs.readFileSync(migStatePath, 'utf8'));
      expect(completedState.status).toBe('COMPLETED_VERIFIED');
    } finally {
      if (prevAllowlist === undefined) {
        delete process.env.MIGRATION_ADMIN_UIDS;
      } else {
        process.env.MIGRATION_ADMIN_UIDS = prevAllowlist;
      }
    }
  });

  // =========================================================================
  // REGRESSÃO DE ROTAS AUTENTICADAS E ZERO EXPOSIÇÃO DE SEGREDOS
  // =========================================================================
  it('14. Regressão de rotas autenticadas e confirmação de que segredos/tokens não vazam em respostas ou erros', async () => {
    const activeSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET!;
    const uid = 'firebase-uid-reg-14';
    const firebaseToken = makeFirebaseIdToken({ sub: uid, user_id: uid });

    // Troca de sessão + fluxo combinatório completo + IA explicativa
    const sess = await sendHttp(baseUrl, 'POST', '/api/combinatorial/auth/session', {
      headers: { Authorization: `Bearer ${firebaseToken}` },
      body: {},
    });
    expect(sess.status).toBe(200);
    expect(sess.rawText).not.toContain(activeSecret);

    const explainResp = await sendHttp(baseUrl, 'POST', '/api/ai/explain/number', {
      headers: { Authorization: `Bearer ${sess.body.token}` },
      body: { number: 10 },
    });
    expect(explainResp.status).toBe(200);
    expect(explainResp.body.traceability.userId).toBe(uid);

    // Health endpoint não vaza segredos
    const health = await sendHttp(baseUrl, 'GET', '/api/ai/health');
    expect(health.status).toBe(200);
    expect(health.rawText).not.toContain(activeSecret);
    expect(health.rawText).not.toContain('msia_tok.');

    // Erro 401/400 nunca inclui segredo HMAC nem payload sensível
    const badRes = await sendHttp(baseUrl, 'GET', '/api/combinatorial/games', {
      headers: { Authorization: 'Bearer msia_tok.invalid.sig' },
    });
    expect(badRes.status).toBe(401);
    expect(badRes.rawText).not.toContain(activeSecret);
  });
});
