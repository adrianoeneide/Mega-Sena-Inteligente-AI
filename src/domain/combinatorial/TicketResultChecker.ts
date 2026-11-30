/**
 * MÓDULO DE DOMÍNIO DETERMINÍSTICO — CONFERÊNCIA DE RESULTADOS DE JOGOS SALVOS
 *
 * Responsabilidades:
 * - Avaliar jogos salvos pelo usuário contra resultados da base oficial homologada CAIXA
 *   (#1 a #3080) OU contra um sorteio recente informado manualmente pelo próprio usuário (#3081+).
 * - Priorizar SEMPRE a base oficial homologada quando o concurso alvo existir no histórico oficial.
 * - Garantir validação estrita de 6 dezenas distintas no intervalo [1, 60] sem mutar nem contaminar
 *   nenhum dado do histórico oficial.
 * - Função 100% pura e determinística (sem I/O, sem estado global, sem efeitos colaterais).
 */

export type TicketCheckSource = 'OFFICIAL_CAIXA_VERIFIED' | 'UNOFFICIAL_MANUAL_USER_INPUT';

export type TicketPrizeTier = 'SENA' | 'QUINA' | 'QUADRA' | 'NO_PRIZE';

export type TicketCheckStatus = 'CHECKED' | 'PENDING_DRAW';

export interface OfficialContestRecord {
  readonly contestNumber: number;
  readonly drawDate?: string;
  readonly drawnNumbers: readonly number[];
}

export interface ManualDrawRecordInput {
  readonly contestNumber: number;
  readonly drawnNumbers: readonly number[];
  readonly drawDate?: string | null;
}

export interface TicketCheckEvaluation {
  readonly status: TicketCheckStatus;
  readonly targetContestNumber: number;
  readonly evaluatedContestNumber: number;
  readonly isHistoricalSimulation: boolean;
  readonly source: TicketCheckSource | null;
  readonly sourceLabel: string;
  readonly drawDate: string | null;
  readonly drawnNumbers: readonly [number, number, number, number, number, number] | null;
  readonly matchedNumbers: readonly number[];
  readonly hitsCount: number;
  readonly prizeTier: TicketPrizeTier | null;
  readonly statusLabel: string;
}

export interface EvaluateSavedTicketOptions {
  readonly originalTicketContestNumber?: number;
}

/**
 * Valida que um conjunto de dezenas contém exatamente 6 números inteiros distintos no intervalo [1, 60]
 * e retorna uma tupla ordenada de forma crescente.
 */
export function validateSixDistinctLotteryNumbers(
  numbers: readonly number[],
  errorCode: 'INVALID_TICKET_NUMBERS' | 'INVALID_DRAW_NUMBERS' = 'INVALID_DRAW_NUMBERS'
): readonly [number, number, number, number, number, number] {
  if (!Array.isArray(numbers) || numbers.length !== 6) {
    throw new Error(
      `${errorCode}: É obrigatório informar exatamente 6 dezenas válidas entre 01 e 60.`
    );
  }

  const seen = new Set<number>();
  const normalized: number[] = [];

  for (const raw of numbers) {
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1 || raw > 60) {
      throw new Error(
        `${errorCode}: Todas as dezenas devem ser inteiros entre 01 e 60 (valor inválido recebido).`
      );
    }
    if (seen.has(raw)) {
      throw new Error(
        `${errorCode}: Não são permitidas dezenas duplicadas (dezena ${String(raw).padStart(2, '0')} repetida).`
      );
    }
    seen.add(raw);
    normalized.push(raw);
  }

  normalized.sort((a, b) => a - b);
  return Object.freeze([
    normalized[0],
    normalized[1],
    normalized[2],
    normalized[3],
    normalized[4],
    normalized[5],
  ]) as readonly [number, number, number, number, number, number];
}

function classifyPrizeTier(hitsCount: number): TicketPrizeTier {
  if (hitsCount === 6) return 'SENA';
  if (hitsCount === 5) return 'QUINA';
  if (hitsCount === 4) return 'QUADRA';
  return 'NO_PRIZE';
}

function buildCheckedStatusLabel(prizeTier: TicketPrizeTier, hitsCount: number): string {
  switch (prizeTier) {
    case 'SENA':
      return 'Sena (6 acertos)';
    case 'QUINA':
      return 'Quina (5 acertos)';
    case 'QUADRA':
      return 'Quadra (4 acertos)';
    case 'NO_PRIZE':
      return hitsCount === 1
        ? 'Não Premiado (1 acerto)'
        : `Não Premiado (${hitsCount} acertos)`;
  }
}

/**
 * Avalia um jogo salvo contra um concurso alvo usando:
 * 1) Prioridade absoluta para `officialContests` (Base Oficial CAIXA);
 * 2) Caso o concurso não esteja na base oficial, usa `manualDraw` se corresponder ao concurso alvo;
 * 3) Caso nenhum resultado exista, retorna `status: 'PENDING_DRAW'`.
 */
export function evaluateSavedTicket(
  ticketNumbers: readonly number[],
  targetContestNumber: number,
  officialContests: readonly OfficialContestRecord[],
  manualDraw?: ManualDrawRecordInput | null,
  options?: EvaluateSavedTicketOptions
): TicketCheckEvaluation {
  if (
    typeof targetContestNumber !== 'number' ||
    !Number.isSafeInteger(targetContestNumber) ||
    targetContestNumber < 1
  ) {
    throw new Error(
      'INVALID_CONTEST_NUMBER: O número do concurso alvo deve ser um inteiro positivo.'
    );
  }

  const normalizedTicket = validateSixDistinctLotteryNumbers(
    ticketNumbers,
    'INVALID_TICKET_NUMBERS'
  );

  let validatedManualNumbers: readonly [number, number, number, number, number, number] | null =
    null;
  if (manualDraw !== undefined && manualDraw !== null) {
    if (
      typeof manualDraw.contestNumber !== 'number' ||
      !Number.isSafeInteger(manualDraw.contestNumber) ||
      manualDraw.contestNumber < 1
    ) {
      throw new Error(
        'INVALID_CONTEST_NUMBER: O número do concurso da conferência manual deve ser um inteiro positivo.'
      );
    }
    validatedManualNumbers = validateSixDistinctLotteryNumbers(
      manualDraw.drawnNumbers,
      'INVALID_DRAW_NUMBERS'
    );
  }

  const originalContest = options?.originalTicketContestNumber ?? targetContestNumber;
  const isHistoricalSimulation = originalContest !== targetContestNumber;

  const officialMatch = Array.isArray(officialContests)
    ? officialContests.find((c) => c.contestNumber === targetContestNumber)
    : undefined;

  if (officialMatch) {
    const normalizedDraw = validateSixDistinctLotteryNumbers(
      officialMatch.drawnNumbers,
      'INVALID_DRAW_NUMBERS'
    );
    const drawnSet = new Set<number>(normalizedDraw);
    const matchedNumbers = Object.freeze(normalizedTicket.filter((n) => drawnSet.has(n)));
    const hitsCount = matchedNumbers.length;
    const prizeTier = classifyPrizeTier(hitsCount);

    return Object.freeze({
      status: 'CHECKED',
      targetContestNumber: originalContest,
      evaluatedContestNumber: targetContestNumber,
      isHistoricalSimulation,
      source: 'OFFICIAL_CAIXA_VERIFIED',
      sourceLabel: 'Base Oficial CAIXA',
      drawDate: officialMatch.drawDate ?? null,
      drawnNumbers: normalizedDraw,
      matchedNumbers,
      hitsCount,
      prizeTier,
      statusLabel: buildCheckedStatusLabel(prizeTier, hitsCount),
    });
  }

  if (
    manualDraw &&
    validatedManualNumbers &&
    manualDraw.contestNumber === targetContestNumber
  ) {
    const drawnSet = new Set<number>(validatedManualNumbers);
    const matchedNumbers = Object.freeze(normalizedTicket.filter((n) => drawnSet.has(n)));
    const hitsCount = matchedNumbers.length;
    const prizeTier = classifyPrizeTier(hitsCount);

    return Object.freeze({
      status: 'CHECKED',
      targetContestNumber: originalContest,
      evaluatedContestNumber: targetContestNumber,
      isHistoricalSimulation,
      source: 'UNOFFICIAL_MANUAL_USER_INPUT',
      sourceLabel: 'Conferência Manual (Não Oficial)',
      drawDate: manualDraw.drawDate ?? null,
      drawnNumbers: validatedManualNumbers,
      matchedNumbers,
      hitsCount,
      prizeTier,
      statusLabel: buildCheckedStatusLabel(prizeTier, hitsCount),
    });
  }

  return Object.freeze({
    status: 'PENDING_DRAW',
    targetContestNumber: originalContest,
    evaluatedContestNumber: targetContestNumber,
    isHistoricalSimulation,
    source: null,
    sourceLabel: 'Aguardando sorteio',
    drawDate: null,
    drawnNumbers: null,
    matchedNumbers: Object.freeze([]),
    hitsCount: 0,
    prizeTier: null,
    statusLabel: `Aguardando Sorteio (#${targetContestNumber})`,
  });
}
