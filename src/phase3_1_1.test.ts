/**
 * MÓDULO 9: TESTING — Suíte Automatizada Completa da Fase 3.1.1
 * (Simplificação da Persistência e Consulta do Histórico Oficial — Sem Credenciais Manuais do Firebase)
 *
 * Cobre integralmente todos os requisitos da Seção 10 da Fase 3.1.1:
 * 1. Dados: 3.079 concursos, Concurso #1, Concurso #1500, Concurso #3079, 0 lacunas, 0 duplicidades, 6 dezenas 1..60, hashes SHA-256
 * 2. API: Resumo, 1ª página, página seguinte (cursor e número), última página, parâmetros inválidos, limite máximo de página, ausência de duplicidade
 * 3. Persistência: Reinicialização do backend, recuperação após falha/corrupção, verificação de integridade, backup e restauração
 * 4. Segurança: Bloqueio de acesso a arquivos internos, checkpoints, credenciais, parâmetros malformados, zero exposição administrativa
 * 5. Android e Web: Consumo da API, paginação, estados de erro, histórico incompleto, ausência de dados fictícios e eliminação de variáveis de Service Account
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import { ValidationStatus } from './core/AppConfig';
import { mergeCursorPagesWithoutDuplicates, verifyHistoryCompleteness } from './data/importers/FirestoreAdminMigrator';
import { OfficialCaixaContestRepository } from './data/importers/OfficialCaixaSyncEngine';
import { PersistentOfficialHistoryStore } from './data/importers/PersistentOfficialHistoryStore';
import { Contest } from './domain/models/Entities';
import {
  Phase3HistoryVisualState,
  createInitialPhase3HistoryUiState,
} from './presentation/state/Phase3HistoryUiState';

const CACHE_PATH = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');
const ENV_EXAMPLE_PATH = path.resolve(process.cwd(), '.env.example');
const PUBLIC_MIN_JSON_PATH = path.resolve(
  process.cwd(),
  'public/data/official_caixa_contests.min.json'
);

let serverInstance: http.Server;
let baseUrl = '';
let sharedStore: PersistentOfficialHistoryStore;

async function httpGetJson(urlPath: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    http
      .get(`${baseUrl}${urlPath}`, (res) => {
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
      })
      .on('error', reject);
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

describe('FASE 3.1.1 — 1. Testes de Dados (3.080 Concursos, #1, #1500, #3079, #3080, 0 Lacunas, 0 Duplicidades, SHA-256)', () => {
  it('1.1 Verifica 3.080 concursos, Concurso #1, Concurso #1500, Concurso #3079 e Concurso #3080 com hashes SHA-256 íntegros', () => {
    const repo = sharedStore.getRepository();
    expect(repo.getValidatedContestCount()).toBe(3080);

    const c1 = repo.getValidatedContestByNumber(1);
    const c1500 = repo.getValidatedContestByNumber(1500);
    const c3079 = repo.getValidatedContestByNumber(3079);
    const c3080 = repo.getValidatedContestByNumber(3080);

    expect(c1).not.toBeNull();
    expect(c1!.contestNumber).toBe(1);
    expect(c1!.drawDate).toBe('1996-03-11');
    expect(c1!.numbers).toEqual([4, 5, 30, 33, 41, 52]);
    expect(c1!.drawOrder).toEqual([41, 5, 4, 52, 30, 33]);
    expect(c1!.payloadHash).toBe('300dfd40b8dffc114f75322aaa06bbf22d147c622fccf2650ff3b1ab08c53508');
    expect(c1!.schemaVersion).toBe('3.1.0');

    expect(c1500).not.toBeNull();
    expect(c1500!.contestNumber).toBe(1500);
    expect(c1500!.drawDate).toBe('2013-06-05');
    expect(c1500!.numbers).toEqual([10, 18, 31, 43, 57, 59]);
    expect(c1500!.drawOrder).toEqual([57, 43, 18, 59, 10, 31]);
    expect(c1500!.payloadHash).toBe('e658beadcfc1d544fdd73860de2d88fbaf90e2de2e3227b7f4c96ab025ceef43');
    expect(c1500!.schemaVersion).toBe('3.1.0');

    expect(c3079).not.toBeNull();
    expect(c3079!.contestNumber).toBe(3079);
    expect(c3079!.drawDate).toBe('2026-10-30');
    expect(c3079!.numbers).toEqual([5, 9, 16, 40, 41, 59]);
    expect(c3079!.drawOrder).toEqual([5, 40, 9, 59, 41, 16]);
    expect(c3079!.payloadHash).toBe('8f077e86b549493992116d2cb9bf0d76e256654b8aa6a89998a4b626f20406a9');
    expect(c3079!.schemaVersion).toBe('3.1.0');

    expect(c3080).not.toBeNull();
    expect(c3080!.contestNumber).toBe(3080);
    expect(c3080!.drawDate).toBe('2026-11-01');
    expect(c3080!.numbers).toEqual([13, 17, 28, 29, 39, 58]);
    expect(c3080!.drawOrder).toEqual([29, 28, 13, 17, 58, 39]);
    expect(c3080!.payloadHash).toBe('044f862f383e3550ebbfc1df978960e51fb072d24fb9fd2d69bd477f3cd68aa3');
    expect(c3080!.schemaVersion).toBe('3.1.0');
  });

  it('1.2 Comprova zero lacunas, zero duplicidades, seis dezenas por concurso e 3.080 hashes SHA-256', () => {
    const rec = sharedStore.getReconciliationResponse();
    expect(rec.sourceRecordsCount).toBe(3080);
    expect(rec.apiAvailableRecordsCount).toBe(3080);
    expect(rec.validatedRecordsCount).toBe(3080);
    expect(rec.missingGapsCount).toBe(0);
    expect(rec.duplicatesCount).toBe(0);
    expect(rec.hashMismatchesCount).toBe(0);
    expect(rec.sha256VerifiedCount).toBe(3080);
    expect(rec.isHealthyAndComplete).toBe(true);
    expect(rec.integrityStatus).toBe('HEALTHY_COMPLETE');
  });
});

describe('FASE 3.1.1 — 2. Testes da API Backend (/api/lottery/summary, /contests, /reconciliation)', () => {
  it('2.1 GET /api/lottery/summary retorna resumo completo e situação de integridade sem exigir credenciais Firebase', async () => {
    const res = await httpGetJson('/api/lottery/summary');
    expect(res.status).toBe(200);
    expect(res.body.totalContests).toBe(3080);
    expect(res.body.firstContestNumber).toBe(1);
    expect(res.body.lastContestNumber).toBe(3080);
    expect(res.body.lastDrawDate).toBe('2026-11-01');
    expect(res.body.validatedContestsCount).toBe(3080);
    expect(res.body.integrityStatus).toBe('HEALTHY_COMPLETE');
    expect(res.body.isCompleteHistory).toBe(true);
    expect(res.body.requiresFirebaseAdminCredentials).toBe(false);
  });

  it('2.2 GET /api/lottery/contests pagina 1ª página, página seguinte (por cursor afterContestNumber) e última página sem duplicidades', async () => {
    // Primeira página (20 itens: #3080 .. #3061)
    const p1 = await httpGetJson('/api/lottery/contests?direction=desc&pageSize=20');
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(20);
    expect(p1.body.firstContestInPage).toBe(3080);
    expect(p1.body.lastContestInPage).toBe(3061);
    expect(p1.body.nextCursorContestNumber).toBe(3061);
    expect(p1.body.hasNextPage).toBe(true);

    // Página seguinte via cursor afterContestNumber=3061 (#3060 .. #3041)
    const p2 = await httpGetJson(
      `/api/lottery/contests?direction=desc&pageSize=20&afterContestNumber=${p1.body.nextCursorContestNumber}`
    );
    expect(p2.status).toBe(200);
    expect(p2.body.items).toHaveLength(20);
    expect(p2.body.firstContestInPage).toBe(3060);
    expect(p2.body.lastContestInPage).toBe(3041);

    // Verifica ausência de duplicidade entre p1 e p2
    const combined = mergeCursorPagesWithoutDuplicates(p1.body.items, p2.body.items, 'desc');
    expect(combined).toHaveLength(40);

    // Última página (página 154 com pageSize=20 -> 20 itens: #20 .. #1)
    const lastPage = await httpGetJson('/api/lottery/contests?direction=desc&page=154&pageSize=20');
    expect(lastPage.status).toBe(200);
    expect(lastPage.body.items).toHaveLength(20);
    expect(lastPage.body.firstContestInPage).toBe(20);
    expect(lastPage.body.lastContestInPage).toBe(1);
    expect(lastPage.body.hasNextPage).toBe(false);
  });

  it('2.3 Aplica limite máximo de página (MAX_PAGE_SIZE = 100) e nunca envia os 3.080 concursos de uma só vez', async () => {
    const res = await httpGetJson('/api/lottery/contests?pageSize=5000');
    expect(res.status).toBe(200);
    expect(res.body.pageSize).toBe(100);
    expect(res.body.items).toHaveLength(100);
    expect(res.body.maxAllowedPageSize).toBe(100);
  });

  it('2.4 Rejeita parâmetros inválidos ou malformados com HTTP 400', async () => {
    const badPageSize = await httpGetJson('/api/lottery/contests?pageSize=0');
    expect(badPageSize.status).toBe(400);

    const alphaPageSize = await httpGetJson('/api/lottery/contests?pageSize=abc');
    expect(alphaPageSize.status).toBe(400);

    const badCursor = await httpGetJson('/api/lottery/contests?afterContestNumber=-10');
    expect(badCursor.status).toBe(400);

    const badDirection = await httpGetJson('/api/lottery/contests?direction=DROP_TABLE');
    expect(badDirection.status).toBe(400);

    const badDate = await httpGetJson('/api/lottery/contests?startDateIso=31-10-2026');
    expect(badDate.status).toBe(400);
  });

  it('2.5 GET /api/lottery/reconciliation retorna reconciliação completa entre fonte e API sem dados sensíveis', async () => {
    const res = await httpGetJson('/api/lottery/reconciliation');
    expect(res.status).toBe(200);
    expect(res.body.sourceRecordsCount).toBe(3080);
    expect(res.body.apiAvailableRecordsCount).toBe(3080);
    expect(res.body.firstContestNumber).toBe(1);
    expect(res.body.lastContestNumber).toBe(3080);
    expect(res.body.missingGaps).toEqual([]);
    expect(res.body.duplicateContestNumbers).toEqual([]);
    expect(res.body.hashMismatches).toEqual([]);
    expect(res.body.integrityStatus).toBe('HEALTHY_COMPLETE');
    expect(res.body.requiresFirebaseAdminCredentials).toBe(false);
  });
});

describe('FASE 3.1.1 — 3. Testes de Persistência, Reinicialização, Backup e Recuperação após Falha', () => {
  it('3.1 Preserva dados após reinicialização do backend, cria backup (.backup.json) e recupera automaticamente após corrupção', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megasena-p311-'));
    const primaryPath = path.join(tmpDir, 'contests_store.json');
    const backupPath = path.join(tmpDir, 'contests_store.backup.json');

    try {
      // Copia o arquivo oficial de 3.080 concursos para o diretório de teste isolado
      fs.copyFileSync(CACHE_PATH, primaryPath);

      // 1. Inicializa o store (cria automaticamente o .backup.json)
      const store1 = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      expect(store1.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(fs.existsSync(backupPath)).toBe(true);

      // 2. Simula reinicialização do servidor instanciando um novo store sobre o mesmo armazenamento
      const storeRestarted = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      expect(storeRestarted.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(storeRestarted.getSummaryResponse().integrityStatus).toBe('HEALTHY_COMPLETE');

      // 3. Simula falha catastrófica/corrupção do arquivo principal durante uma operação interrompida
      fs.writeFileSync(primaryPath, '{"contests": [{"contestNumber": 1, "corrupted": true', 'utf8');

      // 4. Ao reiniciar, o PersistentOfficialHistoryStore detecta a corrupção e restaura automaticamente do .backup.json
      const storeRecovered = new PersistentOfficialHistoryStore({
        primaryFilePath: primaryPath,
        backupFilePath: backupPath,
      });
      expect(storeRecovered.getSummaryResponse().validatedContestsCount).toBe(3080);
      expect(storeRecovered.getSummaryResponse().integrityStatus).toBe('HEALTHY_COMPLETE');
      expect(storeRecovered.getLastRecoveryAtUtc()).not.toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('FASE 3.1.1 — 4. Testes de Segurança (Bloqueio de Arquivos Internos, Checkpoints, Credenciais e .env.example)', () => {
  it('4.1 Bloqueia com HTTP 403 tentativas de leitura de arquivos internos, checkpoints, backups e credenciais', async () => {
    const internalTargets = [
      '/data/official_caixa_contests_cache.json',
      '/data/firestore_migration_checkpoint.json',
      '/data/official_caixa_raw_audit_log.json',
      '/.env',
      '/.env.example',
      '/firebase-applet-config.json',
      '/firestore.rules',
      '/scripts/migrateOfficialHistoryToFirestore.mjs',
      '/api/lottery/../../data/official_caixa_contests_cache.json',
    ];

    for (const target of internalTargets) {
      const res = await httpGetJson(target);
      expect(res.status).toBe(403);
    }
  });

  it('4.2 Verifica que FIREBASE_SERVICE_ACCOUNT_JSON e GOOGLE_APPLICATION_CREDENTIALS foram removidos de .env.example e /public/data foi limpo', () => {
    const envContent = fs.readFileSync(ENV_EXAMPLE_PATH, 'utf8');
    expect(envContent).not.toContain('FIREBASE_SERVICE_ACCOUNT_JSON');
    expect(envContent).not.toContain('GOOGLE_APPLICATION_CREDENTIALS');
    expect(fs.existsSync(PUBLIC_MIN_JSON_PATH)).toBe(false);
  });
});

describe('FASE 3.1.1 — 5. Testes de Integração Android e Web (Estados de UI, Histórico Incompleto e Ausência de Dados Fictícios)', () => {
  it('5.1 Distingue corretamente Histórico Disponível (AVAILABLE), Não Importado (NOT_IMPORTED) e Histórico Incompleto (INCOMPLETE)', () => {
    // 1. Sem dados -> NOT_IMPORTED (jamais inventa dados fictícios)
    const emptyState = createInitialPhase3HistoryUiState();
    expect(emptyState.visualState).toBe(Phase3HistoryVisualState.NOT_IMPORTED);
    expect(emptyState.currentPageResult.items).toHaveLength(0);

    // 2. Com os 3.080 concursos completos -> AVAILABLE + isCompleteHistory = true
    const fullState = createInitialPhase3HistoryUiState(sharedStore.getRepository());
    expect(fullState.visualState).toBe(Phase3HistoryVisualState.AVAILABLE);
    expect(fullState.isCompleteHistory).toBe(true);
    expect(fullState.integrityStatus).toBe('HEALTHY_COMPLETE');

    // 3. Com histórico parcial (ex.: faltando concurso #2) -> INCOMPLETE
    const c1 = sharedStore.getRepository().getValidatedContestByNumber(1)!;
    const c3 = sharedStore.getRepository().getValidatedContestByNumber(3)!;
    const partialRepo = new OfficialCaixaContestRepository([c1, c3]);
    const incompleteState = createInitialPhase3HistoryUiState(partialRepo);
    expect(incompleteState.visualState).toBe(Phase3HistoryVisualState.INCOMPLETE);
    expect(incompleteState.isCompleteHistory).toBe(false);
    expect(incompleteState.integrityStatus).toBe('INCOMPLETE_HISTORY');
  });

  it('5.2 Verifica contrato Android/Web de completude (verifyHistoryCompleteness) e deduplicação entre páginas', () => {
    const checkComplete = verifyHistoryCompleteness({
      totalValidatedContests: 3080,
      firstContestNumber: 1,
      lastContestNumber: 3080,
      missingGapsCount: 0,
    });
    expect(checkComplete.isCompleteHistory).toBe(true);

    const checkPartial = verifyHistoryCompleteness({
      totalValidatedContests: 100,
      firstContestNumber: 1,
      lastContestNumber: 3080,
      missingGapsCount: 2980,
    });
    expect(checkPartial.isCompleteHistory).toBe(false);

    const c3080 = sharedStore.getRepository().getValidatedContestByNumber(3080)!;
    const c3079 = sharedStore.getRepository().getValidatedContestByNumber(3079)!;
    const merged: readonly Contest[] = mergeCursorPagesWithoutDuplicates(
      [c3080, c3079],
      [c3079],
      'desc'
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].contestNumber).toBe(3080);
    expect(merged[1].contestNumber).toBe(3079);
  });
});
