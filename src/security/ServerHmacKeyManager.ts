/**
 * MÓDULO 8: SECURITY — Gerenciador Central de Segredos HMAC-SHA256, HKDF por Domínio e Rotação Controlada
 * Identificadores: MEGASENA_FASE_6_2_2_SECURITY_HARDENING_V1 & MEGASENA_FASE_6_2_2_4_SECURITY_FINDINGS_REMEDIATION_V1
 *
 * Princípios obrigatórios:
 * - Zero segredos hardcoded e zero fallbacks previsíveis no código-fonte.
 * - Exige segredo criptográfico obtido exclusivamente do ambiente seguro (`COMBINATORIAL_AUTH_HMAC_SECRET`).
 * - Falha de forma fechada (`fail-closed`) caso o segredo esteja ausente, vazio, curto ou fraco.
 * - Deriva subchaves criptograficamente independentes via HKDF-SHA256 por domínio (`HmacKeyDomain`) — AUD-03.
 * - Suporta rotação controlada e janela explícita de transição de artefatos legados pré-HKDF com verificação em tempo constante.
 * - Nunca expõe valores secretos ou subchaves derivadas em logs, mensagens de erro ou respostas HTTP.
 */

import crypto from 'node:crypto';

export type HmacKeyDomain =
  | 'SESSION_TOKEN'
  | 'AI_AUDIT_AND_CHAT'
  | 'MIGRATION_PRODUCTION_APPROVAL'
  | 'MIGRATION_EXECUTION_STATE'
  | 'BACKTESTING_HISTORY'
  | 'COMBINATORIAL_MANUAL_DRAWS';

export interface HmacKeyRing {
  readonly activeSecret: string;
  readonly previousSecrets: readonly string[];
  readonly activeKeyFingerprint: string;
}

export interface HmacVerificationOutcome {
  readonly valid: boolean;
  readonly usedPreviousKey: boolean;
  readonly usedLegacyPreHkdfKey: boolean;
  readonly matchedKeyFingerprint: string | null;
  readonly domain: HmacKeyDomain;
}

export interface HmacSecretHealthStatus {
  readonly configured: boolean;
  readonly activeKeyFingerprint: string | null;
  readonly previousKeysCount: number;
  readonly hkdfDomainSeparationEnabled: boolean;
  readonly errorCode: string | null;
}

export interface HmacKeyManagerOptions {
  readonly domain?: HmacKeyDomain;
  readonly secret?: string;
  readonly previousSecrets?: readonly string[];
  /**
   * Habilita verificação transitória de artefatos assinados antes da separação de domínios HKDF
   * durante janelas controladas de rotação/reassinatura (desativado por padrão).
   */
  readonly allowLegacyMasterKeyTransition?: boolean;
}

const MIN_HMAC_SECRET_LENGTH = 32;
const MIN_UNIQUE_CHARS = 10;
const MIN_SHANNON_ENTROPY_BITS = 3.0;

const HKDF_SALT = Buffer.from('megasena-inteligente-ai:hkdf-sha256:v1', 'utf8');
const HKDF_SUBKEY_BYTES = 32;

const DOMAIN_CONTEXT_INFO: Readonly<Record<HmacKeyDomain, string>> = {
  SESSION_TOKEN: 'msia:hmac:v1:domain:session-token',
  AI_AUDIT_AND_CHAT: 'msia:hmac:v1:domain:ai-audit-and-chat',
  MIGRATION_PRODUCTION_APPROVAL: 'msia:hmac:v1:domain:migration-production-approval',
  MIGRATION_EXECUTION_STATE: 'msia:hmac:v1:domain:migration-execution-state',
  BACKTESTING_HISTORY: 'msia:hmac:v1:domain:backtesting-history',
  COMBINATORIAL_MANUAL_DRAWS: 'msia:hmac:v1:domain:combinatorial-manual-draws',
};

const FORBIDDEN_WEAK_SECRET_FRAGMENTS: readonly string[] = [
  'msia-phase5-1-server-only',
  'msia-phase6-server-only',
  'changeme',
  'default-secret',
  'default_secret',
  'test-secret',
  'test_secret',
  'dev-secret',
  'dev_secret',
  'demo-secret',
  'demo_secret',
  'placeholder',
  'my_hmac',
  'my-hmac',
  'example-secret',
  'example_secret',
  'password',
  'secret123',
  '123456789',
  'abcdefgh',
];

function computeShannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function isSequentialAsciiRun(value: string): boolean {
  let ascendingRuns = 0;
  let descendingRuns = 0;
  for (let i = 1; i < value.length; i++) {
    const diff = value.charCodeAt(i) - value.charCodeAt(i - 1);
    if (diff === 1) ascendingRuns += 1;
    if (diff === -1) descendingRuns += 1;
  }
  return ascendingRuns >= value.length * 0.65 || descendingRuns >= value.length * 0.65;
}

function resolveRequiredDomain(domain: HmacKeyDomain | undefined): HmacKeyDomain {
  if (!domain || !Object.prototype.hasOwnProperty.call(DOMAIN_CONTEXT_INFO, domain)) {
    throw new Error(
      'HMAC_DOMAIN_REQUIRED: Domínio criptográfico HKDF explícito obrigatório para assinatura e verificação HMAC.'
    );
  }
  return domain;
}

function isLegacyTransitionEnabled(options: HmacKeyManagerOptions): boolean {
  if (options.allowLegacyMasterKeyTransition !== undefined) {
    return options.allowLegacyMasterKeyTransition === true;
  }
  return process.env.COMBINATORIAL_AUTH_HMAC_ALLOW_LEGACY_TRANSITION === 'true';
}

export class ServerHmacKeyManager {
  public static readonly ENV_ACTIVE_SECRET = 'COMBINATORIAL_AUTH_HMAC_SECRET';
  public static readonly ENV_PREVIOUS_SECRETS = 'COMBINATORIAL_AUTH_HMAC_PREVIOUS_SECRETS';
  public static readonly ENV_ALLOW_LEGACY_TRANSITION =
    'COMBINATORIAL_AUTH_HMAC_ALLOW_LEGACY_TRANSITION';

  /**
   * Deriva uma subchave criptográfica de 256 bits independente para o domínio informado via HKDF-SHA256.
   */
  public static deriveDomainSubkey(masterSecret: string, domain: HmacKeyDomain): Buffer {
    const validDomain = resolveRequiredDomain(domain);
    const validMaster = ServerHmacKeyManager.assertValidHmacSecret(masterSecret, 'ACTIVE');
    const info = Buffer.from(DOMAIN_CONTEXT_INFO[validDomain], 'utf8');
    const derived = crypto.hkdfSync(
      'sha256',
      Buffer.from(validMaster, 'utf8'),
      HKDF_SALT,
      info,
      HKDF_SUBKEY_BYTES
    );
    return Buffer.from(derived);
  }

  /**
   * Valida formato, comprimento mínimo e qualidade criptográfica do segredo HMAC-SHA256.
   * Nunca inclui o valor do segredo nas mensagens de erro.
   */
  public static assertValidHmacSecret(
    rawSecret: unknown,
    label: 'ACTIVE' | 'PREVIOUS' = 'ACTIVE'
  ): string {
    if (typeof rawSecret !== 'string') {
      throw new Error(
        `HMAC_SECRET_NOT_CONFIGURED: Variável de ambiente segura ${ServerHmacKeyManager.ENV_ACTIVE_SECRET} (${label}) ausente. Configure um segredo criptográfico de alta entropia (>= ${MIN_HMAC_SECRET_LENGTH} caracteres) antes de inicializar o servidor.`
      );
    }

    const trimmed = rawSecret.trim();
    if (trimmed.length === 0) {
      throw new Error(
        `HMAC_SECRET_NOT_CONFIGURED: Segredo HMAC (${label}) vazio. O servidor opera em modo fail-closed sem fallback.`
      );
    }

    if (trimmed !== rawSecret || /\s/.test(trimmed)) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) contém espaços ou quebras de linha inválidas.`
      );
    }

    if (trimmed.length < MIN_HMAC_SECRET_LENGTH) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) deve possuir pelo menos ${MIN_HMAC_SECRET_LENGTH} caracteres (256 bits mínimos recomendados).`
      );
    }

    if (/(.)\1{6,}/.test(trimmed)) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) rejeitado por repetição excessiva de caracteres.`
      );
    }

    const lower = trimmed.toLowerCase();
    for (const forbidden of FORBIDDEN_WEAK_SECRET_FRAGMENTS) {
      if (lower.includes(forbidden)) {
        throw new Error(
          `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) rejeitado por corresponder a padrão previsível, de demonstração ou legado proibido.`
        );
      }
    }

    const uniqueChars = new Set(trimmed).size;
    if (uniqueChars < MIN_UNIQUE_CHARS) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) possui diversidade insuficiente de caracteres.`
      );
    }

    if (computeShannonEntropy(trimmed) < MIN_SHANNON_ENTROPY_BITS) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) rejeitado por entropia criptográfica insuficiente.`
      );
    }

    if (isSequentialAsciiRun(trimmed)) {
      throw new Error(
        `HMAC_SECRET_INVALID_STRENGTH: Segredo HMAC (${label}) rejeitado por conter sequência previsível.`
      );
    }

    return trimmed;
  }

  /**
   * Calcula identificador público irreversível da chave (para auditoria sem vazar o segredo).
   */
  public static computePublicKeyFingerprint(
    secret: string,
    domain?: HmacKeyDomain
  ): string {
    if (domain) {
      const subkey = ServerHmacKeyManager.deriveDomainSubkey(secret, domain);
      const hash = crypto.createHash('sha256').update(subkey).digest('hex');
      return `hkdf-${domain.toLowerCase().slice(0, 6)}-${hash.slice(0, 12)}`;
    }
    const hash = crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
    return `hmac-kid-${hash.slice(0, 12)}`;
  }

  /**
   * Resolve o anel de chaves ativo + chaves anteriores (rotação controlada) exclusivamente do ambiente seguro
   * ou de opções explícitas validadas.
   */
  public static getKeyRing(options: HmacKeyManagerOptions = {}): HmacKeyRing {
    const rawActive =
      options.secret !== undefined
        ? options.secret
        : process.env[ServerHmacKeyManager.ENV_ACTIVE_SECRET];
    const activeSecret = ServerHmacKeyManager.assertValidHmacSecret(rawActive, 'ACTIVE');

    const rawPreviousList: string[] = [];
    if (options.previousSecrets && options.previousSecrets.length > 0) {
      rawPreviousList.push(...options.previousSecrets);
    } else {
      const envPrev = process.env[ServerHmacKeyManager.ENV_PREVIOUS_SECRETS];
      if (typeof envPrev === 'string' && envPrev.trim().length > 0) {
        for (const item of envPrev.split(',')) {
          const clean = item.trim();
          if (clean.length > 0) {
            rawPreviousList.push(clean);
          }
        }
      }
    }

    const previousSecrets: string[] = [];
    const seen = new Set<string>([activeSecret]);
    for (const candidate of rawPreviousList) {
      const validated = ServerHmacKeyManager.assertValidHmacSecret(candidate, 'PREVIOUS');
      if (!seen.has(validated)) {
        seen.add(validated);
        previousSecrets.push(validated);
      }
    }

    return {
      activeSecret,
      previousSecrets,
      activeKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(
        activeSecret,
        options.domain
      ),
    };
  }

  /**
   * Retorna o segredo ativo validado (fail-closed se ausente ou fraco).
   */
  public static getActiveHmacSecret(options: HmacKeyManagerOptions = {}): string {
    return ServerHmacKeyManager.getKeyRing(options).activeSecret;
  }

  /**
   * Diagnóstico seguro sem lançar exceção e sem expor nenhum segredo.
   */
  public static getHealthStatus(options: HmacKeyManagerOptions = {}): HmacSecretHealthStatus {
    try {
      const ring = ServerHmacKeyManager.getKeyRing(options);
      return {
        configured: true,
        activeKeyFingerprint: ring.activeKeyFingerprint,
        previousKeysCount: ring.previousSecrets.length,
        hkdfDomainSeparationEnabled: true,
        errorCode: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'HMAC_SECRET_NOT_CONFIGURED';
      const code = msg.split(':')[0] || 'HMAC_SECRET_NOT_CONFIGURED';
      return {
        configured: false,
        activeKeyFingerprint: null,
        previousKeysCount: 0,
        hkdfDomainSeparationEnabled: true,
        errorCode: code,
      };
    }
  }

  /**
   * Assina um segmento em base64url com a subchave HKDF-SHA256 específica do domínio.
   */
  public static signBase64Url(
    payloadSegment: string,
    options: HmacKeyManagerOptions = {}
  ): string {
    const domain = resolveRequiredDomain(options.domain);
    const activeSecret = ServerHmacKeyManager.getActiveHmacSecret(options);
    const subkey = ServerHmacKeyManager.deriveDomainSubkey(activeSecret, domain);
    return crypto.createHmac('sha256', subkey).update(payloadSegment, 'utf8').digest('base64url');
  }

  /**
   * Verifica assinatura base64url em tempo constante contra a subchave HKDF do domínio
   * (ativa, anteriores em rotação e, se explicitamente habilitado, chave legada pré-HKDF).
   */
  public static verifyBase64Url(
    payloadSegment: string,
    providedSignature: string,
    options: HmacKeyManagerOptions = {}
  ): HmacVerificationOutcome {
    const domain = resolveRequiredDomain(options.domain);
    const ring = ServerHmacKeyManager.getKeyRing(options);
    const providedBuf = Buffer.from(providedSignature, 'utf8');

    const checkKeyMaterial = (keyMaterial: Buffer | string): boolean => {
      const expectedSig = crypto
        .createHmac('sha256', keyMaterial)
        .update(payloadSegment, 'utf8')
        .digest('base64url');
      const expectedBuf = Buffer.from(expectedSig, 'utf8');
      return (
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf)
      );
    };

    const activeSubkey = ServerHmacKeyManager.deriveDomainSubkey(ring.activeSecret, domain);
    if (checkKeyMaterial(activeSubkey)) {
      return {
        valid: true,
        usedPreviousKey: false,
        usedLegacyPreHkdfKey: false,
        matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(
          ring.activeSecret,
          domain
        ),
        domain,
      };
    }

    for (const prev of ring.previousSecrets) {
      const prevSubkey = ServerHmacKeyManager.deriveDomainSubkey(prev, domain);
      if (checkKeyMaterial(prevSubkey)) {
        return {
          valid: true,
          usedPreviousKey: true,
          usedLegacyPreHkdfKey: false,
          matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(prev, domain),
          domain,
        };
      }
    }

    if (isLegacyTransitionEnabled(options)) {
      if (checkKeyMaterial(ring.activeSecret)) {
        return {
          valid: true,
          usedPreviousKey: true,
          usedLegacyPreHkdfKey: true,
          matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(ring.activeSecret),
          domain,
        };
      }
      for (const prev of ring.previousSecrets) {
        if (checkKeyMaterial(prev)) {
          return {
            valid: true,
            usedPreviousKey: true,
            usedLegacyPreHkdfKey: true,
            matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(prev),
            domain,
          };
        }
      }
    }

    return {
      valid: false,
      usedPreviousKey: false,
      usedLegacyPreHkdfKey: false,
      matchedKeyFingerprint: null,
      domain,
    };
  }

  /**
   * Assina payload canônico em hexadecimal com a subchave HKDF-SHA256 específica do domínio.
   */
  public static signHex(canonicalPayload: string, options: HmacKeyManagerOptions = {}): string {
    const domain = resolveRequiredDomain(options.domain);
    const activeSecret = ServerHmacKeyManager.getActiveHmacSecret(options);
    const subkey = ServerHmacKeyManager.deriveDomainSubkey(activeSecret, domain);
    return crypto.createHmac('sha256', subkey).update(canonicalPayload, 'utf8').digest('hex');
  }

  /**
   * Verifica assinatura hexadecimal em tempo constante contra a subchave HKDF do domínio
   * (ativa, anteriores em rotação e, se explicitamente habilitado, chave legada pré-HKDF).
   */
  public static verifyHex(
    canonicalPayload: string,
    providedHex: string,
    options: HmacKeyManagerOptions = {}
  ): HmacVerificationOutcome {
    const domain = resolveRequiredDomain(options.domain);
    if (typeof providedHex !== 'string' || !/^[a-f0-9]{64}$/i.test(providedHex)) {
      ServerHmacKeyManager.getKeyRing(options); // ainda garante falha fechada se segredo ausente
      return {
        valid: false,
        usedPreviousKey: false,
        usedLegacyPreHkdfKey: false,
        matchedKeyFingerprint: null,
        domain,
      };
    }

    const ring = ServerHmacKeyManager.getKeyRing(options);
    const providedBuf = Buffer.from(providedHex.toLowerCase(), 'hex');

    const checkKeyMaterial = (keyMaterial: Buffer | string): boolean => {
      const expectedBuf = crypto
        .createHmac('sha256', keyMaterial)
        .update(canonicalPayload, 'utf8')
        .digest();
      return (
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf)
      );
    };

    const activeSubkey = ServerHmacKeyManager.deriveDomainSubkey(ring.activeSecret, domain);
    if (checkKeyMaterial(activeSubkey)) {
      return {
        valid: true,
        usedPreviousKey: false,
        usedLegacyPreHkdfKey: false,
        matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(
          ring.activeSecret,
          domain
        ),
        domain,
      };
    }

    for (const prev of ring.previousSecrets) {
      const prevSubkey = ServerHmacKeyManager.deriveDomainSubkey(prev, domain);
      if (checkKeyMaterial(prevSubkey)) {
        return {
          valid: true,
          usedPreviousKey: true,
          usedLegacyPreHkdfKey: false,
          matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(prev, domain),
          domain,
        };
      }
    }

    if (isLegacyTransitionEnabled(options)) {
      if (checkKeyMaterial(ring.activeSecret)) {
        return {
          valid: true,
          usedPreviousKey: true,
          usedLegacyPreHkdfKey: true,
          matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(ring.activeSecret),
          domain,
        };
      }
      for (const prev of ring.previousSecrets) {
        if (checkKeyMaterial(prev)) {
          return {
            valid: true,
            usedPreviousKey: true,
            usedLegacyPreHkdfKey: true,
            matchedKeyFingerprint: ServerHmacKeyManager.computePublicKeyFingerprint(prev),
            domain,
          };
        }
      }
    }

    return {
      valid: false,
      usedPreviousKey: false,
      usedLegacyPreHkdfKey: false,
      matchedKeyFingerprint: null,
      domain,
    };
  }
}
