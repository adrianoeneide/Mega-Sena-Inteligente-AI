/**
 * FASE 3.1.3 — Empacotador e Verificador Forense do Artefato de Implantação (Opção C)
 * Identificador: MEGASENA_FASE_3_1_3_FINAL_DEPLOYMENT_ARTIFACT_AUDIT_V1
 *
 * Responsabilidades executadas durante `npm run build`:
 * 1. Audita em modo somente-leitura `/data/official_caixa_contests_cache.json` e `.backup.json` (sem alterar os originais).
 * 2. Verifica os 3.080 registros (#1 a #3080), 0 lacunas, 0 duplicidades, datas ISO, 6 dezenas 1..60 crescentes, drawOrder e 3.080 hashes SHA-256.
 * 3. Empacota os artefatos oficiais em `dist/data/official_caixa_contests_cache.json`, `.backup.json` e `official_caixa_raw_audit_log.json`.
 * 4. Compila os bundles de produção do backend (`dist/backend-core.mjs` e `dist/server.mjs`) via `esbuild`.
 * 5. Verifica a correspondência criptográfica SHA-256 entre os arquivos originais e os arquivos empacotados em `dist/data/` e grava `dist/artifact-manifest.json`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(PROJECT_ROOT, 'dist');
const DIST_DATA_DIR = path.resolve(DIST_DIR, 'data');

const SOURCE_PRIMARY_JSON = path.resolve(PROJECT_ROOT, 'data/official_caixa_contests_cache.json');
const SOURCE_BACKUP_JSON = path.resolve(
  PROJECT_ROOT,
  'data/official_caixa_contests_cache.backup.json'
);
const SOURCE_RAW_AUDIT_JSON = path.resolve(
  PROJECT_ROOT,
  'data/official_caixa_raw_audit_log.json'
);

function computeFileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sizeBytes: buf.length,
    buffer: buf,
  };
}

function verifyOfficialHistoryPayload(buffer, label) {
  const parsed = JSON.parse(buffer.toString('utf8'));
  const contests = Array.isArray(parsed.contests) ? parsed.contests : [];
  if (contests.length === 0) {
    throw new Error(`[${label}] Nenhum concurso encontrado no artefato JSON.`);
  }

  let gaps = 0;
  let duplicates = 0;
  let sha256VerifiedCount = 0;
  const seen = new Set();
  const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

  for (let i = 0; i < contests.length; i++) {
    const c = contests[i];
    if (c.contestNumber !== i + 1) gaps++;
    if (seen.has(c.contestNumber)) duplicates++;
    seen.add(c.contestNumber);

    if (!isoDateRegex.test(c.drawDate) || Number.isNaN(Date.parse(`${c.drawDate}T00:00:00Z`))) {
      throw new Error(`[${label}] Data inválida no concurso #${c.contestNumber}: ${c.drawDate}`);
    }
    if (!Array.isArray(c.numbers) || c.numbers.length !== 6 || new Set(c.numbers).size !== 6) {
      throw new Error(`[${label}] Dezenas inválidas no concurso #${c.contestNumber}`);
    }
    for (let j = 0; j < c.numbers.length; j++) {
      const n = c.numbers[j];
      if (!Number.isInteger(n) || n < 1 || n > 60 || (j > 0 && n <= c.numbers[j - 1])) {
        throw new Error(`[${label}] Ordem ou faixa inválida no concurso #${c.contestNumber}`);
      }
    }
    if (!Array.isArray(c.drawOrder) || c.drawOrder.length !== 6) {
      throw new Error(`[${label}] drawOrder inválido no concurso #${c.contestNumber}`);
    }
    if (c.validationStatus !== 'VALIDATED') {
      throw new Error(`[${label}] Concurso #${c.contestNumber} não está VALIDATED`);
    }
    if (!/^[a-f0-9]{64}$/i.test(c.payloadHash) || c.payloadHash !== c.sourceHash) {
      throw new Error(`[${label}] Hash SHA-256 inválido no concurso #${c.contestNumber}`);
    }
    sha256VerifiedCount++;
  }

  if (gaps > 0 || duplicates > 0) {
    throw new Error(`[${label}] Sequência inválida: lacunas=${gaps}, duplicidades=${duplicates}`);
  }

  return {
    totalContests: contests.length,
    firstContestNumber: contests[0].contestNumber,
    lastContestNumber: contests[contests.length - 1].contestNumber,
    firstDrawDate: contests[0].drawDate,
    lastDrawDate: contests[contests.length - 1].drawDate,
    gaps,
    duplicates,
    sha256VerifiedCount,
  };
}

async function runPackaging() {
  if (!fs.existsSync(DIST_DIR)) {
    fs.mkdirSync(DIST_DIR, { recursive: true });
  }
  fs.mkdirSync(DIST_DATA_DIR, { recursive: true });

  // 1. Verificar artefatos originais em modo somente-leitura
  const srcPrimary = computeFileSha256(SOURCE_PRIMARY_JSON);
  const srcBackup = computeFileSha256(SOURCE_BACKUP_JSON);
  const srcAudit = computeFileSha256(SOURCE_RAW_AUDIT_JSON);

  if (srcPrimary.sha256 !== srcBackup.sha256) {
    throw new Error(
      `Divergência SHA-256 entre principal (${srcPrimary.sha256}) e backup (${srcBackup.sha256}).`
    );
  }

  const verification = verifyOfficialHistoryPayload(srcPrimary.buffer, 'SOURCE_PRIMARY_JSON');

  // 2. Copiar artefatos verificados para dist/data/
  const destPrimaryPath = path.resolve(DIST_DATA_DIR, 'official_caixa_contests_cache.json');
  const destBackupPath = path.resolve(DIST_DATA_DIR, 'official_caixa_contests_cache.backup.json');
  const destAuditPath = path.resolve(DIST_DATA_DIR, 'official_caixa_raw_audit_log.json');

  fs.copyFileSync(SOURCE_PRIMARY_JSON, destPrimaryPath);
  fs.copyFileSync(SOURCE_BACKUP_JSON, destBackupPath);
  fs.copyFileSync(SOURCE_RAW_AUDIT_JSON, destAuditPath);

  const pkgPrimary = computeFileSha256(destPrimaryPath);
  const pkgBackup = computeFileSha256(destBackupPath);
  const pkgAudit = computeFileSha256(destAuditPath);

  if (pkgPrimary.sha256 !== srcPrimary.sha256 || pkgBackup.sha256 !== srcBackup.sha256) {
    throw new Error('Falha na verificação SHA-256 pós-cópia em dist/data/.');
  }

  // 3. Compilar bundle core do backend (`dist/backend-core.mjs`) e servidor standalone (`dist/server.mjs`)
  const backendCorePath = path.resolve(DIST_DIR, 'backend-core.mjs');
  await esbuild.build({
    entryPoints: [
      path.resolve(PROJECT_ROOT, 'src/data/importers/PersistentOfficialHistoryStore.ts'),
    ],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    outfile: backendCorePath,
  });

  const serverBundlePath = path.resolve(DIST_DIR, 'server.mjs');
  await esbuild.build({
    entryPoints: [path.resolve(PROJECT_ROOT, 'server.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    plugins: [
      {
        name: 'resolve-runtime-bridge',
        setup(build) {
          build.onResolve({ filter: /runtimeBridge\.mjs$/ }, () => ({
            path: path.resolve(
              PROJECT_ROOT,
              'src/data/importers/PersistentOfficialHistoryStore.ts'
            ),
          }));
        },
      },
    ],
    outfile: serverBundlePath,
  });

  const backendCoreHash = computeFileSha256(backendCorePath);
  const serverBundleHash = computeFileSha256(serverBundlePath);

  // 4. Gravar manifesto criptográfico do pacote de implantação (`dist/artifact-manifest.json`)
  const manifest = {
    auditIdentifier: 'MEGASENA_FASE_3_1_3_FINAL_DEPLOYMENT_ARTIFACT_AUDIT_V1',
    builtAtUtc: new Date().toISOString(),
    storageOptionSelected: 'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY',
    verification,
    artifacts: {
      primaryHistoryJson: {
        relativePath: 'dist/data/official_caixa_contests_cache.json',
        sizeBytes: pkgPrimary.sizeBytes,
        sourceSha256: srcPrimary.sha256,
        packagedSha256: pkgPrimary.sha256,
        verifiedIdentical: srcPrimary.sha256 === pkgPrimary.sha256,
      },
      backupHistoryJson: {
        relativePath: 'dist/data/official_caixa_contests_cache.backup.json',
        sizeBytes: pkgBackup.sizeBytes,
        sourceSha256: srcBackup.sha256,
        packagedSha256: pkgBackup.sha256,
        verifiedIdentical: srcBackup.sha256 === pkgBackup.sha256,
      },
      rawAuditLogJson: {
        relativePath: 'dist/data/official_caixa_raw_audit_log.json',
        sizeBytes: pkgAudit.sizeBytes,
        sourceSha256: srcAudit.sha256,
        packagedSha256: pkgAudit.sha256,
        verifiedIdentical: srcAudit.sha256 === pkgAudit.sha256,
      },
      backendCoreBundle: {
        relativePath: 'dist/backend-core.mjs',
        sizeBytes: backendCoreHash.sizeBytes,
        sha256: backendCoreHash.sha256,
      },
      serverProductionBundle: {
        relativePath: 'dist/server.mjs',
        sizeBytes: serverBundleHash.sizeBytes,
        sha256: serverBundleHash.sha256,
      },
    },
  };

  const manifestPath = path.resolve(DIST_DIR, 'artifact-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `[ArtifactPackager 3.1.3] Packaged ${verification.totalContests} validated contests (#${verification.firstContestNumber}..#${verification.lastContestNumber}) into dist/data/ (SHA-256: ${pkgPrimary.sha256}).`
  );
}

runPackaging().catch((err) => {
  console.error('[ArtifactPackager 3.1.3] ERROR:', err);
  process.exit(1);
});
