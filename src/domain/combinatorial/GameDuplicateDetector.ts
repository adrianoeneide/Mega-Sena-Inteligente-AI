/**
 * MÓDULO 3: DOMAIN / COMBINATORIAL — Detector de Duplicidade de Jogos (Seção 9 e Seção 10 da Fase 5)
 * Identificador: MEGASENA_FASE_5_COMBINATORIAL_ENGINE_V1
 *
 * Responsabilidades (Seção 9):
 * - Representar cada jogo em formato canônico ordenado: "03-12-21-34-45-58".
 * - Impedir jogos duplicados dentro do mesmo lote gerado.
 * - Impedir duplicação com jogos já selecionados/salvos no mesmo concurso.
 * - Impedir duplicação em persistência local.
 * - Permitir regeneração sem sobrescrever jogos salvos pelo usuário.
 */

import { GameCompositionValidator } from './GameCompositionValidator';

export interface DuplicateCheckResult {
  readonly isDuplicate: boolean;
  readonly canonicalKey: string;
  readonly duplicateSource: 'NONE' | 'CURRENT_BATCH' | 'EXISTING_CONTEST_GAMES';
}

export class GameDuplicateDetector {
  private readonly batchCanonicalKeys = new Set<string>();
  private readonly existingContestCanonicalKeys = new Set<string>();

  public constructor(existingCanonicalKeysForContest: readonly string[] = []) {
    for (const key of existingCanonicalKeysForContest) {
      const normalized = GameDuplicateDetector.normalizeCanonicalKeyInput(key);
      if (normalized) {
        this.existingContestCanonicalKeys.add(normalized);
      }
    }
  }

  /**
   * Normaliza tanto um array de dezenas quanto uma string de chave canônica para o formato "03-12-21-34-45-58".
   */
  public static normalizeCanonicalKeyInput(
    input: readonly number[] | string
  ): string {
    if (Array.isArray(input)) {
      return GameCompositionValidator.toCanonicalGameKey(input);
    }
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (!trimmed) return '';
      const parts = trimmed
        .split(/[^0-9]+/)
        .filter(Boolean)
        .map((p) => Number.parseInt(p, 10))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);
      if (parts.length === 6) {
        return GameCompositionValidator.toCanonicalGameKey(parts);
      }
      return trimmed;
    }
    return '';
  }

  /**
   * Verifica se um jogo candidato já existe no lote atual ou nos jogos já salvos do concurso.
   */
  public checkCandidate(numbersOrKey: readonly number[] | string): DuplicateCheckResult {
    const canonicalKey = GameDuplicateDetector.normalizeCanonicalKeyInput(numbersOrKey);

    if (this.batchCanonicalKeys.has(canonicalKey)) {
      return {
        isDuplicate: true,
        canonicalKey,
        duplicateSource: 'CURRENT_BATCH',
      };
    }

    if (this.existingContestCanonicalKeys.has(canonicalKey)) {
      return {
        isDuplicate: true,
        canonicalKey,
        duplicateSource: 'EXISTING_CONTEST_GAMES',
      };
    }

    return {
      isDuplicate: false,
      canonicalKey,
      duplicateSource: 'NONE',
    };
  }

  /**
   * Registra um jogo aprovado no lote atual.
   */
  public registerInBatch(numbersOrKey: readonly number[] | string): string {
    const canonicalKey = GameDuplicateDetector.normalizeCanonicalKeyInput(numbersOrKey);
    this.batchCanonicalKeys.add(canonicalKey);
    return canonicalKey;
  }

  /**
   * Verifica se uma lista de jogos possui qualquer duplicidade interna.
   */
  public static findDuplicatesInList(
    gamesNumbers: ReadonlyArray<readonly number[]>
  ): {
    readonly hasDuplicates: boolean;
    readonly duplicateKeys: readonly string[];
    readonly uniqueCount: number;
  } {
    const seen = new Set<string>();
    const duplicates = new Set<string>();

    for (const nums of gamesNumbers) {
      const key = GameCompositionValidator.toCanonicalGameKey(nums);
      if (seen.has(key)) {
        duplicates.add(key);
      } else {
        seen.add(key);
      }
    }

    return {
      hasDuplicates: duplicates.size > 0,
      duplicateKeys: [...duplicates],
      uniqueCount: seen.size,
    };
  }
}
