/**
 * MÓDULO 2: DATA / AI — Repositório Multi-Instância no Cloud Firestore (Fase 6.2 — Subfase A)
 * Identificador: MEGASENA_FASE_6_2_CONTROLLED_TECHNICAL_GAP_CLOSURE_V1
 *
 * Responsabilidades:
 * - Eliminar a dependência de disco local efêmero para ambientes multi-instância (Cloud Run).
 * - Persistir conversas (`aiConversations`) e registros auditáveis (`aiAuditRecords`) via Cloud Firestore REST API v1
 *   (compatível com Cloud Run / Application Default Credentials, Service Account backend e Firestore Emulator).
 * - Aplicar isolamento estrito por `userId` autenticado no servidor, controle de concorrência otimista (`updateTime`),
 *   idempotência (`idempotencyKey`), paginação por cursor, limites de tamanho (< 900 KB), retenção e verificação
 *   criptográfica SHA-256 + HMAC-SHA256 em todas as leituras.
 */

import crypto from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import firebaseConfig from '../../../firebase-applet-config.json';
import { CombinatorialAuthGuard } from '../../application/combinatorial/CombinatorialAuthGuard';
import { ServerHmacKeyManager, type HmacKeyManagerOptions } from '../../security/ServerHmacKeyManager';
import { redactSensitiveStrings } from '../importers/FirestoreAdminMigrator';
import { computeSha256Hex } from '../importers/OfficialCaixaSyncEngine';
import {
  AiAuditRecord,
  AiChatMessage,
  AiConversationThread,
  AiTraceabilityMetadata,
} from '../../domain/ai/ExplainableAiModels';

export interface AiConversationSummaryItem {
  readonly conversationId: string;
  readonly userId: string;
  readonly title: string;
  readonly contestNumber: number;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
  readonly messagesCount: number;
  readonly lastMessagePreview: string;
  readonly snapshotId: string;
}

export interface AiPaginationOptions {
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
  readonly limitApplied: number;
}

export interface AiAuditStorePort {
  recordExplanationAudit(params: {
    readonly traceability: AiTraceabilityMetadata;
    readonly minimizedContextSummary: string;
    readonly idempotencyKey?: string;
  }): AiAuditRecord | Promise<AiAuditRecord>;

  listAuditRecordsForUser(userId: string): readonly AiAuditRecord[] | Promise<readonly AiAuditRecord[]>;

  appendChatExchange(params: {
    readonly userId: string;
    readonly conversationId?: string;
    readonly contestNumber: number;
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly userMessage: AiChatMessage;
    readonly assistantMessage: AiChatMessage;
    readonly idempotencyKey?: string;
  }): AiConversationThread | Promise<AiConversationThread>;

  listConversationsForUser(
    userId: string
  ): ReadonlyArray<AiConversationSummaryItem> | Promise<ReadonlyArray<AiConversationSummaryItem>>;

  getConversationByIdForUser(
    userId: string,
    conversationId: string
  ): AiConversationThread | Promise<AiConversationThread>;

  deleteConversationByIdForUser(
    userId: string,
    conversationId: string
  ):
    | { readonly deletedConversationId: string; readonly deletedAtUtc: string }
    | Promise<{ readonly deletedConversationId: string; readonly deletedAtUtc: string }>;
}

export interface FirestoreDocumentSnapshot {
  readonly documentId: string;
  readonly data: Record<string, unknown>;
  readonly updateTime: string | null;
}

export interface FirestoreUserQueryParams {
  readonly collection: string;
  readonly userId: string;
  readonly orderByField: string;
  readonly limit: number;
  readonly startAfterOrderValue?: string | null;
}

export interface FirestoreCollectionPageParams {
  readonly collection: string;
  readonly limit: number;
  readonly startAfterDocumentId?: string | null;
}

export interface FirestoreAiTransport {
  getDocument(collection: string, docId: string): Promise<FirestoreDocumentSnapshot | null>;
  createDocument(
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<FirestoreDocumentSnapshot>;
  upsertDocument(
    collection: string,
    docId: string,
    data: Record<string, unknown>,
    expectedUpdateTime?: string | null
  ): Promise<FirestoreDocumentSnapshot>;
  deleteDocument(collection: string, docId: string): Promise<void>;
  queryByUser(params: FirestoreUserQueryParams): Promise<readonly FirestoreDocumentSnapshot[]>;
  listCollectionPage?(
    params: FirestoreCollectionPageParams
  ): Promise<readonly FirestoreDocumentSnapshot[]>;
}

type FirestoreJsonValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreJsonValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreJsonValue> } };

export function encodeFirestoreValue(value: unknown): FirestoreJsonValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: Number.isFinite(value) ? value : 0 };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreJsonValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function decodeFirestoreValue(val: FirestoreJsonValue | undefined): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number.parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values ?? [];
    return arr.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function encodeFirestoreDocumentFields(
  obj: Record<string, unknown>
): Record<string, FirestoreJsonValue> {
  const fields: Record<string, FirestoreJsonValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}

export function decodeFirestoreDocumentFields(
  fields: Record<string, FirestoreJsonValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export interface CloudFirestoreRestTransportOptions {
  readonly projectId?: string;
  readonly databaseId?: string;
  readonly emulatorHost?: string | null;
  readonly customBaseUrl?: string | null;
  readonly requestTimeoutMs?: number;
  readonly auth?: GoogleAuth;
}

/**
 * Transporte oficial Cloud Firestore REST v1 (compatível com Emulator / Server REST / Cloud Run ADC).
 */
export class CloudFirestoreRestTransport implements FirestoreAiTransport {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly baseUrl: string;
  private readonly isEmulatorOrLocalHttp: boolean;
  private readonly requestTimeoutMs: number;
  private readonly auth: GoogleAuth;

  public constructor(options: CloudFirestoreRestTransportOptions = {}) {
    this.projectId = options.projectId ?? firebaseConfig.projectId;
    this.databaseId = options.databaseId ?? firebaseConfig.firestoreDatabaseId;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 6000;

    const emulatorHost =
      options.emulatorHost !== undefined
        ? options.emulatorHost
        : process.env.FIRESTORE_EMULATOR_HOST ?? null;

    if (options.customBaseUrl) {
      this.baseUrl = options.customBaseUrl.replace(/\/+$/, '');
      this.isEmulatorOrLocalHttp =
        this.baseUrl.startsWith('http://127.0.0.1') ||
        this.baseUrl.startsWith('http://localhost');
    } else if (emulatorHost && emulatorHost.trim().length > 0) {
      const cleanHost = emulatorHost.trim().replace(/^https?:\/\//, '');
      this.baseUrl = `http://${cleanHost}/v1`;
      this.isEmulatorOrLocalHttp = true;
    } else {
      this.baseUrl = 'https://firestore.googleapis.com/v1';
      this.isEmulatorOrLocalHttp = false;
    }

    this.auth =
      options.auth ??
      new GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/datastore'],
      });
  }

  private get documentsRootUrl(): string {
    return `${this.baseUrl}/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.databaseId)}/documents`;
  }

  private async buildAuthHeaders(): Promise<Record<string, string>> {
    if (this.isEmulatorOrLocalHttp) {
      return {
        Authorization: 'Bearer owner',
        'Content-Type': 'application/json',
      };
    }

    try {
      const client = await this.auth.getClient();
      const tokenResp = await client.getAccessToken();
      const token = typeof tokenResp === 'string' ? tokenResp : tokenResp?.token;
      if (!token) {
        throw new Error(
          'AI_FIRESTORE_UNAVAILABLE: Credenciais administrativas GCP/Firebase ausentes para acesso backend ao Cloud Firestore.'
        );
      }
      return {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
    } catch (err) {
      const msg = redactSensitiveStrings(err instanceof Error ? err.message : String(err));
      if (msg.startsWith('AI_FIRESTORE_')) {
        throw new Error(msg);
      }
      throw new Error(
        `AI_FIRESTORE_UNAVAILABLE: Falha ao obter credenciais administrativas do Firestore (${msg}).`
      );
    }
  }

  private async executeFetch(
    url: string,
    init: RequestInit
  ): Promise<{ readonly status: number; readonly text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const headers = await this.buildAuthHeaders();
      const response = await fetch(url, {
        ...init,
        headers: {
          ...headers,
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      });
      const text = await response.text();
      return { status: response.status, text };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `AI_PERSISTENCE_TIMEOUT: Tempo limite de ${this.requestTimeoutMs}ms excedido na operação do Firestore.`
        );
      }
      const safeMsg = redactSensitiveStrings(err instanceof Error ? err.message : String(err));
      if (safeMsg.startsWith('AI_FIRESTORE_') || safeMsg.startsWith('AI_PERSISTENCE_')) {
        throw new Error(safeMsg);
      }
      throw new Error(`AI_FIRESTORE_UNAVAILABLE: Erro de rede ao acessar Firestore (${safeMsg}).`);
    } finally {
      clearTimeout(timer);
    }
  }

  private static extractDocIdFromName(name: string): string {
    const parts = String(name || '').split('/');
    return parts[parts.length - 1] || '';
  }

  private static mapErrorResponse(status: number, bodyText: string): never {
    const cleanBody = redactSensitiveStrings(bodyText).slice(0, 300);
    if (status === 401 || status === 403) {
      throw new Error(
        `AI_FIRESTORE_PERMISSION_DENIED: Permissão insuficiente no Firestore (HTTP ${status}): ${cleanBody}`
      );
    }
    if (status === 409 || status === 412) {
      throw new Error(
        `AI_FIRESTORE_CONCURRENCY_CONFLICT: Conflito de escrita concorrente no Firestore (HTTP ${status}).`
      );
    }
    if (status === 400 && /FAILED_PRECONDITION|already exists|update_time/i.test(cleanBody)) {
      throw new Error(
        `AI_FIRESTORE_CONCURRENCY_CONFLICT: Precondição otimista violada (HTTP 400): ${cleanBody}`
      );
    }
    if (status === 429 || status >= 500) {
      throw new Error(
        `AI_FIRESTORE_UNAVAILABLE: Serviço Cloud Firestore indisponível ou sobrecarregado (HTTP ${status}).`
      );
    }
    throw new Error(`AI_FIRESTORE_ERROR: Resposta inesperada do Firestore (HTTP ${status}): ${cleanBody}`);
  }

  public async getDocument(
    collection: string,
    docId: string
  ): Promise<FirestoreDocumentSnapshot | null> {
    const url = `${this.documentsRootUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
    const { status, text } = await this.executeFetch(url, { method: 'GET' });
    if (status === 404) return null;
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }
    const parsed = JSON.parse(text) as {
      name?: string;
      fields?: Record<string, FirestoreJsonValue>;
      updateTime?: string;
    };
    return {
      documentId: CloudFirestoreRestTransport.extractDocIdFromName(parsed.name ?? docId),
      data: decodeFirestoreDocumentFields(parsed.fields),
      updateTime: parsed.updateTime ?? null,
    };
  }

  public async createDocument(
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<FirestoreDocumentSnapshot> {
    const url = `${this.documentsRootUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?currentDocument.exists=false`;
    const { status, text } = await this.executeFetch(url, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: encodeFirestoreDocumentFields(data),
      }),
    });
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }
    const parsed = JSON.parse(text) as {
      name?: string;
      fields?: Record<string, FirestoreJsonValue>;
      updateTime?: string;
    };
    return {
      documentId: CloudFirestoreRestTransport.extractDocIdFromName(parsed.name ?? docId),
      data: decodeFirestoreDocumentFields(parsed.fields),
      updateTime: parsed.updateTime ?? null,
    };
  }

  public async upsertDocument(
    collection: string,
    docId: string,
    data: Record<string, unknown>,
    expectedUpdateTime?: string | null
  ): Promise<FirestoreDocumentSnapshot> {
    const qs = expectedUpdateTime
      ? `?currentDocument.updateTime=${encodeURIComponent(expectedUpdateTime)}`
      : '';
    const url = `${this.documentsRootUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}${qs}`;
    const { status, text } = await this.executeFetch(url, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: encodeFirestoreDocumentFields(data),
      }),
    });
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }
    const parsed = JSON.parse(text) as {
      name?: string;
      fields?: Record<string, FirestoreJsonValue>;
      updateTime?: string;
    };
    return {
      documentId: CloudFirestoreRestTransport.extractDocIdFromName(parsed.name ?? docId),
      data: decodeFirestoreDocumentFields(parsed.fields),
      updateTime: parsed.updateTime ?? null,
    };
  }

  public async deleteDocument(collection: string, docId: string): Promise<void> {
    const url = `${this.documentsRootUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
    const { status, text } = await this.executeFetch(url, { method: 'DELETE' });
    if (status === 404) return;
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }
  }

  public async queryByUser(
    params: FirestoreUserQueryParams
  ): Promise<readonly FirestoreDocumentSnapshot[]> {
    const url = `${this.documentsRootUrl}:runQuery`;
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: params.collection }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'userId' },
          op: 'EQUAL',
          value: { stringValue: params.userId },
        },
      },
      orderBy: [
        {
          field: { fieldPath: params.orderByField },
          direction: 'DESCENDING',
        },
      ],
      limit: params.limit,
    };

    if (params.startAfterOrderValue) {
      structuredQuery.startAt = {
        values: [{ stringValue: params.startAfterOrderValue }],
        before: false,
      };
    }

    const { status, text } = await this.executeFetch(url, {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    });
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }

    const rows = JSON.parse(text) as Array<{
      document?: {
        name?: string;
        fields?: Record<string, FirestoreJsonValue>;
        updateTime?: string;
      };
    }>;

    const snapshots: FirestoreDocumentSnapshot[] = [];
    for (const row of rows) {
      if (row.document && row.document.fields) {
        snapshots.push({
          documentId: CloudFirestoreRestTransport.extractDocIdFromName(row.document.name ?? ''),
          data: decodeFirestoreDocumentFields(row.document.fields),
          updateTime: row.document.updateTime ?? null,
        });
      }
    }
    return snapshots;
  }

  public async listCollectionPage(
    params: FirestoreCollectionPageParams
  ): Promise<readonly FirestoreDocumentSnapshot[]> {
    const url = `${this.documentsRootUrl}:runQuery`;
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: params.collection }],
      orderBy: [
        {
          field: { fieldPath: '__name__' },
          direction: 'ASCENDING',
        },
      ],
      limit: params.limit,
    };

    if (params.startAfterDocumentId) {
      structuredQuery.startAt = {
        values: [
          {
            referenceValue: `projects/${this.projectId}/databases/${this.databaseId}/documents/${params.collection}/${params.startAfterDocumentId}`,
          },
        ],
        before: false,
      };
    }

    const { status, text } = await this.executeFetch(url, {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    });
    if (status < 200 || status >= 300) {
      CloudFirestoreRestTransport.mapErrorResponse(status, text);
    }

    const rows = JSON.parse(text) as Array<{
      document?: {
        name?: string;
        fields?: Record<string, FirestoreJsonValue>;
        updateTime?: string;
      };
    }>;

    const snapshots: FirestoreDocumentSnapshot[] = [];
    for (const row of rows) {
      if (row.document && row.document.fields) {
        snapshots.push({
          documentId: CloudFirestoreRestTransport.extractDocIdFromName(row.document.name ?? ''),
          data: decodeFirestoreDocumentFields(row.document.fields),
          updateTime: row.document.updateTime ?? null,
        });
      }
    }
    return snapshots;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public isLocalOrEmulatorTransport(): boolean {
    return this.isEmulatorOrLocalHttp;
  }
}

export interface FirestoreAiAuditRepositoryOptions {
  readonly transport?: FirestoreAiTransport;
  readonly conversationsCollection?: string;
  readonly auditRecordsCollection?: string;
  readonly maxConversationsPerUser?: number;
  readonly maxMessagesPerConversation?: number;
  readonly retentionDays?: number;
  readonly maxDocumentBytes?: number;
  readonly maxMessageContentChars?: number;
  readonly maxConcurrencyRetries?: number;
  readonly hmacSecret?: string;
  readonly previousHmacSecrets?: readonly string[];
  readonly allowLegacyMasterKeyTransition?: boolean;
}

const FIRESTORE_AI_AUDIT_HMAC_DOMAIN = 'AI_AUDIT_AND_CHAT' as const;

export interface PersistedFirestoreConversationDoc extends AiConversationThread {
  readonly threadHmacSha256: string;
  readonly version: number;
  readonly expiresAtUtc: string;
  readonly processedExchangeKeys?: readonly string[];
}

export interface PersistedFirestoreAuditDoc extends AiAuditRecord {
  readonly recordHmacSha256: string;
  readonly expiresAtUtc: string;
  readonly idempotencyKey?: string;
}

export class FirestoreAiAuditRepository implements AiAuditStorePort {
  public static readonly DEFAULT_CONVERSATIONS_COLLECTION = 'aiConversations';
  public static readonly DEFAULT_AUDIT_RECORDS_COLLECTION = 'aiAuditRecords';
  public static readonly DEFAULT_MAX_DOCUMENT_BYTES = 900_000; // < 1 MiB Firestore limit
  public static readonly DEFAULT_MAX_MESSAGE_CHARS = 8_000;

  private readonly transport: FirestoreAiTransport;
  private readonly conversationsCollection: string;
  private readonly auditRecordsCollection: string;
  private readonly maxConversationsPerUser: number;
  private readonly maxMessagesPerConversation: number;
  private readonly retentionDays: number;
  private readonly maxDocumentBytes: number;
  private readonly maxMessageContentChars: number;
  private readonly maxConcurrencyRetries: number;
  private readonly hmacOptions: HmacKeyManagerOptions;

  public constructor(options: FirestoreAiAuditRepositoryOptions = {}) {
    this.hmacOptions = {
      domain: FIRESTORE_AI_AUDIT_HMAC_DOMAIN,
      secret: options.hmacSecret,
      previousSecrets: options.previousHmacSecrets,
      allowLegacyMasterKeyTransition: options.allowLegacyMasterKeyTransition,
    };
    // Falha de forma fechada se o segredo HMAC não estiver configurado ou for inválido
    ServerHmacKeyManager.getKeyRing(this.hmacOptions);

    this.transport = options.transport ?? new CloudFirestoreRestTransport();
    this.conversationsCollection =
      options.conversationsCollection ?? FirestoreAiAuditRepository.DEFAULT_CONVERSATIONS_COLLECTION;
    this.auditRecordsCollection =
      options.auditRecordsCollection ?? FirestoreAiAuditRepository.DEFAULT_AUDIT_RECORDS_COLLECTION;
    this.maxConversationsPerUser = options.maxConversationsPerUser ?? 25;
    this.maxMessagesPerConversation = options.maxMessagesPerConversation ?? 60;
    this.retentionDays = options.retentionDays ?? 90;
    this.maxDocumentBytes =
      options.maxDocumentBytes ?? FirestoreAiAuditRepository.DEFAULT_MAX_DOCUMENT_BYTES;
    this.maxMessageContentChars =
      options.maxMessageContentChars ?? FirestoreAiAuditRepository.DEFAULT_MAX_MESSAGE_CHARS;
    this.maxConcurrencyRetries = options.maxConcurrencyRetries ?? 5;
  }

  public getTransport(): FirestoreAiTransport {
    return this.transport;
  }

  public getCollectionNames(): {
    readonly conversationsCollection: string;
    readonly auditRecordsCollection: string;
  } {
    return {
      conversationsCollection: this.conversationsCollection,
      auditRecordsCollection: this.auditRecordsCollection,
    };
  }

  public getHmacOptions(): HmacKeyManagerOptions {
    return this.hmacOptions;
  }

  private static assertValidDocId(docId: string, label: string): string {
    const clean = typeof docId === 'string' ? docId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(clean)) {
      throw new Error(
        `INVALID_${label.toUpperCase()}: Identificador '${clean}' fora do padrão permitido.`
      );
    }
    return clean;
  }

  private computeExpirationIso(baseIsoUtc: string): string {
    const ms = Date.parse(baseIsoUtc);
    const baseMs = Number.isFinite(ms) ? ms : Date.now();
    return new Date(baseMs + this.retentionDays * 24 * 60 * 60 * 1000).toISOString();
  }

  private assertDocumentWithinSizeLimit(docPayload: unknown, label: string): void {
    const bytes = Buffer.byteLength(JSON.stringify(docPayload), 'utf8');
    if (bytes > this.maxDocumentBytes) {
      throw new Error(
        `AI_DOCUMENT_SIZE_LIMIT_EXCEEDED: Documento '${label}' (${bytes} bytes) excede o limite de segurança de ${this.maxDocumentBytes} bytes para o Firestore.`
      );
    }
  }

  private validateAndSanitizeChatMessage(msg: AiChatMessage): AiChatMessage {
    if (!msg || typeof msg !== 'object') {
      throw new Error('INVALID_CHAT_MESSAGE: Mensagem de chat ausente ou inválida.');
    }
    if (msg.role !== 'user' && msg.role !== 'assistant') {
      throw new Error('INVALID_CHAT_MESSAGE: Papel de mensagem deve ser user ou assistant.');
    }
    const content = redactSensitiveStrings(String(msg.content ?? ''));
    if (content.length === 0) {
      throw new Error('INVALID_CHAT_MESSAGE: Conteúdo da mensagem não pode ser vazio.');
    }
    if (content.length > this.maxMessageContentChars) {
      throw new Error(
        `AI_MESSAGE_SIZE_LIMIT_EXCEEDED: Mensagem excede o limite de ${this.maxMessageContentChars} caracteres.`
      );
    }
    return {
      ...msg,
      content,
    };
  }

  public static canonicalizeAuditRecord(record: Omit<AiAuditRecord, 'recordIntegritySha256'>): string {
    return JSON.stringify({
      auditId: record.auditId,
      requestId: record.requestId,
      userId: record.userId,
      timestampUtc: record.timestampUtc,
      explanationType: record.explanationType,
      contestNumber: record.contestNumber,
      snapshotId: record.snapshotId,
      inputHistoryHash: record.inputHistoryHash,
      statisticalEngineVersion: record.statisticalEngineVersion,
      combinatorialEngineVersion: record.combinatorialEngineVersion,
      aiEngineVersion: record.aiEngineVersion,
      aiPolicyVersion: record.aiPolicyVersion,
      providerId: record.providerId,
      modelId: record.modelId,
      externalProviderConnected: record.externalProviderConnected,
      requestStatus: record.requestStatus,
      safetyValidationPassed: record.safetyValidationPassed,
      violationsCorrectedCount: record.violationsCorrectedCount,
      minimizedContextSummary: record.minimizedContextSummary,
    });
  }

  public static canonicalizeConversationThread(thread: AiConversationThread): string {
    return JSON.stringify({
      conversationId: thread.conversationId,
      userId: thread.userId,
      title: thread.title,
      contestNumber: thread.contestNumber,
      createdAtUtc: thread.createdAtUtc,
      updatedAtUtc: thread.updatedAtUtc,
      snapshotId: thread.snapshotId,
      inputHistoryHash: thread.inputHistoryHash,
      messages: thread.messages,
    });
  }

  public static verifyPersistedAuditDocWithStatus(
    docData: Record<string, unknown>,
    hmacOptions: HmacKeyManagerOptions = {}
  ): {
    readonly doc: PersistedFirestoreAuditDoc;
    readonly canonical: string;
    readonly usedPreviousKey: boolean;
    readonly usedLegacyPreHkdfKey: boolean;
  } {
    const rec = docData as unknown as PersistedFirestoreAuditDoc;
    if (!rec || typeof rec !== 'object' || !rec.auditId || !rec.recordIntegritySha256 || !rec.recordHmacSha256) {
      throw new Error('AI_PERSISTENCE_TAMPERED: Campos de integridade ausentes no registro de auditoria.');
    }
    const canonical = FirestoreAiAuditRepository.canonicalizeAuditRecord(rec);
    if (computeSha256Hex(canonical) !== rec.recordIntegritySha256) {
      throw new Error(
        `AI_PERSISTENCE_TAMPERED: Hash SHA-256 inválido para o registro de auditoria '${rec.auditId}'.`
      );
    }
    const hmacOutcome = ServerHmacKeyManager.verifyHex(canonical, rec.recordHmacSha256, {
      ...hmacOptions,
      domain: FIRESTORE_AI_AUDIT_HMAC_DOMAIN,
    });
    if (!hmacOutcome.valid) {
      throw new Error(
        `AI_PERSISTENCE_TAMPERED: Assinatura HMAC-SHA256 inválida para o registro de auditoria '${rec.auditId}'.`
      );
    }
    return {
      doc: rec,
      canonical,
      usedPreviousKey: hmacOutcome.usedPreviousKey,
      usedLegacyPreHkdfKey: hmacOutcome.usedLegacyPreHkdfKey,
    };
  }

  public static verifyPersistedAuditDoc(
    docData: Record<string, unknown>,
    hmacOptions: HmacKeyManagerOptions = {}
  ): PersistedFirestoreAuditDoc {
    return FirestoreAiAuditRepository.verifyPersistedAuditDocWithStatus(docData, hmacOptions).doc;
  }

  public static verifyPersistedConversationDocWithStatus(
    docData: Record<string, unknown>,
    hmacOptions: HmacKeyManagerOptions = {}
  ): {
    readonly doc: PersistedFirestoreConversationDoc;
    readonly canonical: string;
    readonly usedPreviousKey: boolean;
    readonly usedLegacyPreHkdfKey: boolean;
  } {
    const conv = docData as unknown as PersistedFirestoreConversationDoc;
    if (!conv || typeof conv !== 'object' || !conv.conversationId || !conv.threadHmacSha256) {
      throw new Error('AI_PERSISTENCE_TAMPERED: Campos de integridade ausentes na conversa.');
    }
    const threadOnly: AiConversationThread = {
      conversationId: conv.conversationId,
      userId: conv.userId,
      title: conv.title,
      contestNumber: conv.contestNumber,
      createdAtUtc: conv.createdAtUtc,
      updatedAtUtc: conv.updatedAtUtc,
      messages: Array.isArray(conv.messages) ? conv.messages : [],
      snapshotId: conv.snapshotId,
      inputHistoryHash: conv.inputHistoryHash,
    };
    const canonical = FirestoreAiAuditRepository.canonicalizeConversationThread(threadOnly);
    const hmacOutcome = ServerHmacKeyManager.verifyHex(canonical, conv.threadHmacSha256, {
      ...hmacOptions,
      domain: FIRESTORE_AI_AUDIT_HMAC_DOMAIN,
    });
    if (!hmacOutcome.valid) {
      throw new Error(
        `AI_PERSISTENCE_TAMPERED: Assinatura HMAC-SHA256 inválida na conversa '${conv.conversationId}'.`
      );
    }
    return {
      doc: conv,
      canonical,
      usedPreviousKey: hmacOutcome.usedPreviousKey,
      usedLegacyPreHkdfKey: hmacOutcome.usedLegacyPreHkdfKey,
    };
  }

  public static verifyPersistedConversationDoc(
    docData: Record<string, unknown>,
    hmacOptions: HmacKeyManagerOptions = {}
  ): PersistedFirestoreConversationDoc {
    return FirestoreAiAuditRepository.verifyPersistedConversationDocWithStatus(docData, hmacOptions)
      .doc;
  }

  public async recordExplanationAudit(params: {
    readonly traceability: AiTraceabilityMetadata;
    readonly minimizedContextSummary: string;
    readonly idempotencyKey?: string;
  }): Promise<AiAuditRecord> {
    const { traceability } = params;
    const cleanUserId = CombinatorialAuthGuard.assertValidUserIdFormat(traceability.userId);
    const safeSummary = redactSensitiveStrings(params.minimizedContextSummary).slice(0, 400);

    const deterministicKey = params.idempotencyKey?.trim();
    const auditId = deterministicKey
      ? `ai-audit-idem-${computeSha256Hex(`${cleanUserId}:${deterministicKey}`).slice(0, 24)}`
      : `ai-audit-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

    if (deterministicKey) {
      const existingSnap = await this.transport.getDocument(this.auditRecordsCollection, auditId);
      if (existingSnap) {
        const verified = FirestoreAiAuditRepository.verifyPersistedAuditDoc(
          existingSnap.data,
          this.hmacOptions
        );
        if (verified.userId !== cleanUserId) {
          throw new Error(
            'FORBIDDEN_CROSS_USER_ACCESS: Registro de auditoria pertence a outro usuário.'
          );
        }
        return verified;
      }
    }

    const baseRecord: Omit<AiAuditRecord, 'recordIntegritySha256'> = {
      auditId,
      requestId: traceability.requestId,
      userId: cleanUserId,
      timestampUtc: traceability.generatedAtUtc,
      explanationType: traceability.explanationType,
      contestNumber: traceability.contestNumber,
      snapshotId: traceability.snapshotId,
      inputHistoryHash: traceability.inputHistoryHash,
      statisticalEngineVersion: traceability.statisticalEngineVersion,
      combinatorialEngineVersion: traceability.combinatorialEngineVersion,
      aiEngineVersion: traceability.aiEngineVersion,
      aiPolicyVersion: traceability.aiPolicyVersion,
      providerId: traceability.providerId,
      modelId: traceability.modelId,
      externalProviderConnected: traceability.externalProviderConnected,
      requestStatus: traceability.requestStatus,
      safetyValidationPassed: traceability.safetyValidationPassed,
      violationsCorrectedCount: traceability.validationViolationsCorrected.length,
      minimizedContextSummary: safeSummary,
    };

    const canonical = FirestoreAiAuditRepository.canonicalizeAuditRecord(baseRecord);
    const record: AiAuditRecord = {
      ...baseRecord,
      recordIntegritySha256: computeSha256Hex(canonical),
    };

    const docToPersist: PersistedFirestoreAuditDoc = {
      ...record,
      recordHmacSha256: ServerHmacKeyManager.signHex(canonical, this.hmacOptions),
      expiresAtUtc: this.computeExpirationIso(record.timestampUtc),
      ...(deterministicKey ? { idempotencyKey: deterministicKey } : {}),
    };

    this.assertDocumentWithinSizeLimit(docToPersist, auditId);

    try {
      await this.transport.createDocument(
        this.auditRecordsCollection,
        auditId,
        docToPersist as unknown as Record<string, unknown>
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (deterministicKey && msg.includes('AI_FIRESTORE_CONCURRENCY_CONFLICT')) {
        const existingSnap = await this.transport.getDocument(this.auditRecordsCollection, auditId);
        if (existingSnap) {
          const verified = FirestoreAiAuditRepository.verifyPersistedAuditDoc(
            existingSnap.data,
            this.hmacOptions
          );
          if (verified.userId !== cleanUserId) {
            throw new Error('FORBIDDEN_CROSS_USER_ACCESS: Registro pertence a outro usuário.');
          }
          return verified;
        }
      }
      throw err;
    }

    return record;
  }

  /**
   * Importa um registro de auditoria preservando exatamente seu `auditId`, `timestampUtc` e hashes (Migração Fase 6.2).
   */
  public async importVerifiedAuditRecordIdempotent(record: AiAuditRecord): Promise<'INSERTED' | 'SKIPPED_IDEMPOTENT'> {
    const cleanUserId = CombinatorialAuthGuard.assertValidUserIdFormat(record.userId);
    const auditId = FirestoreAiAuditRepository.assertValidDocId(record.auditId, 'AUDIT_ID');
    const canonical = FirestoreAiAuditRepository.canonicalizeAuditRecord(record);
    if (computeSha256Hex(canonical) !== record.recordIntegritySha256) {
      throw new Error(`AI_PERSISTENCE_TAMPERED: Registro '${auditId}' inválido antes da migração.`);
    }

    const existing = await this.transport.getDocument(this.auditRecordsCollection, auditId);
    if (existing) {
      const verified = FirestoreAiAuditRepository.verifyPersistedAuditDoc(
        existing.data,
        this.hmacOptions
      );
      if (verified.userId !== cleanUserId || verified.recordIntegritySha256 !== record.recordIntegritySha256) {
        throw new Error(`MIGRATION_INTEGRITY_CONFLICT: Registro '${auditId}' diverge no destino.`);
      }
      return 'SKIPPED_IDEMPOTENT';
    }

    const docToPersist: PersistedFirestoreAuditDoc = {
      ...record,
      recordHmacSha256: ServerHmacKeyManager.signHex(canonical, this.hmacOptions),
      expiresAtUtc: this.computeExpirationIso(record.timestampUtc),
    };
    this.assertDocumentWithinSizeLimit(docToPersist, auditId);
    await this.transport.createDocument(
      this.auditRecordsCollection,
      auditId,
      docToPersist as unknown as Record<string, unknown>
    );
    return 'INSERTED';
  }

  public async listAuditRecordsPaginatedForUser(
    rawUserId: string,
    options: AiPaginationOptions = {}
  ): Promise<PaginatedResult<AiAuditRecord>> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
    const startAfterOrderValue = FirestoreAiAuditRepository.decodeCursor(options.cursor);

    const snaps = await this.transport.queryByUser({
      collection: this.auditRecordsCollection,
      userId,
      orderByField: 'timestampUtc',
      limit: limit + 1,
      startAfterOrderValue,
    });

    const hasMore = snaps.length > limit;
    const pageSnaps = hasMore ? snaps.slice(0, limit) : snaps;
    const items = pageSnaps.map((snap) => {
      const verified = FirestoreAiAuditRepository.verifyPersistedAuditDoc(
        snap.data,
        this.hmacOptions
      );
      if (verified.userId !== userId) {
        throw new Error(
          'FORBIDDEN_CROSS_USER_ACCESS: Violação de isolamento detectada ao consultar auditoria.'
        );
      }
      return verified;
    });

    const lastItem = items[items.length - 1];
    const nextCursor =
      hasMore && lastItem ? FirestoreAiAuditRepository.encodeCursor(lastItem.timestampUtc) : null;

    return {
      items,
      nextCursor,
      hasMore,
      limitApplied: limit,
    };
  }

  public async listAuditRecordsForUser(userId: string): Promise<readonly AiAuditRecord[]> {
    const page = await this.listAuditRecordsPaginatedForUser(userId, { limit: 100 });
    return page.items;
  }

  public async appendChatExchange(params: {
    readonly userId: string;
    readonly conversationId?: string;
    readonly contestNumber: number;
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly userMessage: AiChatMessage;
    readonly assistantMessage: AiChatMessage;
    readonly idempotencyKey?: string;
  }): Promise<AiConversationThread> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(params.userId);
    if (!Number.isInteger(params.contestNumber) || params.contestNumber < 1) {
      throw new Error('INVALID_CONTEST_NUMBER: Número de concurso deve ser inteiro positivo.');
    }
    const safeUserMessage = this.validateAndSanitizeChatMessage(params.userMessage);
    const safeAssistantMessage = this.validateAndSanitizeChatMessage(params.assistantMessage);

    const requestedConversationId = params.conversationId
      ? FirestoreAiAuditRepository.assertValidDocId(params.conversationId, 'CONVERSATION_ID')
      : null;

    const generatedConversationId =
      requestedConversationId ??
      `conv-${params.contestNumber}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const exchangeKey = params.idempotencyKey?.trim() || null;

    for (let attempt = 0; attempt <= this.maxConcurrencyRetries; attempt++) {
      const existingSnap = await this.transport.getDocument(
        this.conversationsCollection,
        generatedConversationId
      );

      let existingDoc: PersistedFirestoreConversationDoc | null = null;
      if (existingSnap) {
        existingDoc = FirestoreAiAuditRepository.verifyPersistedConversationDoc(
          existingSnap.data,
          this.hmacOptions
        );
        if (existingDoc.userId !== userId) {
          throw new Error(
            'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para acessar ou alterar a conversa de outro usuário.'
          );
        }
        if (
          exchangeKey &&
          Array.isArray(existingDoc.processedExchangeKeys) &&
          existingDoc.processedExchangeKeys.includes(exchangeKey)
        ) {
          return existingDoc;
        }
      }

      const rawTitle = existingDoc?.title ?? safeUserMessage.content.slice(0, 64).trim();
      const title =
        rawTitle.length > 0 ? rawTitle : `Consultoria IA — Concurso #${params.contestNumber}`;

      const mergedMessages = [
        ...(existingDoc?.messages ?? []),
        safeUserMessage,
        safeAssistantMessage,
      ];
      const boundedMessages =
        mergedMessages.length > this.maxMessagesPerConversation
          ? mergedMessages.slice(mergedMessages.length - this.maxMessagesPerConversation)
          : mergedMessages;

      const updatedThread: AiConversationThread = {
        conversationId: generatedConversationId,
        userId,
        title: title.slice(0, 128),
        contestNumber: params.contestNumber,
        createdAtUtc: existingDoc?.createdAtUtc ?? safeUserMessage.createdAtUtc,
        updatedAtUtc: safeAssistantMessage.createdAtUtc,
        messages: boundedMessages,
        snapshotId: params.snapshotId,
        inputHistoryHash: params.inputHistoryHash,
      };

      const canonical = FirestoreAiAuditRepository.canonicalizeConversationThread(updatedThread);
      const nextKeys = exchangeKey
        ? [...(existingDoc?.processedExchangeKeys ?? []), exchangeKey].slice(-50)
        : existingDoc?.processedExchangeKeys;

      const docToPersist: PersistedFirestoreConversationDoc = {
        ...updatedThread,
        threadHmacSha256: ServerHmacKeyManager.signHex(canonical, this.hmacOptions),
        version: (existingDoc?.version ?? 0) + 1,
        expiresAtUtc: this.computeExpirationIso(updatedThread.updatedAtUtc),
        ...(nextKeys ? { processedExchangeKeys: nextKeys } : {}),
      };

      this.assertDocumentWithinSizeLimit(docToPersist, generatedConversationId);

      try {
        if (!existingSnap) {
          await this.transport.createDocument(
            this.conversationsCollection,
            generatedConversationId,
            docToPersist as unknown as Record<string, unknown>
          );
        } else {
          await this.transport.upsertDocument(
            this.conversationsCollection,
            generatedConversationId,
            docToPersist as unknown as Record<string, unknown>,
            existingSnap.updateTime
          );
        }

        await this.enforceUserConversationRetention(userId);
        return updatedThread;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('AI_FIRESTORE_CONCURRENCY_CONFLICT') &&
          attempt < this.maxConcurrencyRetries
        ) {
          continue;
        }
        throw err;
      }
    }

    throw new Error(
      'AI_FIRESTORE_CONCURRENCY_CONFLICT: Excedido o limite de tentativas de concorrência otimista ao salvar conversa.'
    );
  }

  /**
   * Importa uma conversa existente preservando IDs, timestamps e integridade (Migração Fase 6.2).
   */
  public async importVerifiedConversationIdempotent(
    thread: AiConversationThread
  ): Promise<'INSERTED' | 'SKIPPED_IDEMPOTENT'> {
    const cleanUserId = CombinatorialAuthGuard.assertValidUserIdFormat(thread.userId);
    const convId = FirestoreAiAuditRepository.assertValidDocId(
      thread.conversationId,
      'CONVERSATION_ID'
    );
    const existing = await this.transport.getDocument(this.conversationsCollection, convId);
    if (existing) {
      const verified = FirestoreAiAuditRepository.verifyPersistedConversationDoc(
        existing.data,
        this.hmacOptions
      );
      if (verified.userId !== cleanUserId) {
        throw new Error(`MIGRATION_ISOLATION_CONFLICT: Conversa '${convId}' pertence a outro usuário.`);
      }
      return 'SKIPPED_IDEMPOTENT';
    }

    const canonical = FirestoreAiAuditRepository.canonicalizeConversationThread(thread);
    const docToPersist: PersistedFirestoreConversationDoc = {
      ...thread,
      threadHmacSha256: ServerHmacKeyManager.signHex(canonical, this.hmacOptions),
      version: 1,
      expiresAtUtc: this.computeExpirationIso(thread.updatedAtUtc),
    };
    this.assertDocumentWithinSizeLimit(docToPersist, convId);
    await this.transport.createDocument(
      this.conversationsCollection,
      convId,
      docToPersist as unknown as Record<string, unknown>
    );
    return 'INSERTED';
  }

  private async enforceUserConversationRetention(userId: string): Promise<void> {
    const snaps = await this.transport.queryByUser({
      collection: this.conversationsCollection,
      userId,
      orderByField: 'updatedAtUtc',
      limit: this.maxConversationsPerUser + 25,
    });
    if (snaps.length <= this.maxConversationsPerUser) {
      return;
    }
    const overflow = snaps.slice(this.maxConversationsPerUser);
    for (const oldSnap of overflow) {
      if (oldSnap.data.userId === userId) {
        await this.transport.deleteDocument(this.conversationsCollection, oldSnap.documentId);
      }
    }
  }

  public async purgeExpiredRecordsForUser(
    rawUserId: string,
    nowUtcIso: string = new Date().toISOString()
  ): Promise<{ readonly deletedConversations: number; readonly deletedAuditRecords: number }> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const nowMs = Date.parse(nowUtcIso);
    let deletedConversations = 0;
    let deletedAuditRecords = 0;

    const convSnaps = await this.transport.queryByUser({
      collection: this.conversationsCollection,
      userId,
      orderByField: 'updatedAtUtc',
      limit: 100,
    });
    for (const snap of convSnaps) {
      const exp = typeof snap.data.expiresAtUtc === 'string' ? Date.parse(snap.data.expiresAtUtc) : NaN;
      if (snap.data.userId === userId && Number.isFinite(exp) && exp <= nowMs) {
        await this.transport.deleteDocument(this.conversationsCollection, snap.documentId);
        deletedConversations += 1;
      }
    }

    const auditSnaps = await this.transport.queryByUser({
      collection: this.auditRecordsCollection,
      userId,
      orderByField: 'timestampUtc',
      limit: 100,
    });
    for (const snap of auditSnaps) {
      const exp = typeof snap.data.expiresAtUtc === 'string' ? Date.parse(snap.data.expiresAtUtc) : NaN;
      if (snap.data.userId === userId && Number.isFinite(exp) && exp <= nowMs) {
        await this.transport.deleteDocument(this.auditRecordsCollection, snap.documentId);
        deletedAuditRecords += 1;
      }
    }

    return { deletedConversations, deletedAuditRecords };
  }

  private static encodeCursor(orderValue: string): string {
    return Buffer.from(JSON.stringify({ v: orderValue }), 'utf8').toString('base64url');
  }

  private static decodeCursor(rawCursor: string | null | undefined): string | null {
    if (!rawCursor || typeof rawCursor !== 'string' || rawCursor.trim().length === 0) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(rawCursor.trim(), 'base64url').toString('utf8')) as {
        v?: string;
      };
      if (typeof parsed?.v === 'string' && parsed.v.length > 0 && parsed.v.length <= 128) {
        return parsed.v;
      }
    } catch {
      // fallback to invalid cursor error below
    }
    throw new Error('INVALID_PAGINATION_CURSOR: Cursor de paginação inválido ou malformado.');
  }

  public async listConversationsPaginatedForUser(
    rawUserId: string,
    options: AiPaginationOptions = {}
  ): Promise<PaginatedResult<AiConversationSummaryItem>> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 25)));
    const startAfterOrderValue = FirestoreAiAuditRepository.decodeCursor(options.cursor);

    const snaps = await this.transport.queryByUser({
      collection: this.conversationsCollection,
      userId,
      orderByField: 'updatedAtUtc',
      limit: limit + 1,
      startAfterOrderValue,
    });

    const hasMore = snaps.length > limit;
    const pageSnaps = hasMore ? snaps.slice(0, limit) : snaps;

    const items: AiConversationSummaryItem[] = pageSnaps.map((snap) => {
      const c = FirestoreAiAuditRepository.verifyPersistedConversationDoc(
        snap.data,
        this.hmacOptions
      );
      if (c.userId !== userId) {
        throw new Error(
          'FORBIDDEN_CROSS_USER_ACCESS: Violação de isolamento detectada ao listar conversas.'
        );
      }
      return {
        conversationId: c.conversationId,
        userId: c.userId,
        title: c.title,
        contestNumber: c.contestNumber,
        createdAtUtc: c.createdAtUtc,
        updatedAtUtc: c.updatedAtUtc,
        messagesCount: c.messages.length,
        lastMessagePreview:
          c.messages.length > 0 ? c.messages[c.messages.length - 1].content.slice(0, 140) : '',
        snapshotId: c.snapshotId,
      };
    });

    const lastItem = items[items.length - 1];
    const nextCursor =
      hasMore && lastItem ? FirestoreAiAuditRepository.encodeCursor(lastItem.updatedAtUtc) : null;

    return {
      items,
      nextCursor,
      hasMore,
      limitApplied: limit,
    };
  }

  public async listConversationsForUser(
    userId: string
  ): Promise<ReadonlyArray<AiConversationSummaryItem>> {
    const page = await this.listConversationsPaginatedForUser(userId, { limit: 50 });
    return page.items;
  }

  public async getConversationByIdForUser(
    rawUserId: string,
    rawConversationId: string
  ): Promise<AiConversationThread> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const conversationId = FirestoreAiAuditRepository.assertValidDocId(
      rawConversationId,
      'CONVERSATION_ID'
    );

    const snap = await this.transport.getDocument(this.conversationsCollection, conversationId);
    if (!snap) {
      throw new Error(`CONVERSATION_NOT_FOUND: Conversa '${conversationId}' não encontrada.`);
    }
    const verified = FirestoreAiAuditRepository.verifyPersistedConversationDoc(
      snap.data,
      this.hmacOptions
    );
    if (verified.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para visualizar a conversa de outro usuário.'
      );
    }
    return {
      conversationId: verified.conversationId,
      userId: verified.userId,
      title: verified.title,
      contestNumber: verified.contestNumber,
      createdAtUtc: verified.createdAtUtc,
      updatedAtUtc: verified.updatedAtUtc,
      messages: verified.messages,
      snapshotId: verified.snapshotId,
      inputHistoryHash: verified.inputHistoryHash,
    };
  }

  public async deleteConversationByIdForUser(
    rawUserId: string,
    rawConversationId: string
  ): Promise<{ readonly deletedConversationId: string; readonly deletedAtUtc: string }> {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const conversationId = FirestoreAiAuditRepository.assertValidDocId(
      rawConversationId,
      'CONVERSATION_ID'
    );

    const snap = await this.transport.getDocument(this.conversationsCollection, conversationId);
    if (!snap) {
      throw new Error(`CONVERSATION_NOT_FOUND: Conversa '${conversationId}' não encontrada.`);
    }
    const verified = FirestoreAiAuditRepository.verifyPersistedConversationDoc(
      snap.data,
      this.hmacOptions
    );
    if (verified.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para excluir a conversa de outro usuário.'
      );
    }
    await this.transport.deleteDocument(this.conversationsCollection, conversationId);
    return {
      deletedConversationId: conversationId,
      deletedAtUtc: new Date().toISOString(),
    };
  }
}
