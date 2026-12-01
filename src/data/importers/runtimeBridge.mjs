import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const compiledBundleCandidates = [
  path.resolve(currentDir, '../../../dist/backend-core.mjs'),
  path.resolve(currentDir, 'backend-core.mjs'),
];

const hasTypeScriptLoader =
  Boolean(globalThis.__vitest_worker__) ||
  Boolean(process.env.TSX_TSCONFIG_PATH) ||
  process.execArgv.some((arg) => arg.includes('tsx') || arg.includes('vitest'));

let resolvedModuleUrl = new URL('./PersistentOfficialHistoryStore.ts', import.meta.url).href;

if (!hasTypeScriptLoader) {
  for (const candidate of compiledBundleCandidates) {
    if (fs.existsSync(candidate)) {
      resolvedModuleUrl = pathToFileURL(candidate).href;
      break;
    }
  }
}

const loaded = await import(resolvedModuleUrl);

export const PersistentOfficialHistoryStore = loaded.PersistentOfficialHistoryStore;
export const redactSensitiveStrings = loaded.redactSensitiveStrings;
export const GetStatisticalAnalysis = loaded.GetStatisticalAnalysis;
export const HistoricalStatisticsRepository = loaded.HistoricalStatisticsRepository;
export const StatisticalSnapshotRepository = loaded.StatisticalSnapshotRepository;
export const StatisticalEngine = loaded.StatisticalEngine;
export const GameGenerationService = loaded.GameGenerationService;
export const CombinatorialAuthGuard = loaded.CombinatorialAuthGuard;
export const CombinatorialPersistenceRepository = loaded.CombinatorialPersistenceRepository;
export const ManualDrawPersistenceRepository = loaded.ManualDrawPersistenceRepository;
export const CombinatorialGameEngine = loaded.CombinatorialGameEngine;
export const AiExplanationService = loaded.AiExplanationService;
export const ExplainableAiEngine = loaded.ExplainableAiEngine;
export const AiProviderAdapter = loaded.AiProviderAdapter;
export const AiAuditRepository = loaded.AiAuditRepository;
export const FirestoreAiAuditRepository = loaded.FirestoreAiAuditRepository;
export const CloudFirestoreRestTransport = loaded.CloudFirestoreRestTransport;
export const AiPersistenceMigrationService = loaded.AiPersistenceMigrationService;
export const FirestoreHmacRotationService = loaded.FirestoreHmacRotationService;
export const ServerHmacKeyManager = loaded.ServerHmacKeyManager;
export const FirebaseIdTokenVerifier = loaded.FirebaseIdTokenVerifier;
export const WalkForwardBacktestEngine = loaded.WalkForwardBacktestEngine;
export const BacktestHistoryRepository = loaded.BacktestHistoryRepository;
export const BacktestService = loaded.BacktestService;
export const ProductionReadinessAuditor = loaded.ProductionReadinessAuditor;
export const FROZEN_ARTIFACT_SHA256_MANIFEST = loaded.FROZEN_ARTIFACT_SHA256_MANIFEST;
export const CaixaOfficialSyncService = loaded.CaixaOfficialSyncService;
export const OFFICIAL_CAIXA_MEGASENA_API_URL = loaded.OFFICIAL_CAIXA_MEGASENA_API_URL;
export const SECONDARY_LOTERIASCAIXA_API_URL = loaded.SECONDARY_LOTERIASCAIXA_API_URL;
export const TERTIARY_GUIDI_API_URL = loaded.TERTIARY_GUIDI_API_URL;
export const validateCaixaContestPayload = loaded.validateCaixaContestPayload;
export const buildVerifiedManualOfficialContest = loaded.buildVerifiedManualOfficialContest;
