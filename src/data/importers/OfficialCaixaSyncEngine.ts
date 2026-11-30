/**
 * MÓDULO 2: DATA — Motor de Importação Histórica Recuperável, Idempotente, Paginado e Incremental (Fase 3/10)
 *
 * Implementa integralmente as Seções 6, 7, 9 e 10 da Fase 3/10:
 * - Fila de importação iniciando no concurso 1 até o último concurso oficial da CAIXA
 * - Controle de progresso, retomada após interrupção, timeout, retry, backoff exponencial e respeito a HTTP 429 + Retry-After
 * - Idempotência estrita em `contests/{contestNumber}` com comparação de hash SHA-256
 * - Preservação do payload bruto em estrutura de auditoria separada (`ContestRawPayloadAudit`)
 * - Registro formal de correções oficiais (`SUPERSEDED`) com valor anterior/novo, hash anterior/novo, responsável e motivo
 * - Consultas paginadas reais (crescente, decrescente, busca por número, intervalo de concursos e filtro por período)
 * - Atualização incremental pós-sorteio sem assumir horários fixos e sem tratar ausência de novo sorteio como erro
 */

import { INITIAL_PRODUCT_CONFIG, ValidationStatus } from '../../core/AppConfig';
import {
  Contest,
  ContestPrizeInformation,
  ContestRawPayloadAudit,
  ImportAuditLogRecord,
  ImportBatchRecord,
  SixDrawnNumbers,
  SystemLotteryDataConfig,
  ensureUnifiedContestSchema,
} from '../../domain/models/Entities';
import { ContestPhase3Validator } from '../../domain/validators/ContestPhase3Validator';

export interface CaixaRawApiResponse {
  readonly numero: number;
  readonly dataApuracao: string; // DD/MM/YYYY ou YYYY-MM-DD
  readonly listaDezenas: readonly string[];
  readonly dezenasSorteadasOrdemSorteio?: readonly string[] | null;
  readonly acumulado?: boolean | null;
  readonly valorArrecadado?: number | null;
  readonly valorEstimadoProximoConcurso?: number | null;
  readonly listaRateioPremio?: readonly {
    readonly faixa: number;
    readonly descricaoFaixa?: string;
    readonly numeroDeGanhadores: number;
    readonly valorPremio: number;
  }[] | null;
}

export interface HttpFetchResponse {
  readonly status: number;
  readonly rawBody: string;
  readonly retryAfterHeader?: string | null;
  readonly sourceUrl: string;
}

export interface OfficialCaixaHttpClient {
  fetchLatestOfficialContest(timeoutMs: number): Promise<HttpFetchResponse>;
  fetchOfficialContestByNumber(contestNumber: number, timeoutMs: number): Promise<HttpFetchResponse>;
}

export interface ImportEngineOptions {
  readonly batchSize?: number;
  readonly maxRetries?: number;
  readonly timeoutMs?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly rateLimitDelayMs?: number;
  readonly forceReprocessValidated?: boolean;
  readonly operatorId?: string;
  readonly onProgress?: (progress: ImportProgressSnapshot) => void;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly stopAfterContestCount?: number; // Usado para simular interrupção e testar retomada
}

export interface ImportProgressSnapshot {
  readonly batchId: string;
  readonly processedCount: number;
  readonly totalTargetCount: number;
  readonly importedValidatedCount: number;
  readonly skippedIdempotentCount: number;
  readonly rejectedCount: number;
  readonly needsReviewCount: number;
  readonly failedNetworkCount: number;
  readonly lastProcessedContestNumber: number | null;
}

export interface PaginatedContestQueryOptions {
  readonly direction?: 'asc' | 'desc';
  readonly page?: number; // 1-indexed
  readonly pageSize?: number;
  readonly afterContestNumber?: number | null; // Cursor real para paginação por cursor (Fase 3.1 Etapa F)
  readonly searchContestNumber?: number | null;
  readonly minContestNumber?: number | null;
  readonly maxContestNumber?: number | null;
  readonly startDateIso?: string | null; // YYYY-MM-DD
  readonly endDateIso?: string | null; // YYYY-MM-DD
}

export interface PaginatedContestResult {
  readonly items: readonly Contest[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
  readonly firstContestInPage: number | null;
  readonly lastContestInPage: number | null;
  readonly nextCursorContestNumber?: number | null;
}

export interface IncrementalSyncOutcome {
  readonly status: 'SYNCHRONIZED_NEW_CONTESTS' | 'UP_TO_DATE' | 'PARTIAL_OR_NEEDS_REVIEW' | 'ERROR';
  readonly previousLastValidatedContest: number | null;
  readonly currentLastValidatedContest: number | null;
  readonly remoteLatestContestNumber: number | null;
  readonly newlyImportedContests: number;
  readonly skippedIdempotentCount: number;
  readonly rejectedCount: number;
  readonly needsReviewCount: number;
  readonly failedCount: number;
  readonly batchId: string;
  readonly message: string;
}

/**
 * Implementação determinística de SHA-256 em TypeScript puro (compatível com Browser e Node de forma síncrona)
 * para garantir hashes SHA-256 hexadecimais exatos de 64 caracteres em qualquer ambiente.
 */
export function computeSha256Hex(asciiInput: string): string {
  const utf8 = new TextEncoder().encode(asciiInput);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const bitLen = utf8.length * 8;
  const totalBytes = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalBytes);
  padded.set(utf8);
  padded[utf8.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalBytes - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalBytes - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalBytes; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

export function normalizeBrDateToIso(dateInput: string): string {
  const trimmed = String(dateInput || '').trim();
  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return trimmed;
}

function parseMonetaryToCentsOrNull(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.round(val * 100);
}

/**
 * Repositório e Motor Idempotente de Importação e Consulta de Concursos Oficiais (Fase 3/10)
 */
export class OfficialCaixaContestRepository {
  private readonly contestsByNumber = new Map<number, Contest>();
  private readonly rawAuditsByContest = new Map<number, ContestRawPayloadAudit[]>();
  private readonly importBatches = new Map<string, ImportBatchRecord>();
  private readonly auditLogs: ImportAuditLogRecord[] = [];
  private readonly failedContestNumbers = new Set<number>();

  public constructor(initialValidatedContests: readonly Contest[] = []) {
    for (const c of initialValidatedContests) {
      this.contestsByNumber.set(c.contestNumber, ensureUnifiedContestSchema(c));
    }
  }

  /**
   * Converte o payload bruto JSON da API oficial da CAIXA em um registro `Contest` candidato
   * e o submete ao `ContestPhase3Validator`.
   * - Não reconstrói `drawOrder` a partir de `drawnNumbers`.
   * - Não preenche campos opcionais desconhecidos com zeros fictícios.
   */
  public static parseAndValidateCaixaPayload(
    rawJsonString: string,
    sourceUrl: string,
    importBatchId: string,
    fetchedAtIso: string = new Date().toISOString()
  ): {
    readonly contest: Contest | null;
    readonly rawAudit: ContestRawPayloadAudit;
    readonly validationErrors: readonly string[];
  } {
    const payloadHash = computeSha256Hex(rawJsonString);
    let parsed: CaixaRawApiResponse;

    try {
      parsed = JSON.parse(rawJsonString) as CaixaRawApiResponse;
    } catch (err) {
      return {
        contest: null,
        rawAudit: {
          contestNumber: -1,
          importBatchId,
          sourceUrl,
          sourceFetchedAt: fetchedAtIso,
          payloadHash,
          rawPayloadJson: rawJsonString,
        },
        validationErrors: [
          `Payload JSON inválido retornado pela fonte (${sourceUrl}): ${
            err instanceof Error ? err.message : String(err)
          }`,
        ],
      };
    }

    const contestNumber = typeof parsed?.numero === 'number' ? parsed.numero : -1;
    const rawAudit: ContestRawPayloadAudit = {
      contestNumber,
      importBatchId,
      sourceUrl,
      sourceFetchedAt: fetchedAtIso,
      payloadHash,
      rawPayloadJson: rawJsonString,
    };

    const rawDrawnList = Array.isArray(parsed?.listaDezenas)
      ? parsed.listaDezenas.map((d) => Number.parseInt(String(d), 10))
      : [];

    // Ordem original do sorteio: NUNCA reconstruída a partir de listaDezenas
    const rawDrawOrderList = Array.isArray(parsed?.dezenasSorteadasOrdemSorteio)
      ? parsed.dezenasSorteadasOrdemSorteio.map((d) => Number.parseInt(String(d), 10))
      : null;

    const drawOrder =
      ContestPhase3Validator.normalizeDrawOrderWithoutReconstruction(rawDrawOrderList);

    const rateio = Array.isArray(parsed?.listaRateioPremio) ? parsed.listaRateioPremio : null;
    let prizeInformation: ContestPrizeInformation | null = null;
    if (rateio && rateio.length > 0) {
      const f1 = rateio.find((r) => r && r.faixa === 1);
      const f2 = rateio.find((r) => r && r.faixa === 2);
      const f3 = rateio.find((r) => r && r.faixa === 3);
      prizeInformation = {
        senaWinners: typeof f1?.numeroDeGanhadores === 'number' ? f1.numeroDeGanhadores : null,
        senaPrizeCents: parseMonetaryToCentsOrNull(f1?.valorPremio),
        quinaWinners: typeof f2?.numeroDeGanhadores === 'number' ? f2.numeroDeGanhadores : null,
        quinaPrizeCents: parseMonetaryToCentsOrNull(f2?.valorPremio),
        quadraWinners: typeof f3?.numeroDeGanhadores === 'number' ? f3.numeroDeGanhadores : null,
        quadraPrizeCents: parseMonetaryToCentsOrNull(f3?.valorPremio),
        totalCollectedCents: parseMonetaryToCentsOrNull(parsed?.valorArrecadado),
        estimatedNextPrizeCents: parseMonetaryToCentsOrNull(parsed?.valorEstimadoProximoConcurso),
      };
    }

    const candidate: Contest = ensureUnifiedContestSchema({
      contestNumber,
      drawDate: normalizeBrDateToIso(parsed?.dataApuracao ?? ''),
      drawnNumbers: rawDrawnList as unknown as SixDrawnNumbers,
      numbers: rawDrawnList as unknown as SixDrawnNumbers,
      drawOrder: drawOrder as SixDrawnNumbers | null,
      accumulated: typeof parsed?.acumulado === 'boolean' ? parsed.acumulado : null,
      prizeInformation,
      source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
      sourceUrl,
      sourceFetchedAt: fetchedAtIso,
      importedAt: fetchedAtIso,
      payloadHash,
      sourceHash: payloadHash,
      validationStatus: ValidationStatus.PENDING_VALIDATION,
      validationVersion: ContestPhase3Validator.VALIDATION_VERSION,
      schemaVersion: '3.1.0',
      validatedAt: null,
      importBatchId,
      createdAt: fetchedAtIso,
      updatedAt: fetchedAtIso,
    });

    const structural = ContestPhase3Validator.validateContestStructure(candidate);
    if (!structural.isValid) {
      const rejectedContest: Contest = {
        ...candidate,
        validationStatus: ValidationStatus.REJECTED,
        validatedAt: null,
      };
      return {
        contest: rejectedContest,
        rawAudit,
        validationErrors: structural.errors,
      };
    }

    const validatedContest: Contest = {
      ...candidate,
      validationStatus: ValidationStatus.VALIDATED,
      validatedAt: fetchedAtIso,
    };

    return {
      contest: validatedContest,
      rawAudit,
      validationErrors: [],
    };
  }

  /**
   * Seção 7: Gravação Idempotente em `contests/{contestNumber}`
   * - Não cria duplicatas.
   * - Não sobrescreve silenciosamente registros validados.
   * - Compara hashes e conteúdo antes de atualizar.
   * - Em caso de divergência, preserva o registro existente e registra alerta `NEEDS_REVIEW` na auditoria.
   */
  public upsertContestIdempotent(
    incoming: Contest,
    rawAudit?: ContestRawPayloadAudit,
    operatorId = 'SYSTEM_IMPORTER'
  ): {
    readonly action: 'INSERTED' | 'SKIPPED_IDEMPOTENT' | 'REJECTED' | 'FLAGGED_NEEDS_REVIEW';
    readonly storedContest: Contest;
  } {
    const nowIso = new Date().toISOString();
    if (rawAudit && incoming.contestNumber > 0) {
      const list = this.rawAuditsByContest.get(incoming.contestNumber) ?? [];
      list.push(rawAudit);
      this.rawAuditsByContest.set(incoming.contestNumber, list);
    }

    if (incoming.validationStatus === ValidationStatus.REJECTED) {
      if (!this.contestsByNumber.has(incoming.contestNumber) && incoming.contestNumber > 0) {
        this.contestsByNumber.set(incoming.contestNumber, incoming);
      }
      if (incoming.contestNumber > 0) {
        this.failedContestNumbers.add(incoming.contestNumber);
      }
      this.auditLogs.push({
        logId: `log_reject_${incoming.contestNumber}_${this.auditLogs.length + 1}`,
        batchId: incoming.importBatchId,
        contestNumber: incoming.contestNumber,
        eventType: 'REJECTED_INVALID',
        previousValue: null,
        newValue: incoming,
        correctionSource: null,
        correctedAt: null,
        operatorId,
        reason: 'Concurso rejeitado pela validação estrutural.',
        previousHash: null,
        newHash: incoming.payloadHash,
        createdAt: nowIso,
      });
      return { action: 'REJECTED', storedContest: incoming };
    }

    const normalizedIncoming = ensureUnifiedContestSchema(incoming);
    const existing = this.contestsByNumber.get(normalizedIncoming.contestNumber);
    if (!existing || existing.validationStatus === ValidationStatus.REJECTED) {
      this.contestsByNumber.set(normalizedIncoming.contestNumber, normalizedIncoming);
      this.failedContestNumbers.delete(normalizedIncoming.contestNumber);
      this.auditLogs.push({
        logId: `log_import_${normalizedIncoming.contestNumber}_${this.auditLogs.length + 1}`,
        batchId: normalizedIncoming.importBatchId,
        contestNumber: normalizedIncoming.contestNumber,
        eventType: 'IMPORTED_VALIDATED',
        previousValue: existing ?? null,
        newValue: normalizedIncoming,
        correctionSource: null,
        correctedAt: null,
        operatorId,
        reason: 'Importação oficial validada com sucesso. Hash SHA-256 calculado e integridade do conteúdo verificada por hash.',
        previousHash: existing?.payloadHash ?? null,
        newHash: normalizedIncoming.payloadHash,
        createdAt: nowIso,
      });
      return { action: 'INSERTED', storedContest: normalizedIncoming };
    }

    // Se já existe registro VALIDATED: verificar idempotência de hash e de conteúdo
    const sameHash = existing.payloadHash === normalizedIncoming.payloadHash;
    const sameNumbers =
      existing.drawnNumbers.length === normalizedIncoming.drawnNumbers.length &&
      existing.drawnNumbers.every((n, i) => n === normalizedIncoming.drawnNumbers[i]);
    const sameDate = existing.drawDate === normalizedIncoming.drawDate;

    if (sameHash || (sameNumbers && sameDate && existing.validationStatus === ValidationStatus.VALIDATED)) {
      this.auditLogs.push({
        logId: `log_skip_${normalizedIncoming.contestNumber}_${this.auditLogs.length + 1}`,
        batchId: normalizedIncoming.importBatchId,
        contestNumber: normalizedIncoming.contestNumber,
        eventType: 'SKIPPED_IDEMPOTENT',
        previousValue: existing,
        newValue: null,
        correctionSource: null,
        correctedAt: null,
        operatorId,
        reason: 'Integridade do conteúdo verificada por hash: registro idempotente já validado; nenhuma gravação duplicada realizada.',
        previousHash: existing.payloadHash,
        newHash: normalizedIncoming.payloadHash,
        createdAt: nowIso,
      });
      return { action: 'SKIPPED_IDEMPOTENT', storedContest: existing };
    }

    // Divergência detectada contra concurso já existente! Não sobrescrever silenciosamente!
    const reviewRecord: Contest = ensureUnifiedContestSchema({
      ...existing,
      validationStatus: ValidationStatus.NEEDS_REVIEW,
      updatedAt: nowIso,
    });
    this.contestsByNumber.set(normalizedIncoming.contestNumber, reviewRecord);
    this.auditLogs.push({
      logId: `log_review_${normalizedIncoming.contestNumber}_${this.auditLogs.length + 1}`,
      batchId: normalizedIncoming.importBatchId,
      contestNumber: normalizedIncoming.contestNumber,
      eventType: 'FLAGGED_NEEDS_REVIEW',
      previousValue: existing,
      newValue: normalizedIncoming,
      correctionSource: normalizedIncoming.sourceUrl,
      correctedAt: null,
      operatorId,
      reason: `Divergência de hash detectada entre registro existente (hash ${existing.payloadHash.slice(0, 12)}) e novo payload (hash ${normalizedIncoming.payloadHash.slice(0, 12)}). Encaminhado para NEEDS_REVIEW.`,
      previousHash: existing.payloadHash,
      newHash: normalizedIncoming.payloadHash,
      createdAt: nowIso,
    });

    return { action: 'FLAGGED_NEEDS_REVIEW', storedContest: reviewRecord };
  }

  /**
   * Seção 7: Aplicação auditada de correção oficial comprovada da CAIXA (`SUPERSEDED`).
   * Preserva obrigatoriamente:
   * - Valor anterior
   * - Valor novo
   * - Fonte da correção
   * - Data da correção
   * - Responsável pela operação
   * - Motivo da alteração
   * - Hash anterior e novo
   */
  public applyVerifiedOfficialCorrection(params: {
    readonly contestNumber: number;
    readonly correctedContest: Contest;
    readonly correctionSource: string;
    readonly operatorId: string;
    readonly reason: string;
    readonly correctedAtIso?: string;
  }): ImportAuditLogRecord {
    const existing = this.contestsByNumber.get(params.contestNumber);
    if (!existing) {
      throw new Error(
        `Não é possível aplicar correção oficial ao concurso #${params.contestNumber}: registro anterior inexistente.`
      );
    }

    const structCheck = ContestPhase3Validator.validateContestStructure(params.correctedContest);
    if (!structCheck.isValid) {
      throw new Error(
        `Correção oficial rejeitada pelo validador estrutural: ${structCheck.errors.join(' ')}`
      );
    }

    const correctedAt = params.correctedAtIso ?? new Date().toISOString();
    const supersededSnapshot: Contest = {
      ...existing,
      validationStatus: ValidationStatus.SUPERSEDED,
      updatedAt: correctedAt,
    };

    const updatedValidated: Contest = {
      ...params.correctedContest,
      validationStatus: ValidationStatus.VALIDATED,
      validatedAt: correctedAt,
      createdAt: existing.createdAt,
      updatedAt: correctedAt,
    };

    this.contestsByNumber.set(params.contestNumber, updatedValidated);

    const auditRecord: ImportAuditLogRecord = {
      logId: `log_superseded_${params.contestNumber}_${this.auditLogs.length + 1}`,
      batchId: params.correctedContest.importBatchId,
      contestNumber: params.contestNumber,
      eventType: 'SUPERSEDED_BY_OFFICIAL_CORRECTION',
      previousValue: supersededSnapshot,
      newValue: updatedValidated,
      correctionSource: params.correctionSource,
      correctedAt,
      operatorId: params.operatorId,
      reason: params.reason,
      previousHash: existing.payloadHash,
      newHash: updatedValidated.payloadHash,
      createdAt: correctedAt,
    };

    this.auditLogs.push(auditRecord);
    return auditRecord;
  }

  /**
   * Seção 6: Importação Histórica Recuperável em Lotes Controlados
   */
  public async runHistoricalImport(
    httpClient: OfficialCaixaHttpClient,
    options: ImportEngineOptions = {}
  ): Promise<ImportBatchRecord> {
    const batchSize = options.batchSize ?? 20;
    const maxRetries = options.maxRetries ?? 3;
    const timeoutMs = options.timeoutMs ?? 8000;
    const baseBackoffMs = options.baseBackoffMs ?? 200;
    const maxBackoffMs = options.maxBackoffMs ?? 3000;
    const rateLimitDelayMs = options.rateLimitDelayMs ?? 0;
    const forceReprocess = options.forceReprocessValidated ?? false;
    const operatorId = options.operatorId ?? 'BACKEND_IMPORTER_SERVICE';
    const sleep =
      options.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

    const startedAt = new Date().toISOString();
    const batchId = `batch_${startedAt.replace(/[:.]/g, '-')}`;

    // Etapa 1: Consultar o último concurso disponível na fonte oficial
    const latestHttp = await this.fetchWithRetryAndBackoff(
      () => httpClient.fetchLatestOfficialContest(timeoutMs),
      maxRetries,
      baseBackoffMs,
      maxBackoffMs,
      sleep
    );

    if (!latestHttp.ok || !latestHttp.response) {
      const failedBatch: ImportBatchRecord = {
        batchId,
        mode: 'INITIAL_FULL',
        source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
        sourceUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
        startedAt,
        finishedAt: new Date().toISOString(),
        status: 'FAILED',
        startContestNumber: 1,
        endContestNumber: 0,
        totalIdentified: 0,
        importedValidatedCount: 0,
        skippedIdempotentCount: 0,
        rejectedCount: 0,
        needsReviewCount: 0,
        pendingCount: 0,
        failedNetworkCount: 1,
      };
      this.importBatches.set(batchId, failedBatch);
      return failedBatch;
    }

    const latestParsed = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
      latestHttp.response.rawBody,
      latestHttp.response.sourceUrl,
      batchId
    );

    if (!latestParsed.contest || latestParsed.contest.contestNumber < 1) {
      const failedBatch: ImportBatchRecord = {
        batchId,
        mode: 'INITIAL_FULL',
        source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
        sourceUrl: latestHttp.response.sourceUrl,
        startedAt,
        finishedAt: new Date().toISOString(),
        status: 'FAILED',
        startContestNumber: 1,
        endContestNumber: 0,
        totalIdentified: 0,
        importedValidatedCount: 0,
        skippedIdempotentCount: 0,
        rejectedCount: 1,
        needsReviewCount: 0,
        pendingCount: 0,
        failedNetworkCount: 0,
      };
      this.importBatches.set(batchId, failedBatch);
      return failedBatch;
    }

    const latestContestNumber = latestParsed.contest.contestNumber;

    // Etapa 2 e 3: Identificar o intervalo histórico (1 .. latestContestNumber) e preparar a fila
    const queue: number[] = [];
    for (let n = 1; n <= latestContestNumber; n++) {
      const existing = this.contestsByNumber.get(n);
      if (!forceReprocess && existing && existing.validationStatus === ValidationStatus.VALIDATED) {
        continue;
      }
      queue.push(n);
    }

    let importedValidatedCount = 0;
    let skippedIdempotentCount = latestContestNumber - queue.length;
    let rejectedCount = 0;
    let needsReviewCount = 0;
    let failedNetworkCount = 0;
    let processedCount = 0;
    let lastProcessedContestNumber: number | null = null;

    // Etapa 4..10: Buscar em lotes controlados, validar, calcular SHA-256 e persistir
    for (let i = 0; i < queue.length; i += batchSize) {
      if (
        typeof options.stopAfterContestCount === 'number' &&
        processedCount >= options.stopAfterContestCount
      ) {
        break;
      }

      const remainingAllowed =
        typeof options.stopAfterContestCount === 'number'
          ? Math.max(0, options.stopAfterContestCount - processedCount)
          : batchSize;
      const slice = queue.slice(i, i + Math.min(batchSize, remainingAllowed));

      const results = await Promise.all(
        slice.map(async (contestNum) => {
          const outcome = await this.fetchWithRetryAndBackoff(
            () => httpClient.fetchOfficialContestByNumber(contestNum, timeoutMs),
            maxRetries,
            baseBackoffMs,
            maxBackoffMs,
            sleep
          );
          return { contestNum, outcome };
        })
      );

      for (const { contestNum, outcome } of results) {
        processedCount++;
        lastProcessedContestNumber = contestNum;

        if (!outcome.ok || !outcome.response) {
          failedNetworkCount++;
          this.failedContestNumbers.add(contestNum);
          this.auditLogs.push({
            logId: `log_netfail_${contestNum}_${this.auditLogs.length + 1}`,
            batchId,
            contestNumber: contestNum,
            eventType: 'NETWORK_OR_HTTP_FAILURE',
            previousValue: null,
            newValue: null,
            correctionSource: null,
            correctedAt: null,
            operatorId,
            reason: outcome.errorMessage ?? 'Falha de rede após retentativas.',
            previousHash: null,
            newHash: null,
            createdAt: new Date().toISOString(),
          });
          continue;
        }

        const parsed = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
          outcome.response.rawBody,
          outcome.response.sourceUrl,
          batchId
        );

        if (!parsed.contest) {
          rejectedCount++;
          this.failedContestNumbers.add(contestNum);
          this.auditLogs.push({
            logId: `log_parsefail_${contestNum}_${this.auditLogs.length + 1}`,
            batchId,
            contestNumber: contestNum,
            eventType: 'REJECTED_INVALID',
            previousValue: null,
            newValue: null,
            correctionSource: outcome.response.sourceUrl,
            correctedAt: null,
            operatorId,
            reason: parsed.validationErrors.join(' '),
            previousHash: null,
            newHash: parsed.rawAudit.payloadHash,
            createdAt: new Date().toISOString(),
          });
          continue;
        }

        const upsert = this.upsertContestIdempotent(parsed.contest, parsed.rawAudit, operatorId);
        if (upsert.action === 'INSERTED') {
          importedValidatedCount++;
        } else if (upsert.action === 'SKIPPED_IDEMPOTENT') {
          skippedIdempotentCount++;
        } else if (upsert.action === 'REJECTED') {
          rejectedCount++;
        } else if (upsert.action === 'FLAGGED_NEEDS_REVIEW') {
          needsReviewCount++;
        }
      }

      if (options.onProgress) {
        options.onProgress({
          batchId,
          processedCount,
          totalTargetCount: queue.length,
          importedValidatedCount,
          skippedIdempotentCount,
          rejectedCount,
          needsReviewCount,
          failedNetworkCount,
          lastProcessedContestNumber,
        });
      }

      if (rateLimitDelayMs > 0 && i + batchSize < queue.length) {
        await sleep(rateLimitDelayMs);
      }
    }

    const interrupted =
      typeof options.stopAfterContestCount === 'number' && processedCount < queue.length;

    const batchRecord: ImportBatchRecord = {
      batchId,
      mode: 'INITIAL_FULL',
      source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
      sourceUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
      startedAt,
      finishedAt: new Date().toISOString(),
      status:
        interrupted || failedNetworkCount > 0 || rejectedCount > 0
          ? 'PARTIAL_WITH_FAILURES'
          : 'COMPLETED',
      startContestNumber: 1,
      endContestNumber: latestContestNumber,
      totalIdentified: latestContestNumber,
      importedValidatedCount,
      skippedIdempotentCount,
      rejectedCount,
      needsReviewCount,
      pendingCount: this.getContestsByStatus(ValidationStatus.PENDING_VALIDATION).length,
      failedNetworkCount,
    };

    this.importBatches.set(batchId, batchRecord);
    return batchRecord;
  }

  /**
   * Seção 6: Reprocessamento Seletivo de Concursos com Falha ou Rejeição Temporária
   */
  public async reprocessFailedContests(
    httpClient: OfficialCaixaHttpClient,
    options: ImportEngineOptions = {}
  ): Promise<ImportBatchRecord> {
    const targets = Array.from(this.failedContestNumbers).sort((a, b) => a - b);
    const timeoutMs = options.timeoutMs ?? 8000;
    const maxRetries = options.maxRetries ?? 3;
    const baseBackoffMs = options.baseBackoffMs ?? 200;
    const maxBackoffMs = options.maxBackoffMs ?? 3000;
    const sleep =
      options.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

    const startedAt = new Date().toISOString();
    const batchId = `batch_reprocess_${startedAt.replace(/[:.]/g, '-')}`;

    let importedValidatedCount = 0;
    let skippedIdempotentCount = 0;
    let rejectedCount = 0;
    let needsReviewCount = 0;
    let failedNetworkCount = 0;

    for (const contestNum of targets) {
      const outcome = await this.fetchWithRetryAndBackoff(
        () => httpClient.fetchOfficialContestByNumber(contestNum, timeoutMs),
        maxRetries,
        baseBackoffMs,
        maxBackoffMs,
        sleep
      );

      if (!outcome.ok || !outcome.response) {
        failedNetworkCount++;
        continue;
      }

      const parsed = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
        outcome.response.rawBody,
        outcome.response.sourceUrl,
        batchId
      );

      if (!parsed.contest) {
        rejectedCount++;
        continue;
      }

      const upsert = this.upsertContestIdempotent(parsed.contest, parsed.rawAudit);
      if (upsert.action === 'INSERTED') {
        importedValidatedCount++;
        this.failedContestNumbers.delete(contestNum);
      } else if (upsert.action === 'SKIPPED_IDEMPOTENT') {
        skippedIdempotentCount++;
        this.failedContestNumbers.delete(contestNum);
      } else if (upsert.action === 'REJECTED') {
        rejectedCount++;
      } else if (upsert.action === 'FLAGGED_NEEDS_REVIEW') {
        needsReviewCount++;
      }
    }

    const batchRecord: ImportBatchRecord = {
      batchId,
      mode: 'SELECTIVE_REPROCESS',
      source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
      sourceUrl: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena',
      startedAt,
      finishedAt: new Date().toISOString(),
      status: failedNetworkCount === 0 && rejectedCount === 0 ? 'COMPLETED' : 'PARTIAL_WITH_FAILURES',
      startContestNumber: targets.length > 0 ? targets[0] : 0,
      endContestNumber: targets.length > 0 ? targets[targets.length - 1] : 0,
      totalIdentified: targets.length,
      importedValidatedCount,
      skippedIdempotentCount,
      rejectedCount,
      needsReviewCount,
      pendingCount: 0,
      failedNetworkCount,
    };

    this.importBatches.set(batchId, batchRecord);
    return batchRecord;
  }

  /**
   * Seção 10: Atualização Incremental após novos sorteios
   * - Consulta o último concurso validado
   * - Consulta a fonte oficial
   * - Detecta se existe novo concurso
   * - Importa apenas os concursos ausentes
   * - A ausência de um novo resultado NÃO é tratada como falha de integridade (`UP_TO_DATE`)
   */
  public async runIncrementalSync(
    httpClient: OfficialCaixaHttpClient,
    options: ImportEngineOptions = {}
  ): Promise<IncrementalSyncOutcome> {
    const timeoutMs = options.timeoutMs ?? 8000;
    const maxRetries = options.maxRetries ?? 3;
    const baseBackoffMs = options.baseBackoffMs ?? 200;
    const maxBackoffMs = options.maxBackoffMs ?? 3000;
    const sleep =
      options.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

    const startedAt = new Date().toISOString();
    const batchId = `batch_inc_${startedAt.replace(/[:.]/g, '-')}`;

    const latestLocal = this.getLatestValidatedContest();
    const previousLastValidated = latestLocal ? latestLocal.contestNumber : null;

    const latestHttp = await this.fetchWithRetryAndBackoff(
      () => httpClient.fetchLatestOfficialContest(timeoutMs),
      maxRetries,
      baseBackoffMs,
      maxBackoffMs,
      sleep
    );

    if (!latestHttp.ok || !latestHttp.response) {
      return {
        status: 'ERROR',
        previousLastValidatedContest: previousLastValidated,
        currentLastValidatedContest: previousLastValidated,
        remoteLatestContestNumber: null,
        newlyImportedContests: 0,
        skippedIdempotentCount: 0,
        rejectedCount: 0,
        needsReviewCount: 0,
        failedCount: 1,
        batchId,
        message: `Falha ao consultar fonte oficial CAIXA: ${latestHttp.errorMessage ?? 'Erro de rede'}.`,
      };
    }

    const parsedLatest = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
      latestHttp.response.rawBody,
      latestHttp.response.sourceUrl,
      batchId
    );

    if (!parsedLatest.contest || parsedLatest.contest.validationStatus !== ValidationStatus.VALIDATED) {
      return {
        status: 'ERROR',
        previousLastValidatedContest: previousLastValidated,
        currentLastValidatedContest: previousLastValidated,
        remoteLatestContestNumber: null,
        newlyImportedContests: 0,
        skippedIdempotentCount: 0,
        rejectedCount: 1,
        needsReviewCount: 0,
        failedCount: 0,
        batchId,
        message: `Resposta inválida da fonte oficial: ${parsedLatest.validationErrors.join(' ')}`,
      };
    }

    const remoteLatestNumber = parsedLatest.contest.contestNumber;

    // Verificar quais concursos entre 1..remoteLatestNumber ainda não estão VALIDATED
    const missingNumbers: number[] = [];
    const startCheck = previousLastValidated !== null ? previousLastValidated + 1 : 1;
    for (let n = startCheck; n <= remoteLatestNumber; n++) {
      const existing = this.contestsByNumber.get(n);
      if (!existing || existing.validationStatus !== ValidationStatus.VALIDATED) {
        missingNumbers.push(n);
      }
    }

    if (missingNumbers.length === 0) {
      // Nenhum novo concurso disponível — comportamento normal e idempotente (não é falha)
      return {
        status: 'UP_TO_DATE',
        previousLastValidatedContest: previousLastValidated,
        currentLastValidatedContest: previousLastValidated,
        remoteLatestContestNumber: remoteLatestNumber,
        newlyImportedContests: 0,
        skippedIdempotentCount: 1,
        rejectedCount: 0,
        needsReviewCount: 0,
        failedCount: 0,
        batchId,
        message: `Base oficial já está sincronizada até o concurso #${remoteLatestNumber}. Nenhum sorteio novo publicado.`,
      };
    }

    let newlyImportedContests = 0;
    let skippedIdempotentCount = 0;
    let rejectedCount = 0;
    let needsReviewCount = 0;
    let failedCount = 0;

    for (const contestNum of missingNumbers) {
      // Se contestNum é o próprio remoteLatestNumber que já baixamos e validamos, podemos reutilizá-lo
      if (contestNum === remoteLatestNumber) {
        const up = this.upsertContestIdempotent(parsedLatest.contest, parsedLatest.rawAudit);
        if (up.action === 'INSERTED') newlyImportedContests++;
        else if (up.action === 'SKIPPED_IDEMPOTENT') skippedIdempotentCount++;
        else if (up.action === 'FLAGGED_NEEDS_REVIEW') needsReviewCount++;
        continue;
      }

      const res = await this.fetchWithRetryAndBackoff(
        () => httpClient.fetchOfficialContestByNumber(contestNum, timeoutMs),
        maxRetries,
        baseBackoffMs,
        maxBackoffMs,
        sleep
      );

      if (!res.ok || !res.response) {
        failedCount++;
        this.failedContestNumbers.add(contestNum);
        continue;
      }

      const parsed = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
        res.response.rawBody,
        res.response.sourceUrl,
        batchId
      );

      if (!parsed.contest) {
        rejectedCount++;
        this.failedContestNumbers.add(contestNum);
        continue;
      }

      const up = this.upsertContestIdempotent(parsed.contest, parsed.rawAudit);
      if (up.action === 'INSERTED') newlyImportedContests++;
      else if (up.action === 'SKIPPED_IDEMPOTENT') skippedIdempotentCount++;
      else if (up.action === 'REJECTED') rejectedCount++;
      else if (up.action === 'FLAGGED_NEEDS_REVIEW') needsReviewCount++;
    }

    const updatedLatest = this.getLatestValidatedContest();
    const currentLastValidated = updatedLatest ? updatedLatest.contestNumber : previousLastValidated;

    const batchRecord: ImportBatchRecord = {
      batchId,
      mode: 'INCREMENTAL_SYNC',
      source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
      sourceUrl: latestHttp.response.sourceUrl,
      startedAt,
      finishedAt: new Date().toISOString(),
      status: failedCount === 0 && rejectedCount === 0 ? 'COMPLETED' : 'PARTIAL_WITH_FAILURES',
      startContestNumber: missingNumbers[0],
      endContestNumber: remoteLatestNumber,
      totalIdentified: missingNumbers.length,
      importedValidatedCount: newlyImportedContests,
      skippedIdempotentCount,
      rejectedCount,
      needsReviewCount,
      pendingCount: 0,
      failedNetworkCount: failedCount,
    };
    this.importBatches.set(batchId, batchRecord);

    return {
      status:
        failedCount === 0 && rejectedCount === 0 && needsReviewCount === 0
          ? 'SYNCHRONIZED_NEW_CONTESTS'
          : 'PARTIAL_OR_NEEDS_REVIEW',
      previousLastValidatedContest: previousLastValidated,
      currentLastValidatedContest: currentLastValidated,
      remoteLatestContestNumber: remoteLatestNumber,
      newlyImportedContests,
      skippedIdempotentCount,
      rejectedCount,
      needsReviewCount,
      failedCount,
      batchId,
      message: `Sincronização incremental concluída: ${newlyImportedContests} novo(s) concurso(s) validado(s) até #${String(currentLastValidated)}.`,
    };
  }

  private async fetchWithRetryAndBackoff(
    fn: () => Promise<HttpFetchResponse>,
    maxRetries: number,
    baseBackoffMs: number,
    maxBackoffMs: number,
    sleep: (ms: number) => Promise<void>
  ): Promise<{
    readonly ok: boolean;
    readonly response?: HttpFetchResponse;
    readonly errorMessage?: string;
  }> {
    let lastError = 'Falha desconhecida';
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await fn();
        if (res.status === 429) {
          lastError = 'HTTP 429 Too Many Requests';
          const retrySec = res.retryAfterHeader
            ? Number.parseInt(String(res.retryAfterHeader), 10)
            : NaN;
          const waitMs =
            Number.isFinite(retrySec) && retrySec > 0
              ? retrySec * 1000
              : Math.min(maxBackoffMs, baseBackoffMs * Math.pow(2, attempt - 1));
          if (attempt < maxRetries) {
            await sleep(waitMs);
            continue;
          }
          return { ok: false, errorMessage: lastError };
        }

        if (res.status >= 200 && res.status < 300) {
          return { ok: true, response: res };
        }

        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (attempt < maxRetries) {
        const waitMs = Math.min(maxBackoffMs, baseBackoffMs * Math.pow(2, attempt - 1));
        await sleep(waitMs);
      }
    }

    return { ok: false, errorMessage: lastError };
  }

  // ============================================================================
  // SEÇÃO 9: CONSULTAS OTIMIZADAS E PAGINAÇÃO REAL (Somente Concursos VALIDATED)
  // ============================================================================

  public getValidatedContestsSortedAsc(): readonly Contest[] {
    const list: Contest[] = [];
    for (const c of this.contestsByNumber.values()) {
      if (c.validationStatus === ValidationStatus.VALIDATED) {
        list.push(c);
      }
    }
    return list.sort((a, b) => a.contestNumber - b.contestNumber);
  }

  public getLatestValidatedContest(): Contest | null {
    let latest: Contest | null = null;
    for (const c of this.contestsByNumber.values()) {
      if (c.validationStatus === ValidationStatus.VALIDATED) {
        if (!latest || c.contestNumber > latest.contestNumber) {
          latest = c;
        }
      }
    }
    return latest;
  }

  public getFirstValidatedContest(): Contest | null {
    let first: Contest | null = null;
    for (const c of this.contestsByNumber.values()) {
      if (c.validationStatus === ValidationStatus.VALIDATED) {
        if (!first || c.contestNumber < first.contestNumber) {
          first = c;
        }
      }
    }
    return first;
  }

  public getValidatedContestByNumber(contestNumber: number): Contest | null {
    const c = this.contestsByNumber.get(contestNumber);
    if (!c || c.validationStatus !== ValidationStatus.VALIDATED) return null;
    return c;
  }

  public getContestAnyStatusForAdmin(contestNumber: number): Contest | null {
    return this.contestsByNumber.get(contestNumber) ?? null;
  }

  public getValidatedContestCount(): number {
    let count = 0;
    for (const c of this.contestsByNumber.values()) {
      if (c.validationStatus === ValidationStatus.VALIDATED) count++;
    }
    return count;
  }

  public getContestsByStatus(status: ValidationStatus): readonly Contest[] {
    const list: Contest[] = [];
    for (const c of this.contestsByNumber.values()) {
      if (c.validationStatus === status) list.push(c);
    }
    return list.sort((a, b) => a.contestNumber - b.contestNumber);
  }

  /**
   * Paginação real com suporte a:
   * - Ordem crescente (`asc`) ou decrescente (`desc`)
   * - Busca exata por número do concurso (`searchContestNumber`)
   * - Intervalo de concursos (`minContestNumber`, `maxContestNumber`)
   * - Filtro por período de datas (`startDateIso`, `endDateIso`)
   * Nunca retorna registros que não estejam em estado `VALIDATED`.
   */
  public queryValidatedContestsPaginated(
    options: PaginatedContestQueryOptions = {}
  ): PaginatedContestResult {
    const direction = options.direction ?? 'desc';
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const pageSize = Math.max(1, Math.min(100, Math.floor(options.pageSize ?? 20)));

    let filtered = this.getValidatedContestsSortedAsc().slice();

    if (
      typeof options.searchContestNumber === 'number' &&
      Number.isInteger(options.searchContestNumber) &&
      options.searchContestNumber > 0
    ) {
      filtered = filtered.filter((c) => c.contestNumber === options.searchContestNumber);
    }

    if (
      typeof options.minContestNumber === 'number' &&
      Number.isInteger(options.minContestNumber)
    ) {
      filtered = filtered.filter((c) => c.contestNumber >= options.minContestNumber!);
    }

    if (
      typeof options.maxContestNumber === 'number' &&
      Number.isInteger(options.maxContestNumber)
    ) {
      filtered = filtered.filter((c) => c.contestNumber <= options.maxContestNumber!);
    }

    if (options.startDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.startDateIso)) {
      filtered = filtered.filter((c) => c.drawDate >= options.startDateIso!);
    }

    if (options.endDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.endDateIso)) {
      filtered = filtered.filter((c) => c.drawDate <= options.endDateIso!);
    }

    if (direction === 'desc') {
      filtered.reverse();
    }

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

    // Se afterContestNumber (cursor) foi informado, filtra estritamente após o cursor na direção escolhida
    if (
      typeof options.afterContestNumber === 'number' &&
      Number.isInteger(options.afterContestNumber)
    ) {
      const cursor = options.afterContestNumber;
      const cursorFiltered =
        direction === 'desc'
          ? filtered.filter((c) => c.contestNumber < cursor)
          : filtered.filter((c) => c.contestNumber > cursor);
      const items = cursorFiltered.slice(0, pageSize);
      const hasNextPage = cursorFiltered.length > pageSize;
      const lastItem = items.length > 0 ? items[items.length - 1] : null;
      return {
        items,
        page: 1,
        pageSize,
        totalItems,
        totalPages,
        hasNextPage,
        hasPreviousPage: true,
        firstContestInPage: items.length > 0 ? items[0].contestNumber : null,
        lastContestInPage: lastItem ? lastItem.contestNumber : null,
        nextCursorContestNumber: hasNextPage && lastItem ? lastItem.contestNumber : null,
      };
    }

    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const items = filtered.slice(startIdx, startIdx + pageSize);
    const hasNextPage = safePage < totalPages;
    const lastItem = items.length > 0 ? items[items.length - 1] : null;

    return {
      items,
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasNextPage,
      hasPreviousPage: safePage > 1,
      firstContestInPage: items.length > 0 ? items[0].contestNumber : null,
      lastContestInPage: lastItem ? lastItem.contestNumber : null,
      nextCursorContestNumber: hasNextPage && lastItem ? lastItem.contestNumber : null,
    };
  }

  public getSystemLotteryDataConfig(): SystemLotteryDataConfig {
    const validatedAsc = this.getValidatedContestsSortedAsc();
    const first = validatedAsc.length > 0 ? validatedAsc[0] : null;
    const last = validatedAsc.length > 0 ? validatedAsc[validatedAsc.length - 1] : null;
    const seqReport = ContestPhase3Validator.validateHistoricalSequence(validatedAsc);
    const batches = Array.from(this.importBatches.values());
    const lastBatch = batches.length > 0 ? batches[batches.length - 1] : null;

    return {
      id: 'lottery_data',
      firstValidatedContestNumber: first ? first.contestNumber : null,
      lastValidatedContestNumber: last ? last.contestNumber : null,
      lastValidatedDrawDate: last ? last.drawDate : null,
      totalValidatedContests: validatedAsc.length,
      totalRejectedContests: this.getContestsByStatus(ValidationStatus.REJECTED).length,
      totalNeedsReviewContests: this.getContestsByStatus(ValidationStatus.NEEDS_REVIEW).length,
      totalPendingContests: this.getContestsByStatus(ValidationStatus.PENDING_VALIDATION).length,
      missingContestGaps: seqReport.missingContestNumbers,
      lastSyncAt: lastBatch?.finishedAt ?? (last ? last.updatedAt : null),
      lastSyncBatchId: lastBatch?.batchId ?? (last ? last.importBatchId : null),
      lastSyncSourceUrl:
        lastBatch?.sourceUrl ??
        (last ? last.sourceUrl : 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena'),
      unitBetPriceCents: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.unitBetPriceCents,
      unitBetPriceSource: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.source,
      unitBetPriceReferenceDate: INITIAL_PRODUCT_CONFIG.officialBetPricingReference.referenceDate,
      defaultContestBudgetCents: INITIAL_PRODUCT_CONFIG.initialBudgetPerContestCents,
      updatedAt: new Date().toISOString(),
    };
  }

  public getAuditLogs(): readonly ImportAuditLogRecord[] {
    return this.auditLogs;
  }

  public getImportBatches(): readonly ImportBatchRecord[] {
    return Array.from(this.importBatches.values());
  }

  public getRawAuditsForContest(contestNumber: number): readonly ContestRawPayloadAudit[] {
    return this.rawAuditsByContest.get(contestNumber) ?? [];
  }

  public getFailedContestNumbers(): readonly number[] {
    return Array.from(this.failedContestNumbers).sort((a, b) => a - b);
  }
}
