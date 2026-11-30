/**
 * MÓDULO 8: SECURITY — Auditor Programático de Prontidão Pré-Produção (Fase 8)
 * Identificador: MEGASENA_FASE_8_PRODUCTION_READINESS_AUDITOR_V1
 *
 * Valida programaticamente (fail-closed):
 * 1. Presença, comprimento mínimo, ausência de padrões fracos e entropia de `COMBINATORIAL_AUTH_HMAC_SECRET`.
 * 2. Integridade SHA-256 exata dos 10 artefatos congelados do repositório.
 * 3. Ausência de segredos hardcoded, fallbacks anônimos (`local-default-user`) em runtime ou gravação
 *    de tokens de sessão em armazenamento persistente do navegador (`localStorage`/`sessionStorage`).
 * 4. Configuração explícita e não vazia de `MIGRATION_ADMIN_UIDS` quando `NODE_ENV === 'production'`.
 *
 * Nunca inclui valores de segredos ou tokens em relatórios, logs ou mensagens de erro.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ServerHmacKeyManager } from './ServerHmacKeyManager';

export interface FrozenArtifactSpec {
  readonly relativePath: string;
  readonly expectedSha256: string;
}

export const FROZEN_ARTIFACT_SHA256_MANIFEST: readonly FrozenArtifactSpec[] = Object.freeze([
  {
    relativePath: 'data/official_caixa_contests_cache.json',
    expectedSha256: 'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a',
  },
  {
    relativePath: 'data/official_caixa_contests_cache.backup.json',
    expectedSha256: 'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a',
  },
  {
    relativePath: 'src/domain/statistics/StatisticalEngine.ts',
    expectedSha256: 'f3472360a658af669ab448483f57e848b9e335d3053b1be12f0247c0310e8028',
  },
  {
    relativePath: 'src/domain/statistics/StatisticalClassifier.ts',
    expectedSha256: '8bc790dbd220ad954b02c1daf5906507be47fb735954e7879064462c3250c994',
  },
  {
    relativePath: 'src/domain/combinatorial/CombinatorialGameEngine.ts',
    expectedSha256: '9274a6fe31153d326f12bccad997537a1279c75d02efe5cc6d3bc431b83c3398',
  },
  {
    relativePath: 'firestore.rules',
    expectedSha256: 'a128a1b03a3850f9ad949425664d0be7984a8bebcc61c8d2dababffeb6560d8d',
  },
  {
    relativePath: 'firebase.json',
    expectedSha256: '31ff3407b35f62d2abd8b1829a76803e93745f03a33181326b3356e310ce2691',
  },
  {
    relativePath: 'scripts/packageProductionArtifact.mjs',
    expectedSha256: '3a1f9ccc56c60fda1f9503b867367beeb46491f322dd8db5e557760124653e2f',
  },
  {
    relativePath: 'src/phase3_1_3.test.ts',
    expectedSha256: 'a65541acf631c28a491e183d53f1f610fdc827006cb0cfc6bda3ef1dc9e502ab',
  },
  {
    relativePath: 'package.json',
    expectedSha256: 'b98c72229624750e1d36e1dccd3706b58f7ea5796e66110ad99949d3cdc4538d',
  },
]);

export interface ReadinessCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly code: string;
  readonly message: string;
}

export interface FrozenArtifactAuditResult {
  readonly relativePath: string;
  readonly expectedSha256: string;
  readonly actualSha256: string | null;
  readonly matched: boolean;
}

export interface SourceSecurityFinding {
  readonly file: string;
  readonly rule: string;
  readonly detail: string;
}

export interface ProductionReadinessAuditReport {
  readonly auditedAtUtc: string;
  readonly passed: boolean;
  readonly verdict: 'PRODUCTION_READY_CANDIDATE' | 'BLOCKED_FAIL_CLOSED';
  readonly nodeEnv: string;
  readonly checks: readonly ReadinessCheckItem[];
  readonly frozenArtifacts: readonly FrozenArtifactAuditResult[];
  readonly sourceFindings: readonly SourceSecurityFinding[];
  readonly failureCodes: readonly string[];
}

export interface ProductionReadinessAuditOptions {
  readonly rootDir?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly frozenArtifactsManifest?: readonly FrozenArtifactSpec[];
  readonly skipSourceScan?: boolean;
}

const SOURCE_FILE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs']);

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function collectRuntimeSourceFiles(rootDir: string): string[] {
  const collected: string[] = [];
  const serverFile = path.resolve(rootDir, 'server.ts');
  if (fs.existsSync(serverFile)) {
    collected.push(serverFile);
  }

  const srcDir = path.resolve(rootDir, 'src');
  if (!fs.existsSync(srcDir)) {
    return collected;
  }

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'testing' || entry.name === '__tests__' || entry.name === 'node_modules') {
          continue;
        }
        walk(fullPath);
        continue;
      }

      const ext = path.extname(entry.name);
      if (!SOURCE_FILE_EXTENSIONS.has(ext)) {
        continue;
      }
      if (
        entry.name.endsWith('.test.ts') ||
        entry.name.endsWith('.test.tsx') ||
        entry.name.endsWith('.spec.ts') ||
        entry.name === 'ProductionReadinessAuditor.ts'
      ) {
        continue;
      }
      collected.push(fullPath);
    }
  };

  walk(srcDir);
  return collected;
}

function stripLineAndBlockComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function scanRuntimeSourcesForSecurityViolations(rootDir: string): SourceSecurityFinding[] {
  const findings: SourceSecurityFinding[] = [];
  const files = collectRuntimeSourceFiles(rootDir);

  const hardcodedPrivateSecretPatterns: readonly { readonly rule: string; readonly regex: RegExp }[] = [
    { rule: 'HARDCODED_PRIVATE_KEY', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { rule: 'HARDCODED_OPENAI_OR_STRIPE_KEY', regex: /\b(?:sk-live-|sk_live_|sk-proj-|ghp_[A-Za-z0-9]{20,})\b/ },
    { rule: 'HARDCODED_LEGACY_HMAC_FALLBACK', regex: /['"`]msia-phase(?:5-1|6)-server-only['"`]/ },
  ];

  // Detecta atribuição ou fallback ativo usando `local-default-user` (ignora comparações === / !== de rejeição)
  const activeAnonymousFallbackRegex =
    /(?:\?\?|\|\||(?<![=!<>])=(?!=))\s*['"`]local-default-user['"`]|return\s+['"`]local-default-user['"`]/;

  // Detecta gravação de tokens/sessão em localStorage ou sessionStorage
  const persistentBrowserTokenStorageRegex =
    /(?:localStorage|sessionStorage)\.setItem\s*\([^)]*(?:msia_tok|token|jwt|session|auth|bearer)/i;

  for (const fullPath of files) {
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    const rawContent = fs.readFileSync(fullPath, 'utf8');
    const codeOnly = stripLineAndBlockComments(rawContent);

    // ServerHmacKeyManager mantém lista explícita de fragmentos proibidos para rejeição — não sinalizar sua blocklist
    if (relPath !== 'src/security/ServerHmacKeyManager.ts') {
      for (const pattern of hardcodedPrivateSecretPatterns) {
        if (pattern.regex.test(codeOnly)) {
          findings.push({
            file: relPath,
            rule: pattern.rule,
            detail: 'Padrão de segredo privado hardcoded detectado no código-fonte de runtime.',
          });
        }
      }
    }

    if (activeAnonymousFallbackRegex.test(codeOnly)) {
      findings.push({
        file: relPath,
        rule: 'ANONYMOUS_USER_FALLBACK_DETECTED',
        detail: "Fallback anônimo 'local-default-user' detectado em fluxo de runtime.",
      });
    }

    if (persistentBrowserTokenStorageRegex.test(codeOnly)) {
      findings.push({
        file: relPath,
        rule: 'PERSISTENT_BROWSER_TOKEN_STORAGE',
        detail: 'Gravação de token/sessão em localStorage/sessionStorage é proibida.',
      });
    }
  }

  return findings;
}

export class ProductionReadinessAuditor {
  public static audit(
    options: ProductionReadinessAuditOptions = {}
  ): ProductionReadinessAuditReport {
    const rootDir = path.resolve(options.rootDir ?? process.cwd());
    const env = options.env ?? process.env;
    const nodeEnv = String(env.NODE_ENV ?? 'development').trim() || 'development';
    const manifest = options.frozenArtifactsManifest ?? FROZEN_ARTIFACT_SHA256_MANIFEST;

    const checks: ReadinessCheckItem[] = [];
    const failureCodes: string[] = [];

    // 1. Validação de presença e entropia de COMBINATORIAL_AUTH_HMAC_SECRET
    const rawHmacSecret = env[ServerHmacKeyManager.ENV_ACTIVE_SECRET];
    try {
      ServerHmacKeyManager.assertValidHmacSecret(rawHmacSecret, 'ACTIVE');
      checks.push({
        id: 'HMAC_SECRET_ENTROPY',
        passed: true,
        code: 'HMAC_SECRET_VERIFIED',
        message: 'COMBINATORIAL_AUTH_HMAC_SECRET presente e validado quanto a comprimento e entropia mínima.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'HMAC_SECRET_INVALID';
      const code = msg.split(':')[0]?.trim() || 'HMAC_SECRET_INVALID';
      failureCodes.push(code);
      checks.push({
        id: 'HMAC_SECRET_ENTROPY',
        passed: false,
        code,
        message: 'COMBINATORIAL_AUTH_HMAC_SECRET ausente, curto ou abaixo do limiar criptográfico mínimo.',
      });
    }

    // 2. Validação SHA-256 dos 10 artefatos congelados
    const frozenArtifacts: FrozenArtifactAuditResult[] = [];
    let allFrozenMatched = true;
    for (const item of manifest) {
      const resolvedPath = path.resolve(rootDir, item.relativePath);
      const isInsideRoot =
        resolvedPath === rootDir || resolvedPath.startsWith(rootDir + path.sep);

      if (!isInsideRoot || !fs.existsSync(resolvedPath)) {
        allFrozenMatched = false;
        frozenArtifacts.push({
          relativePath: item.relativePath,
          expectedSha256: item.expectedSha256,
          actualSha256: null,
          matched: false,
        });
        continue;
      }

      const actualSha256 = computeFileSha256(resolvedPath);
      const matched = actualSha256 === item.expectedSha256;
      if (!matched) {
        allFrozenMatched = false;
      }
      frozenArtifacts.push({
        relativePath: item.relativePath,
        expectedSha256: item.expectedSha256,
        actualSha256,
        matched,
      });
    }

    if (allFrozenMatched) {
      checks.push({
        id: 'FROZEN_ARTIFACTS_SHA256',
        passed: true,
        code: 'FROZEN_ARTIFACTS_INTACT',
        message: `Todos os ${manifest.length} artefatos congelados conferem exatamente com os hashes SHA-256 esperados.`,
      });
    } else {
      const code = 'FROZEN_ARTIFACT_HASH_MISMATCH';
      failureCodes.push(code);
      checks.push({
        id: 'FROZEN_ARTIFACTS_SHA256',
        passed: false,
        code,
        message: 'Um ou mais artefatos congelados apresentam hash SHA-256 divergente ou estão ausentes.',
      });
    }

    // 3. Varredura estática de segredos hardcoded, fallback anônimo e persistência de tokens no navegador
    const sourceFindings = options.skipSourceScan
      ? []
      : scanRuntimeSourcesForSecurityViolations(rootDir);

    if (sourceFindings.length === 0) {
      checks.push({
        id: 'SOURCE_SECURITY_HYGIENE',
        passed: true,
        code: 'SOURCE_SECURITY_CLEAN',
        message:
          'Nenhum segredo hardcoded, fallback local-default-user ativo ou gravação de tokens em localStorage/sessionStorage encontrado.',
      });
    } else {
      const code = 'SOURCE_SECURITY_VIOLATION';
      failureCodes.push(code);
      checks.push({
        id: 'SOURCE_SECURITY_HYGIENE',
        passed: false,
        code,
        message: `Detectadas ${sourceFindings.length} violações de higiene de segurança no código-fonte de runtime.`,
      });
    }

    // 4. Configuração explícita de MIGRATION_ADMIN_UIDS quando NODE_ENV === 'production'
    const rawMigrationAdminUids = String(env.MIGRATION_ADMIN_UIDS ?? '').trim();
    const parsedAdminUids = rawMigrationAdminUids
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (nodeEnv === 'production' && parsedAdminUids.length === 0) {
      const code = 'MIGRATION_ADMIN_UIDS_MISSING_IN_PRODUCTION';
      failureCodes.push(code);
      checks.push({
        id: 'PRODUCTION_MIGRATION_ADMIN_UIDS',
        passed: false,
        code,
        message:
          'MIGRATION_ADMIN_UIDS deve ser configurada explicitamente e não vazia quando NODE_ENV === "production".',
      });
    } else {
      checks.push({
        id: 'PRODUCTION_MIGRATION_ADMIN_UIDS',
        passed: true,
        code:
          nodeEnv === 'production'
            ? 'MIGRATION_ADMIN_UIDS_CONFIGURED'
            : 'NON_PRODUCTION_ENV_VERIFIED',
        message:
          nodeEnv === 'production'
            ? `MIGRATION_ADMIN_UIDS configurada explicitamente (${parsedAdminUids.length} UID(s) autorizado(s)).`
            : `Ambiente '${nodeEnv}' verificado; MIGRATION_ADMIN_UIDS será exigida obrigatoriamente em NODE_ENV=production.`,
      });
    }

    const passed = failureCodes.length === 0;
    return {
      auditedAtUtc: new Date().toISOString(),
      passed,
      verdict: passed ? 'PRODUCTION_READY_CANDIDATE' : 'BLOCKED_FAIL_CLOSED',
      nodeEnv,
      checks: Object.freeze(checks),
      frozenArtifacts: Object.freeze(frozenArtifacts),
      sourceFindings: Object.freeze(sourceFindings),
      failureCodes: Object.freeze(failureCodes),
    };
  }

  public static assertProductionReady(
    options: ProductionReadinessAuditOptions = {}
  ): ProductionReadinessAuditReport {
    const report = ProductionReadinessAuditor.audit(options);
    if (!report.passed) {
      throw new Error(
        `PRODUCTION_READINESS_FAILED (${report.failureCodes.join(', ')}): Auditoria pré-produção reprovada em modo fail-closed.`
      );
    }
    return report;
  }
}
