/**
 * MÓDULO 2: DATA / AI — Repositório de Auditoria e Histórico de Conversas Isolado por Usuário (Seções 9, 11 e 13 da Fase 6)
 * Identificador: MEGASENA_FASE_6_EXPLAINABLE_AI_ENGINE_V1
 *
 * Responsabilidades:
 * - Registrar cada explicação/consulta de IA em trilha auditável (`AiAuditRecord`) com hash SHA-256,
 *   aplicando minimização de dados e redação de segredos.
 * - Persistir e isolar estritamente por `userId` as conversas do chat (`AiConversationThread`).
 * - Controlar política de retenção de histórico (máximo de conversas e mensagens por usuário)
 *   e permitir listagem, consulta detalhada e exclusão explícita (`DELETE /api/ai/conversations/:id`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { ServerHmacKeyManager, type HmacKeyManagerOptions } from '../../security/ServerHmacKeyManager';
import { redactSensitiveStrings } from '../importers/FirestoreAdminMigrator';
import { computeSha256Hex } from '../importers/OfficialCaixaSyncEngine';
import {
  AiAuditRecord,
  AiChatMessage,
  AiConversationThread,
  AiTraceabilityMetadata,
} from '../../domain/ai/ExplainableAiModels';
import type {
  AiAuditStorePort,
  AiConversationSummaryItem,
  AiPaginationOptions,
  PaginatedResult,
} from './FirestoreAiAuditRepository';

interface PersistedConversationEnvelope {
  readonly thread: AiConversationThread;
  readonly threadHmacSha256: string;
}

interface PersistedAuditEnvelope {
  readonly record: AiAuditRecord;
  readonly recordHmacSha256: string;
}

interface DurableAiAuditStorePayload {
  readonly schemaVersion: '6.1.0';
  readonly updatedAtUtc: string;
  readonly storeHmacSha256: string;
  readonly auditRecords: readonly PersistedAuditEnvelope[];
  readonly conversations: readonly PersistedConversationEnvelope[];
}

export interface AiAuditRepositoryOptions {
  readonly maxAuditRecords?: number;
  readonly maxConversationsPerUser?: number;
  readonly maxMessagesPerConversation?: number;
  readonly storageFilePath?: string | null;
  readonly hmacSecret?: string;
  readonly previousHmacSecrets?: readonly string[];
  readonly allowLegacyMasterKeyTransition?: boolean;
}

const AI_AUDIT_HMAC_DOMAIN = 'AI_AUDIT_AND_CHAT' as const;

export class AiAuditRepository implements AiAuditStorePort {
  private readonly auditRecords: AiAuditRecord[] = [];
  private readonly conversationsById = new Map<string, AiConversationThread>();
  private readonly auditIdempotencyIndex = new Map<string, AiAuditRecord>();
  private readonly exchangeIdempotencySet = new Set<string>();
  private readonly maxAuditRecords: number;
  private readonly maxConversationsPerUser: number;
  private readonly maxMessagesPerConversation: number;
  private readonly storageFilePath: string | null;
  private readonly hmacOptions: HmacKeyManagerOptions;
  private auditSequenceCounter = 0;

  public constructor(options: AiAuditRepositoryOptions = {}) {
    this.hmacOptions = {
      domain: AI_AUDIT_HMAC_DOMAIN,
      secret: options.hmacSecret,
      previousSecrets: options.previousHmacSecrets,
      allowLegacyMasterKeyTransition: options.allowLegacyMasterKeyTransition,
    };
    // Falha de forma fechada se o segredo HMAC não estiver configurado ou for inválido
    ServerHmacKeyManager.getKeyRing(this.hmacOptions);

    this.maxAuditRecords = options.maxAuditRecords ?? 500;
    this.maxConversationsPerUser = options.maxConversationsPerUser ?? 25;
    this.maxMessagesPerConversation = options.maxMessagesPerConversation ?? 60;
    this.storageFilePath =
      options.storageFilePath !== undefined
        ? options.storageFilePath
        : process.env.VITEST === 'true'
        ? null
        : path.resolve(process.cwd(), 'data/ai_audit_store.json');

    if (this.storageFilePath) {
      this.reloadFromDurableStorage();
    }
  }

  public getStorageFilePath(): string | null {
    return this.storageFilePath;
  }

  private static canonicalizeAuditRecord(record: Omit<AiAuditRecord, 'recordIntegritySha256'>): string {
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

  private static canonicalizeConversationThread(thread: AiConversationThread): string {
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

  public static verifyAuditRecordIntegrity(
    record: AiAuditRecord,
    expectedHmacSha256?: string,
    hmacOptions: HmacKeyManagerOptions = {}
  ): boolean {
    if (!record || typeof record !== 'object' || !record.recordIntegritySha256) return false;
    const canonical = AiAuditRepository.canonicalizeAuditRecord(record);
    const expectedSha = computeSha256Hex(canonical);
    if (expectedSha !== record.recordIntegritySha256) return false;
    if (expectedHmacSha256 !== undefined) {
      return ServerHmacKeyManager.verifyHex(canonical, expectedHmacSha256, {
        ...hmacOptions,
        domain: AI_AUDIT_HMAC_DOMAIN,
      }).valid;
    }
    return true;
  }

  public static verifyConversationThreadIntegrity(
    thread: AiConversationThread,
    expectedHmacSha256: string,
    hmacOptions: HmacKeyManagerOptions = {}
  ): boolean {
    if (!thread || typeof thread !== 'object' || !expectedHmacSha256) return false;
    const canonical = AiAuditRepository.canonicalizeConversationThread(thread);
    return ServerHmacKeyManager.verifyHex(canonical, expectedHmacSha256, {
      ...hmacOptions,
      domain: AI_AUDIT_HMAC_DOMAIN,
    }).valid;
  }

  private persistToDurableStorageAtomically(): void {
    if (!this.storageFilePath) return;

    const auditEnvelopes: PersistedAuditEnvelope[] = this.auditRecords.map((record) => ({
      record,
      recordHmacSha256: ServerHmacKeyManager.signHex(
        AiAuditRepository.canonicalizeAuditRecord(record),
        this.hmacOptions
      ),
    }));

    const conversationEnvelopes: PersistedConversationEnvelope[] = [...this.conversationsById.values()]
      .sort((a, b) => a.conversationId.localeCompare(b.conversationId))
      .map((thread) => ({
        thread,
        threadHmacSha256: ServerHmacKeyManager.signHex(
          AiAuditRepository.canonicalizeConversationThread(thread),
          this.hmacOptions
        ),
      }));

    const innerJson = JSON.stringify({
      schemaVersion: '6.1.0',
      auditRecords: auditEnvelopes,
      conversations: conversationEnvelopes,
    });
    const storeHmacSha256 = ServerHmacKeyManager.signHex(innerJson, this.hmacOptions);

    const payload: DurableAiAuditStorePayload = {
      schemaVersion: '6.1.0',
      updatedAtUtc: new Date().toISOString(),
      storeHmacSha256,
      auditRecords: auditEnvelopes,
      conversations: conversationEnvelopes,
    };

    fs.mkdirSync(path.dirname(this.storageFilePath), { recursive: true });
    const tmpPath = `${this.storageFilePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.storageFilePath);
  }

  public reloadFromDurableStorage(overrideHmacOptions?: HmacKeyManagerOptions): {
    readonly verifiedWithPreviousKey: boolean;
    readonly verifiedWithLegacyPreHkdfKey: boolean;
  } {
    if (!this.storageFilePath || !fs.existsSync(this.storageFilePath)) {
      return { verifiedWithPreviousKey: false, verifiedWithLegacyPreHkdfKey: false };
    }
    const verifyOpts: HmacKeyManagerOptions = {
      ...this.hmacOptions,
      ...overrideHmacOptions,
      domain: AI_AUDIT_HMAC_DOMAIN,
    };
    const rawText = fs.readFileSync(this.storageFilePath, 'utf8');
    const parsed = JSON.parse(rawText) as DurableAiAuditStorePayload;

    if (!parsed || parsed.schemaVersion !== '6.1.0') {
      throw new Error('AI_PERSISTENCE_CORRUPTED: Schema do repositório de auditoria da IA inválido.');
    }

    const innerJson = JSON.stringify({
      schemaVersion: parsed.schemaVersion,
      auditRecords: parsed.auditRecords ?? [],
      conversations: parsed.conversations ?? [],
    });
    const storeCheck = ServerHmacKeyManager.verifyHex(
      innerJson,
      parsed.storeHmacSha256,
      verifyOpts
    );
    if (!storeCheck.valid) {
      throw new Error(
        'AI_PERSISTENCE_TAMPERED: Assinatura criptográfica HMAC-SHA256 do armazenamento de auditoria/conversas da IA inválida.'
      );
    }

    let usedPreviousKey = storeCheck.usedPreviousKey;
    let usedLegacyPreHkdfKey = storeCheck.usedLegacyPreHkdfKey;
    const loadedAuditRecords: AiAuditRecord[] = [];
    const loadedConversations = new Map<string, AiConversationThread>();

    for (const env of parsed.auditRecords ?? []) {
      const canonical = AiAuditRepository.canonicalizeAuditRecord(env.record);
      if (computeSha256Hex(canonical) !== env.record?.recordIntegritySha256) {
        throw new Error(
          `AI_PERSISTENCE_TAMPERED: Registro de auditoria '${env?.record?.auditId}' falhou na verificação SHA-256.`
        );
      }
      const hmacCheck = ServerHmacKeyManager.verifyHex(
        canonical,
        env.recordHmacSha256,
        verifyOpts
      );
      if (!hmacCheck.valid) {
        throw new Error(
          `AI_PERSISTENCE_TAMPERED: Registro de auditoria '${env?.record?.auditId}' falhou na verificação HMAC-SHA256.`
        );
      }
      if (hmacCheck.usedPreviousKey) usedPreviousKey = true;
      if (hmacCheck.usedLegacyPreHkdfKey) usedLegacyPreHkdfKey = true;
      loadedAuditRecords.push(env.record);
    }

    for (const env of parsed.conversations ?? []) {
      const canonical = AiAuditRepository.canonicalizeConversationThread(env.thread);
      const hmacCheck = ServerHmacKeyManager.verifyHex(
        canonical,
        env.threadHmacSha256,
        verifyOpts
      );
      if (!hmacCheck.valid) {
        throw new Error(
          `AI_PERSISTENCE_TAMPERED: Conversa '${env?.thread?.conversationId}' falhou na verificação HMAC-SHA256.`
        );
      }
      if (hmacCheck.usedPreviousKey) usedPreviousKey = true;
      if (hmacCheck.usedLegacyPreHkdfKey) usedLegacyPreHkdfKey = true;
      loadedConversations.set(env.thread.conversationId, env.thread);
    }

    this.auditRecords.length = 0;
    this.auditRecords.push(...loadedAuditRecords);
    this.conversationsById.clear();
    for (const [id, thread] of loadedConversations.entries()) {
      this.conversationsById.set(id, thread);
    }

    this.auditSequenceCounter = this.auditRecords.length;
    return {
      verifiedWithPreviousKey: usedPreviousKey,
      verifiedWithLegacyPreHkdfKey: usedLegacyPreHkdfKey,
    };
  }

  /**
   * Re-assina de forma controlada todos os registros e conversas validados com uma chave anterior
   * (ou chave legada pré-HKDF durante janela de migração) utilizando a subchave HKDF ativa do domínio `AI_AUDIT_AND_CHAT`.
   */
  public rotateStoreHmacSignatures(options?: {
    readonly acceptLegacyPreHkdfArtifacts?: boolean;
  }): {
    readonly reSignedAuditRecords: number;
    readonly reSignedConversations: number;
    readonly activeKeyFingerprint: string;
    readonly verifiedPreviousKeyTransition: boolean;
    readonly verifiedLegacyPreHkdfTransition: boolean;
  } {
    const ring = ServerHmacKeyManager.getKeyRing(this.hmacOptions);
    const reloadStatus = this.reloadFromDurableStorage(
      options?.acceptLegacyPreHkdfArtifacts
        ? { allowLegacyMasterKeyTransition: true }
        : undefined
    );
    this.persistToDurableStorageAtomically();
    return {
      reSignedAuditRecords: this.auditRecords.length,
      reSignedConversations: this.conversationsById.size,
      activeKeyFingerprint: ring.activeKeyFingerprint,
      verifiedPreviousKeyTransition: reloadStatus.verifiedWithPreviousKey,
      verifiedLegacyPreHkdfTransition: reloadStatus.verifiedWithLegacyPreHkdfKey,
    };
  }

  /**
   * Seção 13: Registra um evento auditável de explicação de IA com minimização de dados e hash SHA-256.
   */
  public recordExplanationAudit(params: {
    readonly traceability: AiTraceabilityMetadata;
    readonly minimizedContextSummary: string;
    readonly idempotencyKey?: string;
  }): AiAuditRecord {
    const { traceability } = params;
    const idemKey = params.idempotencyKey?.trim();
    if (idemKey) {
      const compositeKey = `${traceability.userId}:${idemKey}`;
      const existing = this.auditIdempotencyIndex.get(compositeKey);
      if (existing) {
        return existing;
      }
    }
    const safeSummary = redactSensitiveStrings(params.minimizedContextSummary).slice(0, 400);
    this.auditSequenceCounter += 1;
    const auditId = `ai-audit-${Date.now()}-${this.auditSequenceCounter}`;

    const baseRecord: Omit<AiAuditRecord, 'recordIntegritySha256'> = {
      auditId,
      requestId: traceability.requestId,
      userId: traceability.userId,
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

    const canonicalPayload = AiAuditRepository.canonicalizeAuditRecord(baseRecord);

    const record: AiAuditRecord = {
      ...baseRecord,
      recordIntegritySha256: computeSha256Hex(canonicalPayload),
    };

    this.auditRecords.push(record);
    if (this.auditRecords.length > this.maxAuditRecords) {
      this.auditRecords.shift();
    }
    if (idemKey) {
      this.auditIdempotencyIndex.set(`${traceability.userId}:${idemKey}`, record);
    }
    this.persistToDurableStorageAtomically();
    return record;
  }

  /**
   * Lista registros de auditoria pertencentes exclusivamente ao `userId` autenticado.
   */
  public listAuditRecordsForUser(userId: string): readonly AiAuditRecord[] {
    return this.auditRecords.filter((r) => r.userId === userId);
  }

  public listAuditRecordsPaginatedForUser(
    userId: string,
    options: AiPaginationOptions = {}
  ): PaginatedResult<AiAuditRecord> {
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
    const all = this.auditRecords
      .filter((r) => r.userId === userId)
      .slice()
      .sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc));

    let startIdx = 0;
    if (options.cursor && options.cursor.trim().length > 0) {
      const decoded = JSON.parse(
        Buffer.from(options.cursor.trim(), 'base64url').toString('utf8')
      ) as { v?: string };
      if (!decoded?.v) {
        throw new Error('INVALID_PAGINATION_CURSOR: Cursor inválido.');
      }
      startIdx = all.findIndex((item) => item.timestampUtc < decoded.v!);
      if (startIdx < 0) startIdx = all.length;
    }

    const slice = all.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < all.length;
    const lastItem = slice[slice.length - 1];
    const nextCursor =
      hasMore && lastItem
        ? Buffer.from(JSON.stringify({ v: lastItem.timestampUtc }), 'utf8').toString('base64url')
        : null;

    return {
      items: slice,
      nextCursor,
      hasMore,
      limitApplied: limit,
    };
  }

  /**
   * Cria ou adiciona mensagens a uma conversa do usuário, aplicando retenção automática.
   */
  public appendChatExchange(params: {
    readonly userId: string;
    readonly conversationId?: string;
    readonly contestNumber: number;
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly userMessage: AiChatMessage;
    readonly assistantMessage: AiChatMessage;
    readonly idempotencyKey?: string;
  }): AiConversationThread {
    const {
      userId,
      contestNumber,
      snapshotId,
      inputHistoryHash,
      userMessage,
      assistantMessage,
    } = params;
    const nowUtc = assistantMessage.createdAtUtc;

    let existing: AiConversationThread | undefined;
    if (params.conversationId) {
      existing = this.conversationsById.get(params.conversationId);
      if (existing && existing.userId !== userId) {
        throw new Error(
          'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para acessar ou alterar a conversa de outro usuário.'
        );
      }
    }

    const exchangeKey = params.idempotencyKey?.trim();
    if (exchangeKey && params.conversationId) {
      const fullExchangeKey = `${userId}:${params.conversationId}:${exchangeKey}`;
      if (this.exchangeIdempotencySet.has(fullExchangeKey) && existing) {
        return existing;
      }
    }

    const conversationId =
      existing?.conversationId ??
      params.conversationId ??
      `conv-${contestNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const rawTitle = existing?.title ?? userMessage.content.slice(0, 64).trim();
    const title = rawTitle.length > 0 ? rawTitle : `Consultoria IA — Concurso #${contestNumber}`;

    const mergedMessages = [...(existing?.messages ?? []), userMessage, assistantMessage];
    const boundedMessages =
      mergedMessages.length > this.maxMessagesPerConversation
        ? mergedMessages.slice(mergedMessages.length - this.maxMessagesPerConversation)
        : mergedMessages;

    const updatedThread: AiConversationThread = {
      conversationId,
      userId,
      title,
      contestNumber,
      createdAtUtc: existing?.createdAtUtc ?? userMessage.createdAtUtc,
      updatedAtUtc: nowUtc,
      messages: boundedMessages,
      snapshotId,
      inputHistoryHash,
    };

    this.conversationsById.set(conversationId, updatedThread);
    if (exchangeKey) {
      this.exchangeIdempotencySet.add(`${userId}:${conversationId}:${exchangeKey}`);
    }
    this.enforceUserConversationRetention(userId);
    this.persistToDurableStorageAtomically();
    return updatedThread;
  }

  private enforceUserConversationRetention(userId: string): void {
    const userThreads = [...this.conversationsById.values()]
      .filter((c) => c.userId === userId)
      .sort((a, b) => a.updatedAtUtc.localeCompare(b.updatedAtUtc));

    while (userThreads.length > this.maxConversationsPerUser) {
      const oldest = userThreads.shift();
      if (oldest) {
        this.conversationsById.delete(oldest.conversationId);
      }
    }
  }

  public listConversationsPaginatedForUser(
    userId: string,
    options: AiPaginationOptions = {}
  ): PaginatedResult<AiConversationSummaryItem> {
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 25)));
    const all = this.listConversationsForUser(userId);

    let startIdx = 0;
    if (options.cursor && options.cursor.trim().length > 0) {
      try {
        const decoded = JSON.parse(
          Buffer.from(options.cursor.trim(), 'base64url').toString('utf8')
        ) as { v?: string };
        if (!decoded?.v) {
          throw new Error('INVALID_PAGINATION_CURSOR');
        }
        startIdx = all.findIndex((item) => item.updatedAtUtc < decoded.v!);
        if (startIdx < 0) startIdx = all.length;
      } catch {
        throw new Error('INVALID_PAGINATION_CURSOR: Cursor de paginação inválido ou malformado.');
      }
    }

    const slice = all.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < all.length;
    const lastItem = slice[slice.length - 1];
    const nextCursor =
      hasMore && lastItem
        ? Buffer.from(JSON.stringify({ v: lastItem.updatedAtUtc }), 'utf8').toString('base64url')
        : null;

    return {
      items: slice,
      nextCursor,
      hasMore,
      limitApplied: limit,
    };
  }

  /**
   * Lista todas as conversas pertencentes exclusivamente ao `userId` autenticado.
   */
  public listConversationsForUser(userId: string): ReadonlyArray<AiConversationSummaryItem> {
    return [...this.conversationsById.values()]
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc))
      .map((c) => ({
        conversationId: c.conversationId,
        userId: c.userId,
        title: c.title,
        contestNumber: c.contestNumber,
        createdAtUtc: c.createdAtUtc,
        updatedAtUtc: c.updatedAtUtc,
        messagesCount: c.messages.length,
        lastMessagePreview:
          c.messages.length > 0
            ? c.messages[c.messages.length - 1].content.slice(0, 140)
            : '',
        snapshotId: c.snapshotId,
      }));
  }

  /**
   * Obtém uma conversa pelo ID, verificando propriedade estrita do `userId`.
   */
  public getConversationByIdForUser(
    userId: string,
    conversationId: string
  ): AiConversationThread {
    const thread = this.conversationsById.get(conversationId);
    if (!thread) {
      throw new Error(`CONVERSATION_NOT_FOUND: Conversa '${conversationId}' não encontrada.`);
    }
    if (thread.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para visualizar a conversa de outro usuário.'
      );
    }
    return thread;
  }

  /**
   * Exclui uma conversa pelo ID, verificando propriedade estrita do `userId`.
   */
  public deleteConversationByIdForUser(
    userId: string,
    conversationId: string
  ): {
    readonly deletedConversationId: string;
    readonly deletedAtUtc: string;
  } {
    const thread = this.conversationsById.get(conversationId);
    if (!thread) {
      throw new Error(`CONVERSATION_NOT_FOUND: Conversa '${conversationId}' não encontrada.`);
    }
    if (thread.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para excluir a conversa de outro usuário.'
      );
    }
    this.conversationsById.delete(conversationId);
    this.persistToDurableStorageAtomically();
    return {
      deletedConversationId: conversationId,
      deletedAtUtc: new Date().toISOString(),
    };
  }
}
