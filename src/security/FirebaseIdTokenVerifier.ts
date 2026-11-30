/**
 * MÓDULO 8: SECURITY — Verificador Oficial de Firebase ID Token no Backend
 * Identificadores: MEGASENA_FASE_6_2_2_SECURITY_HARDENING_V1 & MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1
 *
 * Avaliação técnica comparativa frente ao Firebase Admin SDK (`firebase-admin/auth` -> `verifyIdToken(idToken, checkRevoked)`):
 * - Paridade criptográfica atingida neste verificador próprio em Node.js nativo (`node:crypto` + `google-auth-library`):
 *   1. Algoritmo estrito `RS256` (rejeita `none`, `HS256` ou confusão de algoritmo).
 *   2. Cabeçalho `kid` obrigatório e mapeado para certificado oficial de `securetoken@system.gserviceaccount.com`.
 *   3. Validação temporal estrita de certificados X.509 (`new crypto.X509Certificate(pem)` -> `validFrom`/`validTo`) — AUD-04.
 *   4. Assinatura RSA-SHA256 verificada criptograficamente com a chave pública extraída do certificado validado.
 *   5. Emissor (`iss`), audiência (`aud`), `sub` (UID válido), `user_id` consistente, `exp` estrito, `iat` com skew limitado e `auth_time <= iat + skew` — AUD-07.
 *   6. Política explícita de revogação (`CRITICAL_AND_SESSION` / `ALWAYS_CHECK`): exige checagem via IdentityToolkit (`accounts:lookup` + `disabled` + `validSince`)
 *      ou checker injetado em operações administrativas (`MIGRATION_ADMIN`) e troca de sessão em produção — AUD-04.
 *   7. Separação estrita entre claim específica `isMigrationAdminClaim` (`MIGRATION_ADMIN`) e claims administrativas genéricas (`admin: true`, `ADMIN`, `SUPER_ADMIN`) — AUD-01.
 * - Motivo técnico para manter o verificador próprio neste momento: evita dependência pesada/transitiva CJS de `firebase-admin` no bundle ESM Node 22 (`dist/backend-core.mjs`),
 *   enquanto atinge paridade nas validações criptográficas, temporais X.509 e de revogação sem aceitar tokens apenas decodificados.
 */

import crypto from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import firebaseConfig from '../../firebase-applet-config.json';

export type FirebaseRevocationPolicy =
  | 'CRITICAL_AND_SESSION'
  | 'ALWAYS_CHECK'
  | 'ENV_CONFIGURED_ONLY';

export type FirebaseVerificationOperation =
  | 'STANDARD'
  | 'SESSION_EXCHANGE'
  | 'MIGRATION_ADMIN';

export interface VerifiedFirebaseIdClaims {
  readonly uid: string;
  readonly projectId: string;
  readonly issuer: string;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly signInProvider: string | null;
  readonly authTimeEpochSec: number;
  readonly issuedAtEpochSec: number;
  readonly expiresAtEpochSec: number;
  readonly tokenId: string | null;
  /**
   * Indica exclusivamente reivindicação explícita `MIGRATION_ADMIN` (não satisfeita por `admin: true` ou `ADMIN` genéricos).
   */
  readonly isMigrationAdminClaim: boolean;
  /**
   * Indica claims administrativas genéricas ou específicas (apenas informativo; NÃO autoriza `MIGRATION_ADMIN`).
   */
  readonly isAdminClaim: boolean;
  readonly roleClaim: string | null;
  readonly revocationChecked: boolean;
  readonly customClaims: Readonly<Record<string, unknown>>;
}

export interface FirebaseCertificateValidityWindow {
  readonly validFromMs: number;
  readonly validToMs: number;
}

export interface FirebaseCertificatesResult {
  readonly certsByKid: Readonly<Record<string, string>>;
  readonly maxAgeSeconds: number;
  readonly certValidityByKid?: Readonly<Record<string, FirebaseCertificateValidityWindow>>;
}

export type FirebaseCertificatesProvider = () => Promise<FirebaseCertificatesResult>;

export type FirebaseTokenRevocationChecker = (
  claims: VerifiedFirebaseIdClaims
) => Promise<{ readonly revoked: boolean; readonly reason?: string }>;

export interface FirebaseIdTokenVerifierOptions {
  readonly expectedProjectId?: string;
  readonly firebaseWebApiKey?: string;
  readonly clockSkewSeconds?: number;
  readonly expClockSkewSeconds?: number;
  readonly requestTimeoutMs?: number;
  readonly nowEpochSecondsProvider?: () => number;
  readonly certificatesProvider?: FirebaseCertificatesProvider;
  readonly revocationChecker?: FirebaseTokenRevocationChecker;
  readonly checkRevokedViaIdentityToolkit?: boolean;
  readonly revocationPolicy?: FirebaseRevocationPolicy;
  readonly googleAuth?: GoogleAuth;
  readonly fetchImpl?: typeof fetch;
}

const GOOGLE_FIREBASE_X509_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const SAFE_UID_REGEX = /^[a-zA-Z0-9._:@-]{1,128}$/;
const MAX_ALLOWED_CLOCK_SKEW_SECONDS = 300;
const MAX_ALLOWED_EXP_CLOCK_SKEW_SECONDS = 60;

interface JwtHeader {
  alg?: unknown;
  kid?: unknown;
  typ?: unknown;
}

interface FirebaseJwtPayload {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  user_id?: unknown;
  auth_time?: unknown;
  iat?: unknown;
  exp?: unknown;
  jti?: unknown;
  email?: unknown;
  email_verified?: unknown;
  admin?: unknown;
  migration_admin?: unknown;
  role?: unknown;
  roles?: unknown;
  firebase?: {
    sign_in_provider?: unknown;
  };
  [key: string]: unknown;
}

function parseMaxAgeFromCacheControl(cacheControl: string | null): number {
  if (!cacheControl) return 300;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 300;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 86_400) : 300;
}

function decodeJwtSegmentJson<T>(segment: string, label: string): T {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new Error(`AUTH_INVALID_TOKEN: Segmento '${label}' do Firebase ID Token malformado.`);
  }
  try {
    const jsonText = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not-object');
    }
    return parsed as T;
  } catch {
    throw new Error(`AUTH_INVALID_TOKEN: Não foi possível decodificar o segmento '${label}' do token.`);
  }
}

const REVOKED_IDENTITY_TOOLKIT_ERROR_CODES = new Set([
  'INVALID_ID_TOKEN',
  'TOKEN_EXPIRED',
  'USER_DISABLED',
  'USER_NOT_FOUND',
  'CREDENTIAL_TOO_OLD_LOGIN_AGAIN',
]);

function sanitizeOutboundReferer(rawCandidate?: string): string | undefined {
  const candidates = [rawCandidate, process.env.APP_URL];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed || /[\r\n]/.test(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}/`;
      }
    } catch {
      // ignora URL malformada
    }
  }
  return undefined;
}

function sanitizeErrorCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Mantém apenas identificadores de código curtos sem vazar URLs, chaves ou tokens
  const firstToken = trimmed.split(/[\s:]+/)[0] ?? '';
  if (/^[A-Z0-9_]{3,64}$/.test(firstToken)) {
    return firstToken;
  }
  if (/^[A-Za-z0-9_.-]{3,64}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

function extractIdentityToolkitErrorCode(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const errObj = (payload as { error?: unknown }).error;
  if (!errObj || typeof errObj !== 'object' || Array.isArray(errObj)) {
    return null;
  }
  const typedErr = errObj as {
    message?: unknown;
    errors?: Array<{ message?: unknown; reason?: unknown }>;
    details?: Array<{ reason?: unknown }>;
  };

  if (Array.isArray(typedErr.details)) {
    for (const detail of typedErr.details) {
      const code = sanitizeErrorCode(detail?.reason);
      if (code) return code;
    }
  }

  const msgCode = sanitizeErrorCode(typedErr.message);
  if (msgCode) return msgCode;

  if (Array.isArray(typedErr.errors)) {
    for (const entry of typedErr.errors) {
      const code = sanitizeErrorCode(entry?.message) ?? sanitizeErrorCode(entry?.reason);
      if (code) return code;
    }
  }

  return null;
}

interface ResolvedVerificationKey {
  readonly keyMaterial: string;
  readonly validFromMs: number | null;
  readonly validToMs: number | null;
}

export class FirebaseIdTokenVerifier {
  public readonly expectedProjectId: string;
  public readonly expectedIssuer: string;
  public readonly clockSkewSeconds: number;
  public readonly expClockSkewSeconds: number;
  public readonly revocationPolicy: FirebaseRevocationPolicy;
  private readonly firebaseWebApiKey: string;
  private readonly hasExplicitGoogleAuth: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly requestTimeoutMs: number;
  private readonly nowEpochSecondsProvider: () => number;
  private readonly customCertificatesProvider?: FirebaseCertificatesProvider;
  private readonly customRevocationChecker?: FirebaseTokenRevocationChecker;
  private readonly checkRevokedViaIdentityToolkit: boolean;
  private readonly googleAuth: GoogleAuth;

  private cachedCerts: Record<string, string> = {};
  private cachedCertValidity: Record<string, FirebaseCertificateValidityWindow> = {};
  private cacheExpiresAtMs = 0;

  public constructor(options: FirebaseIdTokenVerifierOptions = {}) {
    const configuredProject =
      options.expectedProjectId?.trim() ||
      process.env.FIREBASE_PROJECT_ID?.trim() ||
      firebaseConfig.projectId;
    if (!configuredProject) {
      throw new Error(
        'AUTH_FIREBASE_MISCONFIGURED: Project ID do Firebase ausente para verificação de ID Tokens.'
      );
    }

    const clockSkew = options.clockSkewSeconds ?? 30;
    if (
      !Number.isFinite(clockSkew) ||
      clockSkew < 0 ||
      clockSkew > MAX_ALLOWED_CLOCK_SKEW_SECONDS
    ) {
      throw new Error(
        `AUTH_FIREBASE_MISCONFIGURED: clockSkewSeconds (${String(clockSkew)}) fora do limite seguro [0..${MAX_ALLOWED_CLOCK_SKEW_SECONDS}] segundos.`
      );
    }

    const expClockSkew = options.expClockSkewSeconds ?? 0;
    if (
      !Number.isFinite(expClockSkew) ||
      expClockSkew < 0 ||
      expClockSkew > MAX_ALLOWED_EXP_CLOCK_SKEW_SECONDS
    ) {
      throw new Error(
        `AUTH_FIREBASE_MISCONFIGURED: expClockSkewSeconds (${String(expClockSkew)}) fora do limite seguro [0..${MAX_ALLOWED_EXP_CLOCK_SKEW_SECONDS}] segundos.`
      );
    }

    const resolvedApiKey =
      options.firebaseWebApiKey?.trim() ||
      process.env.FIREBASE_WEB_API_KEY?.trim() ||
      process.env.VITE_FIREBASE_API_KEY?.trim() ||
      (typeof firebaseConfig.apiKey === 'string' ? firebaseConfig.apiKey.trim() : '');

    this.expectedProjectId = configuredProject;
    this.expectedIssuer = `https://securetoken.google.com/${configuredProject}`;
    this.firebaseWebApiKey = resolvedApiKey;
    this.hasExplicitGoogleAuth = options.googleAuth !== undefined;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.clockSkewSeconds = clockSkew;
    this.expClockSkewSeconds = expClockSkew;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5000;
    this.nowEpochSecondsProvider =
      options.nowEpochSecondsProvider ?? (() => Math.floor(Date.now() / 1000));
    this.customCertificatesProvider = options.certificatesProvider;
    this.customRevocationChecker = options.revocationChecker;
    this.checkRevokedViaIdentityToolkit =
      options.checkRevokedViaIdentityToolkit ??
      process.env.FIREBASE_CHECK_REVOKED === 'true';
    this.revocationPolicy = options.revocationPolicy ?? 'CRITICAL_AND_SESSION';
    this.googleAuth =
      options.googleAuth ??
      new GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/identitytoolkit'],
      });
  }

  private validateX509CertificatePem(
    pem: string,
    nowMs: number,
    explicitValidity?: FirebaseCertificateValidityWindow
  ): FirebaseCertificateValidityWindow | null {
    const skewMs = this.clockSkewSeconds * 1000;

    if (pem.includes('BEGIN CERTIFICATE')) {
      let x509: crypto.X509Certificate;
      try {
        x509 = new crypto.X509Certificate(pem);
      } catch {
        throw new Error(
          'AUTH_FIREBASE_CERTIFICATE_INVALID: Certificado X.509 do Firebase corrompido ou ilegível.'
        );
      }
      const validFromMs = Date.parse(x509.validFrom);
      const validToMs = Date.parse(x509.validTo);
      if (!Number.isFinite(validFromMs) || !Number.isFinite(validToMs) || validToMs <= validFromMs) {
        throw new Error(
          'AUTH_FIREBASE_CERTIFICATE_INVALID: Janela temporal do certificado X.509 inválida.'
        );
      }
      if (nowMs + skewMs < validFromMs) {
        throw new Error(
          'AUTH_FIREBASE_CERTIFICATE_INVALID: Certificado X.509 do Firebase ainda não está válido.'
        );
      }
      if (nowMs - skewMs > validToMs) {
        throw new Error(
          'AUTH_FIREBASE_CERTIFICATE_EXPIRED: Certificado X.509 do Firebase expirado.'
        );
      }
      return { validFromMs, validToMs };
    }

    // Chaves SPKI puras (BEGIN PUBLIC KEY) somente são aceitas em provedores de teste unitário injetados
    if (!this.customCertificatesProvider) {
      throw new Error(
        'AUTH_FIREBASE_CERTIFICATE_INVALID: Endpoint oficial do Google exige certificado X.509 válido.'
      );
    }
    try {
      crypto.createPublicKey(pem);
    } catch {
      throw new Error(
        'AUTH_FIREBASE_CERTIFICATE_INVALID: Chave pública fornecida ao verificador é inválida.'
      );
    }
    if (explicitValidity) {
      if (nowMs + skewMs < explicitValidity.validFromMs) {
        throw new Error(
          'AUTH_FIREBASE_CERTIFICATE_INVALID: Certificado ainda não está válido.'
        );
      }
      if (nowMs - skewMs > explicitValidity.validToMs) {
        throw new Error('AUTH_FIREBASE_CERTIFICATE_EXPIRED: Certificado expirado.');
      }
      return explicitValidity;
    }
    return null;
  }

  private async fetchOfficialFirebaseCertificates(): Promise<FirebaseCertificatesResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      if (this.customCertificatesProvider) {
        return await this.customCertificatesProvider();
      }

      const response = await this.fetchImpl(GOOGLE_FIREBASE_X509_CERTS_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const certs = (await response.json()) as Record<string, unknown>;
      if (!certs || typeof certs !== 'object') {
        throw new Error('Resposta de certificados vazia ou inválida.');
      }
      const validCerts: Record<string, string> = {};
      const validityByKid: Record<string, FirebaseCertificateValidityWindow> = {};
      const nowMs = this.nowEpochSecondsProvider() * 1000;

      for (const [kid, pem] of Object.entries(certs)) {
        if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
          try {
            const parsed = new crypto.X509Certificate(pem);
            const validFromMs = Date.parse(parsed.validFrom);
            const validToMs = Date.parse(parsed.validTo);
            if (
              Number.isFinite(validFromMs) &&
              Number.isFinite(validToMs) &&
              validToMs > validFromMs &&
              nowMs - this.clockSkewSeconds * 1000 <= validToMs
            ) {
              validCerts[kid] = pem;
              validityByKid[kid] = { validFromMs, validToMs };
            }
          } catch {
            // ignora entrada malformada individualmente
          }
        }
      }
      if (Object.keys(validCerts).length === 0) {
        throw new Error('Nenhum certificado X.509 válido e dentro da validade retornado pelo Google.');
      }
      const maxAgeSeconds = parseMaxAgeFromCacheControl(response.headers.get('cache-control'));
      return { certsByKid: validCerts, maxAgeSeconds, certValidityByKid: validityByKid };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `AUTH_FIREBASE_UNAVAILABLE: Serviço de verificação de certificados públicos do Firebase indisponível (${reason}). Autenticação recusada em modo fail-closed.`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async resolveCertificateForKid(kid: string, nowSec: number): Promise<ResolvedVerificationKey> {
    const nowMs = nowSec * 1000;
    if (nowMs < this.cacheExpiresAtMs && this.cachedCerts[kid]) {
      const cachedPem = this.cachedCerts[kid];
      const explicitWin = this.cachedCertValidity[kid];
      try {
        const win = this.validateX509CertificatePem(cachedPem, nowMs, explicitWin);
        return {
          keyMaterial: cachedPem,
          validFromMs: win?.validFromMs ?? null,
          validToMs: win?.validToMs ?? null,
        };
      } catch {
        // Se certificado em cache expirou, força atualização antes de rejeitar
        this.cacheExpiresAtMs = 0;
      }
    }

    const fetched = await this.fetchOfficialFirebaseCertificates();
    this.cachedCerts = { ...fetched.certsByKid };
    this.cachedCertValidity = { ...(fetched.certValidityByKid ?? {}) };
    this.cacheExpiresAtMs = Date.now() + fetched.maxAgeSeconds * 1000;

    const certPem = this.cachedCerts[kid];
    if (!certPem) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Key ID (kid) do Firebase ID Token não corresponde às chaves públicas oficiais.'
      );
    }
    const win = this.validateX509CertificatePem(certPem, nowMs, this.cachedCertValidity[kid]);
    return {
      keyMaterial: certPem,
      validFromMs: win?.validFromMs ?? null,
      validToMs: win?.validToMs ?? null,
    };
  }

  private shouldCheckRevocation(options?: {
    readonly checkRevoked?: boolean;
    readonly operationType?: FirebaseVerificationOperation;
  }): boolean {
    const operationType: FirebaseVerificationOperation = options?.operationType ?? 'STANDARD';

    if (operationType === 'MIGRATION_ADMIN') {
      if (options?.checkRevoked === false) {
        throw new Error(
          'AUTH_POLICY_VIOLATION: Desativação da verificação de revogação não é permitida para operação administrativa MIGRATION_ADMIN.'
        );
      }
      return true;
    }

    if (options?.checkRevoked !== undefined) {
      return options.checkRevoked;
    }

    if (this.revocationPolicy === 'ALWAYS_CHECK') {
      return true;
    }

    if (this.revocationPolicy === 'CRITICAL_AND_SESSION') {
      if (operationType === 'SESSION_EXCHANGE') {
        return (
          Boolean(this.customRevocationChecker) ||
          this.checkRevokedViaIdentityToolkit ||
          process.env.NODE_ENV === 'production'
        );
      }
    }

    return Boolean(this.customRevocationChecker) || this.checkRevokedViaIdentityToolkit;
  }

  private async checkIdentityToolkitRevocation(
    claims: VerifiedFirebaseIdClaims,
    rawIdToken: string,
    requestReferer?: string
  ): Promise<{ readonly revoked: boolean; readonly reason?: string }> {
    const useWebApiKeyLookup =
      !this.hasExplicitGoogleAuth &&
      this.firebaseWebApiKey.length > 0 &&
      rawIdToken.length > 0;
    const sanitizedReferer = sanitizeOutboundReferer(requestReferer);

    try {
      let url: string;
      let headers: Record<string, string>;
      let body: string;

      if (useWebApiKeyLookup) {
        url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
          this.firebaseWebApiKey
        )}`;
        headers = {
          'Content-Type': 'application/json',
          ...(sanitizedReferer ? { Referer: sanitizedReferer } : {}),
        };
        body = JSON.stringify({ idToken: rawIdToken });
      } else {
        const client = await this.googleAuth.getClient();
        const tokenResp = await client.getAccessToken();
        const accessToken = typeof tokenResp === 'string' ? tokenResp : tokenResp?.token;
        if (!accessToken) {
          throw new Error('Credenciais administrativas GCP/IdentityToolkit ausentes.');
        }
        url = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
          this.expectedProjectId
        )}/accounts:lookup`;
        headers = {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({ localId: [claims.uid] });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
        if (!res.ok) {
          const errorPayload = await res.json().catch(() => null);
          const errorCode = extractIdentityToolkitErrorCode(errorPayload);

          if (errorCode && REVOKED_IDENTITY_TOOLKIT_ERROR_CODES.has(errorCode)) {
            const reasonByCode: Record<string, string> = {
              USER_DISABLED: 'Conta Firebase desativada.',
              USER_NOT_FOUND: 'Conta Firebase não encontrada ou removida.',
              TOKEN_EXPIRED: 'Firebase ID Token expirado segundo o IdentityToolkit.',
              CREDENTIAL_TOO_OLD_LOGIN_AGAIN:
                'Credencial Firebase antiga; faça login novamente.',
              INVALID_ID_TOKEN:
                'Firebase ID Token inválido ou revogado segundo o IdentityToolkit.',
            };
            return {
              revoked: true,
              reason: reasonByCode[errorCode] ?? 'Firebase ID Token revogado.',
            };
          }

          console.warn(
            JSON.stringify({
              event: 'firebase_revocation_check_failed',
              mode: useWebApiKeyLookup ? 'web_api_key_id_token' : 'gcp_admin_oauth',
              httpStatus: res.status,
              errorCode: errorCode ?? 'UNKNOWN',
              projectId: this.expectedProjectId,
              refererOrigin: sanitizedReferer ?? null,
            })
          );

          if (errorCode === 'API_KEY_HTTP_REFERRER_BLOCKED') {
            throw new Error(
              `IdentityToolkit HTTP ${res.status} (API_KEY_HTTP_REFERRER_BLOCKED) — autorize o domínio publicado nas restrições de referenciador HTTP da chave Web do Firebase ou configure FIREBASE_WEB_API_KEY`
            );
          }
          if (errorCode === 'API_KEY_INVALID') {
            throw new Error(
              `IdentityToolkit HTTP ${res.status} (API_KEY_INVALID) — verifique FIREBASE_WEB_API_KEY / VITE_FIREBASE_API_KEY ou o campo apiKey em firebase-applet-config.json`
            );
          }
          throw new Error(
            `IdentityToolkit HTTP ${res.status}${errorCode ? ` (${errorCode})` : ''}`
          );
        }

        const data = (await res.json()) as {
          users?: Array<{
            localId?: string;
            disabled?: boolean;
            validSince?: string;
          }>;
        };
        const account = data.users?.find((u) => u.localId === claims.uid);
        if (!account) {
          return { revoked: true, reason: 'Conta Firebase não encontrada ou removida.' };
        }
        if (account.disabled) {
          return { revoked: true, reason: 'Conta Firebase desativada.' };
        }
        if (account.validSince) {
          const validSinceSec = Number.parseInt(account.validSince, 10);
          if (Number.isFinite(validSinceSec) && claims.authTimeEpochSec < validSinceSec) {
            return {
              revoked: true,
              reason: 'Firebase ID Token emitido antes da última revogação de sessão.',
            };
          }
        }
        return { revoked: false };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `AUTH_FIREBASE_UNAVAILABLE: Falha na checagem de revogação do Firebase ID Token (${reason}). Recusado em modo fail-closed.`
      );
    }
  }

  /**
   * Verifica assinatura RS256, validade temporal X.509 e todas as reivindicações obrigatórias de um Firebase ID Token.
   */
  public async verifyIdToken(
    rawIdToken: string,
    options?: {
      readonly checkRevoked?: boolean;
      readonly operationType?: FirebaseVerificationOperation;
      readonly requestReferer?: string;
    }
  ): Promise<VerifiedFirebaseIdClaims> {
    if (typeof rawIdToken !== 'string' || rawIdToken.trim().length === 0) {
      throw new Error('AUTH_UNAUTHENTICATED: Firebase ID Token ausente.');
    }

    const token = rawIdToken.trim();
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new Error('AUTH_INVALID_TOKEN: Firebase ID Token não possui estrutura JWT válida.');
    }

    const [headerSeg, payloadSeg, signatureSeg] = parts;
    const header = decodeJwtSegmentJson<JwtHeader>(headerSeg, 'header');
    const payload = decodeJwtSegmentJson<FirebaseJwtPayload>(payloadSeg, 'payload');

    if (header.alg !== 'RS256') {
      throw new Error(
        `AUTH_INVALID_TOKEN: Algoritmo JWT inválido ('${String(header.alg ?? '')}'). Apenas RS256 é aceito para Firebase ID Tokens.`
      );
    }

    if (typeof header.kid !== 'string' || header.kid.trim().length === 0) {
      throw new Error('AUTH_INVALID_TOKEN: Cabeçalho kid ausente no Firebase ID Token.');
    }

    const nowSec = this.nowEpochSecondsProvider();
    const resolvedKey = await this.resolveCertificateForKid(header.kid.trim(), nowSec);

    let signatureValid = false;
    try {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerSeg}.${payloadSeg}`, 'utf8');
      verifier.end();
      const signatureBuf = Buffer.from(signatureSeg, 'base64url');
      signatureValid = verifier.verify(resolvedKey.keyMaterial, signatureBuf);
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Assinatura criptográfica RS256 do Firebase ID Token inválida ou adulterada.'
      );
    }

    // Validação estrita de audiência (projeto esperado)
    if (payload.aud !== this.expectedProjectId) {
      throw new Error(
        `AUTH_INVALID_TOKEN: Audiência do Firebase ID Token inválida (projeto esperado '${this.expectedProjectId}').`
      );
    }

    // Validação estrita de emissor
    if (payload.iss !== this.expectedIssuer) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Emissor (iss) do Firebase ID Token não corresponde ao projeto esperado.'
      );
    }

    // Validação temporal estrita de exp, iat e auth_time (AUD-07)
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      throw new Error('AUTH_INVALID_TOKEN: Campo exp ausente ou inválido no Firebase ID Token.');
    }
    if (payload.exp <= nowSec - this.expClockSkewSeconds) {
      throw new Error('AUTH_INVALID_TOKEN: Firebase ID Token expirado.');
    }

    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) {
      throw new Error('AUTH_INVALID_TOKEN: Campo iat ausente ou inválido no Firebase ID Token.');
    }
    if (payload.iat > nowSec + this.clockSkewSeconds) {
      throw new Error('AUTH_INVALID_TOKEN: Firebase ID Token emitido no futuro (iat inválido).');
    }

    if (typeof payload.auth_time !== 'number' || !Number.isFinite(payload.auth_time)) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Campo auth_time ausente ou inválido no Firebase ID Token.'
      );
    }
    if (payload.auth_time > nowSec + this.clockSkewSeconds) {
      throw new Error('AUTH_INVALID_TOKEN: Campo auth_time no futuro é inválido.');
    }
    if (payload.auth_time > payload.iat + this.clockSkewSeconds) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Campo auth_time posterior a iat além da tolerância de clock skew.'
      );
    }

    // Extração estrita do UID (`sub`)
    if (typeof payload.sub !== 'string' || !SAFE_UID_REGEX.test(payload.sub.trim())) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Identificador sub (Firebase UID) ausente ou fora do padrão permitido.'
      );
    }
    const uid = payload.sub.trim();

    if (typeof payload.user_id === 'string' && payload.user_id.trim() !== uid) {
      throw new Error(
        'AUTH_INVALID_TOKEN: Divergência entre sub e user_id no Firebase ID Token.'
      );
    }

    const rolesArr = Array.isArray(payload.roles)
      ? payload.roles.filter((r): r is string => typeof r === 'string')
      : [];
    const roleClaim =
      typeof payload.role === 'string' && payload.role.trim().length > 0
        ? payload.role.trim()
        : null;

    // AUD-01: Claim administrativa específica `MIGRATION_ADMIN` separada de claims genéricas (`admin: true` / `ADMIN` / `SUPER_ADMIN`)
    const isMigrationAdminClaim =
      payload.migration_admin === true ||
      roleClaim === 'MIGRATION_ADMIN' ||
      rolesArr.includes('MIGRATION_ADMIN');

    const isAdminClaim =
      isMigrationAdminClaim ||
      payload.admin === true ||
      roleClaim === 'SUPER_ADMIN' ||
      roleClaim === 'ADMIN' ||
      rolesArr.includes('ADMIN');

    const shouldCheckRevoked = this.shouldCheckRevocation(options);

    const baseClaims: VerifiedFirebaseIdClaims = {
      uid,
      projectId: payload.aud,
      issuer: payload.iss,
      email: typeof payload.email === 'string' ? payload.email : null,
      emailVerified: payload.email_verified === true,
      signInProvider:
        typeof payload.firebase?.sign_in_provider === 'string'
          ? payload.firebase.sign_in_provider
          : null,
      authTimeEpochSec: payload.auth_time,
      issuedAtEpochSec: payload.iat,
      expiresAtEpochSec: payload.exp,
      tokenId: typeof payload.jti === 'string' ? payload.jti : null,
      isMigrationAdminClaim,
      isAdminClaim,
      roleClaim,
      revocationChecked: false,
      customClaims: {
        admin: payload.admin === true,
        migration_admin: payload.migration_admin === true,
        ...(roleClaim ? { role: roleClaim } : {}),
        ...(rolesArr.length > 0 ? { roles: rolesArr } : {}),
      },
    };

    if (shouldCheckRevoked) {
      const revRes = this.customRevocationChecker
        ? await this.customRevocationChecker(baseClaims)
        : await this.checkIdentityToolkitRevocation(baseClaims, token, options?.requestReferer);
      if (revRes?.revoked) {
        throw new Error(
          `AUTH_TOKEN_REVOKED: ${revRes.reason ?? 'Firebase ID Token revogado.'}`
        );
      }
      return {
        ...baseClaims,
        revocationChecked: true,
      };
    }

    return baseClaims;
  }
}
