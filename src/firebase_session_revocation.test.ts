import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FirebaseIdTokenVerifier } from './security/FirebaseIdTokenVerifier';

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function createSignedFirebaseJwt(
  privateKeyPem: string,
  overrides: Record<string, unknown> = {},
  kid = 'test-kid-1'
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const payload = {
    iss: 'https://securetoken.google.com/affable-keep-6c70r',
    aud: 'affable-keep-6c70r',
    sub: 'user-firebase-prod-01',
    user_id: 'user-firebase-prod-01',
    auth_time: nowSec - 60,
    iat: nowSec - 30,
    exp: nowSec + 3600,
    email: 'usuario@example.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...overrides,
  };
  const headerSeg = base64Url(JSON.stringify(header));
  const payloadSeg = base64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerSeg}.${payloadSeg}`, 'utf8');
  signer.end();
  const sigSeg = base64Url(signer.sign(privateKeyPem));
  return `${headerSeg}.${payloadSeg}.${sigSeg}`;
}

describe('FirebaseIdTokenVerifier — Revogação IdentityToolkit Web API Key & Referer', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const makeCertProvider = () => async () => ({
    certsByKid: { 'test-kid-1': publicKey },
    maxAgeSeconds: 300,
  });

  it('usa accounts:lookup?key=... com { idToken } e Referer sanitizado (apenas origin) em SESSION_EXCHANGE', async () => {
    const token = createSignedFirebaseJwt(privateKey);
    const fakeApiKey = 'AIzaSyFakeWebApiKeyForUnitTest123456';
    const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      capturedCalls.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'user-firebase-prod-01',
              disabled: false,
              validSince: String(Math.floor(Date.now() / 1000) - 3600),
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: 'affable-keep-6c70r',
      firebaseWebApiKey: fakeApiKey,
      certificatesProvider: makeCertProvider(),
      checkRevokedViaIdentityToolkit: true,
      fetchImpl: mockFetch,
    });

    const claims = await verifier.verifyIdToken(token, {
      operationType: 'SESSION_EXCHANGE',
      requestReferer: 'https://mega-sena-inteligente-ai.ai.studio/gerar?secret=nao-vazar#frag',
    });

    expect(claims.uid).toBe('user-firebase-prod-01');
    expect(claims.revocationChecked).toBe(true);
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0].url).toBe(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fakeApiKey)}`
    );
    expect(capturedCalls[0].headers['Referer']).toBe(
      'https://mega-sena-inteligente-ai.ai.studio/'
    );
    expect(JSON.parse(capturedCalls[0].body)).toEqual({ idToken: token });
  });

  it('classifica INVALID_ID_TOKEN / USER_DISABLED (HTTP 400) como AUTH_TOKEN_REVOKED sem tratar como indisponibilidade', async () => {
    const token = createSignedFirebaseJwt(privateKey);
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: 'USER_DISABLED',
            errors: [{ message: 'USER_DISABLED', domain: 'global', reason: 'invalid' }],
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );

    const verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: 'affable-keep-6c70r',
      firebaseWebApiKey: 'AIzaSyFakeWebApiKeyForUnitTest123456',
      certificatesProvider: makeCertProvider(),
      checkRevokedViaIdentityToolkit: true,
      fetchImpl: mockFetch,
    });

    await expect(
      verifier.verifyIdToken(token, {
        operationType: 'SESSION_EXCHANGE',
        requestReferer: 'https://mega-sena-inteligente-ai.ai.studio/',
      })
    ).rejects.toThrow(/AUTH_TOKEN_REVOKED/);
  });

  it('retorna orientação acionável para API_KEY_HTTP_REFERRER_BLOCKED e nunca vaza apiKey ou idToken em erro/log', async () => {
    const token = createSignedFirebaseJwt(privateKey);
    const fakeApiKey = 'AIzaSySecretKeyNeverLeak987654321';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const mockFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 403,
              message: 'Requests from referer https://mega-sena-inteligente-ai.ai.studio/ are blocked.',
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                  reason: 'API_KEY_HTTP_REFERRER_BLOCKED',
                },
              ],
            },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );

      const verifier = new FirebaseIdTokenVerifier({
        expectedProjectId: 'affable-keep-6c70r',
        firebaseWebApiKey: fakeApiKey,
        certificatesProvider: makeCertProvider(),
        checkRevokedViaIdentityToolkit: true,
        fetchImpl: mockFetch,
      });

      let caughtMessage = '';
      try {
        await verifier.verifyIdToken(token, {
          operationType: 'SESSION_EXCHANGE',
          requestReferer: 'https://mega-sena-inteligente-ai.ai.studio/',
        });
      } catch (err) {
        caughtMessage = err instanceof Error ? err.message : String(err);
      }

      expect(caughtMessage).toContain('AUTH_FIREBASE_UNAVAILABLE');
      expect(caughtMessage).toContain('API_KEY_HTTP_REFERRER_BLOCKED');
      expect(caughtMessage).not.toContain(fakeApiKey);
      expect(caughtMessage).not.toContain(token);

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const loggedText = String(warnSpy.mock.calls[0]?.[0] ?? '');
      expect(loggedText).toContain('API_KEY_HTTP_REFERRER_BLOCKED');
      expect(loggedText).not.toContain(fakeApiKey);
      expect(loggedText).not.toContain(token);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('rejeita validSince posterior ao auth_time como AUTH_TOKEN_REVOKED', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = createSignedFirebaseJwt(privateKey, {
      auth_time: nowSec - 600,
      iat: nowSec - 30,
      exp: nowSec + 3600,
    });

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          users: [
            {
              localId: 'user-firebase-prod-01',
              disabled: false,
              validSince: String(nowSec - 100),
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: 'affable-keep-6c70r',
      firebaseWebApiKey: 'AIzaSyFakeWebApiKeyForUnitTest123456',
      certificatesProvider: makeCertProvider(),
      checkRevokedViaIdentityToolkit: true,
      fetchImpl: mockFetch,
    });

    await expect(
      verifier.verifyIdToken(token, {
        operationType: 'SESSION_EXCHANGE',
        requestReferer: 'https://mega-sena-inteligente-ai.ai.studio/',
      })
    ).rejects.toThrow(/AUTH_TOKEN_REVOKED/);
  });

  it('bloqueia assinatura RS256 adulterada ANTES de consultar IdentityToolkit (fail-closed)', async () => {
    const token = createSignedFirebaseJwt(privateKey);
    const tampered = `${token.slice(0, -4)}AAAA`;
    const fetchSpy = vi.fn();

    const verifier = new FirebaseIdTokenVerifier({
      expectedProjectId: 'affable-keep-6c70r',
      firebaseWebApiKey: 'AIzaSyFakeWebApiKeyForUnitTest123456',
      certificatesProvider: makeCertProvider(),
      checkRevokedViaIdentityToolkit: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    await expect(
      verifier.verifyIdToken(tampered, {
        operationType: 'SESSION_EXCHANGE',
        requestReferer: 'https://mega-sena-inteligente-ai.ai.studio/',
      })
    ).rejects.toThrow(/AUTH_INVALID_TOKEN/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
