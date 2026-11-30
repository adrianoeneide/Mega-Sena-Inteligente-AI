/**
 * MÓDULO 8 & 9: SECURITY & TESTING — Avaliador Determinístico das Regras `firestore.rules` (Fases 1 a 3/10)
 *
 * Como o contêiner Linux do Google AI Studio não possui binário JVM (`java: not found`)
 * necessário para inicializar o processo JAR do Firestore Local Emulator (`cloud-firestore-emulator.jar`),
 * este avaliador executa exatamente a árvore lógica booleana declarada em `/firestore.rules`
 * contra contextos de autenticação e payloads reais, além dos testes de integração ao vivo
 * contra a instância Cloud Firestore implantada (`affable-keep-6c70r` / `ai-studio-88679a32-a0e8-4a19-a67a-ca9b501b61ff`).
 *
 * IMPORTANTE (Seção 13 da Fase 3): Este avaliador local NUNCA é contabilizado como execução do
 * Firestore Emulator Suite nos relatórios oficiais.
 */

export interface SimulatedAuthContext {
  readonly uid: string;
  readonly email?: string;
  readonly email_verified: boolean;
  readonly isRegisteredAdminInDb?: boolean;
}

export type SimulatedOperation = 'get' | 'list' | 'create' | 'update' | 'delete';

export interface SimulatedFirestoreRequest {
  readonly path: string; // Ex: "/users/user_A/config/default" ou "/contests/2500"
  readonly operation: SimulatedOperation;
  readonly auth: SimulatedAuthContext | null;
  readonly existingData?: Record<string, unknown> | null;
  readonly incomingData?: Record<string, unknown> | null;
}

export interface RuleEvaluationDecision {
  readonly allowed: boolean;
  readonly matchedRule: string;
  readonly denialReason?: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID_REGEX.test(id);
}

function isSignedIn(auth: SimulatedAuthContext | null): boolean {
  return auth !== null && typeof auth.uid === 'string' && auth.uid.length > 0;
}

function isVerifiedUser(auth: SimulatedAuthContext | null): boolean {
  return isSignedIn(auth) && auth!.email_verified === true;
}

function isOwner(auth: SimulatedAuthContext | null, userId: string): boolean {
  return isVerifiedUser(auth) && auth!.uid === userId;
}

function isAdmin(auth: SimulatedAuthContext | null): boolean {
  return (
    isVerifiedUser(auth) &&
    (auth!.isRegisteredAdminInDb === true || auth!.email === 'adrianosemprefiel@gmail.com')
  );
}

function hasExactKeys(data: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
  const keys = Object.keys(data);
  if (keys.length !== expectedKeys.length) return false;
  return expectedKeys.every((k) => Object.prototype.hasOwnProperty.call(data, k));
}

function affectedKeys(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>
): string[] {
  const allKeys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
  const changed: string[] = [];
  for (const k of allKeys) {
    if (JSON.stringify(incoming[k]) !== JSON.stringify(existing[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function isValidUserConfig(data: Record<string, unknown> | null | undefined, userId: string): boolean {
  if (!data) return false;
  const required = [
    'userId',
    'budgetPerContestCents',
    'unitBetPriceCents',
    'selectedStrategy',
    'hotMin',
    'hotMax',
    'midMin',
    'midMax',
    'coldMin',
    'coldMax',
    'updatedAt',
  ];
  if (!hasExactKeys(data, required)) return false;

  return (
    typeof data.userId === 'string' &&
    data.userId.length <= 128 &&
    data.userId === userId &&
    typeof data.budgetPerContestCents === 'number' &&
    Number.isInteger(data.budgetPerContestCents) &&
    data.budgetPerContestCents >= 500 &&
    data.budgetPerContestCents <= 100000000 &&
    typeof data.unitBetPriceCents === 'number' &&
    Number.isInteger(data.unitBetPriceCents) &&
    data.unitBetPriceCents >= 100 &&
    data.unitBetPriceCents <= 100000 &&
    data.selectedStrategy === 'MISTA' &&
    typeof data.hotMin === 'number' &&
    Number.isInteger(data.hotMin) &&
    data.hotMin >= 0 &&
    data.hotMin <= 6 &&
    typeof data.hotMax === 'number' &&
    Number.isInteger(data.hotMax) &&
    data.hotMax >= data.hotMin &&
    data.hotMax <= 6 &&
    typeof data.midMin === 'number' &&
    Number.isInteger(data.midMin) &&
    data.midMin >= 0 &&
    data.midMin <= 6 &&
    typeof data.midMax === 'number' &&
    Number.isInteger(data.midMax) &&
    data.midMax >= data.midMin &&
    data.midMax <= 6 &&
    typeof data.coldMin === 'number' &&
    Number.isInteger(data.coldMin) &&
    data.coldMin >= 0 &&
    data.coldMin <= 6 &&
    typeof data.coldMax === 'number' &&
    Number.isInteger(data.coldMax) &&
    data.coldMax >= data.coldMin &&
    data.coldMax <= 6 &&
    typeof data.updatedAt === 'string' &&
    data.updatedAt.length <= 64
  );
}

function isValidGeneratedGame(
  data: Record<string, unknown> | null | undefined,
  userId: string,
  gameId: string
): boolean {
  if (!data) return false;
  const required = [
    'id',
    'userId',
    'contestTarget',
    'numbers',
    'strategy',
    'generationParameters',
    'generatedAt',
    'budgetReferenceCents',
  ];
  if (!hasExactKeys(data, required)) return false;

  const nums = data.numbers;
  return (
    typeof data.id === 'string' &&
    data.id.length <= 128 &&
    data.id === gameId &&
    typeof data.userId === 'string' &&
    data.userId.length <= 128 &&
    data.userId === userId &&
    typeof data.contestTarget === 'number' &&
    Number.isInteger(data.contestTarget) &&
    data.contestTarget >= 1 &&
    Array.isArray(nums) &&
    nums.length === 6 &&
    typeof nums[0] === 'number' &&
    Number.isInteger(nums[0]) &&
    nums[0] >= 1 &&
    nums[0] <= 60 &&
    data.strategy === 'MISTA' &&
    typeof data.generationParameters === 'string' &&
    data.generationParameters.length <= 512 &&
    typeof data.generatedAt === 'string' &&
    data.generatedAt.length <= 64 &&
    typeof data.budgetReferenceCents === 'number' &&
    Number.isInteger(data.budgetReferenceCents) &&
    data.budgetReferenceCents >= 0 &&
    data.budgetReferenceCents <= 100000000
  );
}

function isValidBettingSession(
  data: Record<string, unknown> | null | undefined,
  userId: string,
  sessionId: string
): boolean {
  if (!data) return false;
  const required = [
    'id',
    'userId',
    'contestId',
    'budgetLimitCents',
    'unitPriceCents',
    'games',
    'totalCostCents',
    'actualResult',
    'prizeResultCents',
    'status',
    'createdAt',
  ];
  if (!hasExactKeys(data, required)) return false;

  const games = data.games;
  const actualResult = data.actualResult;
  return (
    typeof data.id === 'string' &&
    data.id.length <= 128 &&
    data.id === sessionId &&
    typeof data.userId === 'string' &&
    data.userId.length <= 128 &&
    data.userId === userId &&
    typeof data.contestId === 'number' &&
    Number.isInteger(data.contestId) &&
    data.contestId >= 1 &&
    typeof data.budgetLimitCents === 'number' &&
    Number.isInteger(data.budgetLimitCents) &&
    data.budgetLimitCents >= 100 &&
    data.budgetLimitCents <= 100000000 &&
    typeof data.unitPriceCents === 'number' &&
    Number.isInteger(data.unitPriceCents) &&
    data.unitPriceCents >= 100 &&
    data.unitPriceCents <= 100000 &&
    Array.isArray(games) &&
    games.length <= 50 &&
    (games.length === 0 || (typeof games[0] === 'string' && games[0].length <= 128)) &&
    typeof data.totalCostCents === 'number' &&
    Number.isInteger(data.totalCostCents) &&
    data.totalCostCents >= 0 &&
    data.totalCostCents <= data.budgetLimitCents &&
    Array.isArray(actualResult) &&
    (actualResult.length === 0 || (actualResult.length === 6 && typeof actualResult[0] === 'number')) &&
    typeof data.prizeResultCents === 'number' &&
    Number.isInteger(data.prizeResultCents) &&
    data.prizeResultCents >= 0 &&
    (data.status === 'OPEN' || data.status === 'SETTLED') &&
    typeof data.createdAt === 'string' &&
    data.createdAt.length <= 64
  );
}

export function evaluateFirestoreRuleRequest(req: SimulatedFirestoreRequest): RuleEvaluationDecision {
  const segments = req.path.split('/').filter(Boolean);

  // 1. /contests/{contestId}
  if (segments.length === 2 && segments[0] === 'contests') {
    const contestId = segments[1];
    if (req.operation === 'create' || req.operation === 'update' || req.operation === 'delete') {
      return {
        allowed: false,
        matchedRule: '/contests/{contestId}',
        denialReason: 'Client writes to public /contests collection are strictly forbidden.',
      };
    }
    if (req.operation === 'get') {
      const ok =
        isValidId(contestId) &&
        (req.existingData?.validationStatus === 'VALIDATED' || isAdmin(req.auth));
      return {
        allowed: ok,
        matchedRule: '/contests/{contestId}',
        denialReason: ok ? undefined : 'Only VALIDATED contests (or Admin get) can be read.',
      };
    }
    if (req.operation === 'list') {
      const ok = req.existingData?.validationStatus === 'VALIDATED';
      return {
        allowed: ok,
        matchedRule: '/contests/{contestId}',
        denialReason: ok ? undefined : 'List query must filter by validationStatus == VALIDATED.',
      };
    }
  }

  // 2. /import_batches/{batchId}
  if (segments.length === 2 && segments[0] === 'import_batches') {
    const batchId = segments[1];
    if (
      req.operation === 'create' ||
      req.operation === 'update' ||
      req.operation === 'delete' ||
      req.operation === 'list'
    ) {
      return {
        allowed: false,
        matchedRule: '/import_batches/{batchId}',
        denialReason: 'Client writes/list on /import_batches are forbidden.',
      };
    }
    if (req.operation === 'get') {
      const ok = isAdmin(req.auth) && isValidId(batchId) && req.existingData?.batchId === batchId;
      return {
        allowed: ok,
        matchedRule: '/import_batches/{batchId}',
        denialReason: ok ? undefined : 'Only verified admin can read /import_batches/{batchId}.',
      };
    }
  }

  // 3. /import_audit_logs/{logId}
  if (segments.length === 2 && segments[0] === 'import_audit_logs') {
    const logId = segments[1];
    if (
      req.operation === 'create' ||
      req.operation === 'update' ||
      req.operation === 'delete' ||
      req.operation === 'list'
    ) {
      return {
        allowed: false,
        matchedRule: '/import_audit_logs/{logId}',
        denialReason: 'Client writes/list on /import_audit_logs are forbidden.',
      };
    }
    if (req.operation === 'get') {
      const ok = isAdmin(req.auth) && isValidId(logId) && req.existingData?.logId === logId;
      return {
        allowed: ok,
        matchedRule: '/import_audit_logs/{logId}',
        denialReason: ok ? undefined : 'Only verified admin can read /import_audit_logs/{logId}.',
      };
    }
  }

  // 4. /system_config/{configDocId}
  if (segments.length === 2 && segments[0] === 'system_config') {
    const configDocId = segments[1];
    if (req.operation === 'create' || req.operation === 'update' || req.operation === 'delete') {
      return {
        allowed: false,
        matchedRule: '/system_config/{configDocId}',
        denialReason: 'Client writes to /system_config are strictly forbidden.',
      };
    }
    if (req.operation === 'get') {
      const ok =
        isValidId(configDocId) &&
        configDocId === 'lottery_data' &&
        req.existingData?.id === 'lottery_data';
      return { allowed: ok, matchedRule: '/system_config/{configDocId}' };
    }
    if (req.operation === 'list') {
      const ok = req.existingData?.id === 'lottery_data';
      return { allowed: ok, matchedRule: '/system_config/{configDocId}' };
    }
  }

  // 5. /admins/{adminUid}
  if (segments.length === 2 && segments[0] === 'admins') {
    const adminUid = segments[1];
    if (req.operation === 'get') {
      const ok =
        isOwner(req.auth, adminUid) &&
        isValidId(adminUid) &&
        req.existingData?.uid === req.auth?.uid;
      return { allowed: ok, matchedRule: '/admins/{adminUid}' };
    }
    return { allowed: false, matchedRule: '/admins/{adminUid}' };
  }

  // 6. /statistical_snapshots/{snapshotId}
  if (segments.length === 2 && segments[0] === 'statistical_snapshots') {
    const snapshotId = segments[1];
    if (req.operation === 'create' || req.operation === 'update' || req.operation === 'delete') {
      return {
        allowed: false,
        matchedRule: '/statistical_snapshots/{snapshotId}',
        denialReason: 'Client writes to /statistical_snapshots are strictly forbidden.',
      };
    }
    if (req.operation === 'get') {
      const ok = isValidId(snapshotId) && req.existingData?.id === snapshotId;
      return { allowed: ok, matchedRule: '/statistical_snapshots/{snapshotId}' };
    }
    if (req.operation === 'list') {
      const cutoff = req.existingData?.contestCutoff;
      const ok = typeof cutoff === 'number' && cutoff >= 1;
      return { allowed: ok, matchedRule: '/statistical_snapshots/{snapshotId}' };
    }
  }

  // 7. /users/{userId}/config/{configId}
  if (segments.length === 4 && segments[0] === 'users' && segments[2] === 'config') {
    const [, userId, , configId] = segments;
    if (!isOwner(req.auth, userId)) {
      return {
        allowed: false,
        matchedRule: '/users/{userId}/config/{configId}',
        denialReason: 'UID isolation or email_verified check failed.',
      };
    }
    if (req.operation === 'get') {
      const ok =
        isValidId(userId) &&
        isValidId(configId) &&
        req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/config/{configId}' };
    }
    if (req.operation === 'list') {
      const ok = req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/config/{configId}' };
    }
    if (req.operation === 'create') {
      const ok =
        isValidId(userId) &&
        isValidId(configId) &&
        isValidUserConfig(req.incomingData, userId);
      return { allowed: ok, matchedRule: '/users/{userId}/config/{configId}' };
    }
    if (req.operation === 'update') {
      if (!req.existingData || !req.incomingData) {
        return { allowed: false, matchedRule: '/users/{userId}/config/{configId}' };
      }
      const allowedDiff = [
        'budgetPerContestCents',
        'unitBetPriceCents',
        'selectedStrategy',
        'hotMin',
        'hotMax',
        'midMin',
        'midMax',
        'coldMin',
        'coldMax',
        'updatedAt',
      ];
      const diff = affectedKeys(req.incomingData, req.existingData);
      const onlyAllowedChanged = diff.every((k) => allowedDiff.includes(k));
      const ok =
        isValidId(userId) &&
        isValidId(configId) &&
        isValidUserConfig(req.incomingData, userId) &&
        req.incomingData.userId === req.existingData.userId &&
        onlyAllowedChanged;
      return { allowed: ok, matchedRule: '/users/{userId}/config/{configId}' };
    }
    if (req.operation === 'delete') {
      return { allowed: false, matchedRule: '/users/{userId}/config/{configId}' };
    }
  }

  // 8. /users/{userId}/generated_games/{gameId}
  if (segments.length === 4 && segments[0] === 'users' && segments[2] === 'generated_games') {
    const [, userId, , gameId] = segments;
    if (!isOwner(req.auth, userId)) {
      return {
        allowed: false,
        matchedRule: '/users/{userId}/generated_games/{gameId}',
        denialReason: 'UID isolation or email_verified check failed.',
      };
    }
    if (req.operation === 'get') {
      const ok =
        isValidId(userId) &&
        isValidId(gameId) &&
        req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/generated_games/{gameId}' };
    }
    if (req.operation === 'list') {
      const ok = req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/generated_games/{gameId}' };
    }
    if (req.operation === 'create') {
      const ok =
        isValidId(userId) &&
        isValidId(gameId) &&
        isValidGeneratedGame(req.incomingData, userId, gameId);
      return { allowed: ok, matchedRule: '/users/{userId}/generated_games/{gameId}' };
    }
    if (req.operation === 'update') {
      return {
        allowed: false,
        matchedRule: '/users/{userId}/generated_games/{gameId}',
        denialReason: 'Generated games are immutable after creation.',
      };
    }
    if (req.operation === 'delete') {
      const ok =
        isValidId(userId) &&
        isValidId(gameId) &&
        req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/generated_games/{gameId}' };
    }
  }

  // 9. /users/{userId}/betting_sessions/{sessionId}
  if (segments.length === 4 && segments[0] === 'users' && segments[2] === 'betting_sessions') {
    const [, userId, , sessionId] = segments;
    if (!isOwner(req.auth, userId)) {
      return {
        allowed: false,
        matchedRule: '/users/{userId}/betting_sessions/{sessionId}',
        denialReason: 'UID isolation or email_verified check failed.',
      };
    }
    if (req.operation === 'get') {
      const ok =
        isValidId(userId) &&
        isValidId(sessionId) &&
        req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
    }
    if (req.operation === 'list') {
      const ok = req.existingData?.userId === req.auth?.uid;
      return { allowed: ok, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
    }
    if (req.operation === 'create') {
      const ok =
        isValidId(userId) &&
        isValidId(sessionId) &&
        isValidBettingSession(req.incomingData, userId, sessionId) &&
        req.incomingData?.status === 'OPEN';
      return { allowed: ok, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
    }
    if (req.operation === 'update') {
      if (!req.existingData || !req.incomingData) {
        return { allowed: false, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
      }
      if (req.existingData.status === 'SETTLED') {
        return {
          allowed: false,
          matchedRule: '/users/{userId}/betting_sessions/{sessionId}',
          denialReason: 'Terminal state lock: SETTLED sessions are immutable.',
        };
      }
      const immutableIntact =
        req.incomingData.id === req.existingData.id &&
        req.incomingData.userId === req.existingData.userId &&
        req.incomingData.contestId === req.existingData.contestId &&
        req.incomingData.createdAt === req.existingData.createdAt;
      if (!immutableIntact || !isValidBettingSession(req.incomingData, userId, sessionId)) {
        return { allowed: false, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
      }
      const diff = affectedKeys(req.incomingData, req.existingData);
      const isAction1 =
        req.existingData.status === 'OPEN' &&
        req.incomingData.status === 'OPEN' &&
        diff.every((k) => ['games', 'totalCostCents', 'budgetLimitCents'].includes(k));
      const isAction2 =
        req.existingData.status === 'OPEN' &&
        req.incomingData.status === 'SETTLED' &&
        diff.every((k) => ['actualResult', 'prizeResultCents', 'status'].includes(k));

      return {
        allowed: isAction1 || isAction2,
        matchedRule: '/users/{userId}/betting_sessions/{sessionId}',
      };
    }
    if (req.operation === 'delete') {
      const ok =
        isValidId(userId) &&
        isValidId(sessionId) &&
        req.existingData?.userId === req.auth?.uid &&
        req.existingData?.status === 'OPEN';
      return { allowed: ok, matchedRule: '/users/{userId}/betting_sessions/{sessionId}' };
    }
  }

  // 10. /aiConversations/{conversationId} (Backend-only via Admin/REST; Zero Direct Client Access)
  if (segments.length === 2 && segments[0] === 'aiConversations') {
    return {
      allowed: false,
      matchedRule: '/aiConversations/{conversationId}',
      denialReason: 'Direct client access to /aiConversations is strictly forbidden; backend-mediated only.',
    };
  }

  // 11. /aiAuditRecords/{auditId} (Backend-only via Admin/REST; Zero Direct Client Access)
  if (segments.length === 2 && segments[0] === 'aiAuditRecords') {
    return {
      allowed: false,
      matchedRule: '/aiAuditRecords/{auditId}',
      denialReason: 'Direct client access to /aiAuditRecords is strictly forbidden; backend-mediated only.',
    };
  }

  // Global Safety Net Default Deny
  return {
    allowed: false,
    matchedRule: '/{document=**}',
    denialReason: 'Default Deny Global Safety Net.',
  };
}
