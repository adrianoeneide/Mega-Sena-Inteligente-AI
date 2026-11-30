/**
 * MÓDULO 2: DATA / COMBINATORIAL — Repositório de Persistência Durável e Isolada por Usuário (Fases 5 e 5.1 Seção 3)
 * Identificador: MEGASENA_FASE_5_1_SECURITY_PERSISTENCE_AND_ANDROID_VERIFICATION
 *
 * Responsabilidades Comprovadas (Seção 3):
 * 1. Persistência durável em arquivo JSON atômico (`storageFilePath`, escrita via `.tmp` + `fs.renameSync`) com hash SHA-256 global e por registro.
 * 2. Isolamento estrito por `userId` autenticado: nenhum usuário pode ler, modificar ou excluir configurações, gerações ou jogos de outro usuário.
 * 3. Separação arquitetural entre lotes de geração temporária (`generationsById` em memória de sessão) e jogos confirmados/salvos pelo usuário (`savedGamesById` persistidos em disco).
 * 4. Recuperação integral após reinicialização do serviço (`reloadFromDurableStorage()`).
 * 5. Idempotência (`idempotencyKey`) e prevenção de sobrescrita indevida de registros salvos.
 * 6. Verificação de integridade SHA-256 (`recordIntegrityHash`) de cada registro salvo.
 */

import fs from 'node:fs';
import path from 'node:path';
import { computeSha256Hex } from '../importers/OfficialCaixaSyncEngine';
import {
  ContestBudgetConfig,
  DEFAULT_BUDGET_CONFIG_VERSION,
  DEFAULT_CONTEST_BUDGET_CENTS,
  DEFAULT_UNIT_BET_PRICE_CENTS,
  GameGenerationResult,
  GeneratedGameRecord,
  SavedGameLifecycleStatus,
  SavedUserGameRecord,
} from '../../domain/combinatorial/CombinatorialModels';
import { GameBudgetValidator } from '../../domain/combinatorial/GameBudgetValidator';
import { GameCompositionValidator } from '../../domain/combinatorial/GameCompositionValidator';
import { GameDuplicateDetector } from '../../domain/combinatorial/GameDuplicateDetector';

interface StoredGenerationEnvelope {
  readonly userId: string;
  readonly result: GameGenerationResult;
}

export interface PersistedSavedGameEnvelope {
  readonly record: SavedUserGameRecord;
  readonly recordIntegrityHash: string;
  readonly idempotencyKey: string | null;
}

interface DurableCombinatorialStorePayload {
  readonly schemaVersion: '5.1.0';
  readonly updatedAtUtc: string;
  readonly storeIntegritySha256: string;
  readonly budgetConfigs: ReadonlyArray<{
    readonly userId: string;
    readonly contestNumber: number;
    readonly config: ContestBudgetConfig;
  }>;
  readonly savedGames: ReadonlyArray<PersistedSavedGameEnvelope>;
}

export interface CombinatorialPersistenceOptions {
  readonly defaultContestNumber?: number;
  readonly targetContestNumber?: number;
  readonly storageFilePath?: string | null;
}

export class CombinatorialPersistenceRepository {
  private readonly budgetConfigsByUserContest = new Map<string, ContestBudgetConfig>();
  private readonly generationsById = new Map<string, StoredGenerationEnvelope>();
  private readonly savedGamesById = new Map<string, PersistedSavedGameEnvelope>();
  private readonly idempotencyIndex = new Map<string, readonly SavedUserGameRecord[]>();
  private readonly defaultContestNumber: number;
  private readonly storageFilePath: string | null;
  private lastPersistedSha256: string | null = null;

  public constructor(optionsOrContestNumber: number | CombinatorialPersistenceOptions = 3081) {
    if (typeof optionsOrContestNumber === 'number') {
      this.defaultContestNumber = optionsOrContestNumber;
      this.storageFilePath =
        process.env.VITEST === 'true'
          ? null
          : path.resolve(process.cwd(), 'data/combinatorial_user_store.json');
    } else {
      this.defaultContestNumber =
        optionsOrContestNumber.targetContestNumber ??
        optionsOrContestNumber.defaultContestNumber ??
        3081;
      this.storageFilePath =
        optionsOrContestNumber.storageFilePath !== undefined
          ? optionsOrContestNumber.storageFilePath
          : process.env.VITEST === 'true'
          ? null
          : path.resolve(process.cwd(), 'data/combinatorial_user_store.json');
    }

    if (this.storageFilePath) {
      this.reloadFromDurableStorage();
    }
  }

  private static makeUserContestKey(userId: string, contestNumber: number): string {
    return `${userId}::${contestNumber}`;
  }

  public getDefaultContestNumber(): number {
    return this.defaultContestNumber;
  }

  public getStorageFilePath(): string | null {
    return this.storageFilePath;
  }

  public getLastPersistedSha256(): string | null {
    return this.lastPersistedSha256;
  }

  /**
   * Calcula o hash criptográfico SHA-256 de integridade de um `SavedUserGameRecord`.
   */
  public static computeSavedRecordIntegrityHash(record: SavedUserGameRecord): string {
    const canonicalPayload = JSON.stringify({
      id: record.id,
      userId: record.userId,
      contestNumber: record.contestNumber,
      generationId: record.generationId,
      createdAtUtc: record.createdAtUtc,
      status: record.status,
      unitCostCents: record.unitCostCents,
      snapshotId: record.snapshotId,
      inputHistoryHash: record.inputHistoryHash,
      classifierVersion: record.classifierVersion,
      parameterHash: record.parameterHash,
      generationSeed: record.generationSeed,
      canonicalKey: record.game.canonicalKey,
      numbers: record.game.numbers,
      categoryComposition: record.game.categoryComposition,
      sumOfNumbers: record.game.sumOfNumbers,
    });
    return computeSha256Hex(canonicalPayload);
  }

  /**
   * Verifica se um registro salvo preserva sua integridade estrutural e seu hash SHA-256.
   */
  public static verifySavedRecordIntegrity(
    envelopeOrRecord: PersistedSavedGameEnvelope | SavedUserGameRecord
  ): boolean {
    const isEnvelope =
      envelopeOrRecord &&
      typeof envelopeOrRecord === 'object' &&
      'record' in envelopeOrRecord &&
      envelopeOrRecord.record !== undefined;
    const record = isEnvelope
      ? (envelopeOrRecord as PersistedSavedGameEnvelope).record
      : (envelopeOrRecord as SavedUserGameRecord);
    const recordIntegrityHash = isEnvelope
      ? (envelopeOrRecord as PersistedSavedGameEnvelope).recordIntegrityHash
      : (envelopeOrRecord as SavedUserGameRecord).recordIntegrityHash;

    if (!record || typeof record !== 'object' || !recordIntegrityHash) return false;
    const structure = GameCompositionValidator.analyzeGameStructure(record.game?.numbers ?? []);
    if (!structure.isValidStructure || structure.canonicalKey !== record.game.canonicalKey) {
      return false;
    }
    const expectedHash =
      CombinatorialPersistenceRepository.computeSavedRecordIntegrityHash(record);
    return expectedHash === recordIntegrityHash;
  }

  /**
   * Persiste atomicamente em disco (`storageFilePath`) as configurações de orçamento e os jogos salvos.
   * As gerações temporárias (`generationsById`) permanecem separadas em memória e nunca sobrescrevem jogos salvos.
   */
  private persistToDurableStorageAtomically(): void {
    if (!this.storageFilePath) {
      return;
    }

    const budgetEntries: Array<{
      readonly userId: string;
      readonly contestNumber: number;
      readonly config: ContestBudgetConfig;
    }> = [];

    for (const [key, config] of this.budgetConfigsByUserContest.entries()) {
      const [userId] = key.split('::');
      budgetEntries.push({
        userId,
        contestNumber: config.contestNumber,
        config,
      });
    }

    budgetEntries.sort(
      (a, b) => a.userId.localeCompare(b.userId) || a.contestNumber - b.contestNumber
    );

    const savedList = [...this.savedGamesById.values()].sort((a, b) =>
      a.record.id.localeCompare(b.record.id)
    );

    const canonicalInnerJson = JSON.stringify({
      schemaVersion: '5.1.0',
      budgetConfigs: budgetEntries,
      savedGames: savedList,
    });
    const storeIntegritySha256 = computeSha256Hex(canonicalInnerJson);

    const payload: DurableCombinatorialStorePayload = {
      schemaVersion: '5.1.0',
      updatedAtUtc: new Date().toISOString(),
      storeIntegritySha256,
      budgetConfigs: budgetEntries,
      savedGames: savedList,
    };

    fs.mkdirSync(path.dirname(this.storageFilePath), { recursive: true });
    const tmpPath = `${this.storageFilePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.storageFilePath);
    this.lastPersistedSha256 = storeIntegritySha256;
  }

  /**
   * Recarrega os registros do armazenamento durável em disco, validando o hash global
   * e o hash individual de cada registro salvo (`recordIntegrityHash`).
   */
  public reloadFromDurableStorage(): void {
    if (!this.storageFilePath || !fs.existsSync(this.storageFilePath)) {
      return;
    }

    const rawText = fs.readFileSync(this.storageFilePath, 'utf8');
    const parsed = JSON.parse(rawText) as DurableCombinatorialStorePayload;

    if (!parsed || parsed.schemaVersion !== '5.1.0') {
      throw new Error('PERSISTENCE_CORRUPTED: Schema do arquivo de persistência combinatória inválido.');
    }

    const canonicalInnerJson = JSON.stringify({
      schemaVersion: parsed.schemaVersion,
      budgetConfigs: parsed.budgetConfigs ?? [],
      savedGames: parsed.savedGames ?? [],
    });
    const expectedStoreHash = computeSha256Hex(canonicalInnerJson);
    if (expectedStoreHash !== parsed.storeIntegritySha256) {
      throw new Error(
        `PERSISTENCE_RECORD_INTEGRITY_VIOLATION: Hash SHA-256 do arquivo de persistência (${parsed.storeIntegritySha256}) diverge do conteúdo (${expectedStoreHash}).`
      );
    }

    this.budgetConfigsByUserContest.clear();
    this.savedGamesById.clear();
    this.idempotencyIndex.clear();

    for (const item of parsed.budgetConfigs ?? []) {
      const validatedConfig = GameBudgetValidator.createContestBudgetConfig({
        budgetCents: item.config.budgetCents,
        unitBetPriceCents: item.config.unitBetPriceCents,
        contestNumber: item.contestNumber,
        configurationVersion: item.config.configurationVersion,
      });
      const key = CombinatorialPersistenceRepository.makeUserContestKey(
        item.userId,
        item.contestNumber
      );
      this.budgetConfigsByUserContest.set(key, validatedConfig);
    }

    for (const env of parsed.savedGames ?? []) {
      if (!CombinatorialPersistenceRepository.verifySavedRecordIntegrity(env)) {
        throw new Error(
          `PERSISTENCE_RECORD_INTEGRITY_VIOLATION: O registro salvo '${env?.record?.id}' falhou na verificação de integridade SHA-256.`
        );
      }
      const hydratedRecord: SavedUserGameRecord = {
        ...env.record,
        recordIntegrityHash: env.recordIntegrityHash,
      };
      this.savedGamesById.set(env.record.id, {
        ...env,
        record: hydratedRecord,
      });
      if (env.idempotencyKey) {
        const scopedKey = `${env.record.userId}::${env.idempotencyKey}`;
        const prev = this.idempotencyIndex.get(scopedKey) ?? [];
        this.idempotencyIndex.set(scopedKey, [...prev, hydratedRecord]);
      }
    }

    this.lastPersistedSha256 = parsed.storeIntegritySha256;
  }

  /**
   * Obtém a configuração de orçamento para o usuário e concurso informados (ou retorna o padrão R$ 30,00 / R$ 6,00 = 5 jogos).
   */
  public getContestBudgetConfig(
    userId: string,
    contestNumber: number = this.defaultContestNumber
  ): ContestBudgetConfig {
    const key = CombinatorialPersistenceRepository.makeUserContestKey(userId, contestNumber);
    const existing = this.budgetConfigsByUserContest.get(key);
    if (existing) {
      return existing;
    }
    const created = GameBudgetValidator.createContestBudgetConfig({
      budgetCents: DEFAULT_CONTEST_BUDGET_CENTS,
      unitBetPriceCents: DEFAULT_UNIT_BET_PRICE_CENTS,
      contestNumber,
      configurationVersion: DEFAULT_BUDGET_CONFIG_VERSION,
    });
    this.budgetConfigsByUserContest.set(key, created);
    return created;
  }

  /**
   * Atualiza a configuração financeira do concurso para futuras gerações sem alterar registros passados já salvos (Seção 4).
   */
  public setContestBudgetConfig(
    userId: string,
    params: {
      readonly budgetCents: number;
      readonly unitBetPriceCents?: number;
      readonly contestNumber?: number;
      readonly configurationVersion?: string;
    }
  ): ContestBudgetConfig {
    const contestNumber = params.contestNumber ?? this.defaultContestNumber;
    const current = this.getContestBudgetConfig(userId, contestNumber);
    const updated = GameBudgetValidator.createContestBudgetConfig({
      budgetCents: params.budgetCents,
      unitBetPriceCents: params.unitBetPriceCents ?? current.unitBetPriceCents,
      contestNumber,
      configurationVersion: params.configurationVersion ?? current.configurationVersion,
    });
    const key = CombinatorialPersistenceRepository.makeUserContestKey(userId, contestNumber);
    this.budgetConfigsByUserContest.set(key, updated);
    this.persistToDurableStorageAtomically();
    return updated;
  }

  /**
   * Armazena um lote de geração temporária associado ao `userId` sem sobrescrever jogos salvos.
   */
  public saveGenerationBatch(
    userId: string,
    result: GameGenerationResult
  ): GameGenerationResult {
    const scopedId = `${userId}::${result.generationId}`;
    this.generationsById.set(scopedId, { userId, result });
    if (!this.generationsById.has(result.generationId)) {
      this.generationsById.set(result.generationId, { userId, result });
    }
    return result;
  }

  /**
   * Consulta um lote gerado pelo seu ID, garantindo isolamento de usuário (`userId`).
   */
  public getGenerationBatchById(
    userId: string,
    generationId: string
  ): GameGenerationResult | null {
    const scoped = this.generationsById.get(`${userId}::${generationId}`);
    if (scoped) {
      return scoped.result;
    }
    const direct = this.generationsById.get(generationId);
    if (!direct) {
      return null;
    }
    if (direct.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Acesso negado a lote de geração pertencente a outro usuário.'
      );
    }
    return direct.result;
  }

  /**
   * Lista todos os jogos salvos ("Meus Jogos") do usuário, opcionalmente filtrados por concurso,
   * verificando a integridade SHA-256 de cada registro retornado.
   */
  public listSavedGamesForUser(
    userId: string,
    contestNumber?: number
  ): readonly SavedUserGameRecord[] {
    const results: SavedUserGameRecord[] = [];
    for (const envelope of this.savedGamesById.values()) {
      if (!CombinatorialPersistenceRepository.verifySavedRecordIntegrity(envelope)) {
        throw new Error(
          `PERSISTENCE_RECORD_TAMPERED: Registro salvo '${envelope.record.id}' corrompido.`
        );
      }
      const { record } = envelope;
      if (record.userId !== userId) continue;
      if (contestNumber !== undefined && record.contestNumber !== contestNumber) continue;
      results.push(record);
    }
    return results.sort((a, b) => {
      if (a.contestNumber !== b.contestNumber) {
        return b.contestNumber - a.contestNumber;
      }
      if (a.game.gameIndex !== b.game.gameIndex) {
        return a.game.gameIndex - b.game.gameIndex;
      }
      return a.game.canonicalKey.localeCompare(b.game.canonicalKey);
    });
  }

  /**
   * Calcula o total já comprometido em centavos e as chaves canônicas já salvas para `(userId, contestNumber)`.
   */
  public getContestCommitmentSummary(
    userId: string,
    contestNumber: number
  ): {
    readonly savedGamesCount: number;
    readonly committedCents: number;
    readonly canonicalKeys: readonly string[];
  } {
    const games = this.listSavedGamesForUser(userId, contestNumber);
    let committedCents = 0;
    const canonicalKeys: string[] = [];
    for (const item of games) {
      committedCents += item.unitCostCents;
      canonicalKeys.push(item.game.canonicalKey);
    }
    return {
      savedGamesCount: games.length,
      committedCents,
      canonicalKeys,
    };
  }

  /**
   * Salva jogos selecionados de uma geração na carteira "Meus Jogos" do usuário,
   * suportando idempotência (`idempotencyKey`), validando orçamento remanescente,
   * impedindo duplicidades e sobrescritas, e persistindo atomicamente em disco.
   */
  public saveSelectedGames(params: {
    readonly userId: string;
    readonly contestNumber: number;
    readonly generationId: string;
    readonly snapshotId: string;
    readonly inputHistoryHash: string;
    readonly classifierVersion: string;
    readonly parameterHash: string;
    readonly generationSeed: string;
    readonly unitCostCents: number;
    readonly gamesToSave: readonly GeneratedGameRecord[];
    readonly status?: SavedGameLifecycleStatus;
    readonly idempotencyKey?: string;
  }): readonly SavedUserGameRecord[] {
    const {
      userId,
      contestNumber,
      generationId,
      snapshotId,
      inputHistoryHash,
      classifierVersion,
      parameterHash,
      generationSeed,
      unitCostCents,
      gamesToSave,
      idempotencyKey,
    } = params;
    const status = params.status ?? 'CONFIRMED_SAVED';

    // Suporte a idempotência (Seção 3): se a mesma chave de idempotência já foi processada para este usuário, retorna os registros existentes sem duplicar
    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      const scopedIdemp = `${userId}::${idempotencyKey.trim()}`;
      const existingIdemp = this.idempotencyIndex.get(scopedIdemp);
      if (existingIdemp) {
        return existingIdemp;
      }
    }

    if (gamesToSave.length === 0) {
      throw new Error('SAVE_EMPTY_SELECTION: Selecione pelo menos 1 jogo para salvar.');
    }

    const budgetConfig = this.getContestBudgetConfig(userId, contestNumber);
    const commitment = this.getContestCommitmentSummary(userId, contestNumber);

    // 1. Verificar duplicidades internas ou contra jogos já salvos no mesmo concurso (prevenção de sobrescrita/duplicação)
    const detector = new GameDuplicateDetector(commitment.canonicalKeys);
    for (const g of gamesToSave) {
      const dupCheck = detector.checkCandidate(g.canonicalKey);
      if (dupCheck.isDuplicate) {
        const originLabel =
          dupCheck.duplicateSource === 'EXISTING_CONTEST_GAMES'
            ? `já salvo no concurso #${contestNumber}`
            : 'duplicado na seleção atual';
        throw new Error(
          `DUPLICATE_SAVED_GAME_BLOCKED: O jogo [${g.canonicalKey}] é ${originLabel}. Jogos duplicados ou sobrescritas indevidas não são permitidos.`
        );
      }
      detector.registerInBatch(g.canonicalKey);
    }

    // 2. Validar orçamento para os novos jogos a salvar
    const budgetCheck = GameBudgetValidator.validateGenerationBudget({
      config: budgetConfig,
      requestedGamesCount: gamesToSave.length,
      alreadyCommittedCents: commitment.committedCents,
    });
    if (!budgetCheck.isValid) {
      throw new Error(`SAVE_BUDGET_EXCEEDED: ${budgetCheck.errors.join(' | ')}`);
    }

    const nowUtc = new Date().toISOString();
    const createdRecords: SavedUserGameRecord[] = [];
    const normalizedIdemp =
      idempotencyKey && idempotencyKey.trim().length > 0 ? idempotencyKey.trim() : null;

    for (const g of gamesToSave) {
      const canonical = GameDuplicateDetector.normalizeCanonicalKeyInput(g.canonicalKey);
      const recordId = `saved-c${contestNumber}-${canonical}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      if (this.savedGamesById.has(recordId)) {
        throw new Error('OVERWRITE_PREVENTED: Tentativa bloqueada de sobrescrever ID existente.');
      }

      const baseRecord: SavedUserGameRecord = {
        id: recordId,
        userId,
        contestNumber,
        generationId,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        status,
        isManuallySelected: true,
        unitCostCents,
        snapshotId,
        inputHistoryHash,
        classifierVersion,
        parameterHash,
        generationSeed,
        game: g,
      };
      const recordIntegrityHash =
        CombinatorialPersistenceRepository.computeSavedRecordIntegrityHash(baseRecord);
      const record: SavedUserGameRecord = {
        ...baseRecord,
        recordIntegrityHash,
      };

      this.savedGamesById.set(recordId, {
        record,
        recordIntegrityHash,
        idempotencyKey: normalizedIdemp,
      });
      createdRecords.push(record);
    }

    if (normalizedIdemp) {
      this.idempotencyIndex.set(`${userId}::${normalizedIdemp}`, createdRecords);
    }

    this.persistToDurableStorageAtomically();
    return createdRecords;
  }

  public hasIdempotencyRecord(userId: string, idempotencyKey?: string): boolean {
    if (!idempotencyKey || idempotencyKey.trim().length === 0) return false;
    return this.idempotencyIndex.has(`${userId}::${idempotencyKey.trim()}`);
  }

  /**
   * Atualiza seleção manual ou status de confirmação de um jogo salvo, respeitando isolamento por `userId`
   * e recalculando o hash de integridade do registro.
   */
  public updateSavedGame(params: {
    readonly userId: string;
    readonly gameId: string;
    readonly isManuallySelected?: boolean;
    readonly status?: SavedGameLifecycleStatus;
  }): SavedUserGameRecord {
    const existingEnvelope = this.savedGamesById.get(params.gameId);
    if (!existingEnvelope) {
      throw new Error(`SAVED_GAME_NOT_FOUND: Jogo salvo '${params.gameId}' não encontrado.`);
    }
    if (existingEnvelope.record.userId !== params.userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para alterar um jogo pertencente a outro usuário.'
      );
    }

    const updatedRecord: SavedUserGameRecord = {
      ...existingEnvelope.record,
      isManuallySelected:
        params.isManuallySelected ?? existingEnvelope.record.isManuallySelected,
      status: params.status ?? existingEnvelope.record.status,
      updatedAtUtc: new Date().toISOString(),
    };

    const updatedHash =
      CombinatorialPersistenceRepository.computeSavedRecordIntegrityHash(updatedRecord);

    this.savedGamesById.set(params.gameId, {
      record: updatedRecord,
      recordIntegrityHash: updatedHash,
      idempotencyKey: existingEnvelope.idempotencyKey,
    });
    this.persistToDurableStorageAtomically();
    return updatedRecord;
  }

  /**
   * Remove um jogo salvo pelo ID, garantindo que pertença ao `userId` solicitante.
   */
  public deleteSavedGame(userId: string, gameId: string): SavedUserGameRecord {
    const existingEnvelope = this.savedGamesById.get(gameId);
    if (!existingEnvelope) {
      throw new Error(`SAVED_GAME_NOT_FOUND: Jogo salvo '${gameId}' não encontrado.`);
    }
    if (existingEnvelope.record.userId !== userId) {
      throw new Error(
        'FORBIDDEN_CROSS_USER_ACCESS: Você não tem permissão para excluir um jogo pertencente a outro usuário.'
      );
    }
    this.savedGamesById.delete(gameId);
    this.persistToDurableStorageAtomically();
    return existingEnvelope.record;
  }
}
