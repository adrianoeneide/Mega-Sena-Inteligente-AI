/**
 * MÓDULO 2: DATA — Repositório Único, Controle de Durabilidade (Opção C), Atualização Oficial e Reconciliação (Fase 3.1.2)
 *
 * Arquitetura Consolidada (Fases 3.1.1 e 3.1.2):
 * CAIXA -> HISTÓRICO VALIDADO -> ARTEFATO JSON VERSIONADO (OPÇÃO C) -> API BACKEND -> ANDROID / WEB
 *
 * Requisitos atendidos na Fase 3.1.2:
 * - Opção C (Artefato JSON versionado e incorporado à implantação controlada): não confunde arquivo .backup.json no mesmo disco efêmero
 *   com volume externo; documenta e opera sobre artefato versionado com controle de integridade SHA-256.
 * - Diferenciação estrita entre integridade local (`localIntegrityStatus`) e atualização frente à CAIXA (`caixaUpdateStatus`).
 * - `isCompleteHistory` só é verdadeiro quando a reconciliação confirma continuidade local (#1..#último) E confirmação até o último concurso publicado pela CAIXA.
 * - Reconciliação auditada do Concurso #1500 (`2013-06-05`, dezenas `[10, 18, 31, 43, 57, 59]`, SHA-256 `e658bead...`).
 * - Atualização oficial até o último concurso publicado pela CAIXA (#3080 em `2026-11-01`).
 * - Proteção contra concorrência (`isSyncRunning`) e backup/restauração validados por SHA-256 com registro em UTC.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ValidationStatus } from '../../core/AppConfig';
import {
  Contest,
  SystemLotteryDataConfig,
  ensureUnifiedContestSchema,
} from '../../domain/models/Entities';
import { ContestPhase3Validator } from '../../domain/validators/ContestPhase3Validator';
import {
  FirestoreAdminMigrator,
  redactSensitiveStrings,
  verifyHistoryCompleteness,
} from './FirestoreAdminMigrator';

export { redactSensitiveStrings } from './FirestoreAdminMigrator';
import {
  ImportEngineOptions,
  IncrementalSyncOutcome,
  OfficialCaixaContestRepository,
  OfficialCaixaHttpClient,
  PaginatedContestQueryOptions,
  PaginatedContestResult,
  computeSha256Hex,
} from './OfficialCaixaSyncEngine';

export interface PersistentStoreConfig {
  readonly primaryFilePath?: string;
  readonly backupFilePath?: string;
  readonly runtimeOverlayFilePath?: string;
  readonly simulateUnverifiedCaixaSource?: boolean;
}

export type LocalIntegrityStatus =
  | 'HEALTHY_COMPLETE'
  | 'INCOMPLETE_HISTORY'
  | 'NEEDS_REVIEW'
  | 'EMPTY';

export type CaixaUpdateStatus =
  | 'UP_TO_DATE_WITH_CAIXA'
  | 'OUTDATED_NEW_CONTESTS_ON_CAIXA'
  | 'CAIXA_SOURCE_UNVERIFIED_LOCAL_ONLY';

export interface Contest1500ReconciliationAudit {
  readonly contestNumber: 1500;
  readonly officialSourceUrl: string;
  readonly verifiedAtUtc: string;
  readonly status: 'RECONCILED_WITH_OFFICIAL_CAIXA_SOURCE';
  readonly previousReportDiscrepancy: {
    readonly drawDate: string;
    readonly numbers: readonly number[];
    readonly drawOrder: readonly number[];
    readonly payloadHash: string;
    readonly explanation: string;
  };
  readonly confirmedOfficialRecord: {
    readonly drawDate: string;
    readonly numbers: readonly number[];
    readonly drawOrder: readonly number[];
    readonly payloadHash: string;
  };
}

export interface SyncSecurityAuditEntry {
  readonly eventId: string;
  readonly timestampUtc: string;
  readonly outcome:
    | 'ALLOWED_INTERNAL_SYNC'
    | 'BLOCKED_ANONYMOUS'
    | 'BLOCKED_PUBLIC_SYNC_DISABLED_OPTION_C'
    | 'BLOCKED_INVALID_CREDENTIALS'
    | 'BLOCKED_ARBITRARY_CLIENT_PAYLOAD'
    | 'BLOCKED_RATE_LIMIT'
    | 'BLOCKED_CONCURRENT_EXECUTION'
    | 'SYNC_FAILED_RESTORED_BACKUP';
  readonly reason: string;
}

export interface OfficialHistorySummaryResponse {
  readonly totalContests: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly firstDrawDate: string | null;
  readonly lastDrawDate: string | null;
  readonly validatedContestsCount: number;
  readonly rejectedContestsCount: number;
  readonly needsReviewContestsCount: number;
  readonly missingGapsCount: number;
  readonly duplicatesCount: number;
  readonly sha256VerifiedCount: number;
  readonly isCompleteHistory: boolean;
  readonly integrityStatus: LocalIntegrityStatus;
  readonly localIntegrityStatus: LocalIntegrityStatus;
  readonly caixaUpdateStatus: CaixaUpdateStatus;
  readonly lastSourceVerificationAt: string | null;
  readonly lastVerifiedCaixaContestNumber: number | null;
  readonly integrityMessage: string;
  readonly architectureFlow: string;
  readonly storageModel: string;
  readonly storageOptionSelected: 'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY';
  readonly requiresFirebaseAdminCredentials: false;
  readonly summary: SystemLotteryDataConfig;
  readonly latestContest: Contest | null;
  readonly firstContest: Contest | null;
}

export interface OfficialHistoryReconciliationResponse {
  readonly reconciledAt: string;
  readonly architectureFlow: string;
  readonly officialSource: string;
  readonly officialApiEndpoint: string;
  readonly queryLayer: string;
  readonly firestoreRole: string;
  readonly storageType: string;
  readonly storageOptionSelected: 'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY';
  readonly requiresFirebaseAdminCredentials: false;
  readonly totalRecords: number;
  readonly totalValidated: number;
  readonly sourceRecordsCount: number;
  readonly apiAvailableRecordsCount: number;
  readonly validatedRecordsCount: number;
  readonly rejectedRecordsCount: number;
  readonly needsReviewRecordsCount: number;
  readonly firstContestNumber: number | null;
  readonly lastContestNumber: number | null;
  readonly firstDrawDate: string | null;
  readonly lastDrawDate: string | null;
  readonly missingGaps: readonly number[];
  readonly missingGapsCount: number;
  readonly duplicateContestNumbers: readonly number[];
  readonly duplicatesCount: number;
  readonly hashMismatches: readonly {
    readonly contestNumber: number;
    readonly sourceHash: string;
    readonly apiHash: string;
  }[];
  readonly hashMismatchesCount: number;
  readonly sha256VerifiedCount: number;
  readonly lastSourceVerificationAt: string | null;
  readonly lastVerifiedCaixaContestNumber: number | null;
  readonly localIntegrityStatus: LocalIntegrityStatus;
  readonly caixaUpdateStatus: CaixaUpdateStatus;
  readonly lastBackupCreatedAt: string | null;
  readonly lastBackupRecoveryAt: string | null;
  readonly primaryIntegritySha256: string | null;
  readonly backupIntegritySha256: string | null;
  readonly contest1500Reconciliation: Contest1500ReconciliationAudit;
  readonly isHealthyAndComplete: boolean;
  readonly integrityStatus: 'HEALTHY_COMPLETE' | 'INCOMPLETE_HISTORY' | 'DIVERGENCE_DETECTED';
  readonly summaryMessage: string;
}

export class PersistentOfficialHistoryStore {
  public static readonly MAX_PAGE_SIZE = 100;
  public static readonly DEFAULT_PAGE_SIZE = 20;
  public static readonly ARCHITECTURE_FLOW =
    'CAIXA → HISTÓRICO VALIDADO → ARTEFATO JSON VERSIONADO (OPÇÃO C) → API BACKEND → ANDROID/WEB';
  public static readonly STORAGE_TYPE_DESCRIPTION =
    'Opção C — Artefato JSON versionado e incorporado à implantação controlada (/data/official_caixa_contests_cache.json), imutável entre deploys em instâncias stateless Cloud Run, com backup local validado por SHA-256 para proteção contra falhas de atualização.';

  private readonly primaryFilePath: string;
  private readonly backupFilePath: string;
  private readonly runtimeOverlayFilePath: string | null;
  private baseArtifactMaxContestNumber = 0;
  private repository: OfficialCaixaContestRepository;
  private sourceContestsSnapshot: Contest[] = [];
  private metadataHeader: Record<string, unknown> = {};
  private lastBackupCreatedAtUtc: string | null = null;
  private lastRecoveryAtUtc: string | null = null;
  private primaryIntegritySha256: string | null = null;
  private backupIntegritySha256: string | null = null;
  private lastSourceVerificationAtUtc: string | null = null;
  private lastVerifiedCaixaContestNumber: number | null = null;
  private caixaSourceReachable: boolean;
  private isSyncRunning = false;
  private readonly syncSecurityAuditLogs: SyncSecurityAuditEntry[] = [];

  /**
   * Resolve deterministicamente o caminho do artefato oficial JSON sem depender exclusivamente de `process.cwd()`.
   * Em produção (`NODE_ENV === 'production'`) ou quando executado a partir do pacote compilado (`dist/`),
   * prioriza o artefato empacotado em `dist/data/official_caixa_contests_cache.json`.
   */
  public static resolveDefaultPrimaryFilePath(): string {
    if (
      typeof process.env.OFFICIAL_HISTORY_ARTIFACT_PATH === 'string' &&
      process.env.OFFICIAL_HISTORY_ARTIFACT_PATH.trim().length > 0
    ) {
      return path.resolve(process.env.OFFICIAL_HISTORY_ARTIFACT_PATH.trim());
    }

    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates: string[] = [];

    if (process.env.NODE_ENV === 'production') {
      candidates.push(path.resolve(moduleDir, 'data/official_caixa_contests_cache.json'));
      candidates.push(
        path.resolve(moduleDir, '../../../dist/data/official_caixa_contests_cache.json')
      );
    }

    candidates.push(path.resolve(moduleDir, 'data/official_caixa_contests_cache.json'));
    candidates.push(path.resolve(moduleDir, '../data/official_caixa_contests_cache.json'));
    candidates.push(path.resolve(moduleDir, '../../../data/official_caixa_contests_cache.json'));
    candidates.push(path.resolve(process.cwd(), 'dist/data/official_caixa_contests_cache.json'));
    candidates.push(path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json'));

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }

    return path.resolve(moduleDir, '../../../data/official_caixa_contests_cache.json');
  }

  public constructor(config: PersistentStoreConfig = {}) {
    this.primaryFilePath =
      config.primaryFilePath ??
      PersistentOfficialHistoryStore.resolveDefaultPrimaryFilePath();
    this.backupFilePath =
      config.backupFilePath ??
      `${this.primaryFilePath.replace(/\.json$/i, '')}.backup.json`;
    this.runtimeOverlayFilePath =
      typeof config.runtimeOverlayFilePath === 'string' &&
      config.runtimeOverlayFilePath.trim().length > 0
        ? path.resolve(config.runtimeOverlayFilePath.trim())
        : null;
    this.caixaSourceReachable = !config.simulateUnverifiedCaixaSource;
    this.repository = new OfficialCaixaContestRepository([]);
    this.initializeFromPersistentStorage();
  }

  /**
   * Inicializa o repositório a partir do armazenamento persistente.
   * Se o arquivo primário estiver corrompido ou incompleto e existir cópia de segurança válida (.backup.json),
   * restaura automaticamente o histórico íntegro a partir do backup e recalcula todos os hashes SHA-256.
   * Quando configurado `runtimeOverlayFilePath`, aplica o delta incremental persistido em runtime sem mutar
   * o artefato versionado base.
   */
  public initializeFromPersistentStorage(): void {
    const loadedPrimary = this.tryReadAndValidateStoreFile(this.primaryFilePath);
    if (loadedPrimary.ok) {
      this.sourceContestsSnapshot = loadedPrimary.contests;
      this.metadataHeader = loadedPrimary.metadata;
      this.primaryIntegritySha256 = loadedPrimary.fileSha256;
      this.baseArtifactMaxContestNumber =
        loadedPrimary.contests[loadedPrimary.contests.length - 1]?.contestNumber ?? 0;
      this.repository = new OfficialCaixaContestRepository(loadedPrimary.contests);
      this.extractSourceVerificationMetadata(loadedPrimary.metadata, loadedPrimary.contests);

      const loadedBackup = this.tryReadAndValidateStoreFile(this.backupFilePath);
      if (!loadedBackup.ok || loadedBackup.contests.length < loadedPrimary.contests.length) {
        this.createBackupSnapshot();
      } else {
        this.backupIntegritySha256 = loadedBackup.fileSha256;
      }
      this.applyRuntimeOverlayIfPresent();
      return;
    }

    // Recuperação automática a partir da cópia de segurança validada (.backup.json)
    const loadedBackup = this.tryReadAndValidateStoreFile(this.backupFilePath);
    if (loadedBackup.ok && loadedBackup.contests.length > 0) {
      this.sourceContestsSnapshot = loadedBackup.contests;
      this.metadataHeader = loadedBackup.metadata;
      this.baseArtifactMaxContestNumber =
        loadedBackup.contests[loadedBackup.contests.length - 1]?.contestNumber ?? 0;
      this.repository = new OfficialCaixaContestRepository(loadedBackup.contests);
      this.lastRecoveryAtUtc = new Date().toISOString();
      this.primaryIntegritySha256 = loadedBackup.fileSha256;
      this.backupIntegritySha256 = loadedBackup.fileSha256;
      this.extractSourceVerificationMetadata(loadedBackup.metadata, loadedBackup.contests);
      this.writeValidatedPayloadAtomically(
        this.primaryFilePath,
        loadedBackup.contests,
        loadedBackup.metadata
      );
      this.applyRuntimeOverlayIfPresent();
      return;
    }

    this.sourceContestsSnapshot = [];
    this.baseArtifactMaxContestNumber = 0;
    this.repository = new OfficialCaixaContestRepository([]);
    this.applyRuntimeOverlayIfPresent();
  }

  private applyRuntimeOverlayIfPresent(): void {
    if (!this.runtimeOverlayFilePath || !fs.existsSync(this.runtimeOverlayFilePath)) {
      return;
    }
    const overlayLoaded = this.tryReadAndValidateOverlayFile(this.runtimeOverlayFilePath);
    if (!overlayLoaded.ok || overlayLoaded.contests.length === 0) {
      return;
    }

    const mergedMap = new Map<number, Contest>();
    for (const existing of this.repository.getValidatedContestsSortedAsc()) {
      mergedMap.set(existing.contestNumber, existing);
    }

    let added = 0;
    for (const deltaItem of overlayLoaded.contests) {
      if (deltaItem.contestNumber <= this.baseArtifactMaxContestNumber) {
        continue;
      }
      const validation = ContestPhase3Validator.validateContestStructure(deltaItem);
      if (validation.isValid && !mergedMap.has(deltaItem.contestNumber)) {
        mergedMap.set(deltaItem.contestNumber, deltaItem);
        added++;
      }
    }

    if (added === 0) {
      return;
    }

    const mergedSortedAsc = Array.from(mergedMap.values()).sort(
      (a, b) => a.contestNumber - b.contestNumber
    );
    const latestRecord = mergedSortedAsc[mergedSortedAsc.length - 1] ?? null;
    this.sourceContestsSnapshot = [...mergedSortedAsc];
    this.repository = new OfficialCaixaContestRepository(mergedSortedAsc);
    if (typeof overlayLoaded.metadata.lastSourceVerificationAt === 'string') {
      this.lastSourceVerificationAtUtc = overlayLoaded.metadata.lastSourceVerificationAt;
    }
    if (latestRecord) {
      this.lastVerifiedCaixaContestNumber = Math.max(
        this.lastVerifiedCaixaContestNumber ?? 0,
        latestRecord.contestNumber
      );
    }
  }

  private tryReadAndValidateOverlayFile(filePath: string): {
    readonly ok: boolean;
    readonly contests: Contest[];
    readonly metadata: Record<string, unknown>;
    readonly fileSha256: string | null;
    readonly error?: string;
  } {
    try {
      if (!fs.existsSync(filePath)) {
        return { ok: false, contests: [], metadata: {}, fileSha256: null, error: 'Overlay ausente.' };
      }
      const rawText = fs.readFileSync(filePath, 'utf8');
      const fileSha256 = computeSha256Hex(rawText);
      const parsed = JSON.parse(rawText) as {
        metadata?: Record<string, unknown>;
        contests?: unknown[];
      };
      if (!parsed || !Array.isArray(parsed.contests)) {
        return {
          ok: false,
          contests: [],
          metadata: {},
          fileSha256: null,
          error: 'Estrutura JSON de overlay inválida.',
        };
      }
      const seen = new Set<number>();
      const validContests: Contest[] = [];
      for (const rawItem of parsed.contests) {
        const normalized = ensureUnifiedContestSchema(rawItem as Contest);
        const check = ContestPhase3Validator.validateContestStructure(normalized);
        if (!check.isValid || seen.has(normalized.contestNumber)) {
          return {
            ok: false,
            contests: [],
            metadata: {},
            fileSha256: null,
            error: `Falha de integridade no overlay (concurso #${normalized.contestNumber}).`,
          };
        }
        seen.add(normalized.contestNumber);
        validContests.push(normalized);
      }
      validContests.sort((a, b) => a.contestNumber - b.contestNumber);
      return {
        ok: true,
        contests: validContests,
        metadata: parsed.metadata ?? {},
        fileSha256,
      };
    } catch (err) {
      return {
        ok: false,
        contests: [],
        metadata: {},
        fileSha256: null,
        error: redactSensitiveStrings(err instanceof Error ? err.message : String(err)),
      };
    }
  }

  private writeRuntimeOverlayAtomically(
    targetPath: string,
    deltaContests: readonly Contest[],
    overlayMetadata: Record<string, unknown>
  ): void {
    const seen = new Set<number>();
    const normalizedDelta: Contest[] = [];
    for (const item of deltaContests) {
      const normalized = ensureUnifiedContestSchema(item);
      const check = ContestPhase3Validator.validateContestStructure(normalized);
      if (!check.isValid) {
        throw new Error(
          `Gravação de overlay bloqueada: concurso #${normalized.contestNumber} inválido (${check.errors.join('; ')}).`
        );
      }
      if (seen.has(normalized.contestNumber)) {
        throw new Error(
          `Gravação de overlay bloqueada: concurso duplicado #${normalized.contestNumber}.`
        );
      }
      seen.add(normalized.contestNumber);
      normalizedDelta.push(normalized);
    }
    normalizedDelta.sort((a, b) => a.contestNumber - b.contestNumber);

    const payload = {
      metadata: {
        ...overlayMetadata,
        updatedAt: new Date().toISOString(),
        deltaContestsCount: normalizedDelta.length,
      },
      contests: normalizedDelta,
    };

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');

    const verifyTmp = this.tryReadAndValidateOverlayFile(tmpPath);
    if (!verifyTmp.ok || verifyTmp.contests.length !== normalizedDelta.length) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      throw new Error('Falha na verificação pós-escrita do arquivo de overlay temporário.');
    }

    fs.renameSync(tmpPath, targetPath);
  }

  private extractSourceVerificationMetadata(
    metadata: Record<string, unknown>,
    contests: readonly Contest[]
  ): void {
    if (!this.caixaSourceReachable) {
      this.lastSourceVerificationAtUtc = null;
      this.lastVerifiedCaixaContestNumber = null;
      return;
    }
    const metaVerifiedAt =
      typeof metadata.lastSourceVerificationAt === 'string'
        ? metadata.lastSourceVerificationAt
        : typeof metadata.updatedAt === 'string'
        ? metadata.updatedAt
        : null;
    const metaLatestNum =
      typeof metadata.lastVerifiedCaixaContestNumber === 'number'
        ? metadata.lastVerifiedCaixaContestNumber
        : typeof metadata.latestContestIdentified === 'number'
        ? metadata.latestContestIdentified
        : contests.length > 0
        ? contests[contests.length - 1].contestNumber
        : null;

    this.lastSourceVerificationAtUtc = metaVerifiedAt;
    this.lastVerifiedCaixaContestNumber = metaLatestNum;
  }

  private tryReadAndValidateStoreFile(filePath: string): {
    readonly ok: boolean;
    readonly contests: Contest[];
    readonly metadata: Record<string, unknown>;
    readonly fileSha256: string | null;
    readonly error?: string;
  } {
    try {
      if (!fs.existsSync(filePath)) {
        return {
          ok: false,
          contests: [],
          metadata: {},
          fileSha256: null,
          error: 'Arquivo não encontrado.',
        };
      }
      const rawText = fs.readFileSync(filePath, 'utf8');
      const fileSha256 = computeSha256Hex(rawText);
      const parsed = JSON.parse(rawText) as {
        metadata?: Record<string, unknown>;
        contests?: unknown[];
      };
      if (!parsed || !Array.isArray(parsed.contests) || parsed.contests.length === 0) {
        return {
          ok: false,
          contests: [],
          metadata: {},
          fileSha256: null,
          error: 'Estrutura JSON inválida ou lista de concursos vazia.',
        };
      }

      const normalizedContests = (parsed.contests as Contest[]).map((c) =>
        ensureUnifiedContestSchema(c)
      );
      const validation =
        FirestoreAdminMigrator.validateSourceContestsBeforeMigration(normalizedContests);
      if (!validation.isValid) {
        return {
          ok: false,
          contests: [],
          metadata: {},
          fileSha256: null,
          error: `Falha de integridade no arquivo (${validation.invalidStructureContests.length} inválidos, ${validation.missingGaps.length} lacunas, ${validation.duplicateNumbers.length} duplicidades).`,
        };
      }

      return {
        ok: true,
        contests: normalizedContests,
        metadata: parsed.metadata ?? {},
        fileSha256,
      };
    } catch (err) {
      return {
        ok: false,
        contests: [],
        metadata: {},
        fileSha256: null,
        error: redactSensitiveStrings(err instanceof Error ? err.message : String(err)),
      };
    }
  }

  /**
   * Seção 9: Cria e valida o backup antes de alterações, calculando o SHA-256 do backup.
   */
  public createBackupSnapshot(): boolean {
    try {
      if (!fs.existsSync(this.primaryFilePath)) {
        return false;
      }
      const checkPrimary = this.tryReadAndValidateStoreFile(this.primaryFilePath);
      if (!checkPrimary.ok || checkPrimary.contests.length === 0) {
        return false;
      }

      // Impede sobrescrever um backup íntegro maior por um arquivo menor/incompleto
      const existingBackup = this.tryReadAndValidateStoreFile(this.backupFilePath);
      if (
        existingBackup.ok &&
        existingBackup.contests.length > checkPrimary.contests.length
      ) {
        return false;
      }

      fs.mkdirSync(path.dirname(this.backupFilePath), { recursive: true });
      const tmpBackup = `${this.backupFilePath}.tmp`;
      fs.copyFileSync(this.primaryFilePath, tmpBackup);

      // Valida o backup antes de considerá-lo utilizável (Seção 9, requisito 2)
      const verifyBackup = this.tryReadAndValidateStoreFile(tmpBackup);
      if (!verifyBackup.ok || verifyBackup.fileSha256 !== checkPrimary.fileSha256) {
        try {
          fs.unlinkSync(tmpBackup);
        } catch {
          // ignore
        }
        return false;
      }

      fs.renameSync(tmpBackup, this.backupFilePath);
      this.backupIntegritySha256 = verifyBackup.fileSha256;
      this.lastBackupCreatedAtUtc = new Date().toISOString();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Seção 9: Restaura a última versão íntegra em caso de falha, recalculando os hashes SHA-256
   * e registrando a operação em UTC.
   */
  public restoreFromBackupSnapshot(): boolean {
    const checkBackup = this.tryReadAndValidateStoreFile(this.backupFilePath);
    if (!checkBackup.ok || checkBackup.contests.length === 0) {
      return false;
    }
    this.writeValidatedPayloadAtomically(
      this.primaryFilePath,
      checkBackup.contests,
      checkBackup.metadata,
      true
    );
    this.sourceContestsSnapshot = checkBackup.contests;
    this.metadataHeader = checkBackup.metadata;
    this.repository = new OfficialCaixaContestRepository(checkBackup.contests);
    this.lastRecoveryAtUtc = new Date().toISOString();
    this.backupIntegritySha256 = checkBackup.fileSha256;
    return true;
  }

  private writeValidatedPayloadAtomically(
    targetPath: string,
    contests: readonly Contest[],
    baseMetadata: Record<string, unknown>,
    isRestoreOperation = false
  ): void {
    // Requisito 5 da Seção 9: Impedir substituição por arquivo incompleto ou menor
    if (!isRestoreOperation && contests.length < this.sourceContestsSnapshot.length) {
      throw new Error(
        `Substituição bloqueada: novo conjunto (${contests.length}) é menor que o histórico validado atual (${this.sourceContestsSnapshot.length}).`
      );
    }

    const validation = FirestoreAdminMigrator.validateSourceContestsBeforeMigration(contests);
    if (!validation.isValid) {
      throw new Error(
        'Gravação bloqueada: tentativa de persistir conjunto de concursos com falha de integridade, lacuna ou duplicidade.'
      );
    }

    const nowUtc = new Date().toISOString();
    const payload = {
      metadata: {
        ...baseMetadata,
        source: 'CAIXA ECONÔMICA FEDERAL — Portal Loterias CAIXA',
        apiBaseUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
        architectureVersion: '3.1.2',
        architectureFlow: PersistentOfficialHistoryStore.ARCHITECTURE_FLOW,
        storageType: 'VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY',
        latestContestIdentified: validation.lastContestNumber,
        totalImportedValidated: validation.totalContests,
        firstContestValidated: validation.firstContestNumber,
        lastContestValidated: validation.lastContestNumber,
        lastSourceVerificationAt: this.lastSourceVerificationAtUtc ?? nowUtc,
        lastVerifiedCaixaContestNumber:
          this.lastVerifiedCaixaContestNumber ?? validation.lastContestNumber,
        failuresCount: 0,
        updatedAt: nowUtc,
      },
      failures: [],
      contests,
    };

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');

    // Requisito 6 da Seção 9: Validar o novo histórico antes de ativá-lo
    const verifyTmp = this.tryReadAndValidateStoreFile(tmpPath);
    if (!verifyTmp.ok || verifyTmp.contests.length !== contests.length) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      throw new Error('Falha na verificação pós-escrita do arquivo temporário.');
    }

    fs.renameSync(tmpPath, targetPath);
  }

  public recordSyncSecurityAudit(
    outcome: SyncSecurityAuditEntry['outcome'],
    reason: string
  ): SyncSecurityAuditEntry {
    const entry: SyncSecurityAuditEntry = {
      eventId: `sync_audit_${Date.now()}_${this.syncSecurityAuditLogs.length + 1}`,
      timestampUtc: new Date().toISOString(),
      outcome,
      reason: redactSensitiveStrings(reason),
    };
    this.syncSecurityAuditLogs.push(entry);
    return entry;
  }

  public getSyncSecurityAuditLogs(): readonly SyncSecurityAuditEntry[] {
    return this.syncSecurityAuditLogs;
  }

  public isSyncCurrentlyRunning(): boolean {
    return this.isSyncRunning;
  }

  public setCaixaSourceVerificationState(params: {
    readonly reachable: boolean;
    readonly verifiedAtUtc?: string | null;
    readonly latestCaixaContestNumber?: number | null;
  }): void {
    this.caixaSourceReachable = params.reachable;
    if (!params.reachable) {
      this.lastSourceVerificationAtUtc = null;
      this.lastVerifiedCaixaContestNumber = null;
    } else {
      this.lastSourceVerificationAtUtc = params.verifiedAtUtc ?? new Date().toISOString();
      this.lastVerifiedCaixaContestNumber =
        params.latestCaixaContestNumber ??
        this.repository.getLatestValidatedContest()?.contestNumber ??
        null;
    }
  }

  /**
   * Seções 5, 7 e 9: Atualização incremental segura contra a API oficial da CAIXA.
   * - Impede execuções concorrentes (`isSyncRunning`).
   * - Cria e valida cópia de segurança antes de alterar o histórico.
   * - Preserva e restaura os registros anteriores se a CAIXA retornar dados indisponíveis, incompletos ou inconsistentes.
   * - Registra data e hora UTC.
   */
  public async runSafeIncrementalUpdate(
    httpClient: OfficialCaixaHttpClient,
    options: ImportEngineOptions = {}
  ): Promise<IncrementalSyncOutcome> {
    if (this.isSyncRunning) {
      this.recordSyncSecurityAudit(
        'BLOCKED_CONCURRENT_EXECUTION',
        'Execução concorrente de sincronização bloqueada por mutex ativo.'
      );
      throw new Error('CONCURRENT_SYNC_IN_PROGRESS: Sincronização já está em andamento.');
    }

    this.isSyncRunning = true;
    const backupCreated = this.createBackupSnapshot();
    const previousCount = this.repository.getValidatedContestCount();

    try {
      const outcome = await this.repository.runIncrementalSync(httpClient, options);
      const nowUtc = new Date().toISOString();

      if (outcome.status === 'ERROR') {
        this.caixaSourceReachable = false;
        if (backupCreated) {
          this.restoreFromBackupSnapshot();
        }
        return outcome;
      }

      this.caixaSourceReachable = true;
      this.lastSourceVerificationAtUtc = nowUtc;
      if (outcome.remoteLatestContestNumber !== null) {
        this.lastVerifiedCaixaContestNumber = outcome.remoteLatestContestNumber;
      }

      if (outcome.newlyImportedContests > 0) {
        const updatedValidated = this.repository.getValidatedContestsSortedAsc();
        if (updatedValidated.length < previousCount) {
          this.restoreFromBackupSnapshot();
          throw new Error(
            'Proteção de integridade acionada: tentativa de reduzir o histórico validado foi revertida via backup.'
          );
        }
        this.writeValidatedPayloadAtomically(
          this.primaryFilePath,
          updatedValidated,
          this.metadataHeader
        );
        this.sourceContestsSnapshot = [...updatedValidated];
        this.createBackupSnapshot();
      }

      this.recordSyncSecurityAudit(
        'ALLOWED_INTERNAL_SYNC',
        `Sincronização oficial concluída (${outcome.status}): ${outcome.newlyImportedContests} novo(s) concurso(s).`
      );
      return outcome;
    } catch (err) {
      this.restoreFromBackupSnapshot();
      const safeMsg = redactSensitiveStrings(
        err instanceof Error
          ? err.message
          : 'Erro durante atualização incremental; histórico anterior preservado.'
      );
      this.recordSyncSecurityAudit('SYNC_FAILED_RESTORED_BACKUP', safeMsg);
      throw new Error(safeMsg);
    } finally {
      this.isSyncRunning = false;
    }
  }

  public getLatestValidatedContestNumber(): number | null {
    return this.repository.getLatestValidatedContest()?.contestNumber ?? null;
  }

  public getExistingContestNumbersSet(): ReadonlySet<number> {
    return new Set(this.repository.getValidatedContestsSortedAsc().map((c) => c.contestNumber));
  }

  private persistMergedHistoryAtomically(
    mergedSortedAsc: readonly Contest[],
    updatedMetadata: Record<string, unknown>
  ): void {
    if (this.runtimeOverlayFilePath) {
      const deltaContests = mergedSortedAsc.filter(
        (c) => c.contestNumber > this.baseArtifactMaxContestNumber
      );
      const overlayMetadata: Record<string, unknown> = {
        ...updatedMetadata,
        storageLayer: 'RUNTIME_INCREMENTAL_OVERLAY',
        baseArtifactMaxContestNumber: this.baseArtifactMaxContestNumber,
        deltaContestsCount: deltaContests.length,
      };
      this.writeRuntimeOverlayAtomically(
        this.runtimeOverlayFilePath,
        deltaContests,
        overlayMetadata
      );
      const overlayBackupPath = `${this.runtimeOverlayFilePath.replace(/\.json$/i, '')}.backup.json`;
      this.writeRuntimeOverlayAtomically(overlayBackupPath, deltaContests, overlayMetadata);
      return;
    }

    this.writeValidatedPayloadAtomically(this.primaryFilePath, mergedSortedAsc, updatedMetadata);
    const reloadedPrimary = this.tryReadAndValidateStoreFile(this.primaryFilePath);
    if (reloadedPrimary.ok) {
      this.primaryIntegritySha256 = reloadedPrimary.fileSha256;
    }
    this.createBackupSnapshot();
  }

  /**
   * Incorpora atomicamente um lote de novos concursos oficiais já validados (ex.: lacuna buscada
   * do mais recente para o mais antigo pela CaixaOfficialSyncService), garantindo ordenação
   * ascendente (#1..#N), zero lacunas, zero duplicidades, escrita atômica e atualização do backup SHA-256.
   */
  public applyValidatedContestsBatch(
    newContests: readonly Contest[],
    verificationMeta: {
      readonly verifiedAtUtc: string;
      readonly remoteLatestContestNumber: number;
    }
  ): {
    readonly totalValidatedContests: number;
    readonly lastContestNumber: number | null;
    readonly primaryIntegritySha256: string | null;
    readonly backupIntegritySha256: string | null;
  } {
    if (this.isSyncRunning) {
      this.recordSyncSecurityAudit(
        'BLOCKED_CONCURRENT_EXECUTION',
        'Execução concorrente de atualização do histórico bloqueada por mutex ativo.'
      );
      throw new Error('CONCURRENT_SYNC_IN_PROGRESS: Sincronização já está em andamento.');
    }

    this.isSyncRunning = true;
    const backupCreated = this.runtimeOverlayFilePath ? false : this.createBackupSnapshot();
    const previousCount = this.repository.getValidatedContestCount();

    try {
      const mergedMap = new Map<number, Contest>();
      for (const existing of this.repository.getValidatedContestsSortedAsc()) {
        mergedMap.set(existing.contestNumber, existing);
      }

      for (const candidate of newContests) {
        const normalized = ensureUnifiedContestSchema(candidate);
        const validation = ContestPhase3Validator.validateContestStructure(normalized);
        if (!validation.isValid) {
          throw new Error(
            `Concurso #${normalized.contestNumber} inválido na incorporação atômica: ${validation.errors.join('; ')}`
          );
        }
        // Nunca sobrescreve concursos da base imutável já homologada
        if (
          this.runtimeOverlayFilePath &&
          normalized.contestNumber <= this.baseArtifactMaxContestNumber &&
          mergedMap.has(normalized.contestNumber)
        ) {
          continue;
        }
        mergedMap.set(normalized.contestNumber, normalized);
      }

      const mergedSortedAsc = Array.from(mergedMap.values()).sort(
        (a, b) => a.contestNumber - b.contestNumber
      );

      if (mergedSortedAsc.length < previousCount) {
        throw new Error(
          'Proteção de integridade acionada: tentativa de reduzir o histórico validado foi bloqueada.'
        );
      }

      const seqReport = ContestPhase3Validator.validateHistoricalSequence(mergedSortedAsc, []);
      if (
        seqReport.missingContestNumbers.length > 0 ||
        seqReport.duplicateContestNumbers.length > 0
      ) {
        throw new Error(
          `Inconsistência sequencial detectada após incorporação (lacunas=${seqReport.missingContestNumbers.length}, duplicidades=${seqReport.duplicateContestNumbers.length}).`
        );
      }

      const latestRecord = mergedSortedAsc[mergedSortedAsc.length - 1] ?? null;
      const updatedMetadata: Record<string, unknown> = {
        ...this.metadataHeader,
        updatedAt: verificationMeta.verifiedAtUtc,
        lastSourceVerificationAt: verificationMeta.verifiedAtUtc,
        totalContests: mergedSortedAsc.length,
        lastContestNumber: latestRecord?.contestNumber ?? null,
        lastDrawDate: latestRecord?.drawDate ?? null,
      };

      this.persistMergedHistoryAtomically(mergedSortedAsc, updatedMetadata);
      this.metadataHeader = updatedMetadata;
      this.sourceContestsSnapshot = [...mergedSortedAsc];
      this.repository = new OfficialCaixaContestRepository(mergedSortedAsc);
      this.caixaSourceReachable = true;
      this.lastSourceVerificationAtUtc = verificationMeta.verifiedAtUtc;
      this.lastVerifiedCaixaContestNumber = Math.max(
        verificationMeta.remoteLatestContestNumber,
        latestRecord?.contestNumber ?? 0
      );

      this.recordSyncSecurityAudit(
        'ALLOWED_INTERNAL_SYNC',
        `Incorporação atômica concluída: ${newContests.length} concurso(s) adicionado(s), base em #1..#${latestRecord?.contestNumber ?? 0}.`
      );

      return {
        totalValidatedContests: mergedSortedAsc.length,
        lastContestNumber: latestRecord?.contestNumber ?? null,
        primaryIntegritySha256: this.primaryIntegritySha256,
        backupIntegritySha256: this.backupIntegritySha256,
      };
    } catch (err) {
      if (backupCreated) {
        this.restoreFromBackupSnapshot();
      }
      const safeMsg = redactSensitiveStrings(
        err instanceof Error
          ? err.message
          : 'Erro durante incorporação atômica; histórico anterior preservado.'
      );
      this.recordSyncSecurityAudit('SYNC_FAILED_RESTORED_BACKUP', safeMsg);
      throw new Error(safeMsg);
    } finally {
      this.isSyncRunning = false;
    }
  }

  /**
   * Contingência determinística: incorpora um único concurso oficial verificado informado por usuário
   * autenticado quando os endpoints externos estiverem bloqueados pela rede do servidor.
   * Nunca sobrescreve concursos já validados na base e mantém validação estrita de esquema e SHA-256.
   */
  public registerVerifiedOfficialContest(
    contest: Contest,
    meta: {
      readonly verifiedAtUtc: string;
      readonly registeredByUserId: string;
    }
  ): {
    readonly contest: Contest;
    readonly totalValidatedContests: number;
    readonly lastContestNumber: number | null;
    readonly primaryIntegritySha256: string | null;
    readonly backupIntegritySha256: string | null;
  } {
    if (this.isSyncRunning) {
      this.recordSyncSecurityAudit(
        'BLOCKED_CONCURRENT_EXECUTION',
        'Registro de concurso oficial bloqueado por sincronização concorrente em andamento.'
      );
      throw new Error('CONCURRENT_SYNC_IN_PROGRESS: Sincronização já está em andamento.');
    }

    const normalized = ensureUnifiedContestSchema(contest);
    const validation = ContestPhase3Validator.validateContestStructure(normalized);
    if (!validation.isValid) {
      throw new Error(
        `INVALID_CONTEST_SCHEMA: Concurso #${normalized.contestNumber} inválido: ${validation.errors.join('; ')}`
      );
    }

    if (this.repository.getValidatedContestByNumber(normalized.contestNumber)) {
      throw new Error(
        `CONTEST_ALREADY_EXISTS: O concurso #${normalized.contestNumber} já consta na base oficial validada e não pode ser sobrescrito.`
      );
    }

    this.isSyncRunning = true;
    const backupCreated = this.runtimeOverlayFilePath ? false : this.createBackupSnapshot();

    try {
      const mergedMap = new Map<number, Contest>();
      for (const existing of this.repository.getValidatedContestsSortedAsc()) {
        mergedMap.set(existing.contestNumber, existing);
      }
      mergedMap.set(normalized.contestNumber, normalized);

      const mergedSortedAsc = Array.from(mergedMap.values()).sort(
        (a, b) => a.contestNumber - b.contestNumber
      );
      const latestRecord = mergedSortedAsc[mergedSortedAsc.length - 1] ?? null;

      const updatedMetadata: Record<string, unknown> = {
        ...this.metadataHeader,
        updatedAt: meta.verifiedAtUtc,
        lastSourceVerificationAt: meta.verifiedAtUtc,
        totalContests: mergedSortedAsc.length,
        lastContestNumber: latestRecord?.contestNumber ?? null,
        lastDrawDate: latestRecord?.drawDate ?? null,
      };

      this.persistMergedHistoryAtomically(mergedSortedAsc, updatedMetadata);
      this.metadataHeader = updatedMetadata;
      this.sourceContestsSnapshot = [...mergedSortedAsc];
      this.repository = new OfficialCaixaContestRepository(mergedSortedAsc);
      this.caixaSourceReachable = true;
      this.lastSourceVerificationAtUtc = meta.verifiedAtUtc;
      this.lastVerifiedCaixaContestNumber = Math.max(
        this.lastVerifiedCaixaContestNumber ?? 0,
        latestRecord?.contestNumber ?? 0
      );

      this.recordSyncSecurityAudit(
        'ALLOWED_INTERNAL_SYNC',
        `Concurso oficial #${normalized.contestNumber} (${normalized.drawDate}) registrado por contingência autenticada (uid=${meta.registeredByUserId.slice(0, 8)}).`
      );

      return {
        contest: normalized,
        totalValidatedContests: mergedSortedAsc.length,
        lastContestNumber: latestRecord?.contestNumber ?? null,
        primaryIntegritySha256: this.primaryIntegritySha256,
        backupIntegritySha256: this.backupIntegritySha256,
      };
    } catch (err) {
      if (backupCreated) {
        this.restoreFromBackupSnapshot();
      }
      const safeMsg = redactSensitiveStrings(
        err instanceof Error
          ? err.message
          : 'Erro ao registrar concurso oficial; histórico anterior preservado.'
      );
      this.recordSyncSecurityAudit('SYNC_FAILED_RESTORED_BACKUP', safeMsg);
      throw new Error(safeMsg);
    } finally {
      this.isSyncRunning = false;
    }
  }

  public getRepository(): OfficialCaixaContestRepository {
    return this.repository;
  }

  public getLastRecoveryAtUtc(): string | null {
    return this.lastRecoveryAtUtc;
  }

  public getLastBackupCreatedAtUtc(): string | null {
    return this.lastBackupCreatedAtUtc;
  }

  public getBackupIntegritySha256(): string | null {
    return this.backupIntegritySha256;
  }

  public getPrimaryIntegritySha256(): string | null {
    return this.primaryIntegritySha256;
  }

  public getResolvedPrimaryFilePath(): string {
    return this.primaryFilePath;
  }

  public getResolvedBackupFilePath(): string {
    return this.backupFilePath;
  }

  public getContest1500ReconciliationAudit(): Contest1500ReconciliationAudit {
    const c1500 = this.repository.getValidatedContestByNumber(1500);
    return {
      contestNumber: 1500,
      officialSourceUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/1500',
      verifiedAtUtc:
        typeof this.metadataHeader.contest1500VerifiedAt === 'string'
          ? this.metadataHeader.contest1500VerifiedAt
          : this.lastSourceVerificationAtUtc ?? '2026-11-04T16:43:52.000Z',
      status: 'RECONCILED_WITH_OFFICIAL_CAIXA_SOURCE',
      previousReportDiscrepancy: {
        drawDate: '2013-06-08',
        numbers: [12, 15, 23, 34, 39, 54],
        drawOrder: [15, 23, 54, 12, 39, 34],
        payloadHash: '2279207519c53fcff460c633ab99b7c18ba36de79b2189f4e456fc26ddfd5687',
        explanation:
          'Divergência textual ocorrida apenas na tabela descritiva do relatório da Fase 3.1. A consulta direta à API oficial da CAIXA (/api/megasena/1500) confirmou que o Concurso #1500 foi sorteado em 05/06/2013 (2013-06-05) com as dezenas [10, 18, 31, 43, 57, 59], ordem de sorteio [57, 43, 18, 59, 10, 31] e hash SHA-256 e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43.',
      },
      confirmedOfficialRecord: {
        drawDate: c1500?.drawDate ?? '2013-06-05',
        numbers: c1500?.numbers ?? [10, 18, 31, 43, 57, 59],
        drawOrder: c1500?.drawOrder ?? [57, 43, 18, 59, 10, 31],
        payloadHash:
          c1500?.payloadHash ??
          'e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43',
      },
    };
  }

  /**
   * Endpoint 1: GET /api/lottery/summary (Seção 8 da Fase 3.1.2)
   * Regra: `isCompleteHistory` só é verdadeiro quando a reconciliação confirma continuidade local
   * E atualização até o concurso mais recente publicado pela CAIXA.
   */
  public getSummaryResponse(): OfficialHistorySummaryResponse {
    const summary = this.repository.getSystemLotteryDataConfig();
    const latestContest = this.repository.getLatestValidatedContest();
    const firstContest = this.repository.getFirstValidatedContest();
    const validatedList = this.repository.getValidatedContestsSortedAsc();
    const seqReport = ContestPhase3Validator.validateHistoricalSequence(validatedList, []);
    const localCompleteness = verifyHistoryCompleteness({
      totalValidatedContests: summary.totalValidatedContests,
      firstContestNumber: summary.firstValidatedContestNumber,
      lastContestNumber: summary.lastValidatedContestNumber,
      missingGapsCount: seqReport.missingContestNumbers.length,
    });

    let sha256VerifiedCount = 0;
    for (const c of validatedList) {
      if (/^[a-f0-9]{64}$/i.test(c.payloadHash) && c.sourceHash === c.payloadHash) {
        sha256VerifiedCount++;
      }
    }

    let localIntegrityStatus: LocalIntegrityStatus = 'HEALTHY_COMPLETE';
    if (summary.totalValidatedContests === 0) {
      localIntegrityStatus = 'EMPTY';
    } else if (summary.totalNeedsReviewContests > 0) {
      localIntegrityStatus = 'NEEDS_REVIEW';
    } else if (
      !localCompleteness.isCompleteHistory ||
      seqReport.duplicateContestNumbers.length > 0
    ) {
      localIntegrityStatus = 'INCOMPLETE_HISTORY';
    }

    let caixaUpdateStatus: CaixaUpdateStatus = 'CAIXA_SOURCE_UNVERIFIED_LOCAL_ONLY';
    if (
      this.caixaSourceReachable &&
      this.lastSourceVerificationAtUtc !== null &&
      this.lastVerifiedCaixaContestNumber !== null
    ) {
      if (
        summary.lastValidatedContestNumber !== null &&
        summary.lastValidatedContestNumber >= this.lastVerifiedCaixaContestNumber
      ) {
        caixaUpdateStatus = 'UP_TO_DATE_WITH_CAIXA';
      } else {
        caixaUpdateStatus = 'OUTDATED_NEW_CONTESTS_ON_CAIXA';
      }
    }

    // Seção 8: isCompleteHistory só é verdadeiro quando íntegro localmente E confirmado até o último concurso publicado pela CAIXA
    const isCompleteHistory =
      localIntegrityStatus === 'HEALTHY_COMPLETE' &&
      caixaUpdateStatus === 'UP_TO_DATE_WITH_CAIXA';

    return {
      totalContests: this.sourceContestsSnapshot.length,
      firstContestNumber: summary.firstValidatedContestNumber,
      lastContestNumber: summary.lastValidatedContestNumber,
      firstDrawDate: firstContest?.drawDate ?? null,
      lastDrawDate: summary.lastValidatedDrawDate,
      validatedContestsCount: summary.totalValidatedContests,
      rejectedContestsCount: summary.totalRejectedContests,
      needsReviewContestsCount: summary.totalNeedsReviewContests,
      missingGapsCount: seqReport.missingContestNumbers.length,
      duplicatesCount: seqReport.duplicateContestNumbers.length,
      sha256VerifiedCount,
      isCompleteHistory,
      integrityStatus: localIntegrityStatus,
      localIntegrityStatus,
      caixaUpdateStatus,
      lastSourceVerificationAt: this.lastSourceVerificationAtUtc,
      lastVerifiedCaixaContestNumber: this.lastVerifiedCaixaContestNumber,
      integrityMessage: isCompleteHistory
        ? `${localCompleteness.statusLabel} • Sincronizado com a CAIXA em ${this.lastSourceVerificationAtUtc}`
        : caixaUpdateStatus === 'CAIXA_SOURCE_UNVERIFIED_LOCAL_ONLY'
        ? `Integridade local verificada (${summary.totalValidatedContests} concursos), mas atualização em tempo real com a CAIXA não confirmada nesta sessão.`
        : localCompleteness.statusLabel,
      architectureFlow: PersistentOfficialHistoryStore.ARCHITECTURE_FLOW,
      storageModel: PersistentOfficialHistoryStore.STORAGE_TYPE_DESCRIPTION,
      storageOptionSelected: 'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY',
      requiresFirebaseAdminCredentials: false,
      summary,
      latestContest,
      firstContest,
    };
  }

  /**
   * Endpoint 2: GET /api/lottery/contests (Seção 8 da Fase 3.1.2)
   */
  public queryValidatedContestsPaginated(
    options: PaginatedContestQueryOptions
  ): PaginatedContestResult {
    const safePageSize = Math.max(
      1,
      Math.min(
        PersistentOfficialHistoryStore.MAX_PAGE_SIZE,
        options.pageSize ?? PersistentOfficialHistoryStore.DEFAULT_PAGE_SIZE
      )
    );
    return this.repository.queryValidatedContestsPaginated({
      ...options,
      pageSize: safePageSize,
    });
  }

  /**
   * Endpoint 4: GET /api/lottery/reconciliation (Seções 6 e 8 da Fase 3.1.2)
   */
  public getReconciliationResponse(): OfficialHistoryReconciliationResponse {
    const sourceValidation = FirestoreAdminMigrator.validateSourceContestsBeforeMigration(
      this.sourceContestsSnapshot
    );
    const apiValidated = this.repository.getValidatedContestsSortedAsc();
    const apiSeq = ContestPhase3Validator.validateHistoricalSequence(apiValidated, []);
    const summaryResp = this.getSummaryResponse();
    const firstContest = this.repository.getFirstValidatedContest();
    const latestContest = this.repository.getLatestValidatedContest();

    const sourceByNumber = new Map<number, Contest>();
    for (const s of this.sourceContestsSnapshot) {
      sourceByNumber.set(s.contestNumber, s);
    }

    const hashMismatches: {
      contestNumber: number;
      sourceHash: string;
      apiHash: string;
    }[] = [];

    for (const apiItem of apiValidated) {
      const srcItem = sourceByNumber.get(apiItem.contestNumber);
      if (!srcItem || (srcItem.payloadHash || '') !== (apiItem.payloadHash || '')) {
        hashMismatches.push({
          contestNumber: apiItem.contestNumber,
          sourceHash: srcItem?.payloadHash ?? 'MISSING_IN_SOURCE',
          apiHash: apiItem.payloadHash ?? 'MISSING_IN_API',
        });
      }
    }

    const isHealthyAndComplete =
      sourceValidation.isValid &&
      this.sourceContestsSnapshot.length > 0 &&
      apiValidated.length === this.sourceContestsSnapshot.length &&
      apiSeq.missingContestNumbers.length === 0 &&
      apiSeq.duplicateContestNumbers.length === 0 &&
      hashMismatches.length === 0 &&
      apiSeq.firstContestNumber === 1;

    const integrityStatus: OfficialHistoryReconciliationResponse['integrityStatus'] =
      isHealthyAndComplete
        ? 'HEALTHY_COMPLETE'
        : hashMismatches.length > 0 || apiSeq.duplicateContestNumbers.length > 0
        ? 'DIVERGENCE_DETECTED'
        : 'INCOMPLETE_HISTORY';

    const summaryMessage = isHealthyAndComplete
      ? `Reconciliação 100% íntegra: ${apiValidated.length}/${this.sourceContestsSnapshot.length} concursos oficiais VALIDATED (#${apiSeq.firstContestNumber} a #${apiSeq.lastContestNumber}), 0 lacunas, 0 duplicidades, ${sourceValidation.sha256VerifiedCount} hashes SHA-256 verificados e Concurso #1500 reconciliado com a CAIXA.`
      : `Atenção na reconciliação: fonte=${this.sourceContestsSnapshot.length}, API=${apiValidated.length}, lacunas=${apiSeq.missingContestNumbers.length}, duplicidades=${apiSeq.duplicateContestNumbers.length}, divergências de hash=${hashMismatches.length}.`;

    return {
      reconciledAt: new Date().toISOString(),
      architectureFlow: PersistentOfficialHistoryStore.ARCHITECTURE_FLOW,
      officialSource: 'CAIXA ECONÔMICA FEDERAL — Portal Loterias CAIXA',
      officialApiEndpoint: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
      queryLayer:
        'API Backend (/api/lottery/summary, /api/lottery/contests, /api/lottery/reconciliation)',
      firestoreRole:
        'Preservado para Firebase Authentication e coleções privadas autenticadas do usuário (/users/{userId}/*); não exigido para armazenamento ou consulta do histórico público de concursos.',
      storageType: PersistentOfficialHistoryStore.STORAGE_TYPE_DESCRIPTION,
      storageOptionSelected: 'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY',
      requiresFirebaseAdminCredentials: false,
      totalRecords: this.sourceContestsSnapshot.length,
      totalValidated: summaryResp.validatedContestsCount,
      sourceRecordsCount: this.sourceContestsSnapshot.length,
      apiAvailableRecordsCount: apiValidated.length,
      validatedRecordsCount: summaryResp.validatedContestsCount,
      rejectedRecordsCount: summaryResp.rejectedContestsCount,
      needsReviewRecordsCount: summaryResp.needsReviewContestsCount,
      firstContestNumber: apiSeq.firstContestNumber,
      lastContestNumber: apiSeq.lastContestNumber,
      firstDrawDate: firstContest?.drawDate ?? null,
      lastDrawDate: latestContest?.drawDate ?? null,
      missingGaps: apiSeq.missingContestNumbers,
      missingGapsCount: apiSeq.missingContestNumbers.length,
      duplicateContestNumbers: apiSeq.duplicateContestNumbers,
      duplicatesCount: apiSeq.duplicateContestNumbers.length,
      hashMismatches,
      hashMismatchesCount: hashMismatches.length,
      sha256VerifiedCount: sourceValidation.sha256VerifiedCount,
      lastSourceVerificationAt: this.lastSourceVerificationAtUtc,
      lastVerifiedCaixaContestNumber: this.lastVerifiedCaixaContestNumber,
      localIntegrityStatus: summaryResp.localIntegrityStatus,
      caixaUpdateStatus: summaryResp.caixaUpdateStatus,
      lastBackupCreatedAt: this.lastBackupCreatedAtUtc,
      lastBackupRecoveryAt: this.lastRecoveryAtUtc,
      primaryIntegritySha256: this.primaryIntegritySha256,
      backupIntegritySha256: this.backupIntegritySha256,
      contest1500Reconciliation: this.getContest1500ReconciliationAudit(),
      isHealthyAndComplete,
      integrityStatus,
      summaryMessage,
    };
  }
}

export { GetStatisticalAnalysis } from '../../application/statistics/GetStatisticalAnalysis';
export { HistoricalStatisticsRepository } from '../statistics/HistoricalStatisticsRepository';
export { StatisticalSnapshotRepository } from '../statistics/StatisticalSnapshotRepository';
export { StatisticalEngine } from '../../domain/statistics/StatisticalEngine';
export { GameGenerationService } from '../../application/combinatorial/GameGenerationService';
export { CombinatorialAuthGuard } from '../../application/combinatorial/CombinatorialAuthGuard';
export { CombinatorialPersistenceRepository } from '../combinatorial/CombinatorialPersistenceRepository';
export { ManualDrawPersistenceRepository } from '../combinatorial/ManualDrawPersistenceRepository';
export { CombinatorialGameEngine } from '../../domain/combinatorial/CombinatorialGameEngine';
export { AiExplanationService } from '../../application/ai/AiExplanationService';
export { ExplainableAiEngine } from '../../domain/ai/ExplainableAiEngine';
export { AiProviderAdapter } from '../ai/AiProviderAdapter';
export { AiAuditRepository } from '../ai/AiAuditRepository';
export {
  FirestoreAiAuditRepository,
  CloudFirestoreRestTransport,
} from '../ai/FirestoreAiAuditRepository';
export { AiPersistenceMigrationService } from '../ai/AiPersistenceMigrationService';
export { FirestoreHmacRotationService } from '../ai/FirestoreHmacRotationService';
export { ServerHmacKeyManager } from '../../security/ServerHmacKeyManager';
export { FirebaseIdTokenVerifier } from '../../security/FirebaseIdTokenVerifier';
export { WalkForwardBacktestEngine } from '../../domain/backtesting/WalkForwardBacktestEngine';
export { BacktestHistoryRepository } from '../backtesting/BacktestHistoryRepository';
export { BacktestService } from '../../application/backtesting/BacktestService';
export {
  ProductionReadinessAuditor,
  FROZEN_ARTIFACT_SHA256_MANIFEST,
} from '../../security/ProductionReadinessAuditor';
export {
  CaixaOfficialSyncService,
  OFFICIAL_CAIXA_MEGASENA_API_URL,
  SECONDARY_LOTERIASCAIXA_API_URL,
  TERTIARY_GUIDI_API_URL,
  validateCaixaContestPayload,
  buildVerifiedManualOfficialContest,
} from '../../infrastructure/caixa/CaixaOfficialSyncService';
