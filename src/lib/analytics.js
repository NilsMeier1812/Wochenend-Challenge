import { inject } from '@vercel/analytics';

/**
 * Vercel Web Analytics.
 *
 * Zwei Besonderheiten dieser App, die hier berücksichtigt werden müssen:
 *
 * 1. Die SPA routet über den Hash (#/c/:id). Das Vercel-Skript erkennt
 *    Seitenwechsel an History-Aufrufen (pushState/popstate) – eine reine
 *    Hash-Änderung löst davon nichts aus. Ohne den Listener unten würde nur
 *    "/" und "/app" gezählt, alle Unterseiten blieben unsichtbar.
 *
 * 2. In den Routen stecken UUIDs. Ungefiltert entstünde pro Challenge ein
 *    eigener Eintrag in der Statistik. Deshalb wird die Route normalisiert:
 *    aus "#/c/2b1f…" wird "#/c/:id" – der konkrete Pfad bleibt als `path`
 *    erhalten, gruppiert wird nach `route`.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** "#/c/2b1f-…" -> "#/c/:id" */
export function normalizeRoute(hash) {
  return String(hash ?? '').replace(UUID, ':id');
}

function currentRoute() {
  return `${location.pathname}${normalizeRoute(location.hash)}`;
}

function currentPath() {
  return `${location.pathname}${location.hash}`;
}

/** Pageview für die aktuelle Hash-Route melden. */
function trackPageview() {
  // `va` wird von inject() angelegt und puffert, bis das Skript geladen ist.
  window.va?.('pageview', { route: currentRoute(), path: currentPath() });
}

export function initAnalytics() {
  // Lokal nicht tracken – sonst verfälschen Entwicklungs-Sessions die Zahlen.
  if (!import.meta.env.PROD) return;

  inject({
    mode: 'production',
    beforeSend(event) {
      // Auch der automatisch erfasste erste Pageview bekommt die bereinigte URL.
      try {
        const url = new URL(event.url);
        url.hash = normalizeRoute(url.hash);
        return { ...event, url: url.toString() };
      } catch {
        return event;
      }
    },
  });

  window.addEventListener('hashchange', trackPageview);
}
