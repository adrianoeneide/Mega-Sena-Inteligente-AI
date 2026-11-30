/**
 * MÓDULO 2: DATA / BACKTESTING — Repositório Persistente e Assinado por HMAC-SHA256 (Fase 7)
 * Identificador: MEGASENA_FASE_7_CAUSAL_BACKTESTING_V1
 *
 * Responsabilidades:
 * - Persistir histórico de simulações retrospectivas isolado estritamente por `userId`.
 * - Assinar cada registro e o envelope completo do store com HMAC-SHA256 via `ServerHmacKeyManager`
 *   sob domínio criptográfico isolado `BACKTESTING_HISTORY`.
 * - Garantir detecção imediata de adulteração em disco (`BACKTEST_PERSISTENCE_TAMPERED`)
 *   e isolamento de propriedade (`FORBIDDEN_CROSS_USER_ACCESS`).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  BacktestHistorySummaryItem,
  BacktestReport,
} from '../../domain/backtesting/BacktestTypes';
import {
  ServerHmacKeyManager,
  type HmacKeyManagerOptions,
} from '../../security/ServerHmacKeyManager';

interface PersistedBacktestRecord {
  readonly simulationId: string;
  readonly userId: string;
  readonly createdAtUtc: string;
  readonly report: BacktestReport;
}

interface PersistedBacktestEnvelope {
  readonly record: PersistedBacktestRecord;
  readonly recordHmacSha256: string;
}

interface DurableBacktestStorePayload {
  readonly schemaVersion: '7.0.0';
  readonly updatedAtUtc: string;
  readonly storeHmacSha256: string;
  readonly records: readonly PersistedBacktestEnvelope[];
}

export interface BacktestHistoryRepositoryOptions {
  readonly maxSimulationsPerUser?: number;
  readonly storageFilePath?: string | null;
  readonly hmacSecret?: string;
  readonly previousHmacSecrets?: readonly string[];
}

const BACKTESTING_HMAC_DOMAIN = 'BACKTESTING_HISTORY' as const;

export class BacktestHistoryRepository {
  private readonly recordsById = new Map<string, PersistedBacktestRecord>();
  private readonly maxSimulationsPerUser: number;
  private readonly storageFilePath: string | null;
  private readonly hmacOptions: HmacKeyManagerOptions;

  public constructor(options: BacktestHistoryRepositoryOptions = {}) {
    this.hmacOptions = {
      domain: BACKTESTING_HMAC_DOMAIN,
      secret: options.hmacSecret,
      previousSecrets: options.previousHmacSecrets,
    };

    // Fail-closed: valida presença e força do segredo HMAC no servidor
    ServerHmacKeyManager.getKeyRing(this.hmacOptions);

    this.maxSimulationsPerUser = options.maxSimulationsPerUser ?? 30;
    this.storageFilePath =
      options.storageFilePath !== undefined
        ? options.storageFilePath
        : process.env.VITEST === 'true'
        ? null
        : path.resolve(process.cwd(), 'data/backtest_history_store.json');

    if (this.storageFilePath) {
      this.reloadFromDurableStorage();
    }
  }

  public getStorageFilePath(): string | null {
    return this.storageFilePath;
  }

  private static canonicalizeRecord(record: PersistedBacktestRecord): string {
    return JSON.stringify({
      simulationId: record.simulationId,
      userId: record.userId,
      createdAtUtc: record.createdAtUtc,
      reportSha256: record.report.reportSha256,
      causalChainSha256: record.report.zeroDataLeakageProof.causalChainSha256,
      config: record.report.config,
      strategySummary: record.report.strategySummary,
      baselineSummary: record.report.baselineSummary,
      stepsCount: record.report.steps.length,
    });
  }

  private computeRecordHmac(record: PersistedBacktestRecord): string {
    return ServerHmacKeyManager.signHex(
      BacktestHistoryRepository.canonicalizeRecord(record),
      this.hmacOptions
    );
  }

  private computeStoreHmac(envelopes: readonly PersistedBacktestEnvelope[]): string {
    const payload = JSON.stringify({
      schemaVersion: '7.0.0',
      recordHmacs: envelopes.map((e) => e.recordHmacSha256),
    });
    return ServerHmacKeyManager.signHex(payload, this.hmacOptions);
  }

  private persistToDurableStorage(): void {
    if (!this.storageFilePath) return;

    const dir = path.dirname(this.storageFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const sortedRecords = Array.from(this.recordsById.values()).sort((a, b) =>
      b.createdAtUtc.localeCompare(a.createdAtUtc)
    );
    const envelopes: PersistedBacktestEnvelope[] = sortedRecords.map((record) => ({
      record,
      recordHmacSha256: this.computeRecordHmac(record),
    }));

    const payload: DurableBacktestStorePayload = {
      schemaVersion: '7.0.0',
      updatedAtUtc: new Date().toISOString(),
      storeHmacSha256: this.computeStoreHmac(envelopes),
      records: envelopes,
    };

    const tempPath = `${this.storageFilePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, this.storageFilePath);
  }

  public reloadFromDurableStorage(): void {
    if (!this.storageFilePath || !fs.existsSync(this.storageFilePath)) {
      return;
    }

    let parsed: DurableBacktestStorePayload;
    try {
      parsed = JSON.parse(fs.readFileSync(this.storageFilePath, 'utf8')) as DurableBacktestStorePayload;
    } catch {
      throw new Error(
        'BACKTEST_PERSISTENCE_TAMPERED: Arquivo de histórico de backtesting corrompido ou malformado.'
      );
    }

    if (
      !parsed ||
      parsed.schemaVersion !== '7.0.0' ||
      !Array.isArray(parsed.records) ||
      typeof parsed.storeHmacSha256 !== 'string'
    ) {
      throw new Error(
        'BACKTEST_PERSISTENCE_TAMPERED: Estrutura do store de backtesting inválida ou adulterada.'
      );
    }

    const storePayload = JSON.stringify({
      schemaVersion: '7.0.0',
      recordHmacs: parsed.records.map((e) => e.recordHmacSha256),
    });
    const storeCheck = ServerHmacKeyManager.verifyHex(
      storePayload,
      parsed.storeHmacSha256,
      this.hmacOptions
    );
    if (!storeCheck.valid) {
      throw new Error(
        'BACKTEST_PERSISTENCE_TAMPERED: Falha na verificação HMAC-SHA256 do store de histórico de backtesting.'
      );
    }

    this.recordsById.clear();
    for (const env of parsed.records) {
      if (!env?.record || typeof env.recordHmacSha256 !== 'string') {
        throw new Error(
          'BACKTEST_PERSISTENCE_TAMPERED: Registro de backtesting ausente ou sem assinatura HMAC.'
        );
      }
      const recCheck = ServerHmacKeyManager.verifyHex(
        BacktestHistoryRepository.canonicalizeRecord(env.record),
        env.recordHmacSha256,
        this.hmacOptions
      );
      if (!recCheck.valid) {
        throw new Error(
          `BACKTEST_PERSISTENCE_TAMPERED: Assinatura HMAC inválida para simulação '${env.record.simulationId}'.`
        );
      }
      this.recordsById.set(env.record.simulationId, env.record);
    }
  }

  public saveReport(userId: string, report: BacktestReport): PersistedBacktestRecord {
    const record: PersistedBacktestRecord = {
      simulationId: report.simulationId,
      userId,
      createdAtUtc: report.generatedAtUtc,
      report: {
        ...report,
        userId,
      },
    };

    this.recordsById.set(record.simulationId, record);
    this.enforceUserRetention(userId);
    this.persistToDurableStorage();
    return record;
  }

  private enforceUserRetention(userId: string): void {
    const userRecords = Array.from(this.recordsById.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));

    if (userRecords.length > this.maxSimulationsPerUser) {
      for (const stale of userRecords.slice(this.maxSimulationsPerUser)) {
        this.recordsById.delete(stale.simulationId);
      }
    }
  }

  public listHistoryForUser(userId: string, limit = 20): readonly BacktestHistorySummaryItem[] {
    const clampedLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
    return Array.from(this.recordsById.values())
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
      .slice(0, clampedLimit)
      .map((r) => ({
        simulationId: r.simulationId,
        userId: r.userId,
        createdAtUtc: r.createdAtUtc,
        startContest: r.report.config.startContest,
        endContest: r.report.config.endContest,
        totalContestsSimulated: r.report.strategySummary.totalContestsSimulated,
        windowMode: r.report.config.windowMode,
        rollingWindowSize: r.report.config.rollingWindowSize,
        strategy: r.report.config.strategy,
        gamesPerContest: r.report.config.gamesPerContest,
        seed: r.report.config.seed,
        strategyTotalCostCents: r.report.strategySummary.totalCostCents,
        strategyNetBalanceCents: r.report.strategySummary.netBalanceCents,
        strategyRoiPercent: r.report.strategySummary.roiPercent,
        baselineNetBalanceCents: r.report.baselineSummary.netBalanceCents,
        baselineRoiPercent: r.report.baselineSummary.roiPercent,
        strategyQuadraCount: r.report.strategySummary.quadraCount,
        strategyQuinaCount: r.report.strategySummary.quinaCount,
        strategySenaCount: r.report.strategySummary.senaCount,
        reportSha256: r.report.reportSha256,
        causalChainSha256: r.report.zeroDataLeakageProof.causalChainSha256,
      }));
  }

  public getReportByIdForUser(userId: string, simulationId: string): BacktestReport {
    const normalizedId = simulationId.trim();
    if (!normalizedId || normalizedId.length > 128) {
      throw new Error('BACKTEST_NOT_FOUND: Identificador de simulação inválido ou ausente.');
    }

    const found = this.recordsById.get(normalizedId);
    if (!found) {
      throw new Error(`BACKTEST_NOT_FOUND: Simulação '${normalizedId}' não encontrada.`);
    }

    if (found.userId !== userId) {
      throw new Error(
        `FORBIDDEN_CROSS_USER_ACCESS: Acesso negado à simulação '${normalizedId}' pertencente a outro usuário.`
      );
    }

    return found.report;
  }
}
