/**
 * MÓDULO 5: PWA — Registro Limpo e Determinístico do Service Worker (Fase 8)
 *
 * Responsabilidades:
 * - Registra `/sw.js` exclusivamente em ambiente de navegador compatível (nunca em Vitest/SSR).
 * - Preserva isolamento de sessão: o SW nunca faz cache de `/api/*` nem de tokens `msia_tok`.
 * - Falha silenciosamente caso o navegador/WebView restrinja Service Workers, sem bloquear o app.
 */

export interface ServiceWorkerRegistrationOptions {
  readonly swUrl?: string;
  readonly scope?: string;
}

export async function registerAppServiceWorker(
  options: ServiceWorkerRegistrationOptions = {}
): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }

  if (!('serviceWorker' in navigator)) {
    return null;
  }

  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '[::1]';

  if (window.location.protocol !== 'https:' && !isLocalhost) {
    return null;
  }

  const swUrl = options.swUrl ?? '/sw.js';
  const scope = options.scope ?? '/';

  try {
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope,
      updateViaCache: 'none',
    });

    // Verifica atualizações do shell estático em segundo plano sem recarregar abruptamente
    void registration.update().catch(() => undefined);
    return registration;
  } catch {
    return null;
  }
}

export async function unregisterDevServiceWorkers(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return;
  }

  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    } catch {
      // Ignora restrições de ambiente em WebViews/iframes
    }
  }

  if ('caches' in window) {
    try {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('msia-static-shell-'))
          .map((key) => window.caches.delete(key).catch(() => false))
      );
    } catch {
      // Ignora restrições de CacheStorage
    }
  }
}
