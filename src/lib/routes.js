/**
 * Wohin zeigt die SPA-Shell?
 * Vercel liefert dank `cleanUrls` /app aus, der Vite-Dev-Server kennt nur
 * /app.html. Diese Konstante gleicht den Unterschied aus.
 */
export const APP_URL = import.meta.env.DEV ? '/app.html' : '/app';

/** Zurück zum Onboarding (Event wechseln). */
export const HOME_URL = '/';

/**
 * Hash-Route parsen: '#/c/123' -> { name: 'challenge', id: '123' }
 * Hash-Routing spart Server-Rewrites für Unterseiten und funktioniert offline.
 */
export function parseRoute(hash = location.hash) {
  const path = hash.replace(/^#/, '') || '/';
  const parts = path.split('/').filter(Boolean);

  if (!parts.length) return { name: 'dashboard' };
  switch (parts[0]) {
    case 'c':
      return { name: 'challenge', id: parts[1] };
    case 'new':
      return { name: 'challengeForm' };
    case 'edit':
      return { name: 'challengeForm', id: parts[1] };
    case 'participants':
      return { name: 'participants' };
    case 'stats':
      return { name: 'stats' };
    default:
      return { name: 'dashboard' };
  }
}
