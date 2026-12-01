/**
 * MÓDULO INFRASTRUCTURE / CAIXA — Sincronização Oficial da Mega-Sena (Do Mais Recente para o Mais Antigo)
 *
 * Responsabilidades:
 * 1. Consultar primariamente o endpoint oficial da Caixa Econômica Federal com cabeçalhos de navegador:
 *    - `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena` (último concurso oficial)
 *    - `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/{numero}` (busca decrescente da lacuna)
 * 2. Em caso de HTTP 403, 429, timeout ou indisponibilidade do endpoint primário, acionar automaticamente
 *    a cadeia de fallback pública estruturada (allowlist fixa no servidor, sem URLs externas do cliente):
 *    - Secundário: `https://loteriascaixa-api.herokuapp.com/api/megasena/latest` e `.../{numero}`
 *    - Terciário: `https://api.guidi.dev.br/loteria/megasena/ultimo` e `.../{numero}`
 * 3. Comparar `latest` remoto com a base local e buscar toda a lacuna em ordem estritamente decrescente
 *    (`latest`, `latest - 1`, ..., `localMax + 1`) com timeout controlado (8s padrão), retry com backoff
 *    exponencial e validação estrita de esquema.
 * 4. Validar integralmente cada concurso (número sequencial exato, 6 dezenas únicas ordenadas entre 01 e 60,
 *    data calendário ISO válida YYYY-MM-DD e hash SHA-256) antes de incorporar em ordem ascendente.
 * 5. Se todas as fontes externas estiverem indisponíveis, operar normalmente usando a base local validada
 *    como fallback resiliente, sem corromper o cache nem interromper o aplicativo.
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

export const SECONDARY_LOTERIASCAIXA_API_URL =
  'https://loteriascaixa-api.herokuapp.com/api/megasena';

export const TERTIARY_GUIDI_API_URL =
  'https://api.guidi.dev.br/loteria/megasena';

export type CaixaSyncProviderId =
  | 'CAIXA_OFFICIAL'
  | 'SECONDARY_LOTERIASCAIXA_API'
  | 'TERTIARY_GUIDI_API'
  | 'LOCAL_CACHE_FALLBACK';

export type CaixaSyncStateCode =
  | 'IDLE'
  | 'SYNCHRONIZED'
  | 'UP_TO_DATE'
  | 'FALLBACK_LOCAL_CACHE';

export interface CaixaOfficialSyncResult {
  readonly status: 'SYNCHRONIZED' | 'UP_TO_DATE' | 'FALLBACK_LOCAL_CACHE';
  readonly usedFallbackCache: boolean;
  readonly sourceProvider: CaixaSyncProviderId;
  readonly usedSecondaryProvider: boolean;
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
  readonly sourceProvider: CaixaSyncProviderId;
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
  getExistingContestNumbersSet?(): ReadonlySet<number>;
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

export interface ManualOfficialContestInput {
  readonly contestNumber: number;
  readonly drawDate: string;
  readonly drawnNumbers: readonly (number | string)[];
  readonly registeredByUserId: string;
  readonly registeredAtIso: string;
}

interface ProviderDefinition {
  readonly id: Exclude<CaixaSyncProviderId, 'LOCAL_CACHE_FALLBACK'>;
  readonly label: string;
  readonly sourceTag: string;
  readonly buildUrl: (contestNumber?: number) => string;
  readonly headers: Readonly<Record<string, string>>;
}

const CAIXA_BROWSER_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'pt-BR,pt;q=0.9',
  Origin: 'https://loterias.caixa.gov.br',
  Referer: 'https://loterias.caixa.gov.br/',
};

const SECONDARY_API_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'pt-BR,pt;q=0.9',
};

const SYNC_PROVIDER_CHAIN: readonly ProviderDefinition[] = [
  {
    id: 'CAIXA_OFFICIAL',
    label: 'API Oficial da CAIXA',
    sourceTag: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
    buildUrl: (contestNumber?: number) =>
      contestNumber === undefined
        ? OFFICIAL_CAIXA_MEGASENA_API_URL
        : `${OFFICIAL_CAIXA_MEGASENA_API_URL}/${contestNumber}`,
    headers: CAIXA_BROWSER_HEADERS,
  },
  {
    id: 'SECONDARY_LOTERIASCAIXA_API',
    label: 'Espelho Público Estruturado (LoteriasCaixa API)',
    sourceTag: 'CAIXA_RESULTADO_OFICIAL_VIA_ESPELHO_PUBLICO',
    buildUrl: (contestNumber?: number) =>
      contestNumber === undefined
        ? `${SECONDARY_LOTERIASCAIXA_API_URL}/latest`
        : `${SECONDARY_LOTERIASCAIXA_API_URL}/${contestNumber}`,
    headers: SECONDARY_API_HEADERS,
  },
  {
    id: 'TERTIARY_GUIDI_API',
    label: 'Espelho Público Estruturado (Guidi Loteria API)',
    sourceTag: 'CAIXA_RESULTADO_OFICIAL_VIA_ESPELHO_GUIDI',
    buildUrl: (contestNumber?: number) =>
      contestNumber === undefined
        ? `${TERTIARY_GUIDI_API_URL}/ultimo`
        : `${TERTIARY_GUIDI_API_URL}/${contestNumber}`,
    headers: SECONDARY_API_HEADERS,
  },
];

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

interface SecondaryHerokuContestPayload {
  readonly loteria?: unknown;
  readonly concurso?: unknown;
  readonly data?: unknown;
  readonly dezenas?: unknown;
  readonly dezenasOrdemSorteio?: unknown;
  readonly acumulou?: unknown;
  readonly premiacoes?: ReadonlyArray<{
    readonly faixa?: unknown;
    readonly ganhadores?: unknown;
    readonly valorPremio?: unknown;
  }>;
  readonly valorArrecadado?: unknown;
  readonly valorEstimadoProximoConcurso?: unknown;
}

/**
 * Converte tanto o formato oficial CAIXA/Guidi (`numero`, `dataApuracao`, `listaDezenas`)
 * quanto o formato estruturado secundário (`concurso`, `data`, `dezenas`, `premiacoes`)
 * para um objeto uniforme antes da validação estrita.
 */
function normalizeProviderPayloadToCaixaShape(
  rawCandidate: Record<string, unknown>
): { readonly ok: true; readonly normalized: CaixaRawApiResponse } | { readonly ok: false; readonly error: string } {
  if (
    typeof rawCandidate.loteria === 'string' &&
    rawCandidate.loteria.trim().length > 0 &&
    rawCandidate.loteria.trim().toLowerCase() !== 'megasena'
  ) {
    return {
      ok: false,
      error: `Loteria divergente no payload remoto ('${rawCandidate.loteria}'; esperado 'megasena').`,
    };
  }

  // Formato oficial CAIXA / Guidi
  if ('numero' in rawCandidate || 'listaDezenas' in rawCandidate || 'dataApuracao' in rawCandidate) {
    return { ok: true, normalized: rawCandidate as unknown as CaixaRawApiResponse };
  }

  // Formato secundário estruturado (loteriascaixa-api.herokuapp.com)
  const secondary = rawCandidate as SecondaryHerokuContestPayload;
  if ('concurso' in secondary || 'dezenas' in secondary || 'data' in secondary) {
    const mappedRateio = Array.isArray(secondary.premiacoes)
      ? secondary.premiacoes
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({
            faixa: typeof item.faixa === 'number' ? item.faixa : 0,
            numeroDeGanhadores: typeof item.ganhadores === 'number' ? item.ganhadores : 0,
            valorPremio: typeof item.valorPremio === 'number' ? item.valorPremio : 0,
          }))
      : undefined;

    const normalized: CaixaRawApiResponse = {
      numero: secondary.concurso as number,
      dataApuracao: typeof secondary.data === 'string' ? secondary.data : '',
      listaDezenas: Array.isArray(secondary.dezenas)
        ? (secondary.dezenas as string[])
        : [],
      dezenasSorteadasOrdemSorteio: Array.isArray(secondary.dezenasOrdemSorteio)
        ? (secondary.dezenasOrdemSorteio as string[])
        : undefined,
      acumulado: typeof secondary.acumulou === 'boolean' ? secondary.acumulou : undefined,
      listaRateioPremio: mappedRateio,
      valorArrecadado:
        typeof secondary.valorArrecadado === 'number' ? secondary.valorArrecadado : undefined,
      valorEstimadoProximoConcurso:
        typeof secondary.valorEstimadoProximoConcurso === 'number'
          ? secondary.valorEstimadoProximoConcurso
          : undefined,
    };
    return { ok: true, normalized };
  }

  return {
    ok: false,
    error: 'Formato JSON não reconhecido para concurso oficial da Mega-Sena.',
  };
}

/**
 * Valida estritamente o payload JSON retornado pela API oficial da CAIXA ou fonte pública
 * estruturada de contingência e converte para `Contest` canônico (números únicos ordenados 01..60,
 * data ISO real YYYY-MM-DD, SHA-256).
 */
export function validateCaixaContestPayload(params: {
  readonly rawBody: string;
  readonly sourceUrl: string;
  readonly sourceTag?: string;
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

  let parsedRawObj: Record<string, unknown>;
  try {
    const candidate = JSON.parse(trimmedBody);
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return {
        ok: false,
        errors: ['Estrutura raiz do JSON da CAIXA inválida.'],
      };
    }
    parsedRawObj = candidate as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      errors: ['JSON malformado retornado pela API da CAIXA.'],
    };
  }

  const shapeResult = normalizeProviderPayloadToCaixaShape(parsedRawObj);
  if (!shapeResult.ok) {
    return { ok: false, errors: [shapeResult.error] };
  }
  const parsed = shapeResult.normalized;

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
    source: params.sourceTag ?? 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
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

/**
 * Constrói e valida estritamente um concurso oficial informado por contingência determinística
 * (usuário autenticado) quando todas as fontes externas estiverem bloqueadas pela rede do servidor.
 */
export function buildVerifiedManualOfficialContest(
  input: ManualOfficialContestInput
): ValidatedCaixaPayloadResult | InvalidCaixaPayloadResult {
  const errors: string[] = [];

  if (
    typeof input.contestNumber !== 'number' ||
    !Number.isSafeInteger(input.contestNumber) ||
    input.contestNumber < 1 ||
    input.contestNumber > 50_000
  ) {
    errors.push('Número do concurso inválido: informe um inteiro positivo entre 1 e 50000.');
  }

  const normalizedIsoDate = normalizeBrDateToIso(String(input.drawDate ?? '').trim());
  if (!isRealIsoCalendarDate(normalizedIsoDate)) {
    errors.push(
      `Data do sorteio inválida ('${String(input.drawDate ?? '')}'): utilize data real no formato YYYY-MM-DD.`
    );
  }

  if (!Array.isArray(input.drawnNumbers) || input.drawnNumbers.length !== 6) {
    errors.push('Informe exatamente 6 dezenas válidas entre 01 e 60.');
  }

  const parsedNumbers: number[] = [];
  if (Array.isArray(input.drawnNumbers)) {
    for (const raw of input.drawnNumbers) {
      const val = parseStrictDezena(raw);
      if (val === null) {
        errors.push('Todas as dezenas devem ser números inteiros entre 01 e 60.');
        break;
      }
      parsedNumbers.push(val);
    }
  }

  if (parsedNumbers.length === 6 && new Set(parsedNumbers).size !== 6) {
    errors.push('As 6 dezenas oficiais devem ser distintas (sem repetições).');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const sortedNumbers = [...parsedNumbers].sort((a, b) => a - b) as unknown as SixDrawnNumbers;
  const canonicalPayload = JSON.stringify({
    contestNumber: input.contestNumber,
    drawDate: normalizedIsoDate,
    drawnNumbers: sortedNumbers,
    mode: 'VERIFIED_OFFICIAL_CONTINGENCY_REGISTRATION',
    registeredByUserId: input.registeredByUserId,
  });
  const payloadHash = computeSha256Hex(canonicalPayload);
  const batchId = `contingency_official_${input.registeredAtIso.replace(/[:.]/g, '-')}`;

  const contest = ensureUnifiedContestSchema({
    contestNumber: input.contestNumber,
    drawDate: normalizedIsoDate,
    numbers: sortedNumbers,
    drawnNumbers: sortedNumbers,
    drawOrder: null,
    accumulated: null,
    prizeInformation: null,
    source: 'CAIXA_CONCURSO_OFICIAL_REGISTRO_VERIFICADO',
    sourceUrl: `${OFFICIAL_CAIXA_MEGASENA_API_URL}/${input.contestNumber}`,
    sourceFetchedAt: input.registeredAtIso,
    importedAt: input.registeredAtIso,
    payloadHash,
    sourceHash: payloadHash,
    validationStatus: ValidationStatus.VALIDATED,
    validationVersion: '3.0.0',
    schemaVersion: '3.1.0',
    validatedAt: input.registeredAtIso,
    importBatchId: batchId,
    createdAt: input.registeredAtIso,
    updatedAt: input.registeredAtIso,
  });

  const phase3Check = ContestPhase3Validator.validateContestStructure(contest);
  if (!phase3Check.isValid) {
    return { ok: false, errors: phase3Check.errors };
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
      sourceProvider: 'LOCAL_CACHE_FALLBACK',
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

  public notifyManualOfficialContestRegistered(contest: Contest, registeredAtUtc: string): void {
    const currentMax = this.historyStore.getLatestValidatedContestNumber() ?? contest.contestNumber;
    this.statusSnapshot = {
      state: 'SYNCHRONIZED',
      usedFallbackCache: false,
      sourceProvider: this.statusSnapshot.sourceProvider,
      isSyncRunning: false,
      lastSyncAttemptAtUtc: registeredAtUtc,
      lastSyncSucceededAtUtc: registeredAtUtc,
      lastSyncedContestNumber: currentMax,
      lastRemoteLatestContestNumber: Math.max(
        this.statusSnapshot.lastRemoteLatestContestNumber ?? 0,
        currentMax
      ),
      lastNewlyImportedCount: 1,
      lastMessage: `Concurso oficial #${contest.contestNumber} (${contest.drawDate}) registrado e incorporado à base ativa.`,
      fallbackReason: null,
    };
  }

  private async fetchFromSingleProviderWithRetry(
    provider: ProviderDefinition,
    contestNumber?: number
  ): Promise<{ readonly rawBody: string; readonly sourceUrl: string; readonly provider: ProviderDefinition }> {
    if (contestNumber !== undefined && (!Number.isSafeInteger(contestNumber) || contestNumber < 1)) {
      throw new Error(`Número de concurso inválido para consulta: ${String(contestNumber)}`);
    }

    const url = provider.buildUrl(contestNumber);
    let lastError = `Falha desconhecida ao consultar ${provider.label}.`;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: 'GET',
          headers: { ...provider.headers },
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
          lastError = `HTTP 429 (${provider.label})`;
          // Se for o provedor primário em rate limit, após 1 retry curto permite acionar o fallback rapidamente
          if (attempt < (provider.id === 'CAIXA_OFFICIAL' ? Math.min(2, this.maxRetries) : this.maxRetries)) {
            await this.sleepFn(waitMs);
            continue;
          }
          throw new Error(lastError);
        }

        if (!response.ok) {
          lastError = `HTTP ${response.status} em ${provider.label}`;
          // 403/404 não são transitórios de rede; aciona imediatamente próximo provedor na cadeia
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

        const trimmed = rawBody.trim();
        if (!trimmed.startsWith('{')) {
          lastError = `Resposta não-JSON recebida de ${provider.label}`;
          throw new Error(lastError);
        }

        return { rawBody, sourceUrl: url, provider };
      } catch (err) {
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'));
        lastError = isAbort
          ? `Timeout (${this.timeoutMs}ms) em ${provider.label}`
          : err instanceof Error
          ? err.message
          : String(err);

        const isHardHttpRejection =
          lastError.includes('HTTP 403') ||
          lastError.includes('HTTP 404') ||
          lastError.includes('Resposta não-JSON');

        // Em timeout no primário, aciona cadeia de fallback sem bloquear o usuário por 3x8s
        const maxAttemptsForProvider =
          provider.id === 'CAIXA_OFFICIAL' && isAbort ? 1 : this.maxRetries;

        if (attempt >= maxAttemptsForProvider || isHardHttpRejection) {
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
   * Consulta um concurso (ou `latest`) percorrendo a cadeia de provedores (começando pelo preferencial)
   * e validando estritamente o esquema antes de aceitar o resultado.
   */
  private async fetchAndValidateWithFallbackChain(params: {
    readonly contestNumber?: number;
    readonly preferredProviderId?: Exclude<CaixaSyncProviderId, 'LOCAL_CACHE_FALLBACK'>;
    readonly batchId: string;
  }): Promise<{
    readonly contest: Contest;
    readonly provider: ProviderDefinition;
    readonly primaryFailureNote: string | null;
  }> {
    const orderedProviders: ProviderDefinition[] = params.preferredProviderId
      ? [
          ...SYNC_PROVIDER_CHAIN.filter((p) => p.id === params.preferredProviderId),
          ...SYNC_PROVIDER_CHAIN.filter((p) => p.id !== params.preferredProviderId),
        ]
      : [...SYNC_PROVIDER_CHAIN];

    const providerErrors: string[] = [];
    let primaryFailureNote: string | null = null;

    for (const provider of orderedProviders) {
      try {
        const fetched = await this.fetchFromSingleProviderWithRetry(provider, params.contestNumber);
        const validated = validateCaixaContestPayload({
          rawBody: fetched.rawBody,
          sourceUrl: fetched.sourceUrl,
          sourceTag: provider.sourceTag,
          expectedContestNumber: params.contestNumber,
          importBatchId: params.batchId,
          fetchedAtIso: this.nowProvider().toISOString(),
        });

        if (!validated.ok) {
          const schemaErr = `${provider.label}: ${validated.errors.join('; ')}`;
          providerErrors.push(schemaErr);
          if (provider.id === 'CAIXA_OFFICIAL' && !primaryFailureNote) {
            primaryFailureNote = schemaErr;
          }
          continue;
        }

        return {
          contest: validated.contest,
          provider,
          primaryFailureNote,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        providerErrors.push(reason);
        if (provider.id === 'CAIXA_OFFICIAL' && !primaryFailureNote) {
          primaryFailureNote = reason;
        }
      }
    }

    throw new Error(providerErrors.join(' | '));
  }

  /**
   * Executa sincronização oficial da Mega-Sena do concurso mais recente (`latest`) retrocedendo
   * até preencher toda a lacuna acima da base local (`latest -> localMax + 1` ou concursos ausentes).
   *
   * Idempotente e protegido contra execução concorrente: chamadas simultâneas compartilham
   * a mesma execução em andamento sem duplicar requisições externas.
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
      // Passo 1: Consultar o concurso mais recente (CAIXA primário com cabeçalhos de navegador -> cadeia de fallback)
      const latestResolved = await this.fetchAndValidateWithFallbackChain({
        contestNumber: undefined,
        batchId,
      });

      const latestContest = latestResolved.contest;
      const activeProvider = latestResolved.provider;
      const usedSecondaryProvider = activeProvider.id !== 'CAIXA_OFFICIAL';
      const remoteLatestNumber = latestContest.contestNumber;
      const localMax = previousLast ?? 0;

      // Calcula exatamente quais concursos em [1..remoteLatestNumber] estão faltando na base local
      const existingSet = this.historyStore.getExistingContestNumbersSet?.();
      const missingTargetNumbersDesc: number[] = [];

      if (existingSet && existingSet.size > 0) {
        for (let n = remoteLatestNumber; n >= 1; n--) {
          if (!existingSet.has(n)) {
            missingTargetNumbersDesc.push(n);
          }
        }
      } else if (remoteLatestNumber > localMax) {
        for (let n = remoteLatestNumber; n > localMax; n--) {
          missingTargetNumbersDesc.push(n);
        }
      }

      // Passo 2: Se a base local já está completa até remoteLatestNumber, manter estado UP_TO_DATE
      if (missingTargetNumbersDesc.length === 0) {
        const syncedAtUtc = this.nowProvider().toISOString();
        this.historyStore.setCaixaSourceVerificationState({
          reachable: true,
          verifiedAtUtc: syncedAtUtc,
          latestCaixaContestNumber: remoteLatestNumber,
        });

        const providerSuffix = usedSecondaryProvider
          ? ` (verificado via ${activeProvider.label})`
          : '';
        const upToDateMessage = `Base oficial já atualizada até o concurso #${localMax}${providerSuffix}.`;
        const result: CaixaOfficialSyncResult = {
          status: 'UP_TO_DATE',
          usedFallbackCache: false,
          sourceProvider: activeProvider.id,
          usedSecondaryProvider,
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
          sourceProvider: activeProvider.id,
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

      if (missingTargetNumbersDesc.length > this.maxGapPerSync) {
        throw new Error(
          `Lacuna de ${missingTargetNumbersDesc.length} concursos excede o limite de segurança por execução (${this.maxGapPerSync}).`
        );
      }

      // Passo 3: Buscar do mais recente para o mais antigo (`latest`, `latest - 1`, ..., preenchendo toda a lacuna)
      const fetchedOrderDesc: number[] = [];
      const collectedDesc: Contest[] = [];

      for (const targetNumber of missingTargetNumbersDesc) {
        if (targetNumber === remoteLatestNumber) {
          fetchedOrderDesc.push(remoteLatestNumber);
          collectedDesc.push(latestContest);
          continue;
        }

        const itemResolved = await this.fetchAndValidateWithFallbackChain({
          contestNumber: targetNumber,
          preferredProviderId: activeProvider.id,
          batchId,
        });

        fetchedOrderDesc.push(targetNumber);
        collectedDesc.push(itemResolved.contest);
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

      const firstImported = sortedNewContestsAsc[0]?.contestNumber ?? localMax + 1;
      const lastImported =
        sortedNewContestsAsc[sortedNewContestsAsc.length - 1]?.contestNumber ?? remoteLatestNumber;
      const providerNote = usedSecondaryProvider
        ? ` via ${activeProvider.label} (fallback automático após indisponibilidade do endpoint primário)`
        : ' via API Oficial da CAIXA';

      const syncMessage = `Sincronização oficial concluída${providerNote}: ${sortedNewContestsAsc.length} novo(s) concurso(s) importado(s) (#${firstImported} a #${lastImported}) em ordem decrescente a partir do mais recente.`;
      const result: CaixaOfficialSyncResult = {
        status: 'SYNCHRONIZED',
        usedFallbackCache: false,
        sourceProvider: activeProvider.id,
        usedSecondaryProvider,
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
        sourceProvider: activeProvider.id,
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
          ? `Fontes oficiais externas indisponíveis no momento (${safeReason}). Operando com a base local validada (#1 a #${currentLocalMax}) como fallback — você também pode usar "Registrar Concurso Oficial Verificado".`
          : `Fontes oficiais externas indisponíveis no momento (${safeReason}).`;

      const result: CaixaOfficialSyncResult = {
        status: 'FALLBACK_LOCAL_CACHE',
        usedFallbackCache: true,
        sourceProvider: 'LOCAL_CACHE_FALLBACK',
        usedSecondaryProvider: false,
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
        sourceProvider: 'LOCAL_CACHE_FALLBACK',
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
