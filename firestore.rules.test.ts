/**
 * MÓDULO 8 & 9: SECURITY & TESTING — Testes Positivos e Negativos Firestore (Fases 1.2 e 3/10)
 *
 * Cobre explicitamente todos os cenários da Seção 4 da Fase 1.2 e da Seção 13 da Fase 3/10:
 * - Isolamento cruzado entre Usuário A, Usuário B e Anônimo
 * - Concursos Públicos (/contests):
 *   - Leitura pública de VALIDATED (Positivo)
 *   - Bloqueio de PENDING_VALIDATION (Negativo)
 *   - Bloqueio de REJECTED e NEEDS_REVIEW para clientes (Negativo)
 *   - Bloqueio de gravação/alteração/exclusão de concursos oficiais pelo cliente (Negativo)
 * - Proteção dos Logs Administrativos (/import_batches e /import_audit_logs):
 *   - Bloqueio para clientes anônimos e usuários autenticados comuns (Negativo)
 *   - Acesso administrativo controlado apenas para admin verificado (Positivo)
 *   - Bloqueio total de escrita direta via cliente mesmo para admin (Negativo — gravação restrita ao backend)
 * - Integração Real via Rede contra o Cloud Firestore Remoto (`affable-keep-6c70r` / `ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff`).
 */

import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { db } from './src/firebase/firebaseClient';
import {
  SimulatedAuthContext,
  evaluateFirestoreRuleRequest,
} from './src/testing/firestoreIsolationSimulator';

const USER_A: SimulatedAuthContext = {
  uid: 'user_A_uid_111',
  email: 'usera@example.com',
  email_verified: true,
};

const USER_B: SimulatedAuthContext = {
  uid: 'user_B_uid_222',
  email: 'userb@example.com',
  email_verified: true,
};

const VERIFIED_ADMIN: SimulatedAuthContext = {
  uid: 'admin_uid_999',
  email: 'adrianosemprefiel@gmail.com',
  email_verified: true,
  isRegisteredAdminInDb: true,
};

const SPOOFED_UNVERIFIED_ADMIN: SimulatedAuthContext = {
  uid: 'spoof_uid_000',
  email: 'adrianosemprefiel@gmail.com',
  email_verified: false,
};

const USER_A_CONFIG = {
  userId: USER_A.uid,
  budgetPerContestCents: 3000,
  unitBetPriceCents: 600,
  selectedStrategy: 'MISTA',
  hotMin: 2,
  hotMax: 3,
  midMin: 1,
  midMax: 2,
  coldMin: 1,
  coldMax: 2,
  updatedAt: '2026-10-31T18:00:00.000Z',
};

const USER_B_CONFIG = {
  ...USER_A_CONFIG,
  userId: USER_B.uid,
};

const USER_A_GAME = {
  id: 'game_A1',
  userId: USER_A.uid,
  contestTarget: 3080,
  numbers: [4, 12, 23, 38, 45, 59],
  strategy: 'MISTA',
  generationParameters: 'hot=3,mid=2,cold=1',
  generatedAt: '2026-10-31T18:00:00.000Z',
  budgetReferenceCents: 3000,
};

const USER_B_GAME = {
  ...USER_A_GAME,
  id: 'game_B1',
  userId: USER_B.uid,
};

const USER_A_SESSION_OPEN = {
  id: 'sess_A1',
  userId: USER_A.uid,
  contestId: 3080,
  budgetLimitCents: 3000,
  unitPriceCents: 600,
  games: ['game_A1'],
  totalCostCents: 600,
  actualResult: [],
  prizeResultCents: 0,
  status: 'OPEN',
  createdAt: '2026-10-31T18:00:00.000Z',
};

describe('FASE 1.2 & FASE 3/10 — Avaliação Determinística Local das Regras Firestore (Isolamento, Concursos e Auditoria Admin)', () => {
  it('1. Usuário A (Positivos): Criar seus próprios dados, ler seus próprios dados e atualizar somente campos permitidos', () => {
    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'create',
        auth: USER_A,
        incomingData: USER_A_CONFIG,
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/generated_games/game_A1`,
        operation: 'create',
        auth: USER_A,
        incomingData: USER_A_GAME,
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/betting_sessions/sess_A1`,
        operation: 'create',
        auth: USER_A,
        incomingData: USER_A_SESSION_OPEN,
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'get',
        auth: USER_A,
        existingData: USER_A_CONFIG,
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'update',
        auth: USER_A,
        existingData: USER_A_CONFIG,
        incomingData: {
          ...USER_A_CONFIG,
          budgetPerContestCents: 4800,
          updatedAt: '2026-10-31T18:30:00.000Z',
        },
      }).allowed
    ).toBe(true);
  });

  it('2. Usuário B (Positivos Próprios): Criar seus próprios dados e ler seus próprios dados', () => {
    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_B.uid}/config/default`,
        operation: 'create',
        auth: USER_B,
        incomingData: USER_B_CONFIG,
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_B.uid}/generated_games/game_B1`,
        operation: 'create',
        auth: USER_B,
        incomingData: USER_B_GAME,
      }).allowed
    ).toBe(true);
  });

  it('3. Usuário B (Negativos Cruzados contra A): Tentar ler, modificar e excluir os dados de A', () => {
    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'get',
        auth: USER_B,
        existingData: USER_A_CONFIG,
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'update',
        auth: USER_B,
        existingData: USER_A_CONFIG,
        incomingData: { ...USER_A_CONFIG, budgetPerContestCents: 90000 },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/generated_games/game_A1`,
        operation: 'delete',
        auth: USER_B,
        existingData: USER_A_GAME,
      }).allowed
    ).toBe(false);
  });

  it('4. Usuário Não Autenticado (Negativos): Tentar ler dados privados e tentar gravar dados privados', () => {
    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'get',
        auth: null,
        existingData: USER_A_CONFIG,
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: `/users/${USER_A.uid}/config/default`,
        operation: 'create',
        auth: null,
        incomingData: USER_A_CONFIG,
      }).allowed
    ).toBe(false);
  });

  it('5. Fase 3 — Concursos Públicos: Leitura de VALIDATED permitida; bloqueio de PENDING_VALIDATION, REJECTED, NEEDS_REVIEW e bloqueio total de escrita pelo cliente', () => {
    // Leitura pública de concurso VALIDATED (Positivo)
    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3079',
        operation: 'get',
        auth: null,
        existingData: { contestNumber: 3079, validationStatus: 'VALIDATED' },
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3079',
        operation: 'list',
        auth: null,
        existingData: { contestNumber: 3079, validationStatus: 'VALIDATED' },
      }).allowed
    ).toBe(true);

    // Bloqueio de PENDING_VALIDATION para cliente anônimo e usuário comum (Negativo)
    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3080',
        operation: 'get',
        auth: null,
        existingData: { contestNumber: 3080, validationStatus: 'PENDING_VALIDATION' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3080',
        operation: 'get',
        auth: USER_A,
        existingData: { contestNumber: 3080, validationStatus: 'PENDING_VALIDATION' },
      }).allowed
    ).toBe(false);

    // Bloqueio de REJECTED e NEEDS_REVIEW para usuário comum (Negativo)
    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3081',
        operation: 'get',
        auth: USER_A,
        existingData: { contestNumber: 3081, validationStatus: 'REJECTED' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3082',
        operation: 'list',
        auth: USER_A,
        existingData: { contestNumber: 3082, validationStatus: 'NEEDS_REVIEW' },
      }).allowed
    ).toBe(false);

    // Bloqueio de gravação, alteração ou exclusão de concursos oficiais por qualquer cliente (inclusive admin via client SDK)
    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3079',
        operation: 'create',
        auth: USER_A,
        incomingData: { contestNumber: 3079, validationStatus: 'VALIDATED' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3079',
        operation: 'update',
        auth: VERIFIED_ADMIN,
        existingData: { contestNumber: 3079, validationStatus: 'VALIDATED' },
        incomingData: { contestNumber: 3079, validationStatus: 'SUPERSEDED' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/contests/3079',
        operation: 'delete',
        auth: VERIFIED_ADMIN,
        existingData: { contestNumber: 3079, validationStatus: 'VALIDATED' },
      }).allowed
    ).toBe(false);
  });

  it('6. Fase 3 — Proteção dos Logs Administrativos (/import_batches, /import_audit_logs) e /system_config/lottery_data', () => {
    // Usuário comum ou anônimo NÃO pode ler /import_batches nem /import_audit_logs
    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_batches/batch_01',
        operation: 'get',
        auth: USER_A,
        existingData: { batchId: 'batch_01' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_audit_logs/log_01',
        operation: 'get',
        auth: null,
        existingData: { logId: 'log_01' },
      }).allowed
    ).toBe(false);

    // Spoofed admin com email_verified == false é bloqueado (Email Spoofing Test)
    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_audit_logs/log_01',
        operation: 'get',
        auth: SPOOFED_UNVERIFIED_ADMIN,
        existingData: { logId: 'log_01' },
      }).allowed
    ).toBe(false);

    // Admin verificado pode inspecionar /import_batches/{batchId} e /import_audit_logs/{logId} via get
    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_batches/batch_01',
        operation: 'get',
        auth: VERIFIED_ADMIN,
        existingData: { batchId: 'batch_01' },
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_audit_logs/log_01',
        operation: 'get',
        auth: VERIFIED_ADMIN,
        existingData: { logId: 'log_01' },
      }).allowed
    ).toBe(true);

    // Nenhum cliente pode gravar diretamente em /import_audit_logs ou /system_config/lottery_data
    expect(
      evaluateFirestoreRuleRequest({
        path: '/import_audit_logs/log_01',
        operation: 'create',
        auth: VERIFIED_ADMIN,
        incomingData: { logId: 'log_01' },
      }).allowed
    ).toBe(false);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/system_config/lottery_data',
        operation: 'get',
        auth: null,
        existingData: { id: 'lottery_data' },
      }).allowed
    ).toBe(true);

    expect(
      evaluateFirestoreRuleRequest({
        path: '/system_config/lottery_data',
        operation: 'update',
        auth: USER_A,
        existingData: { id: 'lottery_data' },
        incomingData: { id: 'lottery_data', unitBetPriceCents: 100 },
      }).allowed
    ).toBe(false);
  });

  it('7. Fase 6.2 — Proteção estrita de /aiConversations e /aiAuditRecords contra acesso direto do cliente (somente backend)', () => {
    for (const path of ['/aiConversations/conv_1', '/aiAuditRecords/audit_1']) {
      for (const op of ['get', 'list', 'create', 'update', 'delete'] as const) {
        for (const authCtx of [null, USER_A, USER_B, VERIFIED_ADMIN]) {
          expect(
            evaluateFirestoreRuleRequest({
              path,
              operation: op,
              auth: authCtx,
              existingData: { userId: USER_A.uid },
              incomingData: { userId: USER_A.uid },
            }).allowed
          ).toBe(false);
        }
      }
    }
  });
});

describe('FASE 3/10 — Teste Real via Rede contra a Instância Cloud Firestore Remota (affable-keep-6c70r / ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff)', () => {
  it('Verifica em servidor remoto real o bloqueio gRPC PERMISSION_DENIED para escrita em /contests, /import_audit_logs e leitura privada sem autenticação', async () => {
    let unauthReadDenied = false;
    try {
      await getDocFromServer(doc(db, 'users', USER_A.uid, 'config', 'default'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
        unauthReadDenied = true;
      }
    }
    expect(unauthReadDenied).toBe(true);

    let publicContestWriteDenied = false;
    try {
      await setDoc(doc(db, 'contests', '3079'), {
        contestNumber: 3079,
        validationStatus: 'VALIDATED',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
        publicContestWriteDenied = true;
      }
    }
    expect(publicContestWriteDenied).toBe(true);

    let auditLogWriteDenied = false;
    try {
      await setDoc(doc(db, 'import_audit_logs', 'log_test_client'), {
        logId: 'log_test_client',
        contestNumber: 3079,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
        auditLogWriteDenied = true;
      }
    }
    expect(auditLogWriteDenied).toBe(true);

    let aiConversationWriteDenied = false;
    try {
      await setDoc(doc(db, 'aiConversations', 'conv_test_client'), {
        conversationId: 'conv_test_client',
        userId: USER_A.uid,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
        aiConversationWriteDenied = true;
      }
    }
    expect(aiConversationWriteDenied).toBe(true);

    let aiAuditRecordReadDenied = false;
    try {
      await getDocFromServer(doc(db, 'aiAuditRecords', 'audit_test_client'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
        aiAuditRecordReadDenied = true;
      }
    }
    expect(aiAuditRecordReadDenied).toBe(true);
  });
});
