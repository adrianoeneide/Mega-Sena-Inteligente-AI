/**
 * MÓDULO INFRASTRUCTURE / CAIXA — Sincronização Oficial da Mega-Sena (Do Mais Recente para o Mais Antigo)
 *
 * Responsabilidades:
 * 1. Consultar exclusivamente o endpoint oficial da Caixa Econômica Federal:
 *    - `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena` (último concurso oficial)
 *    - `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/{numero}` (busca decrescente da lacuna)
 * 2. Comparar `latest.numero` com o maior concurso salvo no cache local (`localMax`).
 * 3. Quando `latest > localMax`, buscar em ordem estritamente decrescente (`latest`, `latest - 1`, ..., `localMax + 1`)
 *    com timeout controlado (8s padrão), retry com backoff exponencial e validação estrita de esquema.
 * 4. Validar integralmente cada concurso (número sequencial exato, 6 dezenas únicas ordenadas entre 01 e 60,
 *    data calendário ISO válida YYYY-MM-DD e hash SHA-256) antes de incorporar em ordem ascendente (`#1..#latest`).
 * 5. Em caso de falha de rede, bloqueio WAF/HTTP, timeout ou payload inválido, operar normalmente usando a base
 *    local validada como fallback resiliente, sem corromper o cache nem interromper o aplicativo.
 */

import { ValidationStatus } from '../../core/AppConfig';
import {
  Contest,
  ContestPrizeInformation,
  SixDrawnNumbers,
  ensureUnifiedContestSchema,
} from '../../domain/models/Entities';
import { ContestPhase3Validator } from '../../domain/validators/ContestPhase3Validator';
import {
  CaixaRawApiResponse,
  computeSha256Hex,
  normalizeBrDateToIso,
} from '../../data/importers/OfficialCaixaSyncEngine';
import { redactSensitiveStrings } from '../../data/importers/FirestoreAdminMigrator';

export const OFFICIAL_CAIXA_MEGASENA_API_URL =
  'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena';

export type CaixaSyncStateCode =
  | 'IDLE'
  | 'SYNCHRONIZED'
  | 'UP_TO_DATE'
  | 'FALLBACK_LOCAL_CACHE';

export interface CaixaOfficialSyncResult {
  readonly status: 'SYNCHRONIZED' | 'UP_TO_DATE' | 'FALLBACK_LOCAL_CACHE';
  readonly usedFallbackCache: boolean;
  readonly previousLastContestNumber: number | null;
  readonly currentLastContestNumber: number | null;
  readonly remoteLatestContestNumber: number | null;
  readonly newlyImportedCount: number;
  readonly fetchedOrderDesc: readonly number[];
  readonly syncedAtUtc: string;
  readonly primaryCacheSha256: string | null;
  readonly backupCacheSha256: string | null;
  readonly message: string;
  readonly fallbackReason: string | null;
}

export interface CaixaOfficialSyncStatusSnapshot {
  readonly state: CaixaSyncStateCode;
  readonly usedFallbackCache: boolean;
  readonly isSyncRunning: boolean;
  readonly lastSyncAttemptAtUtc: string | null;
  readonly lastSyncSucceededAtUtc: string | null;
  readonly lastSyncedContestNumber: number | null;
  readonly lastRemoteLatestContestNumber: number | null;
  readonly lastNewlyImportedCount: number;
  readonly lastMessage: string;
  readonly fallbackReason: string | null;
}

export interface CaixaHistoryStorePort {
  getLatestValidatedContestNumber(): number | null;
  getPrimaryIntegritySha256(): string | null;
  getBackupIntegritySha256(): string | null;
  applyValidatedContestsBatch(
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
  };
  setCaixaSourceVerificationState(params: {
    readonly reachable: boolean;
    readonly verifiedAtUtc?: string | null;
    readonly latestCaixaContestNumber?: number | null;
  }): void;
}

export interface CaixaOfficialSyncServiceOptions {
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly maxGapPerSync?: number;
  readonly fetchImpl?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly nowProvider?: () => Date;
  readonly onSyncedNewContests?: (result: CaixaOfficialSyncResult) => void;
}

export interface ValidatedCaixaPayloadResult {
  readonly ok: true;
  readonly contest: Contest;
}

export interface InvalidCaixaPayloadResult {
  readonly ok: false;
  readonly errors: readonly string[];
}

const ISO_DATE_STRICT_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealIsoCalendarDate(isoDate: string): boolean {
  const match = ISO_DATE_STRICT_REGEX.exec(isoDate);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (year < 1996 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function parseStrictDezena(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 1 && raw <= 60 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d{1,2}$/.test(trimmed)) return null;
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 60 ? parsed : null;
  }
  return null;
}

function parseMonetaryToCentsOrNull(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null;
  return Math.round(val * 100);
}

/**
 * Valida estritamente o payload JSON retornado pela API oficial da CAIXA
 * e converte para `Contest` canônico (números únicos ordenados 01..60, data ISO real YYYY-MM-DD, SHA-256).
 */
export function validateCaixaContestPayload(params: {
  readonly rawBody: string;
  readonly sourceUrl: string;
  readonly expectedContestNumber?: number;
  readonly importBatchId: string;
  readonly fetchedAtIso: string;
}): ValidatedCaixaPayloadResult | InvalidCaixaPayloadResult {
  const trimmedBody = typeof params.rawBody === 'string' ? params.rawBody.trim() : '';
  if (!trimmedBody || !trimmedBody.startsWith('{')) {
    return {
      ok: false,
      errors: ['Payload da API da CAIXA não é um objeto JSON válido.'],
    };
  }

  let parsed: CaixaRawApiResponse;
  try {
    const candidate = JSON.parse(trimmedBody);
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return {
        ok: false,
        errors: ['Estrutura raiz do JSON da CAIXA inválida.'],
      };
    }
    parsed = candidate as CaixaRawApiResponse;
  } catch {
    return {
      ok: false,
      errors: ['JSON malformado retornado pela API da CAIXA.'],
    };
  }

  const errors: string[] = [];

  if (
    typeof parsed.numero !== 'number' ||
    !Number.isSafeInteger(parsed.numero) ||
    parsed.numero < 1
  ) {
    errors.push('Campo "numero" ausente ou inválido no payload da CAIXA.');
  } else if (
    params.expectedContestNumber !== undefined &&
    parsed.numero !== params.expectedContestNumber
  ) {
    errors.push(
      `Divergência sequencial: esperado concurso #${params.expectedContestNumber}, recebido #${parsed.numero}.`
    );
  }

  const normalizedIsoDate = normalizeBrDateToIso(String(parsed.dataApuracao ?? ''));
  if (!isRealIsoCalendarDate(normalizedIsoDate)) {
    errors.push(`Data de apuração inválida ou fora do padrão ISO YYYY-MM-DD ('${normalizedIsoDate}').`);
  }

  if (!Array.isArray(parsed.listaDezenas) || parsed.listaDezenas.length !== 6) {
    errors.push('Campo "listaDezenas" deve conter exatamente 6 dezenas.');
  }

  const parsedNumbers: number[] = [];
  if (Array.isArray(parsed.listaDezenas)) {
    for (const rawNum of parsed.listaDezenas) {
      const val = parseStrictDezena(rawNum);
      if (val === null) {
        errors.push('Dezena inválida encontrada em "listaDezenas" (esperado inteiro entre 01 e 60).');
        break;
      }
      parsedNumbers.push(val);
    }
  }

  const uniqueNumbers = new Set(parsedNumbers);
  if (parsedNumbers.length === 6 && uniqueNumbers.size !== 6) {
    errors.push('Dezenas duplicadas detectadas em "listaDezenas".');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const sortedNumbers = [...parsedNumbers].sort((a, b) => a - b) as unknown as SixDrawnNumbers;

  let drawOrder: SixDrawnNumbers | null = null;
  if (
    Array.isArray(parsed.dezenasSorteadasOrdemSorteio) &&
    parsed.dezenasSorteadasOrdemSorteio.length === 6
  ) {
    const candidateOrder: number[] = [];
    let validOrder = true;
    for (const rawOrd of parsed.dezenasSorteadasOrdemSorteio) {
      const val = parseStrictDezena(rawOrd);
      if (val === null) {
        validOrder = false;
        break;
      }
      candidateOrder.push(val);
    }
    const orderSet = new Set(candidateOrder);
    if (
      validOrder &&
      orderSet.size === 6 &&
      sortedNumbers.every((n) => orderSet.has(n))
    ) {
      drawOrder = candidateOrder as unknown as SixDrawnNumbers;
    }
  }

  let prizeInformation: ContestPrizeInformation | null = null;
  if (Array.isArray(parsed.listaRateioPremio) && parsed.listaRateioPremio.length > 0) {
    const faixa1 = parsed.listaRateioPremio.find((r) => r && r.faixa === 1);
    const faixa2 = parsed.listaRateioPremio.find((r) => r && r.faixa === 2);
    const faixa3 = parsed.listaRateioPremio.find((r) => r && r.faixa === 3);
    if (faixa1 || faixa2 || faixa3) {
      prizeInformation = {
        senaWinners:
          typeof faixa1?.numeroDeGanhadores === 'number' ? faixa1.numeroDeGanhadores : null,
        senaPrizeCents: parseMonetaryToCentsOrNull(faixa1?.valorPremio),
        quinaWinners:
          typeof faixa2?.numeroDeGanhadores === 'number' ? faixa2.numeroDeGanhadores : null,
        quinaPrizeCents: parseMonetaryToCentsOrNull(faixa2?.valorPremio),
        quadraWinners:
          typeof faixa3?.numeroDeGanhadores === 'number' ? faixa3.numeroDeGanhadores : null,
        quadraPrizeCents: parseMonetaryToCentsOrNull(faixa3?.valorPremio),
        totalCollectedCents: parseMonetaryToCentsOrNull(parsed.valorArrecadado),
        estimatedNextPrizeCents: parseMonetaryToCentsOrNull(parsed.valorEstimadoProximoConcurso),
      };
    }
  }

  const payloadHash = computeSha256Hex(trimmedBody);
  const contest = ensureUnifiedContestSchema({
    contestNumber: parsed.numero,
    drawDate: normalizedIsoDate,
    numbers: sortedNumbers,
    drawnNumbers: sortedNumbers,
    drawOrder,
    accumulated: typeof parsed.acumulado === 'boolean' ? parsed.acumulado : null,
    prizeInformation,
    source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
    sourceUrl: params.sourceUrl,
    sourceFetchedAt: params.fetchedAtIso,
    importedAt: params.fetchedAtIso,
    payloadHash,
    sourceHash: payloadHash,
    validationStatus: ValidationStatus.VALIDATED,
    validationVersion: '3.0.0',
    schemaVersion: '3.1.0',
    validatedAt: params.fetchedAtIso,
    importBatchId: params.importBatchId,
    createdAt: params.fetchedAtIso,
    updatedAt: params.fetchedAtIso,
  });

  const phase3Check = ContestPhase3Validator.validateContestStructure(contest);
  if (!phase3Check.isValid) {
    return {
      ok: false,
      errors: phase3Check.errors,
    };
  }

  return { ok: true, contest };
}

export class CaixaOfficialSyncService {
  public static readonly DEFAULT_TIMEOUT_MS = 8_000;
  public static readonly DEFAULT_MAX_RETRIES = 3;
  public static readonly DEFAULT_BASE_BACKOFF_MS = 350;
  public static readonly DEFAULT_MAX_BACKOFF_MS = 4_000;
  public static readonly DEFAULT_MAX_GAP_PER_SYNC = 250;

  private readonly historyStore: CaixaHistoryStorePort;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxGapPerSync: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowProvider: () => Date;
  private readonly onSyncedNewContests?: (result: CaixaOfficialSyncResult) => void;

  private inFlightPromise: Promise<CaixaOfficialSyncResult> | null = null;
  private statusSnapshot: CaixaOfficialSyncStatusSnapshot;

  public constructor(
    historyStore: CaixaHistoryStorePort,
    options: CaixaOfficialSyncServiceOptions = {}
  ) {
    this.historyStore = historyStore;
    this.timeoutMs = options.timeoutMs ?? CaixaOfficialSyncService.DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? CaixaOfficialSyncService.DEFAULT_MAX_RETRIES;
    this.baseBackoffMs =
      options.baseBackoffMs ?? CaixaOfficialSyncService.DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? CaixaOfficialSyncService.DEFAULT_MAX_BACKOFF_MS;
    this.maxGapPerSync = options.maxGapPerSync ?? CaixaOfficialSyncService.DEFAULT_MAX_GAP_PER_SYNC;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.sleepFn =
      options.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.nowProvider = options.nowProvider ?? (() => new Date());
    this.onSyncedNewContests = options.onSyncedNewContests;

    const currentMax = this.historyStore.getLatestValidatedContestNumber();
    this.statusSnapshot = {
      state: 'IDLE',
      usedFallbackCache: false,
      isSyncRunning: false,
      lastSyncAttemptAtUtc: null,
      lastSyncSucceededAtUtc: null,
      lastSyncedContestNumber: currentMax,
      lastRemoteLatestContestNumber: currentMax,
      lastNewlyImportedCount: 0,
      lastMessage:
        currentMax !== null
          ? `Base oficial local carregada até o concurso #${currentMax}.`
          : 'Base oficial local aguardando inicialização.',
      fallbackReason: null,
    };
  }

  public isSyncRunning(): boolean {
    return this.inFlightPromise !== null;
  }

  public getStatusSnapshot(): CaixaOfficialSyncStatusSnapshot {
    return {
      ...this.statusSnapshot,
      isSyncRunning: this.inFlightPromise !== null,
      lastSyncedContestNumber: this.historyStore.getLatestValidatedContestNumber(),
    };
  }

  private buildOfficialContestUrl(contestNumber?: number): string {
    if (contestNumber === undefined) {
      return OFFICIAL_CAIXA_MEGASENA_API_URL;
    }
    if (!Number.isSafeInteger(contestNumber) || contestNumber < 1) {
      throw new Error(`Número de concurso inválido para consulta à CAIXA: ${String(contestNumber)}`);
    }
    return `${OFFICIAL_CAIXA_MEGASENA_API_URL}/${contestNumber}`;
  }

  private async fetchCaixaContestWithRetry(
    contestNumber?: number
  ): Promise<{ readonly rawBody: string; readonly sourceUrl: string }> {
    const url = this.buildOfficialContestUrl(contestNumber);
    let lastError = 'Falha desconhecida ao consultar API oficial da CAIXA.';

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14) MegaSenaInteligenteAI/8.1',
          },
          signal: controller.signal,
        });

        const rawBody = await response.text();

        if (response.status === 429) {
          const retryAfter = response.headers.get('retry-after');
          const retrySec = retryAfter ? Number.parseInt(retryAfter, 10) : NaN;
          const waitMs =
            Number.isFinite(retrySec) && retrySec > 0
              ? Math.min(this.maxBackoffMs, retrySec * 1000)
              : Math.min(this.maxBackoffMs, this.baseBackoffMs * Math.pow(2, attempt - 1));
          lastError = `HTTP 429 (rate limit CAIXA)`;
          if (attempt < this.maxRetries) {
            await this.sleepFn(waitMs);
            continue;
          }
          throw new Error(lastError);
        }

        if (!response.ok) {
          lastError = `HTTP ${response.status} da API oficial da CAIXA`;
          // 403/404 não são transitórios de rede; não desperdiça retries longos em bloqueio WAF/inexistente
          if (response.status === 403 || response.status === 404) {
            throw new Error(lastError);
          }
          if (attempt < this.maxRetries) {
            const backoffMs = Math.min(
              this.maxBackoffMs,
              this.baseBackoffMs * Math.pow(2, attempt - 1)
            );
            await this.sleepFn(backoffMs);
            continue;
          }
          throw new Error(lastError);
        }

        return { rawBody, sourceUrl: url };
      } catch (err) {
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'));
        lastError = isAbort
          ? `Timeout (${this.timeoutMs}ms) ao consultar API oficial da CAIXA`
          : err instanceof Error
          ? err.message
          : String(err);

        const isHardHttpRejection =
          lastError.includes('HTTP 403') || lastError.includes('HTTP 404');

        if (attempt >= this.maxRetries || isHardHttpRejection) {
          throw new Error(lastError);
        }

        const backoffMs = Math.min(
          this.maxBackoffMs,
          this.baseBackoffMs * Math.pow(2, attempt - 1)
        );
        await this.sleepFn(backoffMs);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(lastError);
  }

  /**
   * Executa sincronização oficial da CAIXA do concurso mais recente (`latest`) retrocedendo
   * até preencher toda a lacuna acima de `localMax` (`latest -> localMax + 1`).
   *
   * Idempotente e protegido contra execução concorrente: chamadas simultâneas compartilham
   * a mesma execução em andamento sem duplicar requisições à CAIXA.
   */
  public async syncLatestToLocalMax(): Promise<CaixaOfficialSyncResult> {
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    const runPromise = this.executeSyncInternal();
    this.inFlightPromise = runPromise;
    try {
      return await runPromise;
    } finally {
      this.inFlightPromise = null;
    }
  }

  private async executeSyncInternal(): Promise<CaixaOfficialSyncResult> {
    const attemptIso = this.nowProvider().toISOString();
    const previousLast = this.historyStore.getLatestValidatedContestNumber();
    const batchId = `caixa_desc_sync_${attemptIso.replace(/[:.]/g, '-')}`;

    this.statusSnapshot = {
      ...this.statusSnapshot,
      isSyncRunning: true,
      lastSyncAttemptAtUtc: attemptIso,
    };

    try {
      // Passo 1: Consultar o concurso mais recente (`GET .../api/megasena`)
      const latestFetch = await this.fetchCaixaContestWithRetry(undefined);
      const latestValidated = validateCaixaContestPayload({
        rawBody: latestFetch.rawBody,
        sourceUrl: latestFetch.sourceUrl,
        importBatchId: batchId,
        fetchedAtIso: this.nowProvider().toISOString(),
      });

      if (!latestValidated.ok) {
        throw new Error(
          `Payload inválido no concurso mais recente da CAIXA: ${latestValidated.errors.join('; ')}`
        );
      }

      const latestContest = latestValidated.contest;
      const remoteLatestNumber = latestContest.contestNumber;
      const localMax = previousLast ?? 0;

      // Passo 2: Se a base local já está igual ou à frente do último concurso oficial, manter estado UP_TO_DATE
      if (remoteLatestNumber <= localMax) {
        const syncedAtUtc = this.nowProvider().toISOString();
        this.historyStore.setCaixaSourceVerificationState({
          reachable: true,
          verifiedAtUtc: syncedAtUtc,
          latestCaixaContestNumber: remoteLatestNumber,
        });

        const upToDateMessage = `Base oficial já atualizada com a Caixa até o concurso #${localMax}.`;
        const result: CaixaOfficialSyncResult = {
          status: 'UP_TO_DATE',
          usedFallbackCache: false,
          previousLastContestNumber: previousLast,
          currentLastContestNumber: localMax,
          remoteLatestContestNumber: remoteLatestNumber,
          newlyImportedCount: 0,
          fetchedOrderDesc: [],
          syncedAtUtc,
          primaryCacheSha256: this.historyStore.getPrimaryIntegritySha256(),
          backupCacheSha256: this.historyStore.getBackupIntegritySha256(),
          message: upToDateMessage,
          fallbackReason: null,
        };

        this.statusSnapshot = {
          state: 'UP_TO_DATE',
          usedFallbackCache: false,
          isSyncRunning: false,
          lastSyncAttemptAtUtc: attemptIso,
          lastSyncSucceededAtUtc: syncedAtUtc,
          lastSyncedContestNumber: localMax,
          lastRemoteLatestContestNumber: remoteLatestNumber,
          lastNewlyImportedCount: 0,
          lastMessage: upToDateMessage,
          fallbackReason: null,
        };
        return result;
      }

      const gapSize = remoteLatestNumber - localMax;
      if (gapSize > this.maxGapPerSync) {
        throw new Error(
          `Lacuna de ${gapSize} concursos (#${localMax + 1}..#${remoteLatestNumber}) excede o limite de segurança por execução (${this.maxGapPerSync}).`
        );
      }

      // Passo 3: Buscar do mais recente para o mais antigo (`latest`, `latest - 1`, ..., `localMax + 1`)
      const fetchedOrderDesc: number[] = [remoteLatestNumber];
      const collectedDesc: Contest[] = [latestContest];

      for (let targetNumber = remoteLatestNumber - 1; targetNumber > localMax; targetNumber--) {
        const itemFetch = await this.fetchCaixaContestWithRetry(targetNumber);
        const itemValidated = validateCaixaContestPayload({
          rawBody: itemFetch.rawBody,
          sourceUrl: itemFetch.sourceUrl,
          expectedContestNumber: targetNumber,
          importBatchId: batchId,
          fetchedAtIso: this.nowProvider().toISOString(),
        });

        if (!itemValidated.ok) {
          throw new Error(
            `Concurso #${targetNumber} rejeitado na validação estrita: ${itemValidated.errors.join('; ')}`
          );
        }

        fetchedOrderDesc.push(targetNumber);
        collectedDesc.push(itemValidated.contest);
      }

      // Passo 4: Ordenar em ordem ascendente e incorporar atomicamente no repositório persistente
      const sortedNewContestsAsc = [...collectedDesc].sort(
        (a, b) => a.contestNumber - b.contestNumber
      );
      const syncedAtUtc = this.nowProvider().toISOString();
      const commitSummary = this.historyStore.applyValidatedContestsBatch(sortedNewContestsAsc, {
        verifiedAtUtc: syncedAtUtc,
        remoteLatestContestNumber: remoteLatestNumber,
      });

      const syncMessage = `Sincronização oficial concluída: ${sortedNewContestsAsc.length} novo(s) concurso(s) importado(s) (#${localMax + 1} a #${remoteLatestNumber}) em ordem decrescente a partir do mais recente.`;
      const result: CaixaOfficialSyncResult = {
        status: 'SYNCHRONIZED',
        usedFallbackCache: false,
        previousLastContestNumber: previousLast,
        currentLastContestNumber: commitSummary.lastContestNumber,
        remoteLatestContestNumber: remoteLatestNumber,
        newlyImportedCount: sortedNewContestsAsc.length,
        fetchedOrderDesc,
        syncedAtUtc,
        primaryCacheSha256: commitSummary.primaryIntegritySha256,
        backupCacheSha256: commitSummary.backupIntegritySha256,
        message: syncMessage,
        fallbackReason: null,
      };

      this.statusSnapshot = {
        state: 'SYNCHRONIZED',
        usedFallbackCache: false,
        isSyncRunning: false,
        lastSyncAttemptAtUtc: attemptIso,
        lastSyncSucceededAtUtc: syncedAtUtc,
        lastSyncedContestNumber: commitSummary.lastContestNumber,
        lastRemoteLatestContestNumber: remoteLatestNumber,
        lastNewlyImportedCount: sortedNewContestsAsc.length,
        lastMessage: syncMessage,
        fallbackReason: null,
      };

      if (this.onSyncedNewContests) {
        this.onSyncedNewContests(result);
      }

      return result;
    } catch (err) {
      const safeReason = redactSensitiveStrings(
        err instanceof Error ? err.message : 'Indisponibilidade da API oficial da CAIXA.'
      );
      const fallbackAtUtc = this.nowProvider().toISOString();
      const currentLocalMax = this.historyStore.getLatestValidatedContestNumber();

      // Mantém a base local 100% íntegra como fallback resiliente
      const fallbackMessage =
        currentLocalMax !== null
          ? `API oficial da Caixa indisponível no momento (${safeReason}). Operando com a base local validada (#1 a #${currentLocalMax}) como fallback.`
          : `API oficial da Caixa indisponível no momento (${safeReason}).`;

      const result: CaixaOfficialSyncResult = {
        status: 'FALLBACK_LOCAL_CACHE',
        usedFallbackCache: true,
        previousLastContestNumber: previousLast,
        currentLastContestNumber: currentLocalMax,
        remoteLatestContestNumber: null,
        newlyImportedCount: 0,
        fetchedOrderDesc: [],
        syncedAtUtc: fallbackAtUtc,
        primaryCacheSha256: this.historyStore.getPrimaryIntegritySha256(),
        backupCacheSha256: this.historyStore.getBackupIntegritySha256(),
        message: fallbackMessage,
        fallbackReason: safeReason,
      };

      this.statusSnapshot = {
        state: 'FALLBACK_LOCAL_CACHE',
        usedFallbackCache: true,
        isSyncRunning: false,
        lastSyncAttemptAtUtc: attemptIso,
        lastSyncSucceededAtUtc: this.statusSnapshot.lastSyncSucceededAtUtc,
        lastSyncedContestNumber: currentLocalMax,
        lastRemoteLatestContestNumber: this.statusSnapshot.lastRemoteLatestContestNumber,
        lastNewlyImportedCount: 0,
        lastMessage: fallbackMessage,
        fallbackReason: safeReason,
      };

      return result;
    }
  }
}
