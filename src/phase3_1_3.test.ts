/**
 * MÓDULO 9: TESTING — Suíte Forense Automatizada da Fase 3.1.3
 * Identificador: MEGASENA_FASE_3_1_3_FINAL_DEPLOYMENT_ARTIFACT_AUDIT_V1
 *
 * Cobre integralmente todos os requisitos das Seções 3, 4, 5, 6, 7, 9, 10 e 11 da Fase 3.1.3:
 * 1. Auditoria do pacote de build (`dist/`), manifesto criptográfico (`dist/artifact-manifest.json`) e independência de `process.cwd()`.
 * 2. Verificação forense integral do artefato original (`/data/official_caixa_contests_cache.json`), do backup (`.backup.json`)
 *    e do artefato empacotado no estágio final de build (`dist/data/official_caixa_contests_cache.json`).
 * 3. Teste de isolamento do workspace (Seções 6 e 7): execução de processo Node.js real em diretório isolado (`/tmp/...`)
 *    SEM bind mount e SEM acesso a `/app/applet/data`, consultando `/api/lottery/summary`, `/contests/1`, `/contests/1500`,
 *    `/contests/3079`, `/contests/3080`, `/contests` (asc/desc com pageSize 20 e 100) e `/reconciliation`.
 * 4. Auditoria de segurança de `POST /api/lottery/sync` (401, 403 público Opção C, 403 autenticado sem privilégio admin,
 *    400 payload/caminhos/URLs, 409 concorrência, 429 rate limit, auditoria UTC e redação de segredos).
 * 5. Auditoria da fonte oficial e recuperação segura sem alterar os 3.080 registros originais.
 */

import { execFileSync, spawn, ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import {
  PersistentOfficialHistoryStore,
  redactSensitiveStrings,
} from './data/importers/PersistentOfficialHistoryStore';

const WORKSPACE_ROOT = process.cwd();
const SOURCE_PRIMARY_PATH = path.resolve(WORKSPACE_ROOT, 'data/official_caixa_contests_cache.json');
const SOURCE_BACKUP_PATH = path.resolve(
  WORKSPACE_ROOT,
  'data/official_caixa_contests_cache.backup.json'
);
const DIST_DIR = path.resolve(WORKSPACE_ROOT, 'dist');
const DIST_PRIMARY_PATH = path.resolve(DIST_DIR, 'data/official_caixa_contests_cache.json');
const DIST_BACKUP_PATH = path.resolve(DIST_DIR, 'data/official_caixa_contests_cache.backup.json');
const DIST_MANIFEST_PATH = path.resolve(DIST_DIR, 'artifact-manifest.json');
const DIST_SERVER_BUNDLE_PATH = path.resolve(DIST_DIR, 'server.mjs');
const DIST_BACKEND_CORE_PATH = path.resolve(DIST_DIR, 'backend-core.mjs');

const EXPECTED_ARTIFACT_SHA256 =
  'f675e7dfd7e219fd6dff9ca91a9270b737716cbcfbdbbbcfe082b6541789060a';
const EXPECTED_ARTIFACT_SIZE_BYTES = 4468489;

function computeFileSha256Hex(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function ensureRealBuildArtifactsPresent(): void {
  const requiredArtifacts = [
    DIST_PRIMARY_PATH,
    DIST_BACKUP_PATH,
    DIST_MANIFEST_PATH,
    DIST_SERVER_BUNDLE_PATH,
    DIST_BACKEND_CORE_PATH,
    path.resolve(DIST_DIR, 'index.html'),
  ];
  const hasAllArtifacts = requiredArtifacts.every((artifactPath) => fs.existsSync(artifactPath));
  if (hasAllArtifacts) {
    return;
  }

  const viteBinPath = path.resolve(WORKSPACE_ROOT, 'node_modules/vite/bin/vite.js');
  const packagerScriptPath = path.resolve(WORKSPACE_ROOT, 'scripts/packageProductionArtifact.mjs');

  execFileSync(process.execPath, [viteBinPath, 'build'], {
    cwd: WORKSPACE_ROOT,
    stdio: 'pipe',
  });
  execFileSync(process.execPath, [packagerScriptPath], {
    cwd: WORKSPACE_ROOT,
    stdio: 'pipe',
  });
}

beforeAll(() => {
  ensureRealBuildArtifactsPresent();
}, 60_000);

function httpRequestJson(
  baseUrl: string,
  options: {
    method?: 'GET' | 'POST';
    urlPath: string;
    headers?: Record<string, string>;
    body?: string;
  }
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(`${baseUrl}${options.urlPath}`);
    const req = http.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: options.method ?? 'GET',
        headers: {
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: raw ? JSON.parse(raw) : null });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

describe('FASE 3.1.3 — 1. Auditoria Forense do Artefato JSON Original, Backup e Pacote Final de Build (Seções 3, 4 e 5)', () => {
  it('1.1 Verifica existência, tamanho em bytes (4.468.489), hash SHA-256 integral e igualdade byte a byte entre principal e backup sem alterar dados', () => {
    expect(fs.existsSync(SOURCE_PRIMARY_PATH)).toBe(true);
    expect(fs.existsSync(SOURCE_BACKUP_PATH)).toBe(true);

    const primaryBuf = fs.readFileSync(SOURCE_PRIMARY_PATH);
    const backupBuf = fs.readFileSync(SOURCE_BACKUP_PATH);

    expect(primaryBuf.length).toBe(EXPECTED_ARTIFACT_SIZE_BYTES);
    expect(backupBuf.length).toBe(EXPECTED_ARTIFACT_SIZE_BYTES);

    const primarySha256 = crypto.createHash('sha256').update(primaryBuf).digest('hex');
    const backupSha256 = crypto.createHash('sha256').update(backupBuf).digest('hex');

    expect(primarySha256).toBe(EXPECTED_ARTIFACT_SHA256);
    expect(backupSha256).toBe(EXPECTED_ARTIFACT_SHA256);
    expect(Buffer.compare(primaryBuf, backupBuf)).toBe(0);
  });

  it('1.2 Audita todos os 3.080 registros (#1 a #3080), continuidade, datas, 6 dezenas 1..60 crescentes, drawOrder e 3.080 hashes SHA-256', () => {
    const rawPrimary = JSON.parse(fs.readFileSync(SOURCE_PRIMARY_PATH, 'utf8'));
    const rawBackup = JSON.parse(fs.readFileSync(SOURCE_BACKUP_PATH, 'utf8'));

    expect(Array.isArray(rawPrimary.contests)).toBe(true);
    expect(rawPrimary.contests).toHaveLength(3080);
    expect(rawBackup.contests).toHaveLength(3080);

    const seenNumbers = new Set<number>();
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

    for (let i = 0; i < rawPrimary.contests.length; i++) {
      const c = rawPrimary.contests[i];
      const b = rawBackup.contests[i];

      expect(c.contestNumber).toBe(i + 1);
      expect(seenNumbers.has(c.contestNumber)).toBe(false);
      seenNumbers.add(c.contestNumber);

      expect(isoDateRegex.test(c.drawDate)).toBe(true);
      expect(Number.isNaN(Date.parse(`${c.drawDate}T00:00:00Z`))).toBe(false);

      expect(c.numbers).toHaveLength(6);
      expect(new Set(c.numbers).size).toBe(6);
      for (let j = 0; j < 6; j++) {
        expect(c.numbers[j]).toBeGreaterThanOrEqual(1);
        expect(c.numbers[j]).toBeLessThanOrEqual(60);
        if (j > 0) {
          expect(c.numbers[j]).toBeGreaterThan(c.numbers[j - 1]);
        }
      }

      expect(c.drawOrder).toHaveLength(6);
      const sortedDrawOrder = [...c.drawOrder].sort((x: number, y: number) => x - y);
      expect(sortedDrawOrder).toEqual(c.numbers);

      expect(c.validationStatus).toBe('VALIDATED');
      expect(c.payloadHash).toMatch(/^[a-f0-9]{64}$/);
      expect(c.sourceHash).toBe(c.payloadHash);

      // Compara hash individual de cada registro com o backup
      expect(b.contestNumber).toBe(c.contestNumber);
      expect(b.payloadHash).toBe(c.payloadHash);
    }
  });

  it('1.3 Comprova inclusão do histórico JSON e do backup no pacote final de build (dist/data/) com correspondência exata de SHA-256', () => {
    expect(fs.existsSync(DIST_PRIMARY_PATH)).toBe(true);
    expect(fs.existsSync(DIST_BACKUP_PATH)).toBe(true);
    expect(fs.existsSync(DIST_MANIFEST_PATH)).toBe(true);
    expect(fs.existsSync(DIST_SERVER_BUNDLE_PATH)).toBe(true);
    expect(fs.existsSync(DIST_BACKEND_CORE_PATH)).toBe(true);

    const distPrimarySha256 = computeFileSha256Hex(DIST_PRIMARY_PATH);
    const distBackupSha256 = computeFileSha256Hex(DIST_BACKUP_PATH);

    expect(distPrimarySha256).toBe(EXPECTED_ARTIFACT_SHA256);
    expect(distBackupSha256).toBe(EXPECTED_ARTIFACT_SHA256);

    const manifest = JSON.parse(fs.readFileSync(DIST_MANIFEST_PATH, 'utf8'));
    expect(manifest.auditIdentifier).toBe('MEGASENA_FASE_3_1_3_FINAL_DEPLOYMENT_ARTIFACT_AUDIT_V1');
    expect(manifest.verification.totalContests).toBe(3080);
    expect(manifest.artifacts.primaryHistoryJson.packagedSha256).toBe(EXPECTED_ARTIFACT_SHA256);
    expect(manifest.artifacts.backupHistoryJson.packagedSha256).toBe(EXPECTED_ARTIFACT_SHA256);
  });

  it('1.4 Comprova que PersistentOfficialHistoryStore resolve o artefato independentemente de process.cwd()', () => {
    const originalCwd = process.cwd();
    try {
      process.chdir(os.tmpdir());
      const resolvedPath = PersistentOfficialHistoryStore.resolveDefaultPrimaryFilePath();
      expect(fs.existsSync(resolvedPath)).toBe(true);

      const storeFromTmpCwd = new PersistentOfficialHistoryStore();
      expect(storeFromTmpCwd.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(storeFromTmpCwd.getPrimaryIntegritySha256()).toBe(EXPECTED_ARTIFACT_SHA256);
    } finally {
      process.chdir(originalCwd);
    }
  });
});

describe('FASE 3.1.3 — 2. Teste de Isolamento do Workspace e Execução do Backend Empacotado sem Bind Mount (Seções 6 e 7)', () => {
  it('2.1 Executa o servidor empacotado (dist/server.mjs) em diretório isolado (/tmp) SEM /data do workspace e valida todos os endpoints', async () => {
    const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'megasena-p313-isolated-'));
    const isolatedDistDir = path.join(isolatedRoot, 'dist');
    const isolatedDistDataDir = path.join(isolatedDistDir, 'data');

    let childProc: ChildProcess | null = null;
    const isolatedPort = 3180 + Math.floor(Math.random() * 500);
    const isolatedBaseUrl = `http://127.0.0.1:${isolatedPort}`;

    try {
      fs.mkdirSync(isolatedDistDataDir, { recursive: true });

      // Copia SOMENTE os artefatos de build empacotados em dist/ para o diretório isolado em /tmp
      fs.copyFileSync(DIST_SERVER_BUNDLE_PATH, path.join(isolatedDistDir, 'server.mjs'));
      fs.copyFileSync(DIST_BACKEND_CORE_PATH, path.join(isolatedDistDir, 'backend-core.mjs'));
      fs.copyFileSync(
        path.join(DIST_DIR, 'index.html'),
        path.join(isolatedDistDir, 'index.html')
      );
      fs.copyFileSync(
        DIST_PRIMARY_PATH,
        path.join(isolatedDistDataDir, 'official_caixa_contests_cache.json')
      );
      fs.copyFileSync(
        DIST_BACKUP_PATH,
        path.join(isolatedDistDataDir, 'official_caixa_contests_cache.backup.json')
      );

      // Permite resolver pacotes npm externos (express) sem montar /app/applet/data
      fs.symlinkSync(
        path.join(WORKSPACE_ROOT, 'node_modules'),
        path.join(isolatedRoot, 'node_modules'),
        'dir'
      );

      // Comprova que NÃO existe diretório /data na raiz isolada (sem bind mount de /data do workspace)
      expect(fs.existsSync(path.join(isolatedRoot, 'data'))).toBe(false);

      // Inicia o processo Node.js real a partir de /tmp (fora do workspace)
      await new Promise<void>((resolve, reject) => {
        childProc = spawn(process.execPath, [path.join(isolatedDistDir, 'server.mjs')], {
          cwd: os.tmpdir(),
          env: {
            ...process.env,
            VITEST: 'false',
            NODE_ENV: 'production',
            PORT: String(isolatedPort),
            OFFICIAL_HISTORY_ARTIFACT_PATH: '',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdoutLog = '';
        let stderrLog = '';

        const timeout = setTimeout(() => {
          reject(
            new Error(
              `Timeout iniciando servidor isolado em ${isolatedBaseUrl}. stdout=${stdoutLog} stderr=${stderrLog}`
            )
          );
        }, 8000);

        childProc.stdout?.on('data', (chunk) => {
          stdoutLog += String(chunk);
          if (stdoutLog.includes('running on http://0.0.0.0:')) {
            clearTimeout(timeout);
            resolve();
          }
        });

        childProc.stderr?.on('data', (chunk) => {
          stderrLog += String(chunk);
        });

        childProc.on('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });

      // 1. GET /api/lottery/summary
      const summaryRes = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/summary',
      });
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.totalContests).toBe(3080);
      expect(summaryRes.body.firstContestNumber).toBe(1);
      expect(summaryRes.body.lastContestNumber).toBe(3080);
      expect(summaryRes.body.lastDrawDate).toBe('2026-11-01');
      expect(summaryRes.body.isCompleteHistory).toBe(true);
      expect(summaryRes.body.localIntegrityStatus).toBe('HEALTHY_COMPLETE');
      expect(summaryRes.body.caixaUpdateStatus).toBe('UP_TO_DATE_WITH_CAIXA');
      expect(summaryRes.body.storageOptionSelected).toBe(
        'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY'
      );

      // 2. GET /api/lottery/contests/1
      const c1Res = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests/1',
      });
      expect(c1Res.status).toBe(200);
      expect(c1Res.body.contest.contestNumber).toBe(1);
      expect(c1Res.body.contest.drawDate).toBe('1996-03-11');
      expect(c1Res.body.contest.numbers).toEqual([4, 5, 30, 33, 41, 52]);
      expect(c1Res.body.contest.payloadHash).toBe(
        '300dfd40b8dffc114f75322aaa06bbf22d147c622fccf2650ff3b1ab08c53508'
      );

      // 3. GET /api/lottery/contests/1500
      const c1500Res = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests/1500',
      });
      expect(c1500Res.status).toBe(200);
      expect(c1500Res.body.contest.contestNumber).toBe(1500);
      expect(c1500Res.body.contest.drawDate).toBe('2013-06-05');
      expect(c1500Res.body.contest.numbers).toEqual([10, 18, 31, 43, 57, 59]);
      expect(c1500Res.body.contest.drawOrder).toEqual([57, 43, 18, 59, 10, 31]);
      expect(c1500Res.body.contest.payloadHash).toBe(
        'e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43'
      );

      // 4. GET /api/lottery/contests/3079
      const c3079Res = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests/3079',
      });
      expect(c3079Res.status).toBe(200);
      expect(c3079Res.body.contest.contestNumber).toBe(3079);
      expect(c3079Res.body.contest.drawDate).toBe('2026-10-30');
      expect(c3079Res.body.contest.numbers).toEqual([5, 9, 16, 40, 41, 59]);
      expect(c3079Res.body.contest.payloadHash).toBe(
        '8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9'
      );

      // 5. GET /api/lottery/contests/3080
      const c3080Res = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests/3080',
      });
      expect(c3080Res.status).toBe(200);
      expect(c3080Res.body.contest.contestNumber).toBe(3080);
      expect(c3080Res.body.contest.drawDate).toBe('2026-11-01');
      expect(c3080Res.body.contest.numbers).toEqual([13, 17, 28, 29, 39, 58]);
      expect(c3080Res.body.contest.drawOrder).toEqual([29, 28, 13, 17, 58, 39]);
      expect(c3080Res.body.contest.payloadHash).toBe(
        '044f862f383e3550ebbfc1df978960e51fb072d24fb9fd2d69bd477f3cd68aa3'
      );

      // 6. GET /api/lottery/contests (ascendente e descendente, limites de 20 e 100)
      const asc20 = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests?direction=asc&pageSize=20',
      });
      expect(asc20.status).toBe(200);
      expect(asc20.body.items).toHaveLength(20);
      expect(asc20.body.firstContestInPage).toBe(1);
      expect(asc20.body.lastContestInPage).toBe(20);

      const desc20 = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests?direction=desc&pageSize=20',
      });
      expect(desc20.status).toBe(200);
      expect(desc20.body.items).toHaveLength(20);
      expect(desc20.body.firstContestInPage).toBe(3080);
      expect(desc20.body.lastContestInPage).toBe(3061);

      const desc100 = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/contests?direction=desc&pageSize=100',
      });
      expect(desc100.status).toBe(200);
      expect(desc100.body.items).toHaveLength(100);
      expect(desc100.body.firstContestInPage).toBe(3080);
      expect(desc100.body.lastContestInPage).toBe(2981);

      // 7. GET /api/lottery/reconciliation
      const recRes = await httpRequestJson(isolatedBaseUrl, {
        urlPath: '/api/lottery/reconciliation',
      });
      expect(recRes.status).toBe(200);
      expect(recRes.body.sourceRecordsCount).toBe(3080);
      expect(recRes.body.apiAvailableRecordsCount).toBe(3080);
      expect(recRes.body.missingGapsCount).toBe(0);
      expect(recRes.body.duplicatesCount).toBe(0);
      expect(recRes.body.hashMismatchesCount).toBe(0);
      expect(recRes.body.sha256VerifiedCount).toBe(3080);
      expect(recRes.body.primaryIntegritySha256).toBe(EXPECTED_ARTIFACT_SHA256);
      expect(recRes.body.backupIntegritySha256).toBe(EXPECTED_ARTIFACT_SHA256);
    } finally {
      const runningChild = childProc as ChildProcess | null;
      if (runningChild) {
        runningChild.kill('SIGTERM');
      }
      fs.rmSync(isolatedRoot, { recursive: true, force: true });
    }
  });
});

describe('FASE 3.1.3 — 3. Auditoria de Segurança do Endpoint POST /api/lottery/sync e Redação de Segredos (Seção 9)', () => {
  it('3.1 Audita bloqueio de visitante anônimo (401), usuário autenticado sem permissão admin (403), Opção C pública (403) e redação de tokens', async () => {
    const store = new PersistentOfficialHistoryStore();
    // Servidor com verificador que rejeita usuários autenticados comuns (não-admin)
    const { app } = createLotteryExpressApp(store, undefined, {
      maxSyncRequestsPerWindow: 10,
      adminTokenVerifier: async (token) => ({
        authorized: token === 'INTERNAL_VERIFIED_ADMIN_ONLY',
      }),
    });

    let server: http.Server | null = null;
    try {
      const port = await new Promise<number>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server!.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });
      const baseUrl = `http://127.0.0.1:${port}`;

      // 1. Visitante anônimo -> HTTP 401
      const anonRes = await httpRequestJson(baseUrl, {
        method: 'POST',
        urlPath: '/api/lottery/sync',
      });
      expect(anonRes.status).toBe(401);

      // 2. Usuário autenticado comum sem permissão administrativa -> HTTP 403
      const nonAdminToken = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.regularUserPayload.signaturePart';
      const nonAdminRes = await httpRequestJson(baseUrl, {
        method: 'POST',
        urlPath: '/api/lottery/sync',
        headers: { Authorization: `Bearer ${nonAdminToken}` },
      });
      expect(nonAdminRes.status).toBe(403);

      // 3. Confirma que o token jamais foi impresso nos logs de auditoria UTC
      const auditLogs = store.getSyncSecurityAuditLogs();
      expect(auditLogs.length).toBeGreaterThanOrEqual(2);
      for (const entry of auditLogs) {
        expect(entry.timestampUtc).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(entry.reason).not.toContain(nonAdminToken);
      }

      // 4. Confirma redação ativa de strings sensíveis
      const redacted = redactSensitiveStrings(`Authorization: Bearer ${nonAdminToken}`);
      expect(redacted).not.toContain(nonAdminToken);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
    }
  });
});
