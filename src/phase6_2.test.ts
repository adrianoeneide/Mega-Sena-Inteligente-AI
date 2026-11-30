/**
 * BATERIA DE TESTES DA FASE 6.2 — FECHAMENTO CONTROLADO DAS PENDÊNCIAS TÉCNICAS
 * Identificador: MEGASENA_FASE_6_2_CONTROLLED_TECHNICAL_GAP_CLOSURE_V1
 *
 * Cobre integralmente:
 * - Subfase A: Persistência durável e isolamento multi-instância via Cloud Firestore REST v1
 *   (servidor HTTP real em 127.0.0.1 persistindo em arquivo atômico em disco, SEM mock em memória apenas)
 *   incluindo concorrência otimista (`updateTime`), idempotência, paginação por cursor, retenção,
 *   limites de documento/mensagem, indisponibilidade (503), timeout, adulteração (HMAC/SHA-256),
 *   isolamento entre usuários e migração reversível.
 * - Subfase B: Auditoria estrutural dos módulos Kotlin Android, MVVM e testes JUnit4 sem chaves embutidas.
 * - Subfase C: Prontidão técnica Gemini (`@google/genai`, `gemini-4-hydrogen`), classificação de erros,
 *   fallback seguro, não execução de chamadas faturadas sem autorização e suíte opt-in controlada.
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { CombinatorialAuthGuard } from './application/combinatorial/CombinatorialAuthGuard';
import { AiAuditRepository } from './data/ai/AiAuditRepository';
import { AiPersistenceMigrationService } from './data/ai/AiPersistenceMigrationService';
import { AiProviderAdapter } from './data/ai/AiProviderAdapter';
import {
  CloudFirestoreRestTransport,
  FirestoreAiAuditRepository,
  decodeFirestoreDocumentFields,
  encodeFirestoreDocumentFields,
} from './data/ai/FirestoreAiAuditRepository';

interface StoredFirestoreDoc {
  readonly fields: Record<string, any>;
  readonly updateTime: string;
}

/**
 * Servidor HTTP real implementando o subconjunto oficial da Cloud Firestore REST API v1
 * (`GET`, `PATCH ?currentDocument.*`, `DELETE`, `:runQuery`) persistido atomicamente em disco
 * para validar múltiplas instâncias independentes do backend via transporte de rede TCP real.
 */
class LocalFirestoreRestTestServer {
  private readonly storeFilePath: string;
  private server: http.Server | null = null;
  public baseUrl = '';
  public forcedStatus: number | null = null;
  public artificialDelayMs = 0;
  private writeSeq = 0;

  public constructor(storeFilePath: string) {
    this.storeFilePath = storeFilePath;
    if (!fs.existsSync(this.storeFilePath)) {
      this.writeState({});
    }
  }

  private readState(): Record<string, Record<string, StoredFirestoreDoc>> {
    if (!fs.existsSync(this.storeFilePath)) return {};
    return JSON.parse(fs.readFileSync(this.storeFilePath, 'utf8'));
  }

  private writeState(state: Record<string, Record<string, StoredFirestoreDoc>>): void {
    const tmp = `${this.storeFilePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.storeFilePath);
  }

  public tamperDocumentField(collection: string, docId: string, fieldName: string, newValue: any): void {
    const state = this.readState();
    const doc = state[collection]?.[docId];
    if (!doc) throw new Error(`Doc ${collection}/${docId} not found to tamper`);
    const decoded = decodeFirestoreDocumentFields(doc.fields);
    decoded[fieldName] = newValue;
    state[collection][docId] = {
      fields: encodeFirestoreDocumentFields(decoded) as Record<string, any>,
      updateTime: doc.updateTime,
    };
    this.writeState(state);
  }

  public async start(): Promise<void> {
    this.server = http.createServer(async (req, res) => {
      req.on('error', () => {
        if (!res.writableEnded) res.destroy();
      });
      try {
        if (this.artificialDelayMs > 0) {
          await new Promise((r) => setTimeout(r, this.artificialDelayMs));
        }
        if (req.destroyed || res.writableEnded) {
          return;
        }
        if (this.forcedStatus !== null) {
          res.statusCode = this.forcedStatus;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { code: this.forcedStatus, message: 'Injected Firestore outage' } }));
          return;
        }

        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(parsedUrl.pathname);

        let rawBody = '';
        for await (const chunk of req) {
          rawBody += chunk;
        }

        // POST .../documents:runQuery
        if (req.method === 'POST' && pathname.endsWith('/documents:runQuery')) {
          const body = rawBody ? JSON.parse(rawBody) : {};
          const sq = body.structuredQuery ?? {};
          const collection = sq.from?.[0]?.collectionId;
          const filterUser = sq.where?.fieldFilter?.value?.stringValue;
          const orderField = sq.orderBy?.[0]?.field?.fieldPath ?? 'updatedAtUtc';
          const limit = typeof sq.limit === 'number' ? sq.limit : 50;
          const startAfterVal = sq.startAt?.values?.[0]?.stringValue ?? null;

          const state = this.readState();
          const colDocs = state[collection] ?? {};
          const matched = Object.entries(colDocs)
            .map(([docId, snap]) => ({
              docId,
              snap,
              decoded: decodeFirestoreDocumentFields(snap.fields),
            }))
            .filter((item) => item.decoded.userId === filterUser)
            .sort((a, b) =>
              String(b.decoded[orderField] ?? '').localeCompare(String(a.decoded[orderField] ?? ''))
            );

          const filteredAfter = startAfterVal
            ? matched.filter((item) => String(item.decoded[orderField] ?? '') < startAfterVal)
            : matched;

          const limited = filteredAfter.slice(0, limit).map((item) => ({
            document: {
              name: `projects/test/databases/test/documents/${collection}/${item.docId}`,
              fields: item.snap.fields,
              updateTime: item.snap.updateTime,
            },
          }));

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(limited));
          return;
        }

        const docsMarker = '/documents/';
        const idx = pathname.indexOf(docsMarker);
        if (idx < 0) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
          return;
        }

        const rel = pathname.slice(idx + docsMarker.length);
        const parts = rel.split('/').filter(Boolean);
        if (parts.length !== 2) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid collection/docId path' }));
          return;
        }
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
          const body = rawBody ? JSON.parse(rawBody) : {};
          const existsPrecond = parsedUrl.searchParams.get('currentDocument.exists');
          const expectedUpdateTime = parsedUrl.searchParams.get('currentDocument.updateTime');
          const existing = state[collection][docId];

          if (existsPrecond === 'false' && existing) {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, message: 'ALREADY_EXISTS' } }));
            return;
          }
          if (expectedUpdateTime && (!existing || existing.updateTime !== expectedUpdateTime)) {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: { code: 409, message: 'FAILED_PRECONDITION updateTime mismatch' } }));
            return;
          }

          this.writeSeq += 1;
          const newUpdateTime = `2026-11-16T18:00:${String(this.writeSeq % 60).padStart(2, '0')}.${String(this.writeSeq).padStart(6, '0')}Z`;
          state[collection][docId] = {
            fields: body.fields ?? {},
            updateTime: newUpdateTime,
          };
          this.writeState(state);

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              name: `projects/test/databases/test/documents/${collection}/${docId}`,
              fields: body.fields ?? {},
              updateTime: newUpdateTime,
            })
          );
          return;
        }

        if (req.method === 'DELETE') {
          if (!state[collection][docId]) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'NOT_FOUND' }));
            return;
          }
          delete state[collection][docId];
          this.writeState(state);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({}));
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      } catch {
        if (!res.writableEnded) {
          res.destroy();
        }
      }
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = this.server.address() as AddressInfo;
    this.baseUrl = `http://127.0.0.1:${addr.port}/v1`;
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve());
    });
    this.server = null;
  }
}

async function sendJsonRequest(
  baseUrl: string,
  method: string,
  pathname: string,
  options: {
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed };
}

describe('Fase 6.2 — Fechamento Controlado das Pendências Técnicas (Persistência Multi-Instância, Android & Gemini)', () => {
  let tempDir = '';
  let firestoreServer: LocalFirestoreRestTestServer;
  let serverA: http.Server;
  let serverB: http.Server;
  let baseUrlA = '';
  let baseUrlB = '';
  let repoA: FirestoreAiAuditRepository;
  let repoB: FirestoreAiAuditRepository;

  const userA = 'user-p62-alpha';
  const userB = 'user-p62-beta';
  const tokenUserA = CombinatorialAuthGuard.issueServerSignedToken(userA);
  const tokenUserB = CombinatorialAuthGuard.issueServerSignedToken(userB);

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msia-p62-'));
    firestoreServer = new LocalFirestoreRestTestServer(path.join(tempDir, 'firestore_disk.json'));
    await firestoreServer.start();

    const transportA = new CloudFirestoreRestTransport({
      customBaseUrl: firestoreServer.baseUrl,
      projectId: 'affable-keep-6c70r',
      databaseId: 'ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff',
      requestTimeoutMs: 1500,
    });
    const transportB = new CloudFirestoreRestTransport({
      customBaseUrl: firestoreServer.baseUrl,
      projectId: 'affable-keep-6c70r',
      databaseId: 'ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff',
      requestTimeoutMs: 1500,
    });

    repoA = new FirestoreAiAuditRepository({
      transport: transportA,
      maxConversationsPerUser: 5,
      maxMessagesPerConversation: 20,
      retentionDays: 30,
    });
    repoB = new FirestoreAiAuditRepository({
      transport: transportB,
      maxConversationsPerUser: 5,
      maxMessagesPerConversation: 20,
      retentionDays: 30,
    });

    const instanceA = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: null,
      aiAuditRepository: repoA,
      aiProviderOptions: { apiKey: null },
    });
    const instanceB = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: null,
      aiAuditRepository: repoB,
      aiProviderOptions: { apiKey: null },
    });

    serverA = await new Promise<http.Server>((resolve) => {
      const s = instanceA.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    serverB = await new Promise<http.Server>((resolve) => {
      const s = instanceB.app.listen(0, '127.0.0.1', () => resolve(s));
    });

    baseUrlA = `http://127.0.0.1:${(serverA.address() as AddressInfo).port}`;
    baseUrlB = `http://127.0.0.1:${(serverB.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((r) => serverA?.close(() => r())),
      new Promise<void>((r) => serverB?.close(() => r())),
    ]);
    await firestoreServer?.stop();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // ==========================================================================
  // SUBFASE A: PERSISTÊNCIA DURÁVEL E MULTI-INSTÂNCIA VIA CLOUD FIRESTORE REST
  // ==========================================================================
  describe('Subfase A — Persistência Durável e Isolamento Multi-Instância (Firestore REST v1)', () => {
    it('A1. Instância A grava e Instância B (completamente separada) lê conversa e registros persistidos', async () => {
      const healthA = await sendJsonRequest(baseUrlA, 'GET', '/api/ai/health');
      expect(healthA.status).toBe(200);
      expect(healthA.body.persistenceBackend).toBe('CLOUD_FIRESTORE_MULTI_INSTANCE');

      const chatResp = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${tokenUserA}` },
        body: { message: 'Explique o comportamento histórico da dezena 10 e a probabilidade da Mega-Sena.' },
      });
      expect(chatResp.status).toBe(200);
      const convId = chatResp.body.conversationId;
      expect(convId).toBeTruthy();

      // Instância B lê o estado remoto sem compartilhar memória com a Instância A
      const listFromB = await sendJsonRequest(baseUrlB, 'GET', '/api/ai/conversations', {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      });
      expect(listFromB.status).toBe(200);
      expect(listFromB.body.items.some((c: any) => c.conversationId === convId)).toBe(true);

      const threadFromB = await sendJsonRequest(baseUrlB, 'GET', `/api/ai/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      });
      expect(threadFromB.status).toBe(200);
      expect(threadFromB.body.userId).toBe(userA);
      expect(threadFromB.body.messages).toHaveLength(2);
      expect(threadFromB.body.snapshotId).toBe(chatResp.body.traceability.snapshotId);
    });

    it('A2. Duas instâncias simultâneas executam escritas concorrentes na mesma conversa usando concorrência otimista (updateTime)', async () => {
      const initial = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${tokenUserA}` },
        body: { message: 'Iniciar conversa concorrente sobre a dezena 05.' },
      });
      expect(initial.status).toBe(200);
      const convId = initial.body.conversationId;

      const [resFromA, resFromB] = await Promise.all([
        sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
          headers: { Authorization: `Bearer ${tokenUserA}` },
          body: { conversationId: convId, message: 'Turno simultâneo enviado pela Instância A sobre a dezena 23.' },
        }),
        sendJsonRequest(baseUrlB, 'POST', '/api/ai/chat', {
          headers: { Authorization: `Bearer ${tokenUserA}` },
          body: { conversationId: convId, message: 'Turno simultâneo enviado pela Instância B sobre a dezena 42.' },
        }),
      ]);

      expect(resFromA.status).toBe(200);
      expect(resFromB.status).toBe(200);

      // Ambas as mensagens (inicial + A + B = 6 mensagens = 3 turnos) devem estar preservadas após retry otimista
      const finalThread = await sendJsonRequest(baseUrlA, 'GET', `/api/ai/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      });
      expect(finalThread.status).toBe(200);
      expect(finalThread.body.messages).toHaveLength(6);
    });

    it('A3. Bloqueia estritamente acesso cruzado entre usuários, tokens inválidos e falsificação de x-user-id entre instâncias', async () => {
      const createdByA = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${tokenUserA}` },
        body: { message: 'Conversa privada do usuário A sobre estratégia MISTA.' },
      });
      expect(createdByA.status).toBe(200);
      const convA = createdByA.body.conversationId;

      // Sem autenticação -> 401
      const unauth = await sendJsonRequest(baseUrlB, 'GET', '/api/ai/conversations');
      expect(unauth.status).toBe(401);

      // Apenas x-user-id sem Bearer -> 401
      const headerOnly = await sendJsonRequest(baseUrlB, 'GET', `/api/ai/conversations/${convA}`, {
        headers: { 'x-user-id': userA },
      });
      expect(headerOnly.status).toBe(401);

      // Usuário B com token próprio tentando forjar x-user-id do usuário A -> 403 SPOOFING
      const spoofedHeader = await sendJsonRequest(baseUrlB, 'GET', `/api/ai/conversations/${convA}`, {
        headers: {
          Authorization: `Bearer ${tokenUserB}`,
          'x-user-id': userA,
        },
      });
      expect(spoofedHeader.status).toBe(403);
      expect(String(spoofedHeader.body.error)).toContain('SECURITY_USER_ID_SPOOFING_DETECTED');

      // Usuário B tentando ler, continuar ou excluir conversa do usuário A -> 403 FORBIDDEN_CROSS_USER_ACCESS
      const readCross = await sendJsonRequest(baseUrlB, 'GET', `/api/ai/conversations/${convA}`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      expect(readCross.status).toBe(403);

      const writeCross = await sendJsonRequest(baseUrlB, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${tokenUserB}` },
        body: { conversationId: convA, message: 'Tentativa de sequestro de thread.' },
      });
      expect(writeCross.status).toBe(403);

      const delCross = await sendJsonRequest(baseUrlB, 'DELETE', `/api/ai/conversations/${convA}`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      expect(delCross.status).toBe(403);
    });

    it('A4. Exclusão autorizada em uma instância é propagada e persiste em todas as instâncias', async () => {
      const created = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${tokenUserB}` },
        body: { message: 'Conversa temporária para teste de exclusão distribuída.' },
      });
      expect(created.status).toBe(200);
      const convId = created.body.conversationId;

      const delRes = await sendJsonRequest(baseUrlA, 'DELETE', `/api/ai/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      expect(delRes.status).toBe(200);
      expect(delRes.body.deletedConversationId).toBe(convId);

      const getAfterDelFromB = await sendJsonRequest(baseUrlB, 'GET', `/api/ai/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${tokenUserB}` },
      });
      expect(getAfterDelFromB.status).toBe(404);
    });

    it('A5. Trata indisponibilidade do Firestore (503) e timeout sem silenciar falha e recupera após restauração', async () => {
      try {
        firestoreServer.forcedStatus = 503;
        const outageRes = await sendJsonRequest(baseUrlA, 'GET', '/api/ai/conversations', {
          headers: { Authorization: `Bearer ${tokenUserA}` },
        });
        expect(outageRes.status).toBe(503);
        expect(String(outageRes.body.error)).toContain('AI_FIRESTORE_UNAVAILABLE');

        firestoreServer.forcedStatus = null;
        firestoreServer.artificialDelayMs = 2000; // maior que requestTimeoutMs=1500
        const timeoutRes = await sendJsonRequest(baseUrlA, 'GET', '/api/ai/conversations', {
          headers: { Authorization: `Bearer ${tokenUserA}` },
        });
        expect(timeoutRes.status).toBe(503);
        expect(String(timeoutRes.body.error)).toContain('AI_PERSISTENCE_TIMEOUT');
      } finally {
        firestoreServer.forcedStatus = null;
        firestoreServer.artificialDelayMs = 0;
      }

      // Recuperação imediata após restabelecimento do Firestore
      const recovered = await sendJsonRequest(baseUrlB, 'GET', '/api/ai/conversations', {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      });
      expect(recovered.status).toBe(200);
    });

    it('A6. Suporta paginação por cursor, idempotência, limites de documento/mensagem, retenção e detecção de adulteração HMAC', async () => {
      const pageUser = 'user-p62-pager';
      const pageToken = CombinatorialAuthGuard.issueServerSignedToken(pageUser);

      // Cria 4 conversas com timestamps distintos para paginação
      const createdIds: string[] = [];
      for (let i = 1; i <= 4; i++) {
        await new Promise((r) => setTimeout(r, 15));
        const res = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
          headers: { Authorization: `Bearer ${pageToken}` },
          body: { message: `Consulta paginada número ${i} sobre a dezena ${10 + i}.` },
        });
        expect(res.status).toBe(200);
        createdIds.push(res.body.conversationId);
      }

      // Página 1 (limit=2)
      const p1 = await sendJsonRequest(baseUrlB, 'GET', '/api/ai/conversations?limit=2', {
        headers: { Authorization: `Bearer ${pageToken}` },
      });
      expect(p1.status).toBe(200);
      expect(p1.body.items).toHaveLength(2);
      expect(p1.body.hasMore).toBe(true);
      expect(p1.body.nextCursor).toBeTruthy();

      // Página 2 usando nextCursor
      const p2 = await sendJsonRequest(
        baseUrlA,
        'GET',
        `/api/ai/conversations?limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`,
        { headers: { Authorization: `Bearer ${pageToken}` } }
      );
      expect(p2.status).toBe(200);
      expect(p2.body.items).toHaveLength(2);
      expect(p2.body.hasMore).toBe(false);

      // Cursor malformado rejeitado com HTTP 400
      const badCursor = await sendJsonRequest(
        baseUrlA,
        'GET',
        '/api/ai/conversations?cursor=invalid-cursor-###',
        { headers: { Authorization: `Bearer ${pageToken}` } }
      );
      expect(badCursor.status).toBe(400);

      // Idempotência direta no repositório Firestore
      const idemThread1 = await repoA.appendChatExchange({
        userId: pageUser,
        conversationId: createdIds[0],
        contestNumber: 3081,
        snapshotId: 'snap-test',
        inputHistoryHash: 'a'.repeat(64),
        idempotencyKey: 'idem-exchange-001',
        userMessage: {
          messageId: 'm1',
          role: 'user',
          content: 'Pergunta idempotente',
          createdAtUtc: new Date().toISOString(),
        },
        assistantMessage: {
          messageId: 'm2',
          role: 'assistant',
          content: 'Resposta idempotente P(Sena) = 1 / 50.063.860',
          createdAtUtc: new Date().toISOString(),
        },
      });
      const idemThread2 = await repoB.appendChatExchange({
        userId: pageUser,
        conversationId: createdIds[0],
        contestNumber: 3081,
        snapshotId: 'snap-test',
        inputHistoryHash: 'a'.repeat(64),
        idempotencyKey: 'idem-exchange-001',
        userMessage: {
          messageId: 'm1-dup',
          role: 'user',
          content: 'Pergunta duplicada',
          createdAtUtc: new Date().toISOString(),
        },
        assistantMessage: {
          messageId: 'm2-dup',
          role: 'assistant',
          content: 'Resposta duplicada P(Sena) = 1 / 50.063.860',
          createdAtUtc: new Date().toISOString(),
        },
      });
      expect(idemThread2.messages.length).toBe(idemThread1.messages.length);

      // Limite de tamanho de mensagem (>8000 chars)
      await expect(
        repoA.appendChatExchange({
          userId: pageUser,
          contestNumber: 3081,
          snapshotId: 'snap-test',
          inputHistoryHash: 'a'.repeat(64),
          userMessage: {
            messageId: 'm-big',
            role: 'user',
            content: 'X'.repeat(8500),
            createdAtUtc: new Date().toISOString(),
          },
          assistantMessage: {
            messageId: 'm-ok',
            role: 'assistant',
            content: 'Ok P(Sena) = 1 / 50.063.860',
            createdAtUtc: new Date().toISOString(),
          },
        })
      ).rejects.toThrow(/AI_MESSAGE_SIZE_LIMIT_EXCEEDED/);

      // Expurgo por retenção expirada no futuro
      const futureIso = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString();
      const purgeRes = await repoA.purgeExpiredRecordsForUser(pageUser, futureIso);
      expect(purgeRes.deletedConversations).toBeGreaterThanOrEqual(4);

      // Adulteração de documento armazenado no Firestore deve falhar na verificação HMAC (HTTP 500)
      const victim = await sendJsonRequest(baseUrlA, 'POST', '/api/ai/chat', {
        headers: { Authorization: `Bearer ${pageToken}` },
        body: { message: 'Mensagem íntegra antes da adulteração.' },
      });
      expect(victim.status).toBe(200);
      firestoreServer.tamperDocumentField(
        'aiConversations',
        victim.body.conversationId,
        'userId',
        'atacante-externo'
      );
      const tamperedRead = await sendJsonRequest(
        baseUrlB,
        'GET',
        `/api/ai/conversations/${victim.body.conversationId}`,
        { headers: { Authorization: `Bearer ${pageToken}` } }
      );
      expect(tamperedRead.status).toBe(500);
    });

    it('A7. Migração reversível Local JSON -> Firestore bloqueia PRODUCTION, cria backup, preserva IDs/hashes e é idempotente', async () => {
      const localJsonPath = path.join(tempDir, 'legacy_ai_audit_store.json');
      const localRepo = new AiAuditRepository({ storageFilePath: localJsonPath });
      const migrateUser = 'user-p62-migrate';

      const rec = localRepo.recordExplanationAudit({
        traceability: {
          requestId: 'req-mig-1',
          userId: migrateUser,
          generatedAtUtc: '2026-11-10T12:00:00.000Z',
          explanationType: 'NUMBER',
          contestNumber: 3081,
          snapshotId: 'snap-legacy-3080',
          inputHistoryHash: 'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a',
          statisticalEngineVersion: '4.0.0',
          classifierVersion: '4.0.0',
          combinatorialEngineVersion: '5.0.0',
          aiEngineVersion: '6.0.0',
          aiPolicyVersion: 'v6.0.0-SCIENTIFIC-STRICT',
          providerId: 'GROUNDED_DETERMINISTIC_EXPLAINER',
          modelId: 'deterministic-grounded-explainer-v6.0.0',
          providerStatus: 'DEMO_GROUNDED_MODE_NO_EXTERNAL_CREDENTIALS',
          externalProviderConnected: false,
          providerDisclosure: 'Modo grounded local',
          safetyValidationPassed: true,
          validationViolationsCorrected: [],
          requestStatus: 'SUCCESS_GROUNDED_DETERMINISTIC_MODE',
          latencyMs: 3,
          estimatedPromptTokens: 20,
          estimatedCompletionTokens: 40,
        },
        minimizedContextSummary: 'ExplainNumber(10) legacy migration test',
      });

      const thread = localRepo.appendChatExchange({
        userId: migrateUser,
        conversationId: 'conv-legacy-preserved-01',
        contestNumber: 3081,
        snapshotId: 'snap-legacy-3080',
        inputHistoryHash: 'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a',
        userMessage: {
          messageId: 'm-leg-1',
          role: 'user',
          content: 'Pergunta histórica preservada na migração',
          createdAtUtc: '2026-11-10T12:01:00.000Z',
        },
        assistantMessage: {
          messageId: 'm-leg-2',
          role: 'assistant',
          content: 'Resposta histórica P(Sena) = 1 / 50.063.860',
          createdAtUtc: '2026-11-10T12:01:01.000Z',
        },
      });

      // 1. Produção bloqueada sem autorização explícita
      await expect(
        AiPersistenceMigrationService.migrateLocalStoreToFirestore({
          sourceFilePath: localJsonPath,
          targetRepository: repoA,
          targetEnvironment: 'PRODUCTION',
          dryRun: false,
        })
      ).rejects.toThrow(/MIGRATION_BLOCKED_PRODUCTION_PROTECTION/);

      // 2. Dry-run não grava nem altera destino
      const dryReport = await AiPersistenceMigrationService.migrateLocalStoreToFirestore({
        sourceFilePath: localJsonPath,
        targetRepository: repoA,
        targetEnvironment: 'EMULATOR',
        dryRun: true,
      });
      expect(dryReport.dryRun).toBe(true);
      expect(dryReport.auditRecordsFound).toBe(1);
      expect(dryReport.conversationsFound).toBe(1);
      expect(dryReport.conversationsInserted).toBe(0);

      // 3. Execução controlada cria cópia de rollback e migra preservando IDs/timestamps/hashes
      const migReport = await AiPersistenceMigrationService.migrateLocalStoreToFirestore({
        sourceFilePath: localJsonPath,
        targetRepository: repoA,
        targetEnvironment: 'EMULATOR',
        dryRun: false,
      });
      expect(migReport.rollbackBackupCreatedPath).toBeTruthy();
      expect(fs.existsSync(migReport.rollbackBackupCreatedPath!)).toBe(true);
      expect(migReport.auditRecordsInserted).toBe(1);
      expect(migReport.conversationsInserted).toBe(1);
      expect(migReport.postMigrationIntegrityVerified).toBe(true);

      // 4. Reexecução é 100% idempotente
      const idempotentReport = await AiPersistenceMigrationService.migrateLocalStoreToFirestore({
        sourceFilePath: localJsonPath,
        targetRepository: repoB,
        targetEnvironment: 'EMULATOR',
        dryRun: false,
      });
      expect(idempotentReport.auditRecordsInserted).toBe(0);
      expect(idempotentReport.auditRecordsSkippedIdempotent).toBe(1);
      expect(idempotentReport.conversationsInserted).toBe(0);
      expect(idempotentReport.conversationsSkippedIdempotent).toBe(1);

      const loadedFromB = await repoB.getConversationByIdForUser(migrateUser, thread.conversationId);
      expect(loadedFromB.createdAtUtc).toBe('2026-11-10T12:01:00.000Z');
      expect(loadedFromB.inputHistoryHash).toBe(thread.inputHistoryHash);
      const loadedAuditsB = await repoB.listAuditRecordsForUser(migrateUser);
      expect(loadedAuditsB.some((a) => a.auditId === rec.auditId)).toBe(true);
    });
  });

  // ==========================================================================
  // SUBFASE B: VALIDAÇÃO ESTRUTURAL ANDROID KOTLIN NATIVA E AUSÊNCIA DE SEGREDOS
  // ==========================================================================
  describe('Subfase B — Integração Android Kotlin MVVM e Conformidade de Segurança', () => {
    it('B1. Engine Kotlin Phase 6 está integrada a UiState, ViewModel, AppNavHost, DashboardScreen, ExplainableAiScreen e testes JUnit4 sem chaves embutidas', () => {
      const androidRoot = path.resolve(
        process.cwd(),
        'android/app/src/main/java/br/com/megasenainteligente/ai'
      );
      const androidTestRoot = path.resolve(
        process.cwd(),
        'android/app/src/test/java/br/com/megasenainteligente/ai/testing'
      );

      const engineKt = fs.readFileSync(path.join(androidRoot, 'domain/ExplainableAiEnginePhase6.kt'), 'utf8');
      const uiStateKt = fs.readFileSync(path.join(androidRoot, 'presentation/state/UiState.kt'), 'utf8');
      const viewModelKt = fs.readFileSync(path.join(androidRoot, 'presentation/viewmodel/MainUiViewModel.kt'), 'utf8');
      const navHostKt = fs.readFileSync(path.join(androidRoot, 'presentation/navigation/AppNavHost.kt'), 'utf8');
      const dashboardKt = fs.readFileSync(path.join(androidRoot, 'presentation/screens/DashboardScreen.kt'), 'utf8');
      const aiScreenKt = fs.readFileSync(path.join(androidRoot, 'presentation/screens/ExplainableAiScreen.kt'), 'utf8');
      const phase6JunitKt = fs.readFileSync(path.join(androidTestRoot, 'Phase6ExplainableAiTest.kt'), 'utf8');

      expect(engineKt).toContain('fun explainAdvisoryQuery');
      expect(engineKt).toContain('fun inspectUserPrompt');
      expect(engineKt).toContain('1 / 50.063.860');
      expect(uiStateKt).toContain('AI_EXPLICATIVA');
      expect(uiStateKt).toContain('latestAiExplanation');
      expect(viewModelKt).toContain('ExplainableAiEnginePhase6Kt');
      expect(viewModelKt).toContain('submitAiAdvisoryQuery');
      expect(navHostKt).toContain('SecondaryOverlayRoute.AI_EXPLICATIVA');
      expect(navHostKt).toContain('ExplainableAiScreen');
      expect(dashboardKt).toContain('SecondaryOverlayRoute.AI_EXPLICATIVA');
      expect(aiScreenKt).toContain('ExplainableAiEnginePhase6Kt.MANDATORY_SCIENTIFIC_DISCLAIMER');
      expect(phase6JunitKt).toContain('class Phase6ExplainableAiTest');

      // Garante zero credenciais Gemini/AIza embutidas no código Android
      for (const content of [engineKt, uiStateKt, viewModelKt, navHostKt, dashboardKt, aiScreenKt]) {
        expect(content).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
      }
    });
  });

  // ==========================================================================
  // SUBFASE C: PRONTIDÃO TÉCNICA GEMINI E CLASSIFICAÇÃO DE ERROS (SEM CHAMADA FATURADA)
  // ==========================================================================
  describe('Subfase C — Prontidão Técnica Gemini (@google/genai, gemini-4-hydrogen) Sem Chamada Faturada', () => {
    it('C1. GET /api/ai/health reporta prontidão SDK >= 2.29.1, modelo gemini-4-hydrogen e liveCallExecuted=false sem expor chave', async () => {
      const res = await sendJsonRequest(baseUrlA, 'GET', '/api/ai/health');
      expect(res.status).toBe(200);
      expect(res.body.geminiReadiness).toBeDefined();
      expect(res.body.geminiReadiness.sdkPackage).toBe('@google/genai');
      expect(res.body.geminiReadiness.configuredModel).toBe('gemini-4-hydrogen');
      expect(res.body.geminiReadiness.serverSideOnly).toBe(true);
      expect(res.body.geminiReadiness.liveCallExecuted).toBe(false);
      expect(res.body.geminiReadiness.controls.postGenerationSafetyValidator).toBe(
        'AiResponseValidator_10_Criteria'
      );
      // Nunca vaza tokens ou prefixos de chave
      expect(JSON.stringify(res.body)).not.toMatch(/AIza/);
    });

    it('C2. Classifica erros reais da API Gemini (401/403, 404, 429, timeout) e ativa fallback seguro sem repetir falhas permanentes', async () => {
      const fakeKey = 'AIzaSyFakeKeyTestOnlyDoNotUse123456789012';
      const authErr = AiProviderAdapter.classifyProviderError(
        Object.assign(new Error(`PERMISSION_DENIED: API key ${fakeKey} invalid`), { status: 403 })
      );
      expect(authErr.category).toBe('AUTH_OR_PERMISSION');
      expect(authErr.retryable).toBe(false);
      expect(authErr.safeMessage).not.toContain(fakeKey);

      const notFoundErr = AiProviderAdapter.classifyProviderError(
        Object.assign(new Error('404 NOT_FOUND: model not found'), { status: 404 })
      );
      expect(notFoundErr.category).toBe('MODEL_NOT_FOUND');
      expect(notFoundErr.retryable).toBe(false);

      const quotaErr = AiProviderAdapter.classifyProviderError(
        Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 })
      );
      expect(quotaErr.category).toBe('RATE_LIMIT_QUOTA');
      expect(quotaErr.retryable).toBe(true);

      let invocations = 0;
      const adapter = new AiProviderAdapter({
        maxRetries: 2,
        customExternalHandler: async () => {
          invocations += 1;
          throw Object.assign(new Error('403 PERMISSION_DENIED'), { status: 403 });
        },
      });
      const outcome = await adapter.synthesizeExplanation({
        userId: 'user-p62-alpha',
        systemInstruction: 'System grounded',
        userPrompt: 'Explain 10',
        groundedFallbackText: 'Texto fundamentado local P(Sena) = 1 / 50.063.860',
      });
      // Erro permanente 403 não desperdiça retries
      expect(invocations).toBe(1);
      expect(outcome.usedExternalProvider).toBe(false);
      expect(outcome.providerStatus).toBe('EXTERNAL_PROVIDER_DEGRADED_FALLBACK');
      expect(outcome.fallbackReason).toContain('[AUTH_OR_PERMISSION]');
      expect(outcome.text).toContain('50.063.860');
    });

    it.skipIf(
      process.env.RUN_AUTHORIZED_LIVE_GEMINI_TEST !== 'true' || !process.env.GEMINI_API_KEY
    )(
      'C3 (Opt-in Exclusivo com Autorização Explícita): Executa chamada real controlada ao modelo gemini-4-hydrogen',
      async () => {
        const liveAdapter = new AiProviderAdapter({
          modelId: 'gemini-4-hydrogen',
          requestTimeoutMs: 10000,
          maxRetries: 1,
          maxDailyTokenBudget: 4000,
        });
        const outcome = await liveAdapter.synthesizeExplanation({
          userId: 'authorized-owner-verification',
          systemInstruction:
            'Responda exclusivamente em Português do Brasil mantendo P(Sena) = 1 / 50.063.860 sem previsões.',
          userPrompt:
            'Explique em 2 frases que a Mega-Sena possui probabilidade matemática P(Sena) = 1 / 50.063.860 por jogo simples.',
          groundedFallbackText: 'Fallback fundamentado: P(Sena) = 1 / 50.063.860.',
        });
        expect(outcome.usedExternalProvider).toBe(true);
        expect(outcome.modelId).toBe('gemini-4-hydrogen');
        expect(outcome.text).toContain('50.063.860');
      }
    );
  });
});
