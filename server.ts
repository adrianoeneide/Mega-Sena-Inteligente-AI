import type { Express, NextFunction, Request, Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  HttpFetchResponse,
  OfficialCaixaHttpClient,
} from './src/data/importers/OfficialCaixaSyncEngine';
import type { CustomCombinatorialTokenVerifier } from './src/application/combinatorial/CombinatorialAuthGuard';
import type { AiProviderAdapterOptions } from './src/data/ai/AiProviderAdapter';
import type { AiAuditStorePort } from './src/data/ai/FirestoreAiAuditRepository';
import type { FirebaseIdTokenVerifier as FirebaseIdTokenVerifierType } from './src/security/FirebaseIdTokenVerifier';
import type {
  CaixaOfficialSyncResult,
  CaixaOfficialSyncService as CaixaOfficialSyncServiceType,
  CaixaOfficialSyncServiceOptions,
} from './src/infrastructure/caixa/CaixaOfficialSyncService';
import type {
  AiExplanationService as AiExplanationServiceType,
  BacktestService as BacktestServiceType,
  CombinatorialPersistenceRepository as CombinatorialPersistenceRepositoryType,
  GameGenerationService as GameGenerationServiceType,
  GetStatisticalAnalysis as GetStatisticalAnalysisType,
  ManualDrawPersistenceRepository as ManualDrawPersistenceRepositoryType,
  PersistentOfficialHistoryStore as PersistentOfficialHistoryStoreType,
} from './src/data/importers/PersistentOfficialHistoryStore';
import {
  AiAuditRepository,
  AiExplanationService,
  AiProviderAdapter,
  BacktestHistoryRepository,
  BacktestService,
  CaixaOfficialSyncService,
  CombinatorialAuthGuard,
  CombinatorialPersistenceRepository,
  FirebaseIdTokenVerifier,
  FirestoreAiAuditRepository,
  GameGenerationService,
  GetStatisticalAnalysis,
  HistoricalStatisticsRepository,
  ManualDrawPersistenceRepository,
  PersistentOfficialHistoryStore,
  ServerHmacKeyManager,
  StatisticalSnapshotRepository,
  buildVerifiedManualOfficialContest,
  redactSensitiveStrings,
} from './src/data/importers/runtimeBridge.mjs';

const ARTIFACT_VERSION = '8.0.0' as const;

const PORT = Number(process.env.PORT) || 3000;
const CAIXA_API_BASE = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena';
const ISO_DATE_PARAM_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 16,
});

function fetchCaixaUrl(url: string, timeoutMs: number): Promise<HttpFetchResponse> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: httpsAgent,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) MegaSenaInteligenteAI/3.1.2',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const retryAfterHeader = res.headers['retry-after']
          ? String(res.headers['retry-after'])
          : null;
        let rawBody = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          rawBody += chunk;
        });
        res.on('end', () => {
          resolve({
            status,
            rawBody,
            retryAfterHeader,
            sourceUrl: url,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms for ${url}`));
    });
    req.on('error', (err) => reject(err));
  });
}

export const liveCaixaHttpClient: OfficialCaixaHttpClient = {
  fetchLatestOfficialContest(timeoutMs: number): Promise<HttpFetchResponse> {
    return fetchCaixaUrl(CAIXA_API_BASE, timeoutMs);
  },
  fetchOfficialContestByNumber(contestNumber: number, timeoutMs: number): Promise<HttpFetchResponse> {
    return fetchCaixaUrl(`${CAIXA_API_BASE}/${contestNumber}`, timeoutMs);
  },
};

export interface SyncEndpointSecurityOptions {
  readonly maxSyncRequestsPerWindow?: number;
  readonly rateLimitWindowMs?: number;
  readonly adminTokenVerifier?: (
    bearerToken: string
  ) => Promise<{ readonly authorized: boolean; readonly operatorEmail?: string }>;
  readonly combinatorialTokenVerifier?: CustomCombinatorialTokenVerifier;
  readonly firebaseIdTokenVerifier?: Pick<FirebaseIdTokenVerifierType, 'verifyIdToken'>;
  readonly combinatorialStorageFilePath?: string | null;
  readonly manualDrawsStorageFilePath?: string | null;
  readonly aiStorageFilePath?: string | null;
  readonly backtestStorageFilePath?: string | null;
  readonly aiAuditRepository?: AiAuditStorePort;
  readonly aiProviderOptions?: AiProviderAdapterOptions;
  readonly caixaSyncOptions?: CaixaOfficialSyncServiceOptions;
}

function parsePositiveIntQueryParam(
  rawVal: unknown,
  paramName: string
): { readonly ok: boolean; readonly value: number | null; readonly error?: string } {
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return { ok: true, value: null };
  }
  if (typeof rawVal !== 'string' || !/^\d+$/.test(rawVal.trim())) {
    return {
      ok: false,
      value: null,
      error: `Parâmetro '${paramName}' inválido: deve ser um número inteiro positivo.`,
    };
  }
  const parsed = Number.parseInt(rawVal.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return {
      ok: false,
      value: null,
      error: `Parâmetro '${paramName}' inválido: deve ser maior ou igual a 1.`,
    };
  }
  return { ok: true, value: parsed };
}

/**
 * Cria a instância Express da API Oficial de Loterias (Fase 3.1.2, Fase 4, Fase 5 e Fase 5.1) com blindagem de segurança,
 * validação estrita de parâmetros, proteção do endpoint POST /api/lottery/sync e autenticação criptográfica por token em /api/combinatorial/*.
 */
export function createLotteryExpressApp(
  customStore?: PersistentOfficialHistoryStoreType,
  customCaixaClient: OfficialCaixaHttpClient = liveCaixaHttpClient,
  syncSecurityOptions: SyncEndpointSecurityOptions = {}
): {
  readonly app: Express;
  readonly historyStore: PersistentOfficialHistoryStoreType;
  readonly statisticalService: GetStatisticalAnalysisType;
  readonly combinatorialService: GameGenerationServiceType;
  readonly combinatorialRepo: CombinatorialPersistenceRepositoryType;
  readonly manualDrawRepo: ManualDrawPersistenceRepositoryType;
  readonly aiService: AiExplanationServiceType;
  readonly backtestService: BacktestServiceType;
  readonly caixaSyncService: CaixaOfficialSyncServiceType;
} {
  // SEC-02 (Fail-Closed): Bloqueia inicialização do backend se COMBINATORIAL_AUTH_HMAC_SECRET estiver ausente, vazio ou fraco.
  CombinatorialAuthGuard.assertHmacConfigured();

  const firebaseIdTokenVerifier: Pick<FirebaseIdTokenVerifierType, 'verifyIdToken'> =
    syncSecurityOptions.firebaseIdTokenVerifier ?? new FirebaseIdTokenVerifier();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Cabeçalhos de Segurança HTTP (Fase 8 — Hardening Pré-Produção)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const reqPath = (req.path || req.originalUrl || '').toLowerCase();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );

    const isApiPath = reqPath.startsWith('/api/');
    if (isApiPath) {
      res.setHeader('X-Frame-Options', 'DENY');
    } else {
      res.setHeader(
        'Content-Security-Policy',
        "frame-ancestors 'self' https://*.ai.studio https://aistudio.google.com"
      );
    }

    const isNoStoreApiRoute =
      reqPath.startsWith('/api/combinatorial/') ||
      reqPath === '/api/combinatorial' ||
      reqPath.startsWith('/api/ai/') ||
      reqPath === '/api/ai' ||
      reqPath.startsWith('/api/backtesting/') ||
      reqPath === '/api/backtesting' ||
      reqPath === '/api/health/readiness';

    if (isNoStoreApiRoute) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }

    next();
  });

  const historyStore = customStore ?? new PersistentOfficialHistoryStore();
  const statisticalHistoryRepo = new HistoricalStatisticsRepository(historyStore);
  const statisticalSnapshotRepo = new StatisticalSnapshotRepository();
  const statisticalService: GetStatisticalAnalysisType = new GetStatisticalAnalysis(
    statisticalHistoryRepo,
    statisticalSnapshotRepo
  );
  const caixaSyncService: CaixaOfficialSyncServiceType = new CaixaOfficialSyncService(
    historyStore,
    {
      ...syncSecurityOptions.caixaSyncOptions,
      onSyncedNewContests: (syncResult: CaixaOfficialSyncResult) => {
        statisticalSnapshotRepo.invalidateAllSnapshots();
        syncSecurityOptions.caixaSyncOptions?.onSyncedNewContests?.(syncResult);
      },
    }
  );
  const initialTargetContest = (historyStore.getLatestValidatedContestNumber() ?? 3080) + 1;
  const combinatorialRepo = new CombinatorialPersistenceRepository({
    targetContestNumber: initialTargetContest,
    storageFilePath: syncSecurityOptions.combinatorialStorageFilePath,
  });
  const manualDrawRepo = new ManualDrawPersistenceRepository({
    storageFilePath: syncSecurityOptions.manualDrawsStorageFilePath,
  });
  const combinatorialService: GameGenerationServiceType = new GameGenerationService(
    statisticalService,
    combinatorialRepo,
    () => historyStore.getRepository().getValidatedContestsSortedAsc(),
    manualDrawRepo
  );
  const aiProviderAdapter = new AiProviderAdapter(syncSecurityOptions.aiProviderOptions);
  const useFirestoreAiPersistence =
    syncSecurityOptions.aiAuditRepository !== undefined ||
    process.env.ENABLE_FIRESTORE_AI_PERSISTENCE === 'true' ||
    (Boolean(process.env.FIRESTORE_EMULATOR_HOST) &&
      syncSecurityOptions.aiStorageFilePath === undefined);
  const aiAuditRepository: AiAuditStorePort =
    syncSecurityOptions.aiAuditRepository ??
    (useFirestoreAiPersistence
      ? new FirestoreAiAuditRepository()
      : new AiAuditRepository({
          storageFilePath: syncSecurityOptions.aiStorageFilePath,
        }));
  const aiService: AiExplanationServiceType = new AiExplanationService({
    statisticalService,
    combinatorialService,
    providerAdapter: aiProviderAdapter,
    auditRepository: aiAuditRepository,
    lookupValidatedContestByNumber: (contestNum: number) =>
      historyStore.getRepository().getValidatedContestByNumber(contestNum),
  });
  const backtestHistoryRepo = new BacktestHistoryRepository({
    storageFilePath: syncSecurityOptions.backtestStorageFilePath,
  });
  const backtestService: BacktestServiceType = new BacktestService(
    historyStore,
    backtestHistoryRepo
  );
  const maxSyncPerWindow = syncSecurityOptions.maxSyncRequestsPerWindow ?? 5;
  const rateLimitWindowMs = syncSecurityOptions.rateLimitWindowMs ?? 60_000;
  const syncRequestTimestamps: number[] = [];

  // Middleware de Segurança (Seção 7, Seção 8, Seção 13 da Fase 5 e Seção 9 da Fase 6):
  // Bloqueia tentativas de path traversal, leitura de arquivos internos (/data/*, checkpoints, backups),
  // variáveis de ambiente (.env) ou configurações administrativas.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const rawUrl = req.originalUrl || req.url || '';
    let decodedUrl = rawUrl;
    try {
      decodedUrl = decodeURIComponent(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL malformada rejeitada.' });
      return;
    }

    const lower = decodedUrl.toLowerCase();
    const isViteDevRuntime =
      process.env.NODE_ENV !== 'production' && process.env.VITEST !== 'true';
    const hasPathTraversal =
      lower.includes('..') || lower.includes('%2e') || lower.includes('\\');

    const isViteSourceModule =
      !hasPathTraversal &&
      (lower.startsWith('/src/') ||
        lower.startsWith('/@fs/') ||
        (isViteDevRuntime &&
          (lower.startsWith('/@vite/') ||
            lower.startsWith('/@id/') ||
            lower.startsWith('/@react-refresh') ||
            lower.startsWith('/node_modules/.vite/') ||
            lower.startsWith('/node_modules/vite/dist/client/'))));

    // Em modo dev Vite, o import ES `firebase-applet-config.json?import` é transformado em JS pelo middleware Vite.
    // Acesso direto a `/firebase-applet-config.json` (sem ?import) ou em produção/testes permanece bloqueado (HTTP 403).
    const isViteDevFirebaseModuleImport =
      !hasPathTraversal &&
      isViteDevRuntime &&
      (lower === '/firebase-applet-config.json?import' ||
        lower.startsWith('/firebase-applet-config.json?import&'));

    const blockedPatterns = [
      '..',
      '%2e',
      '\\',
      '/.env',
      'checkpoint',
      'backup.json',
      'raw_audit_log',
      'service_account',
      'credentials',
      'firestore.rules',
      'firebase-applet-config',
      'firebase-blueprint',
    ];

    const isBlockedDataOrScriptPath =
      !isViteSourceModule &&
      (lower.includes('/data/') ||
        lower.startsWith('/data') ||
        lower.includes('/scripts/') ||
        lower.startsWith('/scripts'));

    const isApiRoute =
      lower.startsWith('/api/lottery/') ||
      lower.startsWith('/api/statistics/') ||
      lower.startsWith('/api/combinatorial/') ||
      lower.startsWith('/api/ai/') ||
      lower.startsWith('/api/backtesting/') ||
      lower.startsWith('/api/health/');
    if (
      !isViteDevFirebaseModuleImport &&
      (isBlockedDataOrScriptPath ||
        blockedPatterns.some((pattern) => lower.includes(pattern)) ||
        (!isApiRoute &&
          !isViteSourceModule &&
          (lower.endsWith('.json') || lower.endsWith('.mjs') || lower.endsWith('.env'))))
    ) {
      res.status(403).json({
        error:
          'Acesso negado: arquivos internos, checkpoints, logs de auditoria e configurações não são expostos publicamente.',
      });
      return;
    }

    next();
  });

  // 0. GET "/api/health/readiness" (Fase 8 — Diagnóstico Pré-Produção sanitizado, sem segredos nem caminhos internos)
  app.get('/api/health/readiness', (_req: Request, res: Response) => {
    try {
      const historySummary = historyStore.getSummaryResponse();
      const hmacHealth = ServerHmacKeyManager.getHealthStatus();
      const aiHealth = aiService.getHealth();

      const officialCacheHealthy =
        historySummary.validatedContestsCount >= 3080 &&
        historySummary.localIntegrityStatus === 'HEALTHY_COMPLETE';
      const hkdfHealthy =
        hmacHealth.configured && hmacHealth.hkdfDomainSeparationEnabled;
      const aiHealthy = aiHealth.status === 'OPERATIONAL';

      const allReady = officialCacheHealthy && hkdfHealthy && aiHealthy;
      res.status(allReady ? 200 : 503).json({
        status: allReady ? 'READY' : 'DEGRADED',
        artifactVersion: ARTIFACT_VERSION,
        checkedAtUtc: new Date().toISOString(),
        subsystems: {
          officialHistoryCache: {
            status: officialCacheHealthy ? 'HEALTHY' : 'DEGRADED',
            validatedContestsCount: historySummary.validatedContestsCount,
            expectedMinContests: 3080,
            firstContestNumber: historySummary.firstContestNumber,
            lastContestNumber: historySummary.lastContestNumber,
            lastDrawDate: historySummary.lastDrawDate,
            latestNumbers: historySummary.latestContest?.numbers ?? [],
            localIntegrityStatus: historySummary.localIntegrityStatus,
            caixaSync: caixaSyncService.getStatusSnapshot(),
          },
          hkdfKeyManager: {
            status: hkdfHealthy ? 'HEALTHY' : 'UNAVAILABLE',
            configured: hmacHealth.configured,
            hkdfDomainSeparationEnabled: hmacHealth.hkdfDomainSeparationEnabled,
            isolatedDomainsCount: 5,
            previousKeysCount: hmacHealth.previousKeysCount,
          },
          aiEngine: {
            status: aiHealth.status,
            aiEngineVersion: aiHealth.aiEngineVersion,
            providerStatus: aiHealth.providerStatus,
            persistenceBackend: aiHealth.persistenceBackend,
          },
          backtestingEngine: {
            status: 'OPERATIONAL',
            engineVersion: '7.0.0',
            zeroDataLeakageEnforced: true,
          },
        },
      });
    } catch {
      res.status(503).json({
        status: 'DEGRADED',
        artifactVersion: ARTIFACT_VERSION,
        checkedAtUtc: new Date().toISOString(),
        error: 'READINESS_CHECK_UNAVAILABLE',
      });
    }
  });

  // 1. GET "/api/lottery/summary" (Seção 8 da Fase 3.1.2 + Status de Sincronização Oficial CAIXA)
  app.get('/api/lottery/summary', (_req: Request, res: Response) => {
    const summaryPayload = historyStore.getSummaryResponse();
    res.json({
      ...summaryPayload,
      caixaSyncStatus: caixaSyncService.getStatusSnapshot(),
    });
  });

  // 2. GET "/api/lottery/contests" (Seção 8 da Fase 3.1.2)
  app.get('/api/lottery/contests', (req: Request, res: Response) => {
    const rawDirection = req.query.direction;
    if (
      rawDirection !== undefined &&
      rawDirection !== 'asc' &&
      rawDirection !== 'desc'
    ) {
      res.status(400).json({
        error: "Parâmetro 'direction' inválido. Valores aceitos: 'asc' ou 'desc'.",
      });
      return;
    }
    const direction = rawDirection === 'asc' ? 'asc' : 'desc';

    const pageCheck = parsePositiveIntQueryParam(req.query.page, 'page');
    if (!pageCheck.ok) {
      res.status(400).json({ error: pageCheck.error });
      return;
    }

    const pageSizeCheck = parsePositiveIntQueryParam(req.query.pageSize, 'pageSize');
    if (!pageSizeCheck.ok) {
      res.status(400).json({ error: pageSizeCheck.error });
      return;
    }

    const afterCursorCheck = parsePositiveIntQueryParam(
      req.query.afterContestNumber,
      'afterContestNumber'
    );
    if (!afterCursorCheck.ok) {
      res.status(400).json({ error: afterCursorCheck.error });
      return;
    }

    const searchCheck = parsePositiveIntQueryParam(
      req.query.searchContestNumber,
      'searchContestNumber'
    );
    if (!searchCheck.ok) {
      res.status(400).json({ error: searchCheck.error });
      return;
    }

    const minCheck = parsePositiveIntQueryParam(req.query.minContestNumber, 'minContestNumber');
    if (!minCheck.ok) {
      res.status(400).json({ error: minCheck.error });
      return;
    }

    const maxCheck = parsePositiveIntQueryParam(req.query.maxContestNumber, 'maxContestNumber');
    if (!maxCheck.ok) {
      res.status(400).json({ error: maxCheck.error });
      return;
    }

    const startDateIso =
      typeof req.query.startDateIso === 'string' && req.query.startDateIso.trim() !== ''
        ? req.query.startDateIso.trim()
        : null;
    if (startDateIso && !ISO_DATE_PARAM_REGEX.test(startDateIso)) {
      res.status(400).json({
        error: "Parâmetro 'startDateIso' inválido. Formato exigido: YYYY-MM-DD.",
      });
      return;
    }

    const endDateIso =
      typeof req.query.endDateIso === 'string' && req.query.endDateIso.trim() !== ''
        ? req.query.endDateIso.trim()
        : null;
    if (endDateIso && !ISO_DATE_PARAM_REGEX.test(endDateIso)) {
      res.status(400).json({
        error: "Parâmetro 'endDateIso' inválido. Formato exigido: YYYY-MM-DD.",
      });
      return;
    }

    const requestedPageSize =
      pageSizeCheck.value ?? PersistentOfficialHistoryStore.DEFAULT_PAGE_SIZE;
    const boundedPageSize = Math.min(
      PersistentOfficialHistoryStore.MAX_PAGE_SIZE,
      Math.max(1, requestedPageSize)
    );

    const result = historyStore.queryValidatedContestsPaginated({
      direction,
      page: pageCheck.value ?? 1,
      pageSize: boundedPageSize,
      afterContestNumber: afterCursorCheck.value,
      searchContestNumber: searchCheck.value,
      minContestNumber: minCheck.value,
      maxContestNumber: maxCheck.value,
      startDateIso,
      endDateIso,
    });

    res.json({
      ...result,
      maxAllowedPageSize: PersistentOfficialHistoryStore.MAX_PAGE_SIZE,
    });
  });

  // 3. GET "/api/lottery/contests/:contestNumber"
  app.get('/api/lottery/contests/:contestNumber', (req: Request, res: Response) => {
    const check = parsePositiveIntQueryParam(req.params.contestNumber, 'contestNumber');
    if (!check.ok || check.value === null) {
      res.status(400).json({ error: 'Número do concurso inválido.' });
      return;
    }
    const contest = historyStore.getRepository().getValidatedContestByNumber(check.value);
    if (!contest) {
      res.status(404).json({ error: `Concurso VALIDATED #${check.value} não encontrado.` });
      return;
    }
    res.json({ contest });
  });

  // 4. GET "/api/lottery/reconciliation" (Seção 8 da Fase 3.1.2)
  app.get('/api/lottery/reconciliation', (_req: Request, res: Response) => {
    const reconciliation = historyStore.getReconciliationResponse();
    res.json(reconciliation);
  });

  // 5. POST "/api/lottery/sync" — Protegido conforme Seção 3 (Opção C) e Seção 7 da Fase 3.1.2:
  app.post('/api/lottery/sync', async (req: Request, res: Response) => {
    const hasBodyKeys =
      req.body && typeof req.body === 'object' && Object.keys(req.body as object).length > 0;
    const hasQueryKeys = req.query && Object.keys(req.query).length > 0;
    if (hasBodyKeys || hasQueryKeys) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_ARBITRARY_CLIENT_PAYLOAD',
        'Tentativa bloqueada de enviar parâmetros, caminhos de arquivo ou conteúdo de histórico pelo cliente no endpoint /api/lottery/sync.'
      );
      res.status(400).json({
        error:
          'Parâmetros ou payload não permitidos: o endpoint de sincronização não aceita caminhos de arquivo nem conteúdo enviado pelo cliente.',
      });
      return;
    }

    const nowMs = Date.now();
    while (syncRequestTimestamps.length > 0 && nowMs - syncRequestTimestamps[0] > rateLimitWindowMs) {
      syncRequestTimestamps.shift();
    }
    if (syncRequestTimestamps.length >= maxSyncPerWindow) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_RATE_LIMIT',
        `Limite de requisições de sincronização excedido (${maxSyncPerWindow} por ${rateLimitWindowMs}ms).`
      );
      res.setHeader('Retry-After', String(Math.ceil(rateLimitWindowMs / 1000)));
      res.status(429).json({
        error:
          'Limite de tentativas atingido para o endpoint de sincronização. Aguarde antes de tentar novamente.',
      });
      return;
    }
    syncRequestTimestamps.push(nowMs);

    if (historyStore.isSyncCurrentlyRunning()) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_CONCURRENT_EXECUTION',
        'Tentativa de execução concorrente bloqueada enquanto outra sincronização está em andamento.'
      );
      res.status(409).json({
        error: 'Sincronização já está em andamento. Execuções concorrentes não são permitidas.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length === 0) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_ANONYMOUS',
        'Tentativa de sincronização por visitante anônimo sem token de autenticação.'
      );
      res.status(401).json({
        error:
          'Não autorizado: visitantes anônimos não podem executar sincronização administrativa do histórico.',
      });
      return;
    }

    if (!syncSecurityOptions.adminTokenVerifier) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_PUBLIC_SYNC_DISABLED_OPTION_C',
        'Sincronização pública bloqueada: no modelo Opção C (Artefato JSON versionado), atualizações definitivas ocorrem exclusivamente por processo interno controlado de build/deploy.'
      );
      res.status(403).json({
        error:
          'Sincronização pública desativada (Opção C — Artefato JSON versionado): a atualização definitiva do histórico é realizada exclusivamente por processo interno controlado de build/deploy.',
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    let verification: { readonly authorized: boolean; readonly operatorEmail?: string };
    try {
      verification = await syncSecurityOptions.adminTokenVerifier(token);
    } catch {
      verification = { authorized: false };
    }

    if (!verification.authorized) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_INVALID_CREDENTIALS',
        'Token de autenticação inválido ou usuário sem privilégio administrativo.'
      );
      res.status(403).json({
        error: 'Acesso negado: credenciais sem permissão administrativa para sincronizar o histórico.',
      });
      return;
    }

    try {
      const outcome = await historyStore.runSafeIncrementalUpdate(customCaixaClient, {
        maxRetries: 3,
        timeoutMs: 10000,
        operatorId: verification.operatorEmail ?? 'VERIFIED_ADMIN',
      });
      const summaryData = historyStore.getSummaryResponse();
      res.json({
        outcome,
        summary: summaryData.summary,
        latestContest: summaryData.latestContest,
        integrityStatus: summaryData.integrityStatus,
        localIntegrityStatus: summaryData.localIntegrityStatus,
        caixaUpdateStatus: summaryData.caixaUpdateStatus,
        lastSourceVerificationAt: summaryData.lastSourceVerificationAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno durante a sincronização.';
      if (msg.includes('CONCURRENT_SYNC_IN_PROGRESS')) {
        res.status(409).json({
          error: 'Sincronização já está em andamento. Execuções concorrentes não são permitidas.',
        });
        return;
      }
      res.status(500).json({
        error: redactSensitiveStrings(msg),
      });
    }
  });

  // 5B. POST "/api/lottery/sync-caixa" — Sincronização Oficial CAIXA (do mais recente para o mais antigo)
  // Autenticado (sessão Firebase/msia_tok ou credencial administrativa), sem parâmetros de cliente (zero SSRF),
  // com rate-limit, trava de concorrência e fallback resiliente para o cache local validado.
  const syncCaixaTimestamps: number[] = [];
  app.post('/api/lottery/sync-caixa', async (req: Request, res: Response) => {
    const hasBodyKeys =
      req.body && typeof req.body === 'object' && Object.keys(req.body as object).length > 0;
    const hasQueryKeys = req.query && Object.keys(req.query).length > 0;
    if (hasBodyKeys || hasQueryKeys) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_ARBITRARY_CLIENT_PAYLOAD',
        'Tentativa bloqueada de enviar parâmetros arbitrários em /api/lottery/sync-caixa.'
      );
      res.status(400).json({
        error:
          'Parâmetros ou payload não permitidos: a sincronização oficial consulta exclusivamente a API da CAIXA.',
      });
      return;
    }

    const nowMs = Date.now();
    while (
      syncCaixaTimestamps.length > 0 &&
      nowMs - syncCaixaTimestamps[0] > rateLimitWindowMs
    ) {
      syncCaixaTimestamps.shift();
    }
    if (syncCaixaTimestamps.length >= maxSyncPerWindow) {
      historyStore.recordSyncSecurityAudit(
        'BLOCKED_RATE_LIMIT',
        `Limite de requisições excedido em /api/lottery/sync-caixa (${maxSyncPerWindow} por ${rateLimitWindowMs}ms).`
      );
      res.setHeader('Retry-After', String(Math.ceil(rateLimitWindowMs / 1000)));
      res.status(429).json({
        error: 'Muitas tentativas de sincronização com a Caixa. Aguarde alguns instantes.',
      });
      return;
    }
    syncCaixaTimestamps.push(nowMs);

    if (caixaSyncService.isSyncRunning() || historyStore.isSyncCurrentlyRunning()) {
      res.status(409).json({
        error: 'Uma sincronização oficial com a Caixa já está em andamento.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length === 0) {
      res.status(401).json({
        error:
          'Autenticação obrigatória: entre com sua conta Google/Firebase para sincronizar concursos sob demanda.',
      });
      return;
    }

    const bearerToken = authHeader.slice(7).trim();
    let authenticated = false;
    if (syncSecurityOptions.adminTokenVerifier) {
      try {
        const adminCheck = await syncSecurityOptions.adminTokenVerifier(bearerToken);
        authenticated = Boolean(adminCheck?.authorized);
      } catch {
        authenticated = false;
      }
    }

    if (!authenticated) {
      try {
        await CombinatorialAuthGuard.authenticateRequest(
          req.headers as Record<string, string | string[] | undefined>,
          syncSecurityOptions.combinatorialTokenVerifier
            ? { customVerifier: syncSecurityOptions.combinatorialTokenVerifier }
            : { firebaseIdTokenVerifier }
        );
        authenticated = true;
      } catch (authErr) {
        const authMsg =
          authErr instanceof Error ? authErr.message : 'AUTH_INVALID_TOKEN: Sessão inválida.';
        const status =
          authMsg.startsWith('SECURITY_USER_ID_SPOOFING_DETECTED:') ||
          authMsg.startsWith('AUTH_POLICY_VIOLATION:')
            ? 403
            : authMsg.startsWith('AUTH_FIREBASE_UNAVAILABLE:')
            ? 503
            : 401;
        res.status(status).json({
          error: redactSensitiveStrings(authMsg),
        });
        return;
      }
    }

    try {
      const syncResult = await caixaSyncService.syncLatestToLocalMax();
      const summaryData = historyStore.getSummaryResponse();
      res.json({
        syncResult,
        usedFallbackCache: syncResult.usedFallbackCache,
        caixaSyncStatus: caixaSyncService.getStatusSnapshot(),
        summary: summaryData.summary,
        latestContest: summaryData.latestContest,
        validatedContestsCount: summaryData.validatedContestsCount,
        lastContestNumber: summaryData.lastContestNumber,
        lastDrawDate: summaryData.lastDrawDate,
        integrityStatus: summaryData.integrityStatus,
        localIntegrityStatus: summaryData.localIntegrityStatus,
        caixaUpdateStatus: summaryData.caixaUpdateStatus,
        lastSourceVerificationAt: summaryData.lastSourceVerificationAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno durante sincronização CAIXA.';
      res.status(500).json({
        error: redactSensitiveStrings(msg),
      });
    }
  });

  // Contingência determinística: registro autenticado de concurso oficial verificado quando
  // todas as fontes externas estiverem bloqueadas pela rede do servidor.
  const registerContestTimestamps: number[] = [];
  app.post('/api/lottery/register-official-contest', async (req: Request, res: Response) => {
    const hasQueryKeys = req.query && Object.keys(req.query).length > 0;
    if (hasQueryKeys) {
      res.status(400).json({
        error: 'Parâmetros de query não são permitidos nesta rota.',
      });
      return;
    }

    const nowMs = Date.now();
    while (
      registerContestTimestamps.length > 0 &&
      nowMs - registerContestTimestamps[0] > rateLimitWindowMs
    ) {
      registerContestTimestamps.shift();
    }
    if (registerContestTimestamps.length >= maxSyncPerWindow) {
      res.setHeader('Retry-After', String(Math.ceil(rateLimitWindowMs / 1000)));
      res.status(429).json({
        error: 'Muitas tentativas de registro de concurso. Aguarde alguns instantes.',
      });
      return;
    }
    registerContestTimestamps.push(nowMs);

    if (caixaSyncService.isSyncRunning() || historyStore.isSyncCurrentlyRunning()) {
      res.status(409).json({
        error: 'Uma sincronização oficial já está em andamento. Aguarde a conclusão.',
      });
      return;
    }

    let authenticatedUserId: string;
    try {
      const identity = await CombinatorialAuthGuard.authenticateRequest(
        req.headers as Record<string, string | string[] | undefined>,
        syncSecurityOptions.combinatorialTokenVerifier
          ? { customVerifier: syncSecurityOptions.combinatorialTokenVerifier }
          : { firebaseIdTokenVerifier }
      );
      authenticatedUserId = identity.userId;
    } catch (authErr) {
      const authMsg =
        authErr instanceof Error ? authErr.message : 'AUTH_INVALID_TOKEN: Sessão inválida.';
      const status =
        authMsg.startsWith('SECURITY_USER_ID_SPOOFING_DETECTED:') ||
        authMsg.startsWith('AUTH_POLICY_VIOLATION:')
          ? 403
          : authMsg.startsWith('AUTH_FIREBASE_UNAVAILABLE:')
          ? 503
          : 401;
      res.status(status).json({
        error: redactSensitiveStrings(authMsg),
      });
      return;
    }

    const rawBody = req.body;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      res.status(400).json({
        error: 'Payload JSON inválido. Informe contestNumber, drawDate e drawnNumbers.',
      });
      return;
    }

    const bodyRecord = rawBody as Record<string, unknown>;
    const allowedKeys = new Set(['contestNumber', 'drawDate', 'drawnNumbers']);
    const unknownKeys = Object.keys(bodyRecord).filter((k) => !allowedKeys.has(k));
    if (unknownKeys.length > 0) {
      res.status(400).json({
        error: `Campos não permitidos no payload: ${unknownKeys.join(', ')}.`,
      });
      return;
    }

    const parsedContestNum =
      typeof bodyRecord.contestNumber === 'number'
        ? bodyRecord.contestNumber
        : typeof bodyRecord.contestNumber === 'string' && /^\d+$/.test(bodyRecord.contestNumber.trim())
        ? Number.parseInt(bodyRecord.contestNumber.trim(), 10)
        : NaN;

    const rawDrawDate = typeof bodyRecord.drawDate === 'string' ? bodyRecord.drawDate.trim() : '';
    const rawNumbers = Array.isArray(bodyRecord.drawnNumbers)
      ? (bodyRecord.drawnNumbers as (number | string)[])
      : [];

    const nowUtc = new Date().toISOString();
    const built = buildVerifiedManualOfficialContest({
      contestNumber: parsedContestNum,
      drawDate: rawDrawDate,
      drawnNumbers: rawNumbers,
      registeredByUserId: authenticatedUserId,
      registeredAtIso: nowUtc,
    });

    if (!built.ok) {
      res.status(400).json({
        error: built.errors.join(' '),
      });
      return;
    }

    try {
      const registered = historyStore.registerVerifiedOfficialContest(built.contest, {
        verifiedAtUtc: nowUtc,
        registeredByUserId: authenticatedUserId,
      });
      statisticalSnapshotRepo.invalidateAllSnapshots();
      caixaSyncService.notifyManualOfficialContestRegistered(registered.contest, nowUtc);
      const summaryData = historyStore.getSummaryResponse();

      res.status(201).json({
        registeredContest: registered.contest,
        message: `Concurso oficial #${registered.contest.contestNumber} (${registered.contest.drawDate}) incorporado à base ativa com validação estrita e hash SHA-256.`,
        caixaSyncStatus: caixaSyncService.getStatusSnapshot(),
        summary: summaryData.summary,
        latestContest: summaryData.latestContest,
        validatedContestsCount: summaryData.validatedContestsCount,
        lastContestNumber: summaryData.lastContestNumber,
        lastDrawDate: summaryData.lastDrawDate,
        integrityStatus: summaryData.integrityStatus,
        localIntegrityStatus: summaryData.localIntegrityStatus,
        caixaUpdateStatus: summaryData.caixaUpdateStatus,
        lastSourceVerificationAt: summaryData.lastSourceVerificationAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao registrar concurso oficial.';
      if (msg.startsWith('CONTEST_ALREADY_EXISTS:')) {
        res.status(409).json({
          error: redactSensitiveStrings(msg.replace('CONTEST_ALREADY_EXISTS: ', '')),
        });
        return;
      }
      if (msg.startsWith('CONCURRENT_SYNC_IN_PROGRESS:')) {
        res.status(409).json({
          error: redactSensitiveStrings(msg.replace('CONCURRENT_SYNC_IN_PROGRESS: ', '')),
        });
        return;
      }
      res.status(400).json({
        error: redactSensitiveStrings(msg),
      });
    }
  });

  // ============================================================================
  // FASE 4: ENDPOINTS DA API DO MOTOR ESTATÍSTICO (Seção 13)
  // ============================================================================
  const handleStatisticalRequest = (
    req: Request,
    res: Response,
    handler: (query: Record<string, unknown>) => unknown
  ) => {
    const hasBodyKeys =
      req.body && typeof req.body === 'object' && Object.keys(req.body as object).length > 0;
    if (hasBodyKeys) {
      res.status(400).json({
        error:
          'Payload não permitido: a API estatística não aceita envio de resultados históricos pelo cliente.',
      });
      return;
    }

    try {
      const queryRecord = (req.query ?? {}) as Record<string, unknown>;
      const result = handler(queryRecord);
      res.json(result);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'issues' in err) {
        const issues = (err as { issues: ReadonlyArray<{ path?: unknown[]; message?: string }> })
          .issues;
        const details = issues
          .map((i) => `${(i.path ?? []).join('.') || 'query'}: ${i.message ?? 'inválido'}`)
          .join('; ');
        res.status(400).json({
          error: `Parâmetros inválidos na consulta estatística: ${details}`,
        });
        return;
      }

      const msg = err instanceof Error ? err.message : 'Erro ao processar análise estatística.';
      if (msg.startsWith('SECURITY_REJECTED_CLIENT_HISTORY:')) {
        res.status(400).json({
          error: msg.replace('SECURITY_REJECTED_CLIENT_HISTORY: ', ''),
        });
        return;
      }

      res.status(400).json({
        error: redactSensitiveStrings(msg),
      });
    }
  };

  app.get('/api/statistics/summary', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getSummary(q));
  });

  app.get('/api/statistics/frequencies', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getFrequencies(q));
  });

  app.get('/api/statistics/delays', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getDelays(q));
  });

  app.get('/api/statistics/distributions', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getDistributions(q));
  });

  app.get('/api/statistics/sums', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getSums(q));
  });

  app.get('/api/statistics/sequences', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getSequences(q));
  });

  app.get('/api/statistics/co-occurrences', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getCoOccurrences(q));
  });

  app.get('/api/statistics/classification', (req: Request, res: Response) => {
    handleStatisticalRequest(req, res, (q) => statisticalService.getClassification(q));
  });

  app.use('/api/statistics', (_req: Request, res: Response) => {
    res.status(400).json({
      error:
        'Rota ou método estatístico não permitido. Utilize exclusivamente GET nos endpoints documentados /api/statistics/*.',
    });
  });

  // ============================================================================
  // FASE 5 / 5.1: ENDPOINTS DA API DO MOTOR COMBINATÓRIO E GERAÇÃO DE JOGOS (Seção 13 & Fase 5.1 Seção 2)
  // - Autenticação real validada no servidor via Bearer token criptográfico (CombinatorialAuthGuard)
  // - Identificador de usuário obtido EXCLUSIVAMENTE do token validado no servidor
  // - Rejeição explícita de falsificação via cabeçalho x-user-id (HTTP 403 SECURITY_USER_ID_SPOOFING_DETECTED)
  // - Validação estrita com Zod e verificação de propriedade em todas as operações
  // ============================================================================
  const resolveVerifiedCombinatorialUserId = async (req: Request): Promise<string> => {
    const identity = await CombinatorialAuthGuard.authenticateRequest(
      req.headers as Record<string, string | string[] | undefined>,
      {
        customVerifier: syncSecurityOptions.combinatorialTokenVerifier,
        firebaseIdTokenVerifier,
      }
    );
    return identity.userId;
  };

  const handleCombinatorialError = (res: Response, err: unknown) => {
    if (err && typeof err === 'object' && 'issues' in err) {
      const issues = (err as { issues: ReadonlyArray<{ path?: unknown[]; message?: string }> })
        .issues;
      const details = issues
        .map((i) => `${(i.path ?? []).join('.') || 'payload'}: ${i.message ?? 'inválido'}`)
        .join('; ');
      res.status(400).json({
        error: `Parâmetros inválidos no motor combinatório: ${details}`,
      });
      return;
    }

    const msg = err instanceof Error ? err.message : 'Erro ao processar operação combinatória.';
    if (
      msg.startsWith('AUTH_UNAUTHENTICATED:') ||
      msg.startsWith('AUTH_INVALID_TOKEN:') ||
      msg.startsWith('AUTH_TOKEN_REVOKED:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_INVALID:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_EXPIRED:')
    ) {
      res.status(401).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('AUTH_ARBITRARY_USER_ID_REJECTED:') ||
      msg.startsWith('AUTH_AMBIGUOUS_TOKEN:') ||
      msg.startsWith('INVALID_USER_ID:')
    ) {
      res.status(400).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('SECURITY_USER_ID_SPOOFING_DETECTED:') ||
      msg.startsWith('AUTH_POLICY_VIOLATION:')
    ) {
      res.status(403).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (msg.startsWith('FORBIDDEN_CROSS_USER_ACCESS:')) {
      res.status(403).json({
        error: redactSensitiveStrings(msg.replace('FORBIDDEN_CROSS_USER_ACCESS: ', '')),
      });
      return;
    }
    if (
      msg.startsWith('GENERATION_NOT_FOUND:') ||
      msg.startsWith('SAVED_GAME_NOT_FOUND:') ||
      msg.startsWith('MANUAL_DRAW_NOT_FOUND:')
    ) {
      res.status(404).json({
        error: msg,
      });
      return;
    }
    if (msg.startsWith('DUPLICATE_SAVED_GAME_BLOCKED:')) {
      res.status(409).json({
        error: msg,
      });
      return;
    }
    if (msg.startsWith('AUTH_FIREBASE_UNAVAILABLE:')) {
      res.status(503).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (msg.startsWith('MANUAL_DRAW_PERSISTENCE_TAMPERED:')) {
      res.status(500).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('HMAC_SECRET_NOT_CONFIGURED:') ||
      msg.startsWith('HMAC_SECRET_INVALID_STRENGTH:') ||
      msg.startsWith('AUTH_FIREBASE_MISCONFIGURED:')
    ) {
      res.status(500).json({
        error: 'Erro crítico de configuração criptográfica no servidor.',
      });
      return;
    }

    res.status(400).json({
      error: redactSensitiveStrings(msg),
    });
  };

  app.post('/api/combinatorial/auth/session', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;

      const rawAuthHeader = req.headers['authorization'] ?? req.headers['Authorization'];
      const authHeader = Array.isArray(rawAuthHeader) ? rawAuthHeader[0] : rawAuthHeader;
      const bearerFirebaseToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : '';

      const bodyFirebaseToken =
        typeof body.firebaseIdToken === 'string' && body.firebaseIdToken.trim().length > 0
          ? body.firebaseIdToken.trim()
          : typeof body.idToken === 'string' && body.idToken.trim().length > 0
          ? body.idToken.trim()
          : '';

      if (
        bearerFirebaseToken.length > 0 &&
        bodyFirebaseToken.length > 0 &&
        bearerFirebaseToken !== bodyFirebaseToken
      ) {
        throw new Error(
          'AUTH_AMBIGUOUS_TOKEN: Divergência entre o Firebase ID Token do cabeçalho Authorization e o do corpo da requisição.'
        );
      }

      const firebaseIdToken = bearerFirebaseToken || bodyFirebaseToken;
      if (!firebaseIdToken) {
        throw new Error(
          'AUTH_UNAUTHENTICATED: Firebase ID Token obrigatório para criar sessão autenticada. O envio de body.userId sem prova criptográfica é bloqueado.'
        );
      }

      if ('userId' in body && body.userId !== undefined) {
        throw new Error(
          'AUTH_ARBITRARY_USER_ID_REJECTED: Parâmetro body.userId não é aceito. A identidade é extraída exclusivamente da claim sub do Firebase ID Token verificado no servidor.'
        );
      }

      if (firebaseIdToken.startsWith('msia_tok.')) {
        throw new Error(
          'AUTH_INVALID_TOKEN: Para troca de sessão, envie um Firebase ID Token oficial (JWT RS256), nunca um token interno msia_tok.'
        );
      }

      const firstHeaderValue = (val: string | string[] | undefined): string | undefined =>
        Array.isArray(val) ? val[0]?.trim() : typeof val === 'string' ? val.trim() : undefined;
      const originHeader = firstHeaderValue(req.headers['origin'] ?? req.headers['Origin']);
      const refererHeader = firstHeaderValue(req.headers['referer'] ?? req.headers['Referer']);
      const hostHeader = firstHeaderValue(req.headers['x-forwarded-host'] ?? req.headers['host']);
      const protoHeader =
        firstHeaderValue(req.headers['x-forwarded-proto']) === 'http' ? 'http' : 'https';
      const requestReferer =
        originHeader ||
        refererHeader ||
        (hostHeader ? `${protoHeader}://${hostHeader}/` : undefined);

      const verifiedClaims = await firebaseIdTokenVerifier.verifyIdToken(firebaseIdToken, {
        operationType: 'SESSION_EXCHANGE',
        requestReferer,
      });
      const verifiedUid = CombinatorialAuthGuard.assertValidUserIdFormat(verifiedClaims.uid);

      const rawClientHeader = req.headers['x-user-id'] ?? req.headers['X-User-Id'];
      const clientHeaderUserId = Array.isArray(rawClientHeader)
        ? rawClientHeader[0]?.trim()
        : typeof rawClientHeader === 'string'
        ? rawClientHeader.trim()
        : undefined;
      if (
        clientHeaderUserId &&
        clientHeaderUserId.length > 0 &&
        clientHeaderUserId !== verifiedUid
      ) {
        throw new Error(
          `SECURITY_USER_ID_SPOOFING_DETECTED: Divergência entre identidade autenticada no Firebase ('${verifiedUid}') e cabeçalho x-user-id ('${clientHeaderUserId}').`
        );
      }

      const nowMs = Date.now();
      const firebaseRemainingMs = Math.max(60_000, verifiedClaims.expiresAtEpochSec * 1000 - nowMs);
      const sessionTtlMs = Math.min(24 * 60 * 60 * 1000, firebaseRemainingMs);
      const token = CombinatorialAuthGuard.issueServerSignedToken(verifiedUid, {
        issuedAtEpochMs: nowMs,
        ttlMs: sessionTtlMs,
      });

      res.json({
        userId: verifiedUid,
        token,
        tokenType: 'Bearer',
        expiresAtEpochMs: nowMs + sessionTtlMs,
        authProvider: verifiedClaims.signInProvider ?? 'firebase',
        firebaseProjectId: verifiedClaims.projectId,
      });
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.get('/api/combinatorial/config', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const summary = combinatorialService.getConfigSummary(userId, req.query.contestNumber);
      res.json(summary);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.post('/api/combinatorial/config', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const updated = combinatorialService.updateBudgetConfig(userId, body);
      res.json(updated);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.post('/api/combinatorial/generate', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = combinatorialService.generateGames(userId, body);
      res.json(result);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.get('/api/combinatorial/generations/:id', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const result = combinatorialService.getGenerationById(userId, String(req.params.id ?? ''));
      res.json(result);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  const handleListCheckedGames = async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const list = combinatorialService.listSavedGames(
        userId,
        req.query.contestNumber,
        req.query.checkAgainstContestNumber
      );
      res.json(list);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  };

  app.get('/api/combinatorial/games', handleListCheckedGames);
  app.get('/api/combinatorial/my-games', handleListCheckedGames);
  app.get('/api/combinatorial/my-games/check', handleListCheckedGames);

  app.get('/api/combinatorial/manual-draws', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const result = combinatorialService.listManualDraws(userId);
      res.json(result);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.post('/api/combinatorial/manual-draws', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const saved = combinatorialService.saveManualDraw(userId, body);
      res.status(201).json(saved);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.delete('/api/combinatorial/manual-draws/:contestNumber', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const removed = combinatorialService.deleteManualDraw(
        userId,
        String(req.params.contestNumber ?? '')
      );
      res.json(removed);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.post('/api/combinatorial/games', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const saved = combinatorialService.saveGamesFromGeneration(userId, body);
      res.status(201).json(saved);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.patch('/api/combinatorial/games/:id', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const updated = combinatorialService.updateSavedGame(
        userId,
        String(req.params.id ?? ''),
        body
      );
      res.json({ updatedGame: updated });
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.delete('/api/combinatorial/games/:id', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const deleted = combinatorialService.deleteSavedGame(userId, String(req.params.id ?? ''));
      res.json(deleted);
    } catch (err) {
      handleCombinatorialError(res, err);
    }
  });

  app.use('/api/combinatorial', (_req: Request, res: Response) => {
    res.status(400).json({
      error:
        'Rota ou método combinatório não permitido. Consulte os endpoints documentados /api/combinatorial/*.',
    });
  });

  // ============================================================================
  // FASE 6: ENDPOINTS DO MOTOR DE INTELIGÊNCIA ARTIFICIAL EXPLICATIVA (Seção 11)
  // - Validação estrita com Zod
  // - Autenticação criptográfica por token validado no servidor (CombinatorialAuthGuard)
  // - Proteção contra falsificação de x-user-id, prompt injection, rate limit e limite de custo
  // ============================================================================
  const handleAiError = (res: Response, err: unknown) => {
    if (err && typeof err === 'object' && 'issues' in err) {
      const issues = (err as { issues: ReadonlyArray<{ path?: unknown[]; message?: string }> })
        .issues;
      const details = issues
        .map((i) => `${(i.path ?? []).join('.') || 'payload'}: ${i.message ?? 'inválido'}`)
        .join('; ');
      res.status(400).json({
        error: `Parâmetros inválidos no motor de IA explicativa: ${details}`,
      });
      return;
    }

    const msg = err instanceof Error ? err.message : 'Erro ao processar explicação de IA.';
    if (
      msg.startsWith('AUTH_UNAUTHENTICATED:') ||
      msg.startsWith('AUTH_INVALID_TOKEN:') ||
      msg.startsWith('AUTH_TOKEN_REVOKED:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_INVALID:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_EXPIRED:')
    ) {
      res.status(401).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('SECURITY_USER_ID_SPOOFING_DETECTED:') ||
      msg.startsWith('FORBIDDEN_CROSS_USER_ACCESS:') ||
      msg.startsWith('AUTH_POLICY_VIOLATION:')
    ) {
      res.status(403).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('CONVERSATION_NOT_FOUND:') ||
      msg.startsWith('SAVED_GAME_NOT_FOUND:') ||
      msg.startsWith('GENERATION_NOT_FOUND:') ||
      msg.startsWith('GENERATION_GAME_NOT_FOUND:')
    ) {
      res.status(404).json({
        error: msg,
      });
      return;
    }
    if (msg.startsWith('AI_RATE_LIMIT_EXCEEDED:') || msg.startsWith('AI_COST_BUDGET_EXCEEDED:')) {
      res.status(429).json({
        error: msg,
      });
      return;
    }
    if (msg.startsWith('AI_FIRESTORE_CONCURRENCY_CONFLICT:')) {
      res.status(409).json({
        error: msg,
      });
      return;
    }
    if (
      msg.startsWith('AI_FIRESTORE_UNAVAILABLE:') ||
      msg.startsWith('AI_PERSISTENCE_TIMEOUT:') ||
      msg.startsWith('AI_FIRESTORE_PERMISSION_DENIED:') ||
      msg.startsWith('AUTH_FIREBASE_UNAVAILABLE:')
    ) {
      res.status(503).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('AI_PERSISTENCE_TAMPERED:') ||
      msg.startsWith('HMAC_SECRET_NOT_CONFIGURED:') ||
      msg.startsWith('HMAC_SECRET_INVALID_STRENGTH:') ||
      msg.startsWith('AUTH_FIREBASE_MISCONFIGURED:')
    ) {
      res.status(500).json({
        error: 'Erro crítico de integridade ou configuração criptográfica no servidor.',
      });
      return;
    }

    res.status(400).json({
      error: redactSensitiveStrings(msg),
    });
  };

  app.get('/api/ai/health', (_req: Request, res: Response) => {
    try {
      res.json(aiService.getHealth());
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/explain/number', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.explainNumber(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/explain/game', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.explainGame(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/explain/strategy', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.explainStrategyComparison(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/explain/portfolio', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.explainPortfolio(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/explain/report', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.generateReport(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const result = await aiService.chat(userId, body);
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.get('/api/ai/conversations', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const limitCheck = parsePositiveIntQueryParam(req.query.limit, 'limit');
      if (!limitCheck.ok) {
        res.status(400).json({ error: limitCheck.error });
        return;
      }
      const cursor =
        typeof req.query.cursor === 'string' && req.query.cursor.trim().length > 0
          ? req.query.cursor.trim()
          : null;
      const result = await aiService.listConversationsAsync(userId, {
        limit: limitCheck.value ?? undefined,
        cursor,
      });
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.get('/api/ai/conversations/:id', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const result = await aiService.getConversationByIdAsync(
        userId,
        String(req.params.id ?? '')
      );
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.delete('/api/ai/conversations/:id', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const result = await aiService.deleteConversationAsync(
        userId,
        String(req.params.id ?? '')
      );
      res.json(result);
    } catch (err) {
      handleAiError(res, err);
    }
  });

  app.use('/api/ai', (_req: Request, res: Response) => {
    res.status(400).json({
      error:
        'Rota ou método do motor de IA explicativa não permitido. Consulte os endpoints documentados /api/ai/*.',
    });
  });

  // ============================================================================
  // FASE 7: ENDPOINTS DO MOTOR DE SIMULAÇÕES RETROSPECTIVAS E BACKTESTING CAUSAL
  // - Protegidos pela mesma autenticação criptográfica msia_tok / Firebase (resolveVerifiedCombinatorialUserId)
  // - Isolamento rigoroso por UID autenticado (HTTP 403/404 para acesso cruzado)
  // - Zero Data Leakage e determinismo auditável
  // ============================================================================
  const handleBacktestingError = (res: Response, err: unknown) => {
    if (err && typeof err === 'object' && 'issues' in err) {
      const issues = (err as { issues: ReadonlyArray<{ path?: unknown[]; message?: string }> })
        .issues;
      const details = issues
        .map((i) => `${(i.path ?? []).join('.') || 'payload'}: ${i.message ?? 'inválido'}`)
        .join('; ');
      res.status(400).json({
        error: `Parâmetros inválidos no backtesting causal: ${details}`,
      });
      return;
    }

    const msg = err instanceof Error ? err.message : 'Erro ao executar simulação retrospectiva.';
    if (
      msg.startsWith('AUTH_UNAUTHENTICATED:') ||
      msg.startsWith('AUTH_INVALID_TOKEN:') ||
      msg.startsWith('AUTH_TOKEN_REVOKED:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_INVALID:') ||
      msg.startsWith('AUTH_FIREBASE_CERTIFICATE_EXPIRED:')
    ) {
      res.status(401).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('SECURITY_USER_ID_SPOOFING_DETECTED:') ||
      msg.startsWith('FORBIDDEN_CROSS_USER_ACCESS:') ||
      msg.startsWith('AUTH_POLICY_VIOLATION:')
    ) {
      res.status(403).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (msg.startsWith('BACKTEST_NOT_FOUND:')) {
      res.status(404).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (msg.startsWith('AUTH_FIREBASE_UNAVAILABLE:')) {
      res.status(503).json({
        error: redactSensitiveStrings(msg),
      });
      return;
    }
    if (
      msg.startsWith('BACKTEST_PERSISTENCE_TAMPERED:') ||
      msg.startsWith('HMAC_SECRET_NOT_CONFIGURED:') ||
      msg.startsWith('HMAC_SECRET_INVALID_STRENGTH:') ||
      msg.startsWith('AUTH_FIREBASE_MISCONFIGURED:')
    ) {
      res.status(500).json({
        error: 'Erro crítico de integridade ou configuração criptográfica no servidor.',
      });
      return;
    }

    res.status(400).json({
      error: redactSensitiveStrings(msg),
    });
  };

  app.post('/api/backtesting/run', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const report = backtestService.runBacktest(userId, body);
      res.status(201).json(report);
    } catch (err) {
      handleBacktestingError(res, err);
    }
  });

  app.get('/api/backtesting/history', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const limitCheck = parsePositiveIntQueryParam(req.query.limit, 'limit');
      if (!limitCheck.ok) {
        res.status(400).json({ error: limitCheck.error });
        return;
      }
      const result = backtestService.listHistory(userId, limitCheck.value ?? 20);
      res.json(result);
    } catch (err) {
      handleBacktestingError(res, err);
    }
  });

  app.get('/api/backtesting/history/:simulationId', async (req: Request, res: Response) => {
    try {
      const userId = await resolveVerifiedCombinatorialUserId(req);
      const simulationId = String(req.params.simulationId ?? '');
      const report = backtestService.getHistoryById(userId, simulationId);
      res.json(report);
    } catch (err) {
      handleBacktestingError(res, err);
    }
  });

  app.use('/api/backtesting', (_req: Request, res: Response) => {
    res.status(400).json({
      error:
        'Rota ou método de backtesting não permitido. Utilize POST /api/backtesting/run, GET /api/backtesting/history ou GET /api/backtesting/history/:simulationId.',
    });
  });

  return {
    app,
    historyStore,
    statisticalService,
    combinatorialService,
    combinatorialRepo,
    manualDrawRepo,
    aiService,
    backtestService,
    caixaSyncService,
  };
}

/**
 * Cria instância Express resiliente em Modo Degradado Seguro quando `COMBINATORIAL_AUTH_HMAC_SECRET`
 * não está configurada no ambiente publicado:
 * - Serve normalmente o frontend SPA (`dist/index.html` + assets estáticos) com CSP `frame-ancestors`.
 * - Mantém operacionais os endpoints públicos somente leitura (`/api/lottery/*` e `/api/statistics/*`).
 * - Responde HTTP 503 `DEGRADED` em `/api/health/readiness`.
 * - Mantém bloqueio estrito (*fail-closed* HTTP 503) em todas as rotas autenticadas (`/api/combinatorial/*`,
 *   `/api/ai/*`, `/api/backtesting/*` e `POST /api/lottery/sync`) sem jamais emitir tokens nem usar segredo fraco.
 */
export function createDegradedPublicExpressApp(
  reasonCode: string,
  customStore?: PersistentOfficialHistoryStoreType
): {
  readonly app: Express;
  readonly historyStore: PersistentOfficialHistoryStoreType;
  readonly caixaSyncService: CaixaOfficialSyncServiceType;
} {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const reqPath = (req.path || req.originalUrl || '').toLowerCase();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );

    const isApiPath = reqPath.startsWith('/api/');
    if (isApiPath) {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    } else {
      res.setHeader(
        'Content-Security-Policy',
        "frame-ancestors 'self' https://*.ai.studio https://aistudio.google.com"
      );
    }

    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const rawUrl = req.originalUrl || req.url || '';
    let decodedUrl = rawUrl;
    try {
      decodedUrl = decodeURIComponent(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL malformada rejeitada.' });
      return;
    }

    const lower = decodedUrl.toLowerCase();
    const isViteDevRuntime =
      process.env.NODE_ENV !== 'production' && process.env.VITEST !== 'true';
    const hasPathTraversal =
      lower.includes('..') || lower.includes('%2e') || lower.includes('\\');
    const isViteSourceModule =
      !hasPathTraversal &&
      (lower.startsWith('/src/') ||
        lower.startsWith('/@fs/') ||
        (isViteDevRuntime &&
          (lower.startsWith('/@vite/') ||
            lower.startsWith('/@id/') ||
            lower.startsWith('/@react-refresh') ||
            lower.startsWith('/node_modules/.vite/') ||
            lower.startsWith('/node_modules/vite/dist/client/'))));
    const isViteDevFirebaseModuleImport =
      !hasPathTraversal &&
      isViteDevRuntime &&
      (lower === '/firebase-applet-config.json?import' ||
        lower.startsWith('/firebase-applet-config.json?import&'));
    const blockedPatterns = [
      '..',
      '%2e',
      '\\',
      '/.env',
      'checkpoint',
      'backup.json',
      'raw_audit_log',
      'service_account',
      'credentials',
      'firestore.rules',
      'firebase-applet-config',
      'firebase-blueprint',
    ];
    const isBlockedDataOrScriptPath =
      !isViteSourceModule &&
      (lower.includes('/data/') ||
        lower.startsWith('/data') ||
        lower.includes('/scripts/') ||
        lower.startsWith('/scripts'));
    const isApiRoute = lower.startsWith('/api/');

    if (
      !isViteDevFirebaseModuleImport &&
      (isBlockedDataOrScriptPath ||
        blockedPatterns.some((pattern) => lower.includes(pattern)) ||
        (!isApiRoute &&
          !isViteSourceModule &&
          (lower.endsWith('.json') || lower.endsWith('.mjs') || lower.endsWith('.env'))))
    ) {
      res.status(403).json({
        error:
          'Acesso negado: arquivos internos, checkpoints, logs de auditoria e configurações não são expostos publicamente.',
      });
      return;
    }

    next();
  });

  const historyStore = customStore ?? new PersistentOfficialHistoryStore();
  const statisticalHistoryRepo = new HistoricalStatisticsRepository(historyStore);
  const statisticalSnapshotRepo = new StatisticalSnapshotRepository();
  const statisticalService: GetStatisticalAnalysisType = new GetStatisticalAnalysis(
    statisticalHistoryRepo,
    statisticalSnapshotRepo
  );
  const degradedCaixaSyncService = new CaixaOfficialSyncService(historyStore, {
    onSyncedNewContests: () => {
      statisticalSnapshotRepo.invalidateAllSnapshots();
    },
  });

  app.get('/api/health/readiness', (_req: Request, res: Response) => {
    const historySummary = historyStore.getSummaryResponse();
    const officialCacheHealthy =
      historySummary.validatedContestsCount >= 3080 &&
      historySummary.localIntegrityStatus === 'HEALTHY_COMPLETE';
    res.status(503).json({
      status: 'DEGRADED',
      degradedMode: true,
      degradedReason: reasonCode,
      artifactVersion: ARTIFACT_VERSION,
      checkedAtUtc: new Date().toISOString(),
      subsystems: {
        officialHistoryCache: {
          status: officialCacheHealthy ? 'HEALTHY' : 'DEGRADED',
          validatedContestsCount: historySummary.validatedContestsCount,
          expectedMinContests: 3080,
          firstContestNumber: historySummary.firstContestNumber,
          lastContestNumber: historySummary.lastContestNumber,
          lastDrawDate: historySummary.lastDrawDate,
          latestNumbers: historySummary.latestContest?.numbers ?? [],
          localIntegrityStatus: historySummary.localIntegrityStatus,
          caixaSync: degradedCaixaSyncService.getStatusSnapshot(),
        },
        hkdfKeyManager: {
          status: 'UNAVAILABLE',
          configured: false,
          hkdfDomainSeparationEnabled: true,
          isolatedDomainsCount: 5,
          previousKeysCount: 0,
        },
        aiEngine: {
          status: 'DEGRADED',
        },
        backtestingEngine: {
          status: 'DEGRADED',
          engineVersion: '7.0.0',
          zeroDataLeakageEnforced: true,
        },
      },
    });
  });

  // Endpoints públicos somente leitura da Base Oficial CAIXA
  app.get('/api/lottery/summary', (_req: Request, res: Response) => {
    res.json({
      ...historyStore.getSummaryResponse(),
      caixaSyncStatus: degradedCaixaSyncService.getStatusSnapshot(),
    });
  });

  app.get('/api/lottery/contests', (req: Request, res: Response) => {
    const rawDirection = typeof req.query.direction === 'string' ? req.query.direction : 'desc';
    if (rawDirection !== 'asc' && rawDirection !== 'desc') {
      res.status(400).json({ error: "Parâmetro 'direction' inválido: utilize 'asc' ou 'desc'." });
      return;
    }
    const pageCheck = parsePositiveIntQueryParam(req.query.page, 'page');
    const pageSizeCheck = parsePositiveIntQueryParam(req.query.pageSize, 'pageSize');
    const searchCheck = parsePositiveIntQueryParam(req.query.search, 'search');
    const minCheck = parsePositiveIntQueryParam(req.query.minContest, 'minContest');
    const maxCheck = parsePositiveIntQueryParam(req.query.maxContest, 'maxContest');
    for (const check of [pageCheck, pageSizeCheck, searchCheck, minCheck, maxCheck]) {
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
    }
    const startDateIso =
      typeof req.query.startDate === 'string' && req.query.startDate.trim().length > 0
        ? req.query.startDate.trim()
        : undefined;
    const endDateIso =
      typeof req.query.endDate === 'string' && req.query.endDate.trim().length > 0
        ? req.query.endDate.trim()
        : undefined;
    if (startDateIso && !ISO_DATE_PARAM_REGEX.test(startDateIso)) {
      res.status(400).json({ error: "Parâmetro 'startDate' inválido: formato esperado YYYY-MM-DD." });
      return;
    }
    if (endDateIso && !ISO_DATE_PARAM_REGEX.test(endDateIso)) {
      res.status(400).json({ error: "Parâmetro 'endDate' inválido: formato esperado YYYY-MM-DD." });
      return;
    }
    res.json(
      historyStore.queryValidatedContestsPaginated({
        direction: rawDirection,
        page: pageCheck.value ?? 1,
        pageSize: pageSizeCheck.value ?? 20,
        searchContestNumber: searchCheck.value ?? undefined,
        minContestNumber: minCheck.value ?? undefined,
        maxContestNumber: maxCheck.value ?? undefined,
        startDateIso,
        endDateIso,
      })
    );
  });

  app.get('/api/lottery/contests/:contestNumber', (req: Request, res: Response) => {
    const rawNum = String(req.params.contestNumber ?? '').trim();
    if (!/^\d+$/.test(rawNum)) {
      res.status(400).json({ error: 'Número de concurso inválido.' });
      return;
    }
    const contestNumber = Number.parseInt(rawNum, 10);
    const contest = historyStore.getRepository().getValidatedContestByNumber(contestNumber);
    if (!contest) {
      res.status(404).json({ error: `Concurso #${contestNumber} não encontrado na base validada.` });
      return;
    }
    res.json({ contest });
  });

  app.get('/api/lottery/reconciliation', (_req: Request, res: Response) => {
    res.json(historyStore.getReconciliationResponse());
  });

  const handleDegradedStat = (
    req: Request,
    res: Response,
    handler: (q: Record<string, unknown>) => unknown
  ) => {
    try {
      res.json(handler((req.query ?? {}) as Record<string, unknown>));
    } catch (err) {
      res.status(400).json({
        error: redactSensitiveStrings(
          err instanceof Error ? err.message : 'Erro ao processar análise estatística.'
        ),
      });
    }
  };

  app.get('/api/statistics/summary', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getSummary(q))
  );
  app.get('/api/statistics/frequencies', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getFrequencies(q))
  );
  app.get('/api/statistics/delays', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getDelays(q))
  );
  app.get('/api/statistics/distributions', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getDistributions(q))
  );
  app.get('/api/statistics/sums', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getSums(q))
  );
  app.get('/api/statistics/sequences', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getSequences(q))
  );
  app.get('/api/statistics/co-occurrences', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getCoOccurrences(q))
  );
  app.get('/api/statistics/classification', (req, res) =>
    handleDegradedStat(req, res, (q) => statisticalService.getClassification(q))
  );

  const respondDegradedFailClosed = (_req: Request, res: Response) => {
    res.status(503).json({
      error:
        'Serviço autenticado temporariamente indisponível: configure a variável segura COMBINATORIAL_AUTH_HMAC_SECRET no ambiente de publicação.',
      degradedMode: true,
      degradedReason: reasonCode,
    });
  };

  app.all('/api/lottery/sync', respondDegradedFailClosed);
  app.all('/api/lottery/sync-caixa', respondDegradedFailClosed);
  app.all('/api/lottery/register-official-contest', respondDegradedFailClosed);
  app.use('/api/combinatorial', respondDegradedFailClosed);
  app.use('/api/ai', respondDegradedFailClosed);
  app.use('/api/backtesting', respondDegradedFailClosed);

  return { app, historyStore, caixaSyncService: degradedCaixaSyncService };
}

function resolveWritableRuntimeOverlayPath(): string {
  const basePrimaryPath = PersistentOfficialHistoryStore.resolveDefaultPrimaryFilePath();
  const preferredPath = path.join(
    path.dirname(basePrimaryPath),
    'official_caixa_runtime_overlay.json'
  );
  try {
    fs.accessSync(path.dirname(preferredPath), fs.constants.W_OK);
    return preferredPath;
  } catch {
    return path.join(os.tmpdir(), 'megasena_official_caixa_runtime_overlay.json');
  }
}

async function startServer() {
  let app: Express;
  let historyStore: PersistentOfficialHistoryStoreType;
  let caixaSyncService: CaixaOfficialSyncServiceType;

  const isUnderTestRunner =
    Boolean(process.env.VITEST_WORKER_ID) ||
    Boolean(process.env.VITEST_POOL_ID) ||
    process.env.DISABLE_STARTUP_CAIXA_SYNC === 'true';

  const runtimeStore = isUnderTestRunner
    ? undefined
    : new PersistentOfficialHistoryStore({
        runtimeOverlayFilePath: resolveWritableRuntimeOverlayPath(),
      });

  try {
    const initialized = createLotteryExpressApp(runtimeStore);
    app = initialized.app;
    historyStore = initialized.historyStore;
    caixaSyncService = initialized.caixaSyncService;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'HMAC_SECRET_NOT_CONFIGURED';
    const isHmacConfigError =
      msg.startsWith('HMAC_SECRET_NOT_CONFIGURED') ||
      msg.startsWith('HMAC_SECRET_INVALID_STRENGTH');

    if (!isHmacConfigError) {
      throw err;
    }

    const reasonCode = msg.split(':')[0] || 'HMAC_SECRET_NOT_CONFIGURED';
    console.warn(
      `[Server] Iniciando em modo degradado seguro (${reasonCode}): frontend estático, histórico oficial e estatísticas ativos; rotas autenticadas permanecem bloqueadas (HTTP 503) até configurar COMBINATORIAL_AUTH_HMAC_SECRET.`
    );
    const degraded = createDegradedPublicExpressApp(reasonCode, runtimeStore);
    app = degraded.app;
    historyStore = degraded.historyStore;
    caixaSyncService = degraded.caixaSyncService;
  }

  const summary = historyStore.getSummaryResponse();
  console.log(
    `[Backend 3.1.3] PersistentOfficialHistoryStore initialized with ${summary.validatedContestsCount} validated official contests (#${summary.firstContestNumber} to #${summary.lastContestNumber}) from ${historyStore.getResolvedPrimaryFilePath()}. LocalIntegrity: ${summary.localIntegrityStatus}, CaixaStatus: ${summary.caixaUpdateStatus}.`
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const serverDir = path.dirname(fileURLToPath(import.meta.url));
    const nestedDistPath = path.join(serverDir, 'dist');
    const distPath = fs.existsSync(path.join(nestedDistPath, 'index.html'))
      ? nestedDistPath
      : serverDir;
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get('*all', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Mega Sena Inteligente AI running on http://0.0.0.0:${PORT}`);

    // Sincronização incremental automática não bloqueante no arranque (do mais recente para o mais antigo)
    if (!isUnderTestRunner) {
      void caixaSyncService.syncLatestToLocalMax().then((res) => {
        console.log(
          JSON.stringify({
            event: 'startup_caixa_official_sync',
            status: res.status,
            sourceProvider: res.sourceProvider,
            usedFallbackCache: res.usedFallbackCache,
            previousLastContestNumber: res.previousLastContestNumber,
            currentLastContestNumber: res.currentLastContestNumber,
            newlyImportedCount: res.newlyImportedCount,
            fallbackReason: res.fallbackReason,
          })
        );
      });

      // Atualização periódica controlada (a cada 6h) sem reter o event loop em shutdown
      const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
      const periodicTimer = setInterval(() => {
        void caixaSyncService.syncLatestToLocalMax().catch(() => undefined);
      }, SIX_HOURS_MS);
      periodicTimer.unref();
    }
  });
}

if (process.env.VITEST !== 'true') {
  startServer();
}
