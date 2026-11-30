/**
 * SUÍTE DE TESTES AUTOMATIZADOS — FASE 8
 * Consolidação Mobile-First / PWA & Android Readiness, Acessibilidade WCAG AA e Auditoria Pré-Produção
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLotteryExpressApp } from '../server';
import {
  FROZEN_ARTIFACT_SHA256_MANIFEST,
  ProductionReadinessAuditor,
} from './security/ProductionReadinessAuditor';
import {
  AppTopBar,
  BottomNavigationBar,
  EmptyState,
  ErrorState,
  LoadingState,
} from './presentation/components/ReusableComponents';
import { OfflineBanner } from './presentation/components/PwaControls';
import { Phase7BacktestingScreen } from './presentation/screens/Phase7BacktestingScreen';
import { MainBottomTab } from './presentation/state/Phase2UiState';

const STRONG_TEST_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');

describe('FASE 8 — Consolidação Mobile-First / PWA, Acessibilidade WCAG AA e Auditoria Pré-Produção', () => {
  const rootDir = process.cwd();
  const previousHmacSecret = process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
  let server: http.Server | null = null;
  let baseUrl = '';

  beforeAll(async () => {
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET = STRONG_TEST_HMAC_SECRET;
    const { app } = createLotteryExpressApp(undefined, undefined, {
      combinatorialStorageFilePath: null,
      aiStorageFilePath: null,
      backtestStorageFilePath: null,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Falha ao obter porta HTTP para testes da Fase 8.');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      const srv = server;
      server = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    if (previousHmacSecret === undefined) {
      delete process.env.COMBINATORIAL_AUTH_HMAC_SECRET;
    } else {
      process.env.COMBINATORIAL_AUTH_HMAC_SECRET = previousHmacSecret;
    }
  });

  it('1. ProductionReadinessAuditor aprova repositório íntegro e bloqueia fail-closed diante de hash divergente, segredo fraco ou MIGRATION_ADMIN_UIDS ausente em produção', () => {
    const passingReport = ProductionReadinessAuditor.assertProductionReady({
      rootDir,
      env: {
        NODE_ENV: 'production',
        COMBINATORIAL_AUTH_HMAC_SECRET: STRONG_TEST_HMAC_SECRET,
        MIGRATION_ADMIN_UIDS: 'uid-admin-verified-01',
      },
    });

    expect(passingReport.passed).toBe(true);
    expect(passingReport.verdict).toBe('PRODUCTION_READY_CANDIDATE');
    expect(passingReport.frozenArtifacts).toHaveLength(10);
    expect(passingReport.frozenArtifacts.every((a) => a.matched)).toBe(true);
    expect(passingReport.sourceFindings).toHaveLength(0);
    expect(JSON.stringify(passingReport)).not.toContain(STRONG_TEST_HMAC_SECRET);

    // 1.a Falha fail-closed para hash congelado divergente
    const tamperedManifest = FROZEN_ARTIFACT_SHA256_MANIFEST.map((item, idx) =>
      idx === 0 ? { ...item, expectedSha256: '0'.repeat(64) } : item
    );
    const hashFailReport = ProductionReadinessAuditor.audit({
      rootDir,
      env: {
        NODE_ENV: 'production',
        COMBINATORIAL_AUTH_HMAC_SECRET: STRONG_TEST_HMAC_SECRET,
        MIGRATION_ADMIN_UIDS: 'uid-admin-verified-01',
      },
      frozenArtifactsManifest: tamperedManifest,
      skipSourceScan: true,
    });
    expect(hashFailReport.passed).toBe(false);
    expect(hashFailReport.verdict).toBe('BLOCKED_FAIL_CLOSED');
    expect(hashFailReport.failureCodes).toContain('FROZEN_ARTIFACT_HASH_MISMATCH');
    expect(() =>
      ProductionReadinessAuditor.assertProductionReady({
        rootDir,
        env: {
          NODE_ENV: 'production',
          COMBINATORIAL_AUTH_HMAC_SECRET: STRONG_TEST_HMAC_SECRET,
          MIGRATION_ADMIN_UIDS: 'uid-admin-verified-01',
        },
        frozenArtifactsManifest: tamperedManifest,
        skipSourceScan: true,
      })
    ).toThrow(/FROZEN_ARTIFACT_HASH_MISMATCH/);

    // 1.b Falha fail-closed para segredo HMAC fraco
    const weakSecretReport = ProductionReadinessAuditor.audit({
      rootDir,
      env: {
        NODE_ENV: 'production',
        COMBINATORIAL_AUTH_HMAC_SECRET: 'weak-dev-secret-123456',
        MIGRATION_ADMIN_UIDS: 'uid-admin-verified-01',
      },
      skipSourceScan: true,
    });
    expect(weakSecretReport.passed).toBe(false);
    expect(weakSecretReport.verdict).toBe('BLOCKED_FAIL_CLOSED');
    expect(JSON.stringify(weakSecretReport)).not.toContain('weak-dev-secret-123456');

    // 1.c Falha fail-closed para MIGRATION_ADMIN_UIDS ausente em NODE_ENV=production
    const missingAdminReport = ProductionReadinessAuditor.audit({
      rootDir,
      env: {
        NODE_ENV: 'production',
        COMBINATORIAL_AUTH_HMAC_SECRET: STRONG_TEST_HMAC_SECRET,
      },
      skipSourceScan: true,
    });
    expect(missingAdminReport.passed).toBe(false);
    expect(missingAdminReport.failureCodes).toContain('MIGRATION_ADMIN_UIDS_MISSING_IN_PRODUCTION');
  });

  it('2. Cabeçalhos de segurança HTTP e GET /api/health/readiness retornam diagnóstico limpo sem segredos, caminhos internos ou stack traces', async () => {
    const readinessRes = await fetch(`${baseUrl}/api/health/readiness`);
    expect(readinessRes.status).toBe(200);
    expect(readinessRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(readinessRes.headers.get('x-frame-options')).toBe('DENY');
    expect(readinessRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(readinessRes.headers.get('permissions-policy')).toContain('camera=()');
    expect(readinessRes.headers.get('cache-control')).toContain('no-store');
    expect(readinessRes.headers.get('x-powered-by')).toBeNull();

    const readinessText = await readinessRes.text();
    expect(readinessText).not.toContain(STRONG_TEST_HMAC_SECRET);
    expect(readinessText).not.toContain(rootDir);
    expect(readinessText).not.toContain('stack');

    const body = JSON.parse(readinessText);
    expect(body.status).toBe('READY');
    expect(body.artifactVersion).toBe('8.0.0');
    expect(body.subsystems.officialHistoryCache.validatedContestsCount).toBe(3080);
    expect(body.subsystems.officialHistoryCache.localIntegrityStatus).toBe('HEALTHY_COMPLETE');
    expect(body.subsystems.hkdfKeyManager.configured).toBe(true);
    expect(body.subsystems.hkdfKeyManager.hkdfDomainSeparationEnabled).toBe(true);
    expect(body.subsystems.hkdfKeyManager.isolatedDomainsCount).toBe(5);
    expect(body.subsystems.aiEngine.status).toBe('OPERATIONAL');
    expect(body.subsystems.backtestingEngine.zeroDataLeakageEnforced).toBe(true);

    // Verifica Cache-Control: no-store e cabeçalhos de segurança nas 3 áreas autenticadas
    for (const sensitivePath of [
      '/api/combinatorial/games',
      '/api/ai/health',
      '/api/backtesting/history',
    ]) {
      const res = await fetch(`${baseUrl}${sensitivePath}`);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('permissions-policy')).toContain('geolocation=()');
      expect(res.headers.get('cache-control')).toContain('no-store');
    }
  });

  it('3. Validação estrutural de manifest.webmanifest, ícones PNG reais, index.html e exclusão estrita de /api/* e msia_tok no Service Worker (public/sw.js)', () => {
    const manifestPath = path.resolve(rootDir, 'public/manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      id: string;
      name: string;
      short_name: string;
      display: string;
      orientation: string;
      start_url: string;
      scope: string;
      theme_color: string;
      background_color: string;
      icons: { src: string; sizes: string; type: string; purpose: string }[];
    };

    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('MEGA SENA INTELIGENTE AI');
    expect(manifest.short_name.length).toBeGreaterThan(0);
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('portrait');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.theme_color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9A-Fa-f]{6}$/);

    // Separação explícita de ícones `any` (192x192, 512x512) e `maskable` (512x512)
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    expect(manifest.icons.every((i) => i.purpose !== 'any maskable')).toBe(true);

    // Validação binária dos PNGs gerados (assinatura PNG + dimensões IHDR)
    const expectedPngs: readonly [string, number, number][] = [
      ['public/apple-touch-icon.png', 180, 180],
      ['public/pwa-192x192.png', 192, 192],
      ['public/pwa-512x512.png', 512, 512],
      ['public/pwa-maskable-512x512.png', 512, 512],
    ];
    for (const [relFile, expW, expH] of expectedPngs) {
      const buf = fs.readFileSync(path.resolve(rootDir, relFile));
      expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
      expect(buf.readUInt32BE(16)).toBe(expW);
      expect(buf.readUInt32BE(20)).toBe(expH);
    }

    // Validação do index.html
    const indexHtml = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf8');
    expect(indexHtml).toContain('viewport-fit=cover');
    expect(indexHtml).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(indexHtml).toContain('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"');
    expect(indexHtml).toContain('name="theme-color"');

    // Validação comportamental do public/sw.js em sandbox isolada
    const swCode = fs.readFileSync(path.resolve(rootDir, 'public/sw.js'), 'utf8');
    const listeners = new Map<string, (event: unknown) => void>();
    const cachePuts: string[] = [];
    const sandboxSelf = {
      location: { origin: 'https://megasena.example' },
      addEventListener: (name: string, fn: (event: unknown) => void) => listeners.set(name, fn),
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    };
    const sandboxCaches = {
      open: async () => ({
        addAll: async () => undefined,
        put: async (req: unknown) => {
          cachePuts.push(typeof req === 'string' ? req : String((req as { url?: string }).url));
        },
      }),
      match: async () => undefined,
      keys: async () => [],
      delete: async () => true,
    };

    vm.runInNewContext(swCode, {
      self: sandboxSelf,
      caches: sandboxCaches,
      URL,
      Response,
      fetch: async () => new Response('ok', { status: 200 }),
    });

    const fetchHandler = listeners.get('fetch');
    expect(fetchHandler).toBeTypeOf('function');

    const testBypass = (url: string, method = 'GET', authHeader?: string): boolean => {
      let intercepted = false;
      const headers = new Map<string, string>();
      if (authHeader) {
        headers.set('Authorization', authHeader);
      }
      fetchHandler!({
        request: {
          url,
          method,
          mode: 'cors',
          headers: {
            has: (k: string) => headers.has(k) || headers.has(k.toLowerCase()),
          },
        },
        respondWith: () => {
          intercepted = true;
        },
      });
      return intercepted;
    };

    // Rotas autenticadas, /api/*, Authorization, msia_tok e POST NUNCA podem ser interceptadas para cache
    expect(testBypass('https://megasena.example/api/combinatorial/games')).toBe(false);
    expect(testBypass('https://megasena.example/api/ai/chat', 'POST')).toBe(false);
    expect(testBypass('https://megasena.example/api/backtesting/run', 'POST')).toBe(false);
    expect(testBypass('https://megasena.example/api/backtesting/history')).toBe(false);
    expect(testBypass('https://megasena.example/api/lottery/summary')).toBe(false);
    expect(testBypass('https://megasena.example/assets/index.js', 'GET', 'Bearer msia_tok.abc')).toBe(
      false
    );
    expect(testBypass('https://megasena.example/assets/app.js?token=msia_tok.123')).toBe(false);
    expect(testBypass('https://external.example/assets/app.js')).toBe(false);

    // Ativo estático versionado do próprio shell é interceptado com segurança
    expect(testBypass('https://megasena.example/assets/index-bundle.js')).toBe(true);
    expect(cachePuts.filter((u) => u.includes('/api/'))).toHaveLength(0);
  });

  it('4. Acessibilidade (WCAG AA), áreas de toque >= 44px, safe-area, aviso científico (1 / 50.063.860) e os 4 estados de UI nos componentes principais', () => {
    const topBarHtml = renderToStaticMarkup(
      React.createElement(AppTopBar, {
        title: 'MEGA SENA INTELIGENTE AI',
        activeTab: MainBottomTab.INICIO,
        canNavigateBack: true,
        onSelectTab: () => undefined,
        onBackClick: () => undefined,
        onOpenSettings: () => undefined,
        onOpenArchModal: () => undefined,
        onOpenExplainableAi: () => undefined,
        onOpenBacktesting: () => undefined,
      })
    );
    expect(topBarHtml).toContain('safe-area-top');
    expect(topBarHtml).toContain('min-h-[44px]');
    expect(topBarHtml).toContain('aria-label="Voltar para a tela anterior"');
    expect(topBarHtml).toContain('aria-label="Abrir Motor de Backtesting Causal (Fase 7)"');
    expect(topBarHtml).toContain('aria-label="Abrir Motor de IA Explicativa (Fase 6)"');
    expect(topBarHtml).toContain('aria-current="page"');

    const bottomNavHtml = renderToStaticMarkup(
      React.createElement(BottomNavigationBar, {
        selectedTab: MainBottomTab.ESTATISTICAS,
        onSelectTab: () => undefined,
      })
    );
    expect(bottomNavHtml).toContain('safe-area-bottom');
    expect(bottomNavHtml).toContain('min-h-[48px]');
    expect(bottomNavHtml).toContain('aria-current="page"');

    const offlineHtml = renderToStaticMarkup(
      React.createElement(OfflineBanner, { forceOfflineForPreview: true })
    );
    expect(offlineHtml).toContain('role="status"');
    expect(offlineHtml).toContain('aria-live="polite"');
    expect(offlineHtml).toContain('Modo offline detectado');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(LoadingState, { message: 'Carregando concursos oficiais...' })
    );
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('aria-live="polite"');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(EmptyState, {
        title: 'Nenhuma simulação executada',
        description: 'Configure uma janela causal para iniciar.',
        actionLabel: 'Iniciar',
        onAction: () => undefined,
      })
    );
    expect(emptyHtml).toContain('min-h-[44px]');
    expect(emptyHtml).toContain('Nenhuma simulação executada');

    const errorHtml = renderToStaticMarkup(
      React.createElement(ErrorState, {
        title: 'Falha de conectividade',
        message: 'Reconecte-se para consultar os concursos oficiais.',
        onRetry: () => undefined,
      })
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('min-h-[44px]');
    expect(errorHtml).not.toContain('Error:');

    // Verifica que a tela de Backtesting Causal exibe o aviso científico (1 / 50.063.860) e rótulos acessíveis
    const backtestingHtml = renderToStaticMarkup(
      React.createElement(Phase7BacktestingScreen, {
        userId: 'uid-a11y-audit-01',
      })
    );
    expect(backtestingHtml).toContain('50.063.860');
    expect(backtestingHtml).toContain('min-h-[44px]');
    expect(backtestingHtml).toContain('ZERO DATA LEAKAGE VERIFICADO');
  });
});
