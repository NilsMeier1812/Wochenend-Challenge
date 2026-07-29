import { supabase } from './supabase.js';

const LS_EVENT = 'sc:eventId';
const LS_PARTICIPANT = 'sc:participantId';

/**
 * Stellt sicher, dass eine (anonyme) Session existiert.
 * Der Token liegt im LocalStorage – dasselbe Gerät bleibt derselbe User.
 */
export async function ensureSession() {
  const { data: existing } = await supabase.auth.getSession();
  if (existing?.session) return existing.session;

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return data.session;
}

export async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? null;
}

/* --------------------------------------------------------------------------
 * Lokale Merker: welches Event, welcher Teilnehmer bin "ich"
 * -------------------------------------------------------------------------- */

export function getStoredEventId() {
  return localStorage.getItem(LS_EVENT);
}

export function setStoredEventId(id) {
  if (id) localStorage.setItem(LS_EVENT, id);
  else localStorage.removeItem(LS_EVENT);
}

export function getStoredParticipantId(eventId) {
  try {
    const map = JSON.parse(localStorage.getItem(LS_PARTICIPANT) ?? '{}');
    return map[eventId] ?? null;
  } catch {
    return null;
  }
}

export function setStoredParticipantId(eventId, participantId) {
  let map = {};
  try {
    map = JSON.parse(localStorage.getItem(LS_PARTICIPANT) ?? '{}');
  } catch {
    map = {};
  }
  if (participantId) map[eventId] = participantId;
  else delete map[eventId];
  localStorage.setItem(LS_PARTICIPANT, JSON.stringify(map));
}

export function leaveEventLocally() {
  setStoredEventId(null);
}
