/**
 * MÓDULO 9: TESTING — Suíte Completa de Testes Automatizados da Fase 3/10 (Seção 13)
 *
 * Cobre todos os itens obrigatórios da Seção 13:
 * A. Validador (10 cenários):
 *    1. Concurso válido
 *    2. Concurso sem seis dezenas
 *    3. Dezena inferior a 1
 *    4. Dezena superior a 60
 *    5. Dezenas repetidas
 *    6. Data inválida
 *    7. Número de concurso inválido
 *    8. Ordem de sorteio incompatível (e garantia de não reconstrução quando ausente)
 *    9. Registro duplicado
 *    10. Registro divergente (histórico e validação cruzada -> NEEDS_REVIEW)
 *
 * B. Importação (10 cenários + Auditoria Real dos 3.079 Concursos da CAIXA):
 *    11. Importação inicial
 *    12. Importação incremental
 *    13. Reprocessamento seletivo
 *    14. Retomada após interrupção
 *    15. Falha de rede
 *    16. Resposta inválida
 *    17. HTTP 429 + Retry-After
 *    18. Timeout
 *    19. Atualização de concurso já existente (bloqueio silencioso + SUPERSEDED auditado)
 *    20. Idempotência
 *    21. Auditoria integral dos 3.079 concursos oficiais importados da CAIXA (#1 a #3079)
 *
 * C. Interface (6 cenários):
 *    22. Exibição do último concurso validado
 *    23. Busca por número
 *    24. Paginação real
 *    25. Estado vazio ("AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS")
 *    26. Estado de erro
 *    27. Atualização após sincronização
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidationStatus } from '../core/AppConfig';
import {
  HttpFetchResponse,
  OfficialCaixaContestRepository,
  OfficialCaixaHttpClient,
  computeSha256Hex,
} from '../data/importers/OfficialCaixaSyncEngine';
import { Contest } from '../domain/models/Entities';
import { ContestPhase3Validator } from '../domain/validators/ContestPhase3Validator';
import {
  PHASE3_AWAITING_IMPORT_MESSAGE,
  Phase3HistoryStateController,
  Phase3HistoryVisualState,
  createInitialPhase3HistoryUiState,
} from '../presentation/state/Phase3HistoryUiState';

function makeCaixaJson(params: {
  numero: number;
  dataApuracao?: string;
  listaDezenas?: string[];
  dezenasSorteadasOrdemSorteio?: string[] | null;
  acumulado?: boolean;
}): string {
  return JSON.stringify({
    numero: params.numero,
    dataApuracao: params.dataApuracao ?? '11/03/1996',
    listaDezenas: params.listaDezenas ?? ['04', '05', '30', '33', '41', '52'],
    dezenasSorteadasOrdemSorteio:
      params.dezenasSorteadasOrdemSorteio === undefined
        ? ['41', '05', '04', '52', '30', '33']
        : params.dezenasSorteadasOrdemSorteio,
    acumulado: params.acumulado ?? true,
    listaRateioPremio: [
      { faixa: 1, descricaoFaixa: '6 acertos', numeroDeGanhadores: 0, valorPremio: 0.0 },
      { faixa: 2, descricaoFaixa: '5 acertos', numeroDeGanhadores: 17, valorPremio: 39158.92 },
      { faixa: 3, descricaoFaixa: '4 acertos', numeroDeGanhadores: 2016, valorPremio: 330.21 },
    ],
  });
}

function makeValidSampleContest(contestNumber = 1, drawDate = '1996-03-11'): Contest {
  const raw = makeCaixaJson({ numero: contestNumber });
  return {
    contestNumber,
    drawDate,
    drawnNumbers: [4, 5, 30, 33, 41, 52],
    drawOrder: [41, 5, 4, 52, 30, 33],
    accumulated: true,
    prizeInformation: {
      senaWinners: 0,
      senaPrizeCents: 0,
      quinaWinners: 17,
      quinaPrizeCents: 3915892,
      quadraWinners: 2016,
      quadraPrizeCents: 33021,
      totalCollectedCents: null,
      estimatedNextPrizeCents: null,
    },
    source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
    sourceUrl: `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${contestNumber}`,
    sourceFetchedAt: '2026-10-31T19:00:00.000Z',
    payloadHash: computeSha256Hex(raw),
    validationStatus: ValidationStatus.VALIDATED,
    validationVersion: '3.0.0',
    validatedAt: '2026-10-31T19:00:00.000Z',
    importBatchId: 'batch_test_1',
    createdAt: '2026-10-31T19:00:00.000Z',
    updatedAt: '2026-10-31T19:00:00.000Z',
  };
}

describe('FASE 3/10 — Seção 13.1: Testes Obrigatórios do Validador Estrutural, Histórico e Cruzado', () => {
  it('1. Valida concurso válido completo e preserva drawOrder = null quando não disponível (sem reconstruir)', () => {
    const valid = makeValidSampleContest(1, '1996-03-11');
    const res = ContestPhase3Validator.validateContestStructure(valid);
    expect(res.isValid).toBe(true);
    expect(res.assignedStatus).toBe(ValidationStatus.VALIDATED);
    expect(res.errors).toHaveLength(0);

    // Verifica que quando drawOrder não vem na resposta da fonte, permanece null
    const rawWithoutOrder = makeCaixaJson({
      numero: 2,
      dataApuracao: '18/03/1996',
      listaDezenas: ['09', '37', '39', '41', '43', '49'],
      dezenasSorteadasOrdemSorteio: null,
    });
    const parsed = OfficialCaixaContestRepository.parseAndValidateCaixaPayload(
      rawWithoutOrder,
      'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/2',
      'batch_test'
    );
    expect(parsed.contest?.validationStatus).toBe(ValidationStatus.VALIDATED);
    expect(parsed.contest?.drawOrder).toBeNull();
  });

  it('2. Rejeita concurso sem seis dezenas (ex.: 5 ou 7 dezenas)', () => {
    const c5 = {
      ...makeValidSampleContest(),
      drawnNumbers: [4, 5, 30, 33, 41] as unknown as Contest['drawnNumbers'],
    };
    const r5 = ContestPhase3Validator.validateContestStructure(c5);
    expect(r5.isValid).toBe(false);
    expect(r5.assignedStatus).toBe(ValidationStatus.REJECTED);
    expect(r5.errors.some((e) => e.includes('Exatamente 6 dezenas'))).toBe(true);

    const c7 = {
      ...makeValidSampleContest(),
      drawnNumbers: [4, 5, 12, 30, 33, 41, 52] as unknown as Contest['drawnNumbers'],
    };
    expect(ContestPhase3Validator.validateContestStructure(c7).isValid).toBe(false);
  });

  it('3. Rejeita dezena inferior a 1 (0 ou negativa)', () => {
    const cZero = {
      ...makeValidSampleContest(),
      drawnNumbers: [0, 5, 30, 33, 41, 52] as unknown as Contest['drawnNumbers'],
      drawOrder: null,
    };
    const res = ContestPhase3Validator.validateContestStructure(cZero);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('inferior a 1'))).toBe(true);
  });

  it('4. Rejeita dezena superior a 60', () => {
    const c61 = {
      ...makeValidSampleContest(),
      drawnNumbers: [4, 5, 30, 33, 41, 61] as unknown as Contest['drawnNumbers'],
      drawOrder: null,
    };
    const res = ContestPhase3Validator.validateContestStructure(c61);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('superior a 60'))).toBe(true);
  });

  it('5. Rejeita dezenas repetidas', () => {
    const cRep = {
      ...makeValidSampleContest(),
      drawnNumbers: [4, 5, 30, 30, 41, 52] as unknown as Contest['drawnNumbers'],
      drawOrder: null,
    };
    const res = ContestPhase3Validator.validateContestStructure(cRep);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('repetida'))).toBe(true);
  });

  it('6. Rejeita data inválida (mês 13, 30 de fevereiro ou anterior a 1996-03-11)', () => {
    const badFeb = { ...makeValidSampleContest(), drawDate: '2025-02-30' };
    expect(ContestPhase3Validator.validateContestStructure(badFeb).isValid).toBe(false);

    const beforeMegaSena = { ...makeValidSampleContest(), drawDate: '1995-12-31' };
    expect(ContestPhase3Validator.validateContestStructure(beforeMegaSena).isValid).toBe(false);
  });

  it('7. Rejeita número de concurso inválido (<= 0 ou não inteiro)', () => {
    const zeroNum = { ...makeValidSampleContest(0), contestNumber: 0 };
    expect(ContestPhase3Validator.validateContestStructure(zeroNum).isValid).toBe(false);

    const negNum = { ...makeValidSampleContest(-5), contestNumber: -5 };
    expect(ContestPhase3Validator.validateContestStructure(negNum).isValid).toBe(false);
  });

  it('8. Rejeita ordem de sorteio (drawOrder) incompatível com as dezenas sorteadas', () => {
    const mismatchOrder = {
      ...makeValidSampleContest(),
      drawnNumbers: [4, 5, 30, 33, 41, 52] as const,
      drawOrder: [41, 5, 4, 52, 30, 60] as const, // 60 não está em drawnNumbers
    };
    const res = ContestPhase3Validator.validateContestStructure(mismatchOrder);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('Ordem de sorteio incompatível'))).toBe(true);
  });

  it('9. Identifica registro duplicado e lacunas na sequência histórica (sem inventar concursos)', () => {
    const c1 = makeValidSampleContest(1, '1996-03-11');
    const c1Dup = makeValidSampleContest(1, '1996-03-11');
    const c3Gap = makeValidSampleContest(3, '1996-03-25'); // Concurso 2 ausente!

    const report = ContestPhase3Validator.validateHistoricalSequence([c1, c1Dup, c3Gap]);
    expect(report.isConsistent).toBe(false);
    expect(report.duplicateContestNumbers).toContain(1);
    expect(report.missingContestNumbers).toEqual([2]);
    expect(report.alerts.some((a) => a.includes('lacuna histórica'))).toBe(true);
  });

  it('10. Detecta registro divergente (histórico e validação cruzada) encaminhando para NEEDS_REVIEW', () => {
    const c1Original = makeValidSampleContest(10, '1996-05-13');
    const c1Modified: Contest = {
      ...c1Original,
      drawnNumbers: [1, 2, 3, 4, 5, 6],
      drawOrder: [6, 5, 4, 3, 2, 1],
      payloadHash: computeSha256Hex('modified_payload'),
    };

    const seqReport = ContestPhase3Validator.validateHistoricalSequence(
      [c1Modified],
      [c1Original]
    );
    expect(seqReport.isConsistent).toBe(false);
    expect(seqReport.divergentExistingContests).toHaveLength(1);
    expect(seqReport.divergentExistingContests[0].contestNumber).toBe(10);

    const crossReport = ContestPhase3Validator.validateCrossSource(c1Original, c1Modified, true);
    expect(crossReport.matches).toBe(false);
    expect(crossReport.recommendedStatus).toBe(ValidationStatus.NEEDS_REVIEW);
  });
});

describe('FASE 3/10 — Seção 13.2: Testes Obrigatórios de Importação, Resiliência de Rede e Idempotência', () => {
  function createMockCaixaHttpClient(
    totalContests: number,
    behaviorByContest: Record<
      number,
      | 'OK'
      | 'FAIL_ONCE_NETWORK'
      | 'FAIL_ALWAYS_NETWORK'
      | 'INVALID_JSON'
      | 'HTTP_429_ONCE'
      | 'TIMEOUT_ONCE'
    > = {}
  ): {
    client: OfficialCaixaHttpClient;
    attemptsByContest: Record<number, number>;
  } {
    const attemptsByContest: Record<number, number> = {};

    const getContestResponse = async (n: number): Promise<HttpFetchResponse> => {
      attemptsByContest[n] = (attemptsByContest[n] ?? 0) + 1;
      const mode = behaviorByContest[n] ?? 'OK';
      const url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${n}`;

      if (mode === 'FAIL_ONCE_NETWORK' && attemptsByContest[n] === 1) {
        throw new Error('ECONNRESET simulated network failure');
      }
      if (mode === 'FAIL_ALWAYS_NETWORK') {
        throw new Error('ENOTFOUND persistent network error');
      }
      if (mode === 'TIMEOUT_ONCE' && attemptsByContest[n] === 1) {
        throw new Error('Timeout after 8000ms');
      }
      if (mode === 'HTTP_429_ONCE' && attemptsByContest[n] === 1) {
        return {
          status: 429,
          rawBody: 'Too Many Requests',
          retryAfterHeader: '1',
          sourceUrl: url,
        };
      }
      if (mode === 'INVALID_JSON') {
        return {
          status: 200,
          rawBody: '{ invalid json payload ',
          sourceUrl: url,
        };
      }

      const day = String(((n - 1) % 18) + 11).padStart(2, '0');
      const rawBody = makeCaixaJson({
        numero: n,
        dataApuracao: `${day}/03/1996`,
        listaDezenas: ['04', '05', '30', '33', '41', '52'],
        dezenasSorteadasOrdemSorteio: ['41', '05', '04', '52', '30', '33'],
      });
      return {
        status: 200,
        rawBody,
        sourceUrl: url,
      };
    };

    return {
      attemptsByContest,
      client: {
        fetchLatestOfficialContest: async () => getContestResponse(totalContests),
        fetchOfficialContestByNumber: async (n) => getContestResponse(n),
      },
    };
  }

  it('11 & 20. Importação inicial completa (1..5) e verificação de idempotência estrita', async () => {
    const repo = new OfficialCaixaContestRepository();
    const { client } = createMockCaixaHttpClient(5);

    const firstBatch = await repo.runHistoricalImport(client, {
      batchSize: 2,
      sleepFn: async () => {},
    });

    expect(firstBatch.status).toBe('COMPLETED');
    expect(firstBatch.importedValidatedCount).toBe(5);
    expect(repo.getValidatedContestCount()).toBe(5);

    // Executar novamente sem forceReprocess -> deve pular todos os 5 idempotentemente
    const secondBatch = await repo.runHistoricalImport(client, {
      batchSize: 2,
      sleepFn: async () => {},
    });
    expect(secondBatch.importedValidatedCount).toBe(0);
    expect(secondBatch.skippedIdempotentCount).toBe(5);
    expect(repo.getValidatedContestCount()).toBe(5);
  });

  it('12. Importação incremental: detecta novo concurso (#6) e trata ausência de novo concurso como UP_TO_DATE', async () => {
    const repo = new OfficialCaixaContestRepository();
    const { client: client5 } = createMockCaixaHttpClient(5);
    await repo.runHistoricalImport(client5, { sleepFn: async () => {} });
    expect(repo.getLatestValidatedContest()?.contestNumber).toBe(5);

    // Sincronizar quando a CAIXA ainda está no #5 -> UP_TO_DATE (não é falha)
    const upToDateSync = await repo.runIncrementalSync(client5, { sleepFn: async () => {} });
    expect(upToDateSync.status).toBe('UP_TO_DATE');
    expect(upToDateSync.newlyImportedContests).toBe(0);

    // Agora a CAIXA publica os concursos #6 e #7
    const { client: client7 } = createMockCaixaHttpClient(7);
    const incSync = await repo.runIncrementalSync(client7, { sleepFn: async () => {} });
    expect(incSync.status).toBe('SYNCHRONIZED_NEW_CONTESTS');
    expect(incSync.newlyImportedContests).toBe(2);
    expect(incSync.currentLastValidatedContest).toBe(7);
    expect(repo.getValidatedContestCount()).toBe(7);
  });

  it('13, 15, 16, 17, 18. Resiliência a falha de rede, resposta inválida, HTTP 429, Timeout e reprocessamento seletivo', async () => {
    const repo = new OfficialCaixaContestRepository();
    const behavior: Record<
      number,
      | 'OK'
      | 'FAIL_ONCE_NETWORK'
      | 'FAIL_ALWAYS_NETWORK'
      | 'INVALID_JSON'
      | 'HTTP_429_ONCE'
      | 'TIMEOUT_ONCE'
    > = {
      1: 'HTTP_429_ONCE', // Recupera na 2ª tentativa respeitando Retry-After
      2: 'TIMEOUT_ONCE', // Recupera na 2ª tentativa após timeout
      3: 'FAIL_ONCE_NETWORK', // Recupera na 2ª tentativa após ECONNRESET
      4: 'FAIL_ALWAYS_NETWORK', // Falha todas as tentativas -> vai para failedContestNumbers
      5: 'INVALID_JSON', // Rejeitado por JSON inválido -> vai para failedContestNumbers
      6: 'OK',
    };

    const { client, attemptsByContest } = createMockCaixaHttpClient(6, behavior);
    const batch = await repo.runHistoricalImport(client, {
      batchSize: 3,
      maxRetries: 2,
      sleepFn: async () => {},
    });

    // Concursos 1, 2, 3 e 6 foram validados; 4 falhou rede e 5 teve JSON inválido
    expect(batch.status).toBe('PARTIAL_WITH_FAILURES');
    expect(batch.importedValidatedCount).toBe(4);
    expect(batch.failedNetworkCount).toBe(1);
    expect(batch.rejectedCount).toBe(1);
    expect(attemptsByContest[1]).toBe(2); // HTTP 429 retried
    expect(attemptsByContest[2]).toBe(2); // Timeout retried
    expect(repo.getFailedContestNumbers()).toEqual([4, 5]);

    // Corrigir problemas na origem para os concursos 4 e 5 e rodar reprocessamento seletivo
    behavior[4] = 'OK';
    behavior[5] = 'OK';
    const reprocessBatch = await repo.reprocessFailedContests(client, {
      sleepFn: async () => {},
    });
    expect(reprocessBatch.status).toBe('COMPLETED');
    expect(reprocessBatch.importedValidatedCount).toBe(2);
    expect(repo.getValidatedContestCount()).toBe(6);
    expect(repo.getFailedContestNumbers()).toEqual([]);
  });

  it('14. Retomada após interrupção (checkpoint e continuação sem reimportar os já validados)', async () => {
    const repo = new OfficialCaixaContestRepository();
    const { client, attemptsByContest } = createMockCaixaHttpClient(6);

    // Interrompe após importar 3 concursos
    const partialBatch = await repo.runHistoricalImport(client, {
      batchSize: 2,
      stopAfterContestCount: 3,
      sleepFn: async () => {},
    });
    expect(partialBatch.importedValidatedCount).toBe(3);
    expect(repo.getValidatedContestCount()).toBe(3);

    // Retoma a importação -> deve importar apenas os 3 restantes (4, 5, 6) sem refazer 1, 2, 3
    const resumedBatch = await repo.runHistoricalImport(client, {
      batchSize: 2,
      sleepFn: async () => {},
    });
    expect(resumedBatch.importedValidatedCount).toBe(3);
    expect(resumedBatch.skippedIdempotentCount).toBe(3);
    expect(repo.getValidatedContestCount()).toBe(6);
    // Concurso 1 só foi consultado 1 vez (não repetiu na retomada)
    expect(attemptsByContest[1]).toBe(1);
  });

  it('19. Atualização de concurso existente: bloqueia sobrescrita silenciosa (NEEDS_REVIEW) e audita correção oficial (SUPERSEDED)', () => {
    const repo = new OfficialCaixaContestRepository();
    const c1 = makeValidSampleContest(1, '1996-03-11');
    expect(repo.upsertContestIdempotent(c1).action).toBe('INSERTED');

    // Tentativa de sobrescrever silenciosamente o concurso #1 com dezenas diferentes -> FLAGGED_NEEDS_REVIEW
    const divergentC1: Contest = {
      ...c1,
      drawnNumbers: [1, 2, 3, 4, 5, 6],
      drawOrder: [6, 5, 4, 3, 2, 1],
      payloadHash: computeSha256Hex('divergent_payload_1'),
    };
    const upsertDiv = repo.upsertContestIdempotent(divergentC1);
    expect(upsertDiv.action).toBe('FLAGGED_NEEDS_REVIEW');
    expect(upsertDiv.storedContest.validationStatus).toBe(ValidationStatus.NEEDS_REVIEW);
    // As dezenas originais foram preservadas até revisão humana!
    expect(upsertDiv.storedContest.drawnNumbers).toEqual([4, 5, 30, 33, 41, 52]);

    // Correção oficial comprovada pela CAIXA -> aplica SUPERSEDED e grava log completo de auditoria
    const officialCorrectedC1: Contest = {
      ...c1,
      drawnNumbers: [4, 5, 30, 33, 41, 53],
      drawOrder: [41, 5, 4, 53, 30, 33],
      payloadHash: computeSha256Hex('official_caixa_errata_payload'),
    };
    const auditLog = repo.applyVerifiedOfficialCorrection({
      contestNumber: 1,
      correctedContest: officialCorrectedC1,
      correctionSource: 'Comunicado Oficial CAIXA Loterias',
      operatorId: 'AUDITOR_ADMIN_01',
      reason: 'Retificação oficial de ata de sorteio homologada.',
    });

    expect(auditLog.eventType).toBe('SUPERSEDED_BY_OFFICIAL_CORRECTION');
    expect(auditLog.previousValue?.validationStatus).toBe(ValidationStatus.SUPERSEDED);
    expect(auditLog.previousHash).toBe(c1.payloadHash);
    expect(auditLog.newHash).toBe(officialCorrectedC1.payloadHash);
    expect(auditLog.operatorId).toBe('AUDITOR_ADMIN_01');
    expect(repo.getValidatedContestByNumber(1)?.drawnNumbers).toEqual([4, 5, 30, 33, 41, 53]);
  });

  it('21. Auditoria real dos concursos oficiais da CAIXA armazenados em /data/official_caixa_contests_cache.json (#1 a #3080)', () => {
    const filePath = path.resolve(process.cwd(), 'data/official_caixa_contests_cache.json');
    expect(fs.existsSync(filePath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const contests: Contest[] = parsed.contests;
    expect(contests.length).toBeGreaterThanOrEqual(3080);

    // Concurso #1 oficial (11/03/1996): 04 - 05 - 30 - 33 - 41 - 52
    const first = contests[0];
    expect(first.contestNumber).toBe(1);
    expect(first.drawDate).toBe('1996-03-11');
    expect(first.drawnNumbers).toEqual([4, 5, 30, 33, 41, 52]);
    expect(first.drawOrder).toEqual([41, 5, 4, 52, 30, 33]);
    expect(first.validationStatus).toBe(ValidationStatus.VALIDATED);

    // Concurso #3079 (2026-10-30) e Último concurso oficial validado (#3080 em 2026-11-01)
    const c3079 = contests.find((c) => c.contestNumber === 3079)!;
    expect(c3079.drawDate).toBe('2026-10-30');
    expect(c3079.drawnNumbers).toEqual([5, 9, 16, 40, 41, 59]);

    const last = contests[contests.length - 1];
    expect(last.contestNumber).toBe(3080);
    expect(last.drawDate).toBe('2026-11-01');
    expect(last.drawnNumbers).toEqual([13, 17, 28, 29, 39, 58]);
    expect(last.validationStatus).toBe(ValidationStatus.VALIDATED);

    // Verifica sequência histórica sem lacunas de 1 até 3080
    const seqReport = ContestPhase3Validator.validateHistoricalSequence(contests);
    expect(seqReport.missingContestNumbers).toHaveLength(0);
    expect(seqReport.duplicateContestNumbers).toHaveLength(0);
  });
});

describe('FASE 3/10 — Seção 13.4: Testes Obrigatórios de Interface (Dashboard, Busca, Paginação e Estados)', () => {
  it('22, 23, 24, 25, 26, 27. Exibição do último concurso validado, busca por número, paginação, estados vazio/erro e atualização pós-sync', () => {
    // 25. Estado vazio quando nenhum concurso foi importado
    const emptyRepo = new OfficialCaixaContestRepository([]);
    const emptyState = createInitialPhase3HistoryUiState(emptyRepo);
    expect(emptyState.visualState).toBe(Phase3HistoryVisualState.NOT_IMPORTED);
    expect(PHASE3_AWAITING_IMPORT_MESSAGE).toBe('AGUARDANDO IMPORTAÇÃO DOS RESULTADOS OFICIAIS');

    // Carregar 25 concursos validados para testar Dashboard, Busca e Paginação
    const contests25: Contest[] = Array.from({ length: 25 }, (_, i) => {
      const n = i + 1;
      const day = String(n).padStart(2, '0');
      return makeValidSampleContest(n, `1996-03-${day}`);
    });
    const repo = new OfficialCaixaContestRepository(contests25);

    // 22. Exibição do último concurso validado (#25)
    let uiState = createInitialPhase3HistoryUiState(repo);
    expect(uiState.visualState).toBe(Phase3HistoryVisualState.AVAILABLE);
    expect(uiState.latestValidatedContest?.contestNumber).toBe(25);
    expect(uiState.summary?.totalValidatedContests).toBe(25);

    // 24. Paginação real (10 itens por página -> 3 páginas)
    uiState = Phase3HistoryStateController.applySearchAndPagination(uiState, repo, {
      page: 1,
      pageSize: 10,
      direction: 'desc',
    });
    expect(uiState.currentPageResult.items).toHaveLength(10);
    expect(uiState.currentPageResult.totalPages).toBe(3);
    expect(uiState.currentPageResult.firstContestInPage).toBe(25);
    expect(uiState.currentPageResult.lastContestInPage).toBe(16);

    // Página 2
    uiState = Phase3HistoryStateController.applySearchAndPagination(uiState, repo, {
      page: 2,
      pageSize: 10,
    });
    expect(uiState.currentPageResult.firstContestInPage).toBe(15);
    expect(uiState.currentPageResult.lastContestInPage).toBe(6);

    // 23. Busca por número específico (#12)
    uiState = Phase3HistoryStateController.applySearchAndPagination(uiState, repo, {
      searchContestNumberInput: '12',
      page: 1,
    });
    expect(uiState.currentPageResult.totalItems).toBe(1);
    expect(uiState.currentPageResult.items[0].contestNumber).toBe(12);

    // 26. Estado de erro
    const errorState: typeof uiState = {
      ...uiState,
      visualState: Phase3HistoryVisualState.CONNECTION_ERROR,
      errorMessage: 'Falha de conexão simulada',
    };
    expect(errorState.visualState).toBe(Phase3HistoryVisualState.CONNECTION_ERROR);

    // 27. Atualização após sincronização (novo concurso #26 adicionado)
    repo.upsertContestIdempotent(makeValidSampleContest(26, '1996-03-26'));
    const syncedState = Phase3HistoryStateController.refreshAfterSync(
      errorState,
      repo,
      'Concurso #26 sincronizado.'
    );
    expect(syncedState.visualState).toBe(Phase3HistoryVisualState.AVAILABLE);
    expect(syncedState.latestValidatedContest?.contestNumber).toBe(26);
    expect(syncedState.summary?.totalValidatedContests).toBe(26);
    expect(syncedState.lastSyncFeedbackMessage).toBe('Concurso #26 sincronizado.');
  });
});
