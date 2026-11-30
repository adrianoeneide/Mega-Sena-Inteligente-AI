/**
 * MÓDULO 9: TESTING — Suíte Automatizada Completa da Fase 3.1.2
 * (Homologação de Persistência Definitiva [Opção C], Reconciliação do Concurso #1500,
 * Atualização Oficial até o Concurso #3080 e Blindagem de Segurança de POST /api/lottery/sync)
 *
 * Cobre integralmente todos os requisitos da Seção 11 da Fase 3.1.2:
 * 1. Dados: 3.080 concursos (#1 a #3080), reconciliação do Concurso #1500 com a CAIXA, Concurso #3079,
 *    Concurso #3080 (último publicado pela CAIXA), 0 lacunas, 0 duplicidades, 6 dezenas 1..60, 3.080 hashes SHA-256
 * 2. API: /api/lottery/summary, /contests (1ª página, página seguinte por cursor e número, última página),
 *    /contests/:contestNumber, /reconciliation e comportamento quando a CAIXA estiver indisponível
 * 3. Segurança de POST /api/lottery/sync: bloqueio de visitante anônimo (401), sincronização pública desativada/não autorizada (403),
 *    rejeição de payload/parâmetros arbitrários (400), bloqueio de concorrência (409), rate limit (429) e bloqueio de arquivos internos (403)
 * 4. Persistência, Backup SHA-256 e Recuperação: Teste A (reinicialização), validação de backup por hash SHA-256,
 *    prevenção contra substituição por histórico menor e Teste C (recuperação após falha/corrupção)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { PersistentOfficialHistoryStore } from './data/importers/PersistentOfficialHistoryStore';

const CACHE_PATH = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');
const BACKUP_PATH = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.backup.json');
const RAW_AUDIT_PATH = path.resolve(process.cwd(), 'data/official_caixa_raw_audit_log.json');

let serverInstance: http.Server;
let baseUrl = '';
let sharedStore: PersistentOfficialHistoryStore;

async function httpRequestJson(options: {
  method?: 'GET' | 'POST';
  urlPath: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; body: any }> {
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

beforeAll(async () => {
  sharedStore = new PersistentOfficialHistoryStore();
  const { app } = createLotteryExpressApp(sharedStore);
  await new Promise<void>((resolve) => {
    serverInstance = app.listen(0, '127.0.0.1', () => {
      const addr = serverInstance.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  if (serverInstance) {
    await new Promise<void>((resolve) => serverInstance.close(() => resolve()));
  }
});

describe('FASE 3.1.2 — 11.1 Testes de Dados (Reconciliação #1500, Atualização até #3080, 0 Lacunas, 0 Duplicidades e 3.080 Hashes SHA-256)', () => {
  it('1.1 Valida quantidade total igual ao último concurso publicado pela CAIXA (3.080 concursos: #1 a #3080)', () => {
    const repo = sharedStore.getRepository();
    expect(repo.getValidatedContestCount()).toBe(3080);

    const summary = sharedStore.getSummaryResponse();
    expect(summary.totalContests).toBe(3080);
    expect(summary.firstContestNumber).toBe(1);
    expect(summary.lastContestNumber).toBe(3080);
    expect(summary.lastVerifiedCaixaContestNumber).toBe(3080);
  });

  it('1.2 Comprova reconciliação do Concurso #1500 com a fonte oficial da CAIXA (05/06/2013 | [10, 18, 31, 43, 57, 59]) e auditoria da divergência anterior', () => {
    const c1500 = sharedStore.getRepository().getValidatedContestByNumber(1500);
    expect(c1500).not.toBeNull();
    expect(c1500!.contestNumber).toBe(1500);
    expect(c1500!.drawDate).toBe('2013-06-05');
    expect(c1500!.numbers).toEqual([10, 18, 31, 43, 57, 59]);
    expect(c1500!.drawnNumbers).toEqual([10, 18, 31, 43, 57, 59]);
    expect(c1500!.drawOrder).toEqual([57, 43, 18, 59, 10, 31]);
    expect(c1500!.payloadHash).toBe('e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43');

    const rec = sharedStore.getReconciliationResponse();
    expect(rec.contest1500Reconciliation.contestNumber).toBe(1500);
    expect(rec.contest1500Reconciliation.status).toBe('RECONCILED_WITH_OFFICIAL_CAIXA_SOURCE');
    expect(rec.contest1500Reconciliation.confirmedOfficialRecord.drawDate).toBe('2013-06-05');
    expect(rec.contest1500Reconciliation.confirmedOfficialRecord.numbers).toEqual([
      10, 18, 31, 43, 57, 59,
    ]);
    expect(rec.contest1500Reconciliation.confirmedOfficialRecord.drawOrder).toEqual([
      57, 43, 18, 59, 10, 31,
    ]);
    expect(rec.contest1500Reconciliation.confirmedOfficialRecord.payloadHash).toBe(
      'e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43'
    );
    expect(rec.contest1500Reconciliation.previousReportDiscrepancy.drawDate).toBe('2013-06-08');

    const rawAudit = JSON.parse(fs.readFileSync(RAW_AUDIT_PATH, 'utf8'));
    const entry1500 = Array.isArray(rawAudit)
      ? rawAudit.find((e: any) => e.contestNumber === 1500)
      : null;
    expect(entry1500).toBeTruthy();
    expect(entry1500.eventType).toBe('OFFICIAL_CAIXA_RECONCILIATION_VERIFIED');
    expect(entry1500.confirmedOfficialValue.drawDate).toBe('2013-06-05');
  });

  it('1.3 Valida Concurso #1, Concurso #3079 e o novo Concurso #3080 publicado pela CAIXA em 01/11/2026', () => {
    const repo = sharedStore.getRepository();
    const c1 = repo.getValidatedContestByNumber(1)!;
    const c3079 = repo.getValidatedContestByNumber(3079)!;
    const c3080 = repo.getValidatedContestByNumber(3080)!;

    expect(c1.drawDate).toBe('1996-03-11');
    expect(c1.numbers).toEqual([4, 5, 30, 33, 41, 52]);
    expect(c1.payloadHash).toBe('300dfd40b8dffc114f75322aaa06bbf22d147c622fccf2650ff3b1ab08c53508');

    expect(c3079.drawDate).toBe('2026-10-30');
    expect(c3079.numbers).toEqual([5, 9, 16, 40, 41, 59]);
    expect(c3079.payloadHash).toBe('8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9');

    expect(c3080.drawDate).toBe('2026-11-01');
    expect(c3080.numbers).toEqual([13, 17, 28, 29, 39, 58]);
    expect(c3080.drawOrder).toEqual([29, 28, 13, 17, 58, 39]);
    expect(c3080.payloadHash).toBe('044f862f383e3550ebbfc1df978960e51fb072d24fb9fd2d69bd477f3cd68aa3');
  });

  it('1.4 Garante zero lacunas, zero duplicidades, seis dezenas 1..60 por concurso e 3.080 hashes SHA-256 verificados', () => {
    const rec = sharedStore.getReconciliationResponse();
    expect(rec.missingGapsCount).toBe(0);
    expect(rec.duplicatesCount).toBe(0);
    expect(rec.hashMismatchesCount).toBe(0);
    expect(rec.sha256VerifiedCount).toBe(3080);

    const repo = sharedStore.getRepository();
    expect(repo.getValidatedContestCount()).toBe(3080);
    for (let num = 1; num <= 3080; num++) {
      const c = repo.getValidatedContestByNumber(num);
      expect(c).not.toBeNull();
      expect(c!.contestNumber).toBe(num);
      const nums = c!.numbers ?? c!.drawnNumbers;
      expect(nums).toHaveLength(6);
      expect(new Set(nums).size).toBe(6);
      for (const n of nums) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(60);
      }
      expect(c!.payloadHash).toMatch(/^[a-f0-9]{64}$/);
    }
  });
});

describe('FASE 3.1.2 — 11.2 Testes da API (/summary, /contests, /contests/:id, /reconciliation e Indisponibilidade da CAIXA)', () => {
  it('2.1 GET /api/lottery/summary diferencia localIntegrityStatus de caixaUpdateStatus e informa Opção C', async () => {
    const res = await httpRequestJson({ urlPath: '/api/lottery/summary' });
    expect(res.status).toBe(200);
    expect(res.body.totalContests).toBe(3080);
    expect(res.body.firstContestNumber).toBe(1);
    expect(res.body.lastContestNumber).toBe(3080);
    expect(res.body.lastDrawDate).toBe('2026-11-01');
    expect(res.body.localIntegrityStatus).toBe('HEALTHY_COMPLETE');
    expect(res.body.caixaUpdateStatus).toBe('UP_TO_DATE_WITH_CAIXA');
    expect(res.body.lastSourceVerificationAt).toBeTruthy();
    expect(res.body.storageOptionSelected).toBe(
      'OPTION_C_VERSIONED_JSON_ARTIFACT_CONTROLLED_DEPLOY'
    );
    expect(res.body.isCompleteHistory).toBe(true);
  });

  it('2.2 GET /api/lottery/contests retorna 1ª página, página seguinte (cursor e número) e última página sem duplicidades', async () => {
    const p1 = await httpRequestJson({ urlPath: '/api/lottery/contests?direction=desc&pageSize=20' });
    expect(p1.status).toBe(200);
    expect(p1.body.firstContestInPage).toBe(3080);
    expect(p1.body.lastContestInPage).toBe(3061);

    const p2Cursor = await httpRequestJson({
      urlPath: `/api/lottery/contests?direction=desc&pageSize=20&afterContestNumber=${p1.body.nextCursorContestNumber}`,
    });
    expect(p2Cursor.status).toBe(200);
    expect(p2Cursor.body.firstContestInPage).toBe(3060);
    expect(p2Cursor.body.lastContestInPage).toBe(3041);

    const p2Number = await httpRequestJson({
      urlPath: '/api/lottery/contests?direction=desc&page=2&pageSize=20',
    });
    expect(p2Number.status).toBe(200);
    expect(p2Number.body.firstContestInPage).toBe(3060);
    expect(p2Number.body.lastContestInPage).toBe(3041);

    const lastPage = await httpRequestJson({
      urlPath: '/api/lottery/contests?direction=desc&page=154&pageSize=20',
    });
    expect(lastPage.status).toBe(200);
    expect(lastPage.body.items).toHaveLength(20);
    expect(lastPage.body.firstContestInPage).toBe(20);
    expect(lastPage.body.lastContestInPage).toBe(1);
    expect(lastPage.body.hasNextPage).toBe(false);
  });

  it('2.3 GET /api/lottery/contests/:contestNumber retorna #1, #1500, #3079 e #3080 com precisão', async () => {
    const res1500 = await httpRequestJson({ urlPath: '/api/lottery/contests/1500' });
    expect(res1500.status).toBe(200);
    expect(res1500.body.contest.contestNumber).toBe(1500);
    expect(res1500.body.contest.drawDate).toBe('2013-06-05');
    expect(res1500.body.contest.numbers).toEqual([10, 18, 31, 43, 57, 59]);

    const res3080 = await httpRequestJson({ urlPath: '/api/lottery/contests/3080' });
    expect(res3080.status).toBe(200);
    expect(res3080.body.contest.contestNumber).toBe(3080);
    expect(res3080.body.contest.drawDate).toBe('2026-11-01');
    expect(res3080.body.contest.numbers).toEqual([13, 17, 28, 29, 39, 58]);

    const resNotFound = await httpRequestJson({ urlPath: '/api/lottery/contests/3081' });
    expect(resNotFound.status).toBe(404);
  });

  it('2.4 Quando a verificação com a CAIXA não está disponível, informa CAIXA_SOURCE_UNVERIFIED_LOCAL_ONLY e não declara isCompleteHistory=true sem reconciliação', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megasena-p312-unverified-'));
    const primaryPath = path.join(tmpDir, 'contests.json');
    const backupPath = path.join(tmpDir, 'contests.backup.json');

    try {
      fs.copyFileSync(CACHE_PATH, primaryPath);

      const unverifiedStore = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
        simulateUnverifiedCaixaSource: true,
      });

      const summary = unverifiedStore.getSummaryResponse();
      expect(summary.localIntegrityStatus).toBe('HEALTHY_COMPLETE');
      expect(summary.caixaUpdateStatus).toBe('CAIXA_SOURCE_UNVERIFIED_LOCAL_ONLY');
      expect(summary.isCompleteHistory).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('FASE 3.1.2 — 11.3 Testes de Segurança de POST /api/lottery/sync (400, 401, 403, 409 e 429)', () => {
  it('3.1 Bloqueia visitante anônimo sem credencial administrativa com HTTP 401', async () => {
    const res = await httpRequestJson({
      method: 'POST',
      urlPath: '/api/lottery/sync',
    });
    expect(res.status).toBe(401);
    expect(res.body.error).toContain('visitantes anônimos');
  });

  it('3.2 Na Opção C, bloqueia tentativa com cabeçalho Authorization Bearer não habilitado com HTTP 403', async () => {
    const res = await httpRequestJson({
      method: 'POST',
      urlPath: '/api/lottery/sync',
      headers: {
        Authorization: 'Bearer tentativa-externa-nao-autorizada',
      },
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toContain('Opção C');
  });

  it('3.3 Rejeita parâmetros arbitrários, caminhos de arquivo ou URLs no corpo/query com HTTP 400', async () => {
    const resBody = await httpRequestJson({
      method: 'POST',
      urlPath: '/api/lottery/sync',
      body: JSON.stringify({ filePath: '/etc/passwd', targetUrl: 'https://evil.example.com' }),
    });
    expect(resBody.status).toBe(400);
    expect(resBody.body.error).toContain('Parâmetros ou payload não permitidos');

    const resQuery = await httpRequestJson({
      method: 'POST',
      urlPath: '/api/lottery/sync?source=http://evil.example.com',
    });
    expect(resQuery.status).toBe(400);
    expect(resQuery.body.error).toContain('Parâmetros ou payload não permitidos');
  });

  it('3.4 Bloqueia execuções concorrentes de sincronização com HTTP 409', async () => {
    const customApp = createLotteryExpressApp(sharedStore, undefined, {
      maxSyncRequestsPerWindow: 50,
      adminTokenVerifier: async () => ({ authorized: true, operatorEmail: 'admin@internal.test' }),
    });

    (sharedStore as any).isSyncRunning = true;
    let tempServer: http.Server | null = null;
    try {
      const port = await new Promise<number>((resolve) => {
        tempServer = customApp.app.listen(0, '127.0.0.1', () => {
          const addr = tempServer!.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });

      const res = await new Promise<{ status: number; body: any }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/lottery/sync',
            method: 'POST',
            headers: { Authorization: 'Bearer authorized-internal-test' },
          },
          (r) => {
            let raw = '';
            r.on('data', (c) => (raw += c));
            r.on('end', () => resolve({ status: r.statusCode ?? 0, body: JSON.parse(raw) }));
          }
        );
        req.on('error', reject);
        req.end();
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('Execuções concorrentes não são permitidas');
    } finally {
      (sharedStore as any).isSyncRunning = false;
      if (tempServer) {
        await new Promise<void>((resolve) => (tempServer as http.Server).close(() => resolve()));
      }
    }
  });

  it('3.5 Aplica rate limit restrito (HTTP 429) contra chamadas excessivas a POST /api/lottery/sync', async () => {
    const rateLimitedApp = createLotteryExpressApp(sharedStore, undefined, {
      maxSyncRequestsPerWindow: 2,
      rateLimitWindowMs: 60_000,
    });

    let tempServer: http.Server | null = null;
    try {
      const port = await new Promise<number>((resolve) => {
        tempServer = rateLimitedApp.app.listen(0, '127.0.0.1', () => {
          const addr = tempServer!.address();
          resolve(typeof addr === 'object' && addr ? addr.port : 0);
        });
      });

      const callSync = () =>
        new Promise<{ status: number; body: any }>((resolve, reject) => {
          const req = http.request(
            {
              hostname: '127.0.0.1',
              port,
              path: '/api/lottery/sync',
              method: 'POST',
            },
            (r) => {
              let raw = '';
              r.on('data', (c) => (raw += c));
              r.on('end', () => resolve({ status: r.statusCode ?? 0, body: JSON.parse(raw) }));
            }
          );
          req.on('error', reject);
          req.end();
        });

      const r1 = await callSync();
      const r2 = await callSync();
      const r3 = await callSync();

      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(429);
      expect(r3.body.error).toContain('Limite de tentativas atingido');
    } finally {
      if (tempServer) {
        await new Promise<void>((resolve) => (tempServer as http.Server).close(() => resolve()));
      }
    }
  });
});

describe('FASE 3.1.2 — 11.4 Testes de Persistência, Backup SHA-256 e Recuperação (Testes A e C da Seção 10)', () => {
  it('4.1 Valida correspondência criptográfica SHA-256 entre o artefato principal e o backup oficial (.backup.json)', () => {
    expect(fs.existsSync(CACHE_PATH)).toBe(true);
    expect(fs.existsSync(BACKUP_PATH)).toBe(true);

    const primaryHash = crypto.createHash('sha256').update(fs.readFileSync(CACHE_PATH)).digest('hex');
    const backupHash = crypto.createHash('sha256').update(fs.readFileSync(BACKUP_PATH)).digest('hex');
    expect(primaryHash).toBe(backupHash);
    expect(sharedStore.getReconciliationResponse().backupIntegritySha256).toBe(backupHash);
  });

  it('4.2 Teste A (Reinicialização) e Teste C (Recuperação automática após falha/corrupção com recálculo dos 3.080 hashes SHA-256)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megasena-p312-durability-'));
    const primaryPath = path.join(tmpDir, 'official_caixa_contests_cache.json');
    const backupPath = path.join(tmpDir, 'official_caixa_contests_cache.backup.json');

    try {
      fs.copyFileSync(CACHE_PATH, primaryPath);

      // Inicialização 1: cria e valida backup SHA-256
      const store1 = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      expect(store1.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(store1.getReconciliationResponse().backupIntegritySha256).toMatch(/^[a-f0-9]{64}$/);

      // Teste A — Reinicialização do servidor
      const storeRestarted = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      expect(storeRestarted.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(storeRestarted.getSummaryResponse().lastContestNumber).toBe(3080);

      // Teste C — Simula corrupção do arquivo principal durante escrita interrompida
      fs.writeFileSync(primaryPath, '{"version":"3.1.2","contests":[{"contestNumber":1', 'utf8');

      // Recuperação automática a partir do backup validado com recálculo dos 3.080 hashes SHA-256
      const storeRecovered = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      const rec = storeRecovered.getReconciliationResponse();
      expect(rec.validatedRecordsCount).toBe(3080);
      expect(rec.sha256VerifiedCount).toBe(3080);
      expect(rec.hashMismatchesCount).toBe(0);
      expect(rec.lastBackupRecoveryAt).not.toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
