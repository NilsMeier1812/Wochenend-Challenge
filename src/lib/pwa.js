/**
 * Service Worker registrieren. Bewusst tolerant: ohne SW funktioniert die App
 * weiterhin, nur eben ohne App-Shell-Cache.
 */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Im Dev-Server würde der Cache nur stören.
  if (import.meta.env.DEV) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service Worker konnte nicht registriert werden', error);
    });
  });
}
