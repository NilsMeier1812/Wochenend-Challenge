import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** Ist die App überhaupt konfiguriert? Wird beim Start geprüft. */
export const isConfigured = Boolean(url && anonKey);

if (!isConfigured) {
  console.error(
    'Supabase ist nicht konfiguriert. Lege eine .env.local mit VITE_SUPABASE_URL und ' +
      'VITE_SUPABASE_ANON_KEY an (siehe .env.example).'
  );
}

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'public-anon-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'squad-challenges-auth',
  },
  realtime: {
    params: { eventsPerSecond: 20 },
  },
});

/** Fehlermeldungen aus Postgres/PostgREST in etwas Lesbares übersetzen. */
export function describeError(error) {
  if (!error) return 'Unbekannter Fehler';
  const msg = String(error.message ?? error);
  if (msg.includes('invalid_code')) return 'Diesen Code gibt es nicht.';
  if (msg.includes('not_authenticated')) return 'Anmeldung fehlgeschlagen. Seite neu laden.';
  if (msg.includes('name_required')) return 'Bitte einen Namen eingeben.';
  if (msg.includes('participant_not_in_event')) return 'Teilnehmer gehört nicht zu diesem Event.';
  if (msg.includes('Anonymous sign-ins are disabled')) {
    return 'Anonyme Anmeldung ist im Supabase-Projekt deaktiviert (Auth → Providers → Anonymous).';
  }
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return 'Keine Verbindung. Die Eingabe wird gespeichert und später synchronisiert.';
  }
  return msg;
}
