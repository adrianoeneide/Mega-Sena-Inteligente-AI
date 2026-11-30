/**
 * MÓDULO DE PERSISTÊNCIA ISOLADA — CONFERÊNCIAS MANUAIS DE SORTEIOS RECENTES
 *
 * Responsabilidades:
 * - Armazenar resultados de sorteios recentes informados manualmente pelo usuário (ex.: #3081+)
 *   de forma estritamente isolada por `userId`.
 * - Assinar cada registro e o envelope do store com HMAC-SHA256 via `ServerHmacKeyManager`
 *   sob domínio criptográfico exclusivo `COMBINATORIAL_MANUAL_DRAWS`.
 * - NUNCA alterar, gravar ou misturar dados com `data/official_caixa_contests_cache.json`.
 * - Falhar de forma fechada (`MANUAL_DRAW_PERSISTENCE_TAMPERED`) em caso de adulteração em disco.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  ServerHmacKeyManager,
  type HmacKeyManagerOptions,
} from '../../security/ServerHmacKeyManager';
import { validateSixDistinctLotteryNumbers } from '../../domain/combinatorial/TicketResultChecker';

export interface SavedManualDrawRecord {
  readonly id: string;
  readonly userId: string;
  readonly contestNumber: number;
  readonly drawnNumbers: readonly [number, number, number, number, number, number];
  readonly drawDate: string | null;
  readonly source: 'UNOFFICIAL_MANUAL_USER_INPUT';
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
  readonly recordHmacSha256: string;
}

interface DurableManualDrawsStorePayload {
  readonly schemaVersion: '1.0.0';
  readonly updatedAtUtc: string;
  readonly storeHmacSha256: string;
  readonly records: readonly SavedManualDrawRecord[];
}

export interface ManualDrawPersistenceRepositoryOptions {
  readonly storageFilePath?: string | null;
  readonly hmacSecret?: string;
  readonly previousHmacSecrets?: readonly string[];
  readonly maxManualDrawsPerUser?: number;
}

const MANUAL_DRAWS_HMAC_DOMAIN = 'COMBINATORIAL_MANUAL_DRAWS' as const;

export class ManualDrawPersistenceRepository {
  private readonly recordsByKey = new Map<string, SavedManualDrawRecord>();
  private readonly storageFilePath: string | null;
  private readonly hmacOptions: HmacKeyManagerOptions;
  private readonly maxManualDrawsPerUser: number;

  public constructor(options: ManualDrawPersistenceRepositoryOptions = {}) {
    this.hmacOptions = {
      domain: MANUAL_DRAWS_HMAC_DOMAIN,
      secret: options.hmacSecret,
      previousSecrets: options.previousHmacSecrets,
    };

    // Fail-closed: exige segredo HMAC configurado no servidor
    ServerHmacKeyManager.getKeyRing(this.hmacOptions);

    this.maxManualDrawsPerUser = options.maxManualDrawsPerUser ?? 50;
    this.storageFilePath =
      options.storageFilePath !== undefined
        ? options.storageFilePath
        : process.env.VITEST === 'true'
        ? null
        : path.resolve(process.cwd(), 'data/combinatorial_manual_draws_store.json');

    if (this.storageFilePath) {
      this.reloadFromDurableStorage();
    }
  }

  public getStorageFilePath(): string | null {
    return this.storageFilePath;
  }

  private static makeKey(userId: string, contestNumber: number): string {
    return `${userId}::contest_${contestNumber}`;
  }

  private static canonicalizeRecord(
    record: Omit<SavedManualDrawRecord, 'recordHmacSha256'>
  ): string {
    return JSON.stringify({
      id: record.id,
      userId: record.userId,
      contestNumber: record.contestNumber,
      drawnNumbers: record.drawnNumbers,
      drawDate: record.drawDate,
      source: record.source,
      createdAtUtc: record.createdAtUtc,
      updatedAtUtc: record.updatedAtUtc,
    });
  }

  private signRecord(record: Omit<SavedManualDrawRecord, 'recordHmacSha256'>): string {
    return ServerHmacKeyManager.signHex(
      ManualDrawPersistenceRepository.canonicalizeRecord(record),
      this.hmacOptions
    );
  }

  private verifyRecordIntegrity(record: SavedManualDrawRecord): void {
    const { recordHmacSha256, ...unsigned } = record;
    const verification = ServerHmacKeyManager.verifyHex(
      ManualDrawPersistenceRepository.canonicalizeRecord(unsigned),
      recordHmacSha256,
      this.hmacOptions
    );
    if (!verification.valid) {
      throw new Error(
        `MANUAL_DRAW_PERSISTENCE_TAMPERED: Assinatura HMAC-SHA256 inválida para conferência manual '${record.id}'.`
      );
    }
  }

  private computeStoreHmac(records: readonly SavedManualDrawRecord[]): string {
    const payload = JSON.stringify({
      schemaVersion: '1.0.0',
      recordHmacs: records.map((r) => r.recordHmacSha256),
    });
    return ServerHmacKeyManager.signHex(payload, this.hmacOptions);
  }

  private persistToDurableStorage(): void {
    if (!this.storageFilePath) return;

    const dir = path.dirname(this.storageFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const sortedRecords = Array.from(this.recordsByKey.values()).sort((a, b) => {
      if (a.userId !== b.userId) return a.userId.localeCompare(b.userId);
      return b.contestNumber - a.contestNumber;
    });

    const payload: DurableManualDrawsStorePayload = {
      schemaVersion: '1.0.0',
      updatedAtUtc: new Date().toISOString(),
      storeHmacSha256: this.computeStoreHmac(sortedRecords),
      records: sortedRecords,
    };

    const tempPath = `${this.storageFilePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, this.storageFilePath);
  }

  public reloadFromDurableStorage(): void {
    if (!this.storageFilePath || !fs.existsSync(this.storageFilePath)) {
      return;
    }

    let parsed: DurableManualDrawsStorePayload;
    try {
      parsed = JSON.parse(
        fs.readFileSync(this.storageFilePath, 'utf8')
      ) as DurableManualDrawsStorePayload;
    } catch {
      throw new Error(
        'MANUAL_DRAW_PERSISTENCE_TAMPERED: Arquivo de conferências manuais corrompido ou malformado.'
      );
    }

    if (
      !parsed ||
      parsed.schemaVersion !== '1.0.0' ||
      !Array.isArray(parsed.records) ||
      typeof parsed.storeHmacSha256 !== 'string'
    ) {
      throw new Error(
        'MANUAL_DRAW_PERSISTENCE_TAMPERED: Estrutura do arquivo de conferências manuais inválida.'
      );
    }

    const storePayload = JSON.stringify({
      schemaVersion: '1.0.0',
      recordHmacs: parsed.records.map((r) => r?.recordHmacSha256 ?? ''),
    });
    const storeCheck = ServerHmacKeyManager.verifyHex(
      storePayload,
      parsed.storeHmacSha256,
      this.hmacOptions
    );
    if (!storeCheck.valid) {
      throw new Error(
        'MANUAL_DRAW_PERSISTENCE_TAMPERED: Integridade global (HMAC-SHA256) do repositório de conferências manuais violada.'
      );
    }

    const nextMap = new Map<string, SavedManualDrawRecord>();
    for (const record of parsed.records) {
      if (
        !record ||
        typeof record.userId !== 'string' ||
        typeof record.contestNumber !== 'number' ||
        record.source !== 'UNOFFICIAL_MANUAL_USER_INPUT'
      ) {
        throw new Error(
          'MANUAL_DRAW_PERSISTENCE_TAMPERED: Registro de conferência manual inválido no disco.'
        );
      }
      validateSixDistinctLotteryNumbers(record.drawnNumbers, 'INVALID_DRAW_NUMBERS');
      this.verifyRecordIntegrity(record);
      nextMap.set(ManualDrawPersistenceRepository.makeKey(record.userId, record.contestNumber), record);
    }

    this.recordsByKey.clear();
    for (const [k, v] of nextMap.entries()) {
      this.recordsByKey.set(k, v);
    }
  }

  public saveManualDraw(input: {
    readonly userId: string;
    readonly contestNumber: number;
    readonly drawnNumbers: readonly number[];
    readonly drawDate?: string | null;
  }): SavedManualDrawRecord {
    const validatedNumbers = validateSixDistinctLotteryNumbers(
      input.drawnNumbers,
      'INVALID_DRAW_NUMBERS'
    );
    const key = ManualDrawPersistenceRepository.makeKey(input.userId, input.contestNumber);
    const existing = this.recordsByKey.get(key);

    if (!existing) {
      const userCount = this.listManualDrawsByUser(input.userId).length;
      if (userCount >= this.maxManualDrawsPerUser) {
        throw new Error(
          `MANUAL_DRAW_LIMIT_EXCEEDED: Limite máximo de ${this.maxManualDrawsPerUser} conferências manuais atingido para esta conta.`
        );
      }
    }

    const nowUtc = new Date().toISOString();
    const unsigned: Omit<SavedManualDrawRecord, 'recordHmacSha256'> = {
      id: key,
      userId: input.userId,
      contestNumber: input.contestNumber,
      drawnNumbers: validatedNumbers,
      drawDate: input.drawDate ?? null,
      source: 'UNOFFICIAL_MANUAL_USER_INPUT',
      createdAtUtc: existing?.createdAtUtc ?? nowUtc,
      updatedAtUtc: nowUtc,
    };

    const signedRecord: SavedManualDrawRecord = Object.freeze({
      ...unsigned,
      recordHmacSha256: this.signRecord(unsigned),
    });

    this.recordsByKey.set(key, signedRecord);
    this.persistToDurableStorage();
    return signedRecord;
  }

  public getManualDraw(userId: string, contestNumber: number): SavedManualDrawRecord | null {
    const record = this.recordsByKey.get(
      ManualDrawPersistenceRepository.makeKey(userId, contestNumber)
    );
    if (!record) return null;
    if (record.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Conferência manual pertence a outro usuário.'
      );
    }
    this.verifyRecordIntegrity(record);
    return record;
  }

  public listManualDrawsByUser(userId: string): readonly SavedManualDrawRecord[] {
    const results: SavedManualDrawRecord[] = [];
    for (const record of this.recordsByKey.values()) {
      if (record.userId !== userId) continue;
      this.verifyRecordIntegrity(record);
      results.push(record);
    }
    return results.sort((a, b) => b.contestNumber - a.contestNumber);
  }

  public deleteManualDraw(userId: string, contestNumber: number): boolean {
    const key = ManualDrawPersistenceRepository.makeKey(userId, contestNumber);
    const existing = this.recordsByKey.get(key);
    if (!existing) return false;
    if (existing.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Não é permitido remover conferência manual de outro usuário.'
      );
    }
    this.recordsByKey.delete(key);
    this.persistToDurableStorage();
    return true;
  }
}
