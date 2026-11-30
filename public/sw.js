/**
 * MEGA SENA INTELIGENTE AI — Service Worker Determinístico e Seguro (Fase 8)
 *
 * Política de Cache Estrita (Zero-API-Cache / Fail-Closed):
 * 1. Armazena em CacheStorage EXCLUSIVAMENTE ativos estáticos versionados do shell da aplicação.
 * 2. PROIBIÇÃO ABSOLUTA: nunca intercepta para escrita em cache qualquer rota `/api/*`
 *    (incluindo `/api/combinatorial/*`, `/api/ai/*`, `/api/backtesting/*`, `/api/lottery/*`,
 *    `/api/statistics/*` e `/api/health/*`), cabeçalhos `Authorization`, cookies de sessão
 *    ou tokens `msia_tok`.
 * 3. Mantém navegação do shell funcional em modo offline sem expor ou persistir dados privados.
 */

const SHELL_CACHE_VERSION = 'msia-static-shell-v8-0-0';

const PRECACHE_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const FORBIDDEN_API_PREFIXES = [
  '/api/',
  '/api/combinatorial/',
  '/api/ai/',
  '/api/backtesting/',
  '/api/lottery/',
  '/api/statistics/',
  '/api/health/',
];

const STATIC_ASSET_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.png',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.webmanifest',
]);

function hasForbiddenAuthOrApiMarker(request, url) {
  if (request.method !== 'GET') {
    return true;
  }

  if (url.origin !== self.location.origin) {
    return true;
  }

  const lowerPath = url.pathname.toLowerCase();
  for (const prefix of FORBIDDEN_API_PREFIXES) {
    if (lowerPath === prefix.slice(0, -1) || lowerPath.startsWith(prefix)) {
      return true;
    }
  }

  if (
    lowerPath.includes('msia_tok') ||
    url.search.toLowerCase().includes('msia_tok') ||
    lowerPath.endsWith('.json') ||
    lowerPath.includes('/data/') ||
    lowerPath.includes('/scripts/') ||
    lowerPath.includes('.env')
  ) {
    return true;
  }

  if (request.headers && (request.headers.has('Authorization') || request.headers.has('authorization'))) {
    return true;
  }

  return false;
}

function isCacheableStaticAsset(pathname) {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/assets/')) {
    return true;
  }
  for (const ext of STATIC_ASSET_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

function isSafeCacheableResponse(response) {
  if (!response || !response.ok || response.status !== 200 || response.type !== 'basic') {
    return false;
  }
  const cacheControl = (response.headers.get('Cache-Control') || '').toLowerCase();
  if (cacheControl.includes('no-store') || cacheControl.includes('private')) {
    return false;
  }
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_SHELL_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE_VERSION)
            .map((obsoleteKey) => caches.delete(obsoleteKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // NUNCA faz cache nem intercepta APIs autenticadas, /api/*, Authorization, msia_tok ou cross-origin
  if (hasForbiddenAuthOrApiMarker(request, url)) {
    return;
  }

  // Navegação SPA (HTML): network-first com fallback para o shell offline já em cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (isSafeCacheableResponse(networkResponse)) {
            const copy = networkResponse.clone();
            void caches.open(SHELL_CACHE_VERSION).then((cache) => cache.put('/index.html', copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          if (cached) {
            return cached;
          }
          return new Response(
            '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — MEGA SENA INTELIGENTE AI</title></head><body style="font-family:sans-serif;background:#0B110E;color:#ECFDF5;padding:24px;"><h1>Modo Offline</h1><p>Sem conexão no momento. Reconecte-se para sincronizar concursos e acessar sua sessão autenticada.</p></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        })
    );
    return;
  }

  // Ativos estáticos versionados do shell (JS, CSS, PNG, SVG, fontes, manifest)
  if (isCacheableStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const networkFetch = fetch(request)
          .then((networkResponse) => {
            if (isSafeCacheableResponse(networkResponse)) {
              const copy = networkResponse.clone();
              void caches.open(SHELL_CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || networkFetch;
      })
    );
  }
});
