import { auth, subscribeToAuthChanges } from '../firebase/firebaseClient';

export interface FirebaseUserTokenProvider {
  uid: string;
  email?: string | null;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

export interface FirebaseAuthSource {
  currentUser: FirebaseUserTokenProvider | null;
  subscribeToAuthChanges?: (callback: (user: FirebaseUserTokenProvider | null) => void) => () => void;
}

export interface SessionTokenCacheEntry {
  token: string;
  expiresAtEpochMs: number;
  issuedAtEpochMs: number;
}

export interface AuthenticatedFetchOptions extends RequestInit {
  expectedUserId?: string;
}

export interface AuthenticatedSessionClientOptions {
  authSource?: FirebaseAuthSource;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  nowMsProvider?: () => number;
  refreshMarginMs?: number;
}

const FORBIDDEN_FALLBACK_USER_IDS = new Set([
  'local-default-user',
  'anonymous',
  'default',
  'guest',
  'null',
  'undefined',
]);

const USER_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;

/**
 * Cliente centralizado de sessão autenticada da Fase 6.2.3.
 *
 * Responsabilidades de segurança:
 * 1. Troca Firebase ID Token (RS256) por token de sessão efêmero (`msia_tok` assinado com HKDF SESSION_TOKEN)
 *    via `POST /api/combinatorial/auth/session`.
 * 2. Armazena `msia_tok` estritamente em memória (Map privado), jamais em `localStorage`, `sessionStorage`,
 *    cookies acessíveis via script ou logs.
 * 3. Deduplica requisições concorrentes de troca de sessão (`inFlightExchanges`) para o mesmo `uid`.
 * 4. Intercepta respostas `401` em `/api/combinatorial/*` e `/api/ai/*`, invalida o cache em memória,
 *    força a renovação do Firebase ID Token (`currentUser.getIdToken(true)`), negocia um novo `msia_tok`
 *    e reexecuta a requisição original no máximo 1 vez (sem loop infinito).
 * 5. Rejeita identidades ausentes, `'local-default-user'` ou divergência de `uid` (*fail-closed*).
 * 6. Limpa deterministicamente o estado de sessão em logout ou troca de conta Firebase.
 */
export class AuthenticatedSessionClient {
  private readonly authSource: FirebaseAuthSource;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly nowMsProvider: () => number;
  private readonly refreshMarginMs: number;

  private readonly sessionCache = new Map<string, SessionTokenCacheEntry>();
  private readonly inFlightExchanges = new Map<string, Promise<string>>();
  private activeUid: string | null = null;
  private unsubscribeAuth?: () => void;

  constructor(options: AuthenticatedSessionClientOptions = {}) {
    this.authSource = options.authSource ?? {
      get currentUser() {
        return auth?.currentUser ?? null;
      },
      subscribeToAuthChanges: (cb) => subscribeToAuthChanges(cb),
    };
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.nowMsProvider = options.nowMsProvider ?? (() => Date.now());
    this.refreshMarginMs = options.refreshMarginMs ?? 60_000;

    if (typeof this.authSource.subscribeToAuthChanges === 'function') {
      this.unsubscribeAuth = this.authSource.subscribeToAuthChanges((user) => {
        const nextUid = user?.uid?.trim() ?? null;
        if (!nextUid || (this.activeUid !== null && this.activeUid !== nextUid)) {
          this.clearSessionCache();
        }
        this.activeUid = nextUid;
      });
    }
  }

  public dispose(): void {
    if (this.unsubscribeAuth) {
      this.unsubscribeAuth();
      this.unsubscribeAuth = undefined;
    }
    this.clearSessionCache();
  }

  public clearSessionCache(uid?: string): void {
    if (typeof uid === 'string' && uid.trim().length > 0) {
      const normalized = uid.trim();
      this.sessionCache.delete(normalized);
      this.inFlightExchanges.delete(normalized);
      return;
    }
    this.sessionCache.clear();
    this.inFlightExchanges.clear();
  }

  public hasCachedSession(uid: string): boolean {
    const normalized = uid.trim();
    const cached = this.sessionCache.get(normalized);
    if (!cached) return false;
    return cached.expiresAtEpochMs - this.nowMsProvider() > this.refreshMarginMs;
  }

  public static validateUserIdStrict(rawUid: unknown): string {
    if (typeof rawUid !== 'string') {
      throw new Error('INVALID_USER_ID');
    }
    const trimmed = rawUid.trim();
    if (!trimmed || FORBIDDEN_FALLBACK_USER_IDS.has(trimmed.toLowerCase()) || !USER_ID_PATTERN.test(trimmed)) {
      throw new Error('INVALID_USER_ID');
    }
    return trimmed;
  }

  private resolveUrl(pathOrUrl: string): string {
    if (/^https?:\/\//i.test(pathOrUrl)) {
      return pathOrUrl;
    }
    const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  private getValidatedCurrentUser(expectedUserId?: string): FirebaseUserTokenProvider {
    if (expectedUserId !== undefined) {
      AuthenticatedSessionClient.validateUserIdStrict(expectedUserId);
    }

    const currentUser = this.authSource.currentUser;
    if (!currentUser) {
      throw new Error('AUTH_FIREBASE_LOGIN_REQUIRED');
    }

    const currentUid = AuthenticatedSessionClient.validateUserIdStrict(currentUser.uid);

    if (this.activeUid !== null && this.activeUid !== currentUid) {
      // Troca de conta detectada antes do callback de listener: limpa imediatamente qualquer estado anterior
      this.clearSessionCache();
    }
    this.activeUid = currentUid;

    if (expectedUserId !== undefined && expectedUserId.trim() !== currentUid) {
      this.clearSessionCache();
      throw new Error('AUTH_SESSION_USER_MISMATCH');
    }

    return currentUser;
  }

  private async exchangeSessionToken(
    currentUser: FirebaseUserTokenProvider,
    forceRefreshFirebaseIdToken: boolean
  ): Promise<string> {
    const uid = AuthenticatedSessionClient.validateUserIdStrict(currentUser.uid);

    if (!forceRefreshFirebaseIdToken) {
      const existingInFlight = this.inFlightExchanges.get(uid);
      if (existingInFlight) {
        return existingInFlight;
      }
    } else {
      this.sessionCache.delete(uid);
      this.inFlightExchanges.delete(uid);
    }

    const exchangePromise = (async (): Promise<string> => {
      let firebaseIdToken: string;
      try {
        firebaseIdToken = await currentUser.getIdToken(forceRefreshFirebaseIdToken);
      } catch {
        this.clearSessionCache(uid);
        throw new Error('AUTH_FIREBASE_ID_TOKEN_ACQUISITION_FAILED');
      }

      if (typeof firebaseIdToken !== 'string' || firebaseIdToken.trim().length < 32) {
        this.clearSessionCache(uid);
        throw new Error('AUTH_FIREBASE_ID_TOKEN_INVALID');
      }

      const sessionRes = await this.fetchImpl(this.resolveUrl('/api/combinatorial/auth/session'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firebaseIdToken.trim()}`,
        },
        body: JSON.stringify({}),
      });

      let sessionData: {
        error?: string;
        userId?: string;
        token?: string;
        expiresAtEpochMs?: number;
        issuedAtEpochMs?: number;
        session?: {
          userId?: string;
          bearerToken?: string;
          expiresAtEpochMs?: number;
          issuedAtEpochMs?: number;
        };
      } | null = null;

      try {
        sessionData = await sessionRes.json();
      } catch {
        sessionData = null;
      }

      const issuedToken =
        typeof sessionData?.token === 'string'
          ? sessionData.token
          : typeof sessionData?.session?.bearerToken === 'string'
          ? sessionData.session.bearerToken
          : '';
      const issuedUserId = sessionData?.userId ?? sessionData?.session?.userId;
      const issuedExpiresAtMs =
        typeof sessionData?.expiresAtEpochMs === 'number'
          ? sessionData.expiresAtEpochMs
          : typeof sessionData?.session?.expiresAtEpochMs === 'number'
          ? sessionData.session.expiresAtEpochMs
          : this.nowMsProvider() + 50 * 60 * 1000;
      const issuedAtMs =
        typeof sessionData?.issuedAtEpochMs === 'number'
          ? sessionData.issuedAtEpochMs
          : typeof sessionData?.session?.issuedAtEpochMs === 'number'
          ? sessionData.session.issuedAtEpochMs
          : this.nowMsProvider();

      if (!sessionRes.ok || !issuedToken) {
        this.clearSessionCache(uid);
        throw new Error(sessionData?.error || 'AUTH_SESSION_ISSUANCE_FAILED');
      }

      if (issuedUserId && issuedUserId !== uid) {
        this.clearSessionCache();
        throw new Error('AUTH_SESSION_USER_MISMATCH');
      }

      if (!issuedToken.startsWith('msia_tok.')) {
        this.clearSessionCache(uid);
        throw new Error('AUTH_SESSION_TOKEN_FORMAT_INVALID');
      }

      // Garante que após a chamada assíncrona o usuário ativo não mudou nem deslogou
      const latestUser = this.authSource.currentUser;
      if (!latestUser || latestUser.uid.trim() !== uid) {
        this.clearSessionCache();
        throw new Error('AUTH_SESSION_ABORTED_ON_USER_SWITCH');
      }

      this.sessionCache.set(uid, {
        token: issuedToken,
        expiresAtEpochMs: issuedExpiresAtMs,
        issuedAtEpochMs: issuedAtMs,
      });

      return issuedToken;
    })();

    this.inFlightExchanges.set(uid, exchangePromise);
    try {
      return await exchangePromise;
    } finally {
      if (this.inFlightExchanges.get(uid) === exchangePromise) {
        this.inFlightExchanges.delete(uid);
      }
    }
  }

  public async getSessionBearerToken(
    expectedUserId?: string,
    forceRefresh = false
  ): Promise<string> {
    const currentUser = this.getValidatedCurrentUser(expectedUserId);
    const uid = currentUser.uid.trim();
    const now = this.nowMsProvider();

    if (!forceRefresh) {
      const cached = this.sessionCache.get(uid);
      if (cached && cached.expiresAtEpochMs - now > this.refreshMarginMs) {
        return cached.token;
      }
    }

    return this.exchangeSessionToken(currentUser, forceRefresh);
  }

  public async getAuthHeaders(
    expectedUserId?: string,
    extraHeaders?: Record<string, string>,
    forceRefresh = false
  ): Promise<Record<string, string>> {
    const token = await this.getSessionBearerToken(expectedUserId, forceRefresh);
    const sanitizedExtra: Record<string, string> = {};
    if (extraHeaders) {
      for (const [key, value] of Object.entries(extraHeaders)) {
        // Nunca envia cabeçalhos legados de spoofing de identidade
        if (key.toLowerCase() === 'x-user-id') continue;
        sanitizedExtra[key] = value;
      }
    }
    return {
      ...sanitizedExtra,
      Authorization: `Bearer ${token}`,
    };
  }

  /**
   * Executa uma requisição HTTP autenticada para `/api/combinatorial/*` ou `/api/ai/*`.
   * Em caso de `401 Unauthorized`, invalida o `msia_tok` em memória, renova o Firebase ID Token
   * com `getIdToken(true)`, emite novo `msia_tok` e repete a requisição uma única vez.
   */
  public async fetchWithAuth(
    pathOrUrl: string,
    options: AuthenticatedFetchOptions = {}
  ): Promise<Response> {
    const { expectedUserId, headers: rawHeaders, ...restInit } = options;
    const currentUser = this.getValidatedCurrentUser(expectedUserId);
    const uid = currentUser.uid.trim();

    const extraHeaders = this.normalizeHeadersRecord(rawHeaders);
    const initialAuthHeaders = await this.getAuthHeaders(uid, extraHeaders, false);

    const firstResponse = await this.fetchImpl(this.resolveUrl(pathOrUrl), {
      ...restInit,
      headers: initialAuthHeaders,
    });

    if (firstResponse.status !== 401) {
      return firstResponse;
    }

    // Interceptação 401: invalida sessão em memória, força refresh do Firebase ID Token e tenta 1 única vez
    this.clearSessionCache(uid);

    let refreshedHeaders: Record<string, string>;
    try {
      refreshedHeaders = await this.getAuthHeaders(uid, extraHeaders, true);
    } catch {
      this.clearSessionCache(uid);
      return firstResponse;
    }

    const retryResponse = await this.fetchImpl(this.resolveUrl(pathOrUrl), {
      ...restInit,
      headers: refreshedHeaders,
    });

    if (retryResponse.status === 401) {
      this.clearSessionCache(uid);
    }

    return retryResponse;
  }

  private normalizeHeadersRecord(headersInit?: HeadersInit): Record<string, string> {
    const result: Record<string, string> = {};
    if (!headersInit) return result;

    if (headersInit instanceof Headers) {
      headersInit.forEach((value, key) => {
        result[key] = value;
      });
      return result;
    }

    if (Array.isArray(headersInit)) {
      for (const [key, value] of headersInit) {
        result[key] = value;
      }
      return result;
    }

    return { ...headersInit };
  }
}

export const defaultAuthenticatedSessionClient = new AuthenticatedSessionClient();

export function clearCombinatorialSessionCache(uid?: string): void {
  defaultAuthenticatedSessionClient.clearSessionCache(uid);
}

export async function getCombinatorialAuthHeaders(
  expectedUserId?: string,
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  return defaultAuthenticatedSessionClient.getAuthHeaders(expectedUserId, extraHeaders, false);
}

export async function fetchWithCombinatorialAuth(
  pathOrUrl: string,
  options: AuthenticatedFetchOptions = {}
): Promise<Response> {
  return defaultAuthenticatedSessionClient.fetchWithAuth(pathOrUrl, options);
}
