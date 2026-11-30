/**
 * MÓDULO 4: APPLICATION / COMBINATORIAL — Autenticação Criptográfica de Servidor e Proteção Anti-Spoofing (Fase 5.1 Seção 2)
 * Identificador: MEGASENA_FASE_5_1_SECURITY_PERSISTENCE_AND_ANDROID_VERIFICATION
 *
 * Responsabilidades (Seção 2):
 * - Garantir que o cabeçalho `x-user-id` NUNCA seja utilizado como fonte confiável de identidade.
 * - Exigir e validar token de autenticação no servidor (`Authorization: Bearer <token>`).
 * - Extrair o identificador do usuário (`userId`) exclusivamente da identidade autenticada pelo token validado no servidor.
 * - Rejeitar com HTTP 401 requisições não autenticadas ou com token inválido/adulterado.
 * - Rejeitar com HTTP 403 qualquer tentativa do cliente de enviar `x-user-id` divergente da identidade autenticada no token.
 */

import crypto from 'node:crypto';
import type { FirebaseIdTokenVerifier } from '../../security/FirebaseIdTokenVerifier';
import { ServerHmacKeyManager } from '../../security/ServerHmacKeyManager';

export interface VerifiedCombinatorialIdentity {
  readonly userId: string;
  readonly issuedAtEpochMs: number;
  readonly expiresAtEpochMs: number;
  readonly tokenId: string;
  readonly authMethod?: 'MSIA_SERVER_HMAC' | 'FIREBASE_ID_TOKEN' | 'CUSTOM_VERIFIER';
  readonly verifiedWithPreviousKey?: boolean;
}

export type CustomCombinatorialTokenVerifier = (
  bearerToken: string
) =>
  | Promise<{ readonly valid: boolean; readonly userId?: string }>
  | { readonly valid: boolean; readonly userId?: string };

export interface AuthenticateRequestOptions {
  readonly customVerifier?: CustomCombinatorialTokenVerifier;
  readonly firebaseIdTokenVerifier?: Pick<FirebaseIdTokenVerifier, 'verifyIdToken'>;
  readonly previousSecrets?: readonly string[];
  readonly allowLegacyMasterKeyTransition?: boolean;
  readonly operationType?: 'STANDARD' | 'SESSION_EXCHANGE' | 'MIGRATION_ADMIN';
  readonly checkRevoked?: boolean;
  readonly sessionRevocationChecker?: (
    identity: VerifiedCombinatorialIdentity
  ) => Promise<{ readonly revoked: boolean; readonly reason?: string }>;
}

const SERVER_TOKEN_PREFIX = 'msia_tok';
const SESSION_HMAC_DOMAIN = 'SESSION_TOKEN' as const;
const DEFAULT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

export class CombinatorialAuthGuard {
  /**
   * Valida de forma fechada (fail-closed) que o segredo HMAC criptográfico está configurado no ambiente seguro.
   */
  public static assertHmacConfigured(options?: {
    readonly secret?: string;
    readonly previousSecrets?: readonly string[];
  }): void {
    ServerHmacKeyManager.getKeyRing(options);
  }

  /**
   * Valida formato seguro de `userId`.
   */
  public static assertValidUserIdFormat(rawUserId: unknown): string {
    if (typeof rawUserId !== 'string') {
      throw new Error('AUTH_INVALID_USER_ID: Identificador de usuário deve ser uma string.');
    }
    const trimmed = rawUserId.trim();
    if (!/^[a-zA-Z0-9._:@-]{1,128}$/.test(trimmed)) {
      throw new Error(
        'AUTH_INVALID_USER_ID: Identificador de usuário fora do formato permitido (1..128 caracteres seguros).'
      );
    }
    return trimmed;
  }

  /**
   * Emite um token de sessão assinado criptograficamente no servidor (HMAC-SHA256) usando exclusivamente
   * segredo criptográfico validado de ambiente seguro (ou explícito em contexto isolado).
   */
  public static issueServerSignedToken(
    rawUserId: string,
    optionsOrTtlMs?:
      | number
      | {
          readonly issuedAtEpochMs?: number;
          readonly ttlMs?: number;
          readonly secret?: string;
        },
    explicitIssuedAtEpochMs?: number
  ): string {
    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(rawUserId);
    const options =
      typeof optionsOrTtlMs === 'number'
        ? { ttlMs: optionsOrTtlMs, issuedAtEpochMs: explicitIssuedAtEpochMs }
        : optionsOrTtlMs;
    const issuedAtEpochMs = options?.issuedAtEpochMs ?? Date.now();
    const ttlMs = options?.ttlMs ?? DEFAULT_TOKEN_TTL_MS;
    const expiresAtEpochMs = issuedAtEpochMs + ttlMs;
    const tokenId = crypto.randomBytes(8).toString('hex');

    const payloadObj: VerifiedCombinatorialIdentity = {
      userId,
      issuedAtEpochMs,
      expiresAtEpochMs,
      tokenId,
    };

    const payloadBase64Url = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const signature = ServerHmacKeyManager.signBase64Url(payloadBase64Url, {
      domain: SESSION_HMAC_DOMAIN,
      secret: options?.secret,
    });

    return `${SERVER_TOKEN_PREFIX}.${payloadBase64Url}.${signature}`;
  }

  /**
   * Verifica criptograficamente um token assinado pelo servidor (`msia_tok.<payload>.<sig>`),
   * suportando rotação controlada via `COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS`.
   */
  public static verifyServerSignedToken(
    token: string,
    options?: {
      readonly nowEpochMs?: number;
      readonly secret?: string;
      readonly previousSecrets?: readonly string[];
      readonly allowLegacyMasterKeyTransition?: boolean;
    }
  ): VerifiedCombinatorialIdentity {
    if (!token || typeof token !== 'string') {
      throw new Error('AUTH_INVALID_TOKEN: Token ausente ou malformado.');
    }

    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== SERVER_TOKEN_PREFIX) {
      throw new Error('AUTH_INVALID_TOKEN: Estrutura do Bearer token inválida.');
    }

    const [, payloadBase64Url, providedSignature] = parts;
    if (!payloadBase64Url || !providedSignature) {
      throw new Error('AUTH_INVALID_TOKEN: Segmentos do Bearer token incompletos.');
    }

    const verification = ServerHmacKeyManager.verifyBase64Url(payloadBase64Url, providedSignature, {
      domain: SESSION_HMAC_DOMAIN,
      secret: options?.secret,
      previousSecrets: options?.previousSecrets,
      allowLegacyMasterKeyTransition: options?.allowLegacyMasterKeyTransition,
    });

    if (!verification.valid) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Assinatura criptográfica HMAC-SHA256 do Bearer token inválida ou adulterada.'
      );
    }

    let decodedPayload: VerifiedCombinatorialIdentity;
    try {
      const jsonText = Buffer.from(payloadBase64Url, 'base64url').toString('utf8');
      decodedPayload = JSON.parse(jsonText) as VerifiedCombinatorialIdentity;
    } catch {
      throw new Error('AUTH_INVALID_TOKEN: Payload do Bearer token corrompido.');
    }

    const userId = CombinatorialAuthGuard.assertValidUserIdFormat(decodedPayload?.userId);
    const nowMs = options?.nowEpochMs ?? Date.now();

    if (
      typeof decodedPayload.expiresAtEpochMs !== 'number' ||
      !Number.isFinite(decodedPayload.expiresAtEpochMs) ||
      nowMs > decodedPayload.expiresAtEpochMs
    ) {
      throw new Error('AUTH_INVALID_TOKEN: Bearer token expirado.');
    }

    return {
      userId,
      issuedAtEpochMs: decodedPayload.issuedAtEpochMs,
      expiresAtEpochMs: decodedPayload.expiresAtEpochMs,
      tokenId: String(decodedPayload.tokenId ?? ''),
      authMethod: 'MSIA_SERVER_HMAC',
      verifiedWithPreviousKey: verification.usedPreviousKey,
    };
  }

  /**
   * Autentica uma requisição HTTP das rotas `/api/combinatorial/*` e `/api/ai/*`:
   * 1. Exige `Authorization: Bearer <token>` validado criptograficamente no servidor.
   * 2. Nunca confia em `x-user-id` como identidade.
   * 3. Se `x-user-id` for enviado pelo cliente com valor diferente do `userId` autenticado pelo token,
   *    bloqueia imediatamente como tentativa de falsificação de identidade (`SECURITY_USER_ID_SPOOFING_DETECTED`, HTTP 403).
   */
  public static async authenticateRequest(
    headers: Record<string, string | string[] | undefined>,
    verifierOrOptions?: CustomCombinatorialTokenVerifier | AuthenticateRequestOptions
  ): Promise<VerifiedCombinatorialIdentity> {
    const rawAuthHeader = headers['authorization'] ?? headers['Authorization'];
    const authHeader = Array.isArray(rawAuthHeader) ? rawAuthHeader[0] : rawAuthHeader;

    const rawClientUserIdHeader = headers['x-user-id'] ?? headers['X-User-Id'];
    const clientHeaderUserId = Array.isArray(rawClientUserIdHeader)
      ? rawClientUserIdHeader[0]
      : rawClientUserIdHeader;

    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new Error(
        'AUTH_UNAUTHENTICATED: Cabeçalho Authorization Bearer ausente. Cabeçalhos do cliente como x-user-id não são aceitos como identidade.'
      );
    }

    const bearerToken = authHeader.slice('Bearer '.length).trim();
    if (!bearerToken) {
      throw new Error('AUTH_UNAUTHENTICATED: Token Bearer vazio.');
    }

    const opts: AuthenticateRequestOptions =
      typeof verifierOrOptions === 'function'
        ? { customVerifier: verifierOrOptions }
        : verifierOrOptions ?? {};

    let verifiedIdentity: VerifiedCombinatorialIdentity;

    if (opts.customVerifier) {
      const outcome = await opts.customVerifier(bearerToken);
      if (!outcome || !outcome.valid || !outcome.userId) {
        throw new Error('AUTH_INVALID_TOKEN: Token rejeitado pelo verificador de autenticação.');
      }
      const cleanUid = CombinatorialAuthGuard.assertValidUserIdFormat(outcome.userId);
      verifiedIdentity = {
        userId: cleanUid,
        issuedAtEpochMs: Date.now(),
        expiresAtEpochMs: Date.now() + DEFAULT_TOKEN_TTL_MS,
        tokenId: 'custom-verified',
        authMethod: 'CUSTOM_VERIFIER',
      };
    } else if (bearerToken.startsWith(`${SERVER_TOKEN_PREFIX}.`)) {
      verifiedIdentity = CombinatorialAuthGuard.verifyServerSignedToken(bearerToken, {
        previousSecrets: opts.previousSecrets,
        allowLegacyMasterKeyTransition: opts.allowLegacyMasterKeyTransition,
      });
      if (opts.sessionRevocationChecker) {
        const revCheck = await opts.sessionRevocationChecker(verifiedIdentity);
        if (revCheck?.revoked) {
          throw new Error(
            `AUTH_TOKEN_REVOKED: ${revCheck.reason ?? 'Sessão revogada no servidor.'}`
          );
        }
      }
    } else if (opts.firebaseIdTokenVerifier && bearerToken.startsWith('eyJ')) {
      const firstHeaderVal = (val: string | string[] | undefined): string | undefined =>
        Array.isArray(val) ? val[0]?.trim() : typeof val === 'string' ? val.trim() : undefined;
      const originHeader = firstHeaderVal(headers['origin'] ?? headers['Origin']);
      const refererHeader = firstHeaderVal(headers['referer'] ?? headers['Referer']);
      const hostHeader = firstHeaderVal(headers['x-forwarded-host'] ?? headers['host']);
      const protoHeader =
        firstHeaderVal(headers['x-forwarded-proto']) === 'http' ? 'http' : 'https';
      const requestReferer =
        originHeader ||
        refererHeader ||
        (hostHeader ? `${protoHeader}://${hostHeader}/` : undefined);

      const claims = await opts.firebaseIdTokenVerifier.verifyIdToken(bearerToken, {
        checkRevoked: opts.checkRevoked,
        operationType: opts.operationType,
        requestReferer,
      });
      const cleanUid = CombinatorialAuthGuard.assertValidUserIdFormat(claims.uid);
      verifiedIdentity = {
        userId: cleanUid,
        issuedAtEpochMs: claims.issuedAtEpochSec * 1000,
        expiresAtEpochMs: claims.expiresAtEpochSec * 1000,
        tokenId: claims.tokenId ?? 'firebase-id-token',
        authMethod: 'FIREBASE_ID_TOKEN',
      };
    } else {
      throw new Error('AUTH_INVALID_TOKEN: Estrutura do Bearer token inválida.');
    }

    // Se o cliente enviou x-user-id, verifica se há tentativa de spoofing/falsificação de identidade
    if (
      typeof clientHeaderUserId === 'string' &&
      clientHeaderUserId.trim().length > 0 &&
      clientHeaderUserId.trim() !== verifiedIdentity.userId
    ) {
      throw new Error(
        `SECURITY_USER_ID_SPOOFING_DETECTED: Tentativa bloqueada de falsificação de cabeçalho x-user-id ('${clientHeaderUserId.trim()}' diverge da identidade autenticada no token '${verifiedIdentity.userId}').`
      );
    }

    return verifiedIdentity;
  }
}
