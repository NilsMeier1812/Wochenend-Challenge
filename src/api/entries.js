import { supabase } from '../supabase.js';
import { enqueue } from '../lib/offlineQueue.js';

export async function listEntries(eventId) {
  const { data, error } = await supabase
    .from('entries')
    .select('*, challenges!inner(event_id)')
    .eq('challenges.event_id', eventId)
    .order('occurred_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map(({ challenges, ...entry }) => entry);
}

export async function getEntry(id) {
  const { data, error } = await supabase.from('entries').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Baut eine vollständige Entry-Zeile inklusive clientseitig vergebener UUID.
 * Genau diese Zeile geht optimistisch in den State UND in die Offline-Queue –
 * dadurch ist der spätere Upload idempotent.
 */
export function buildEntry({
  challengeId,
  participantId,
  value = 0,
  attempts = null,
  checklistItemId = null,
  note = null,
  photoPath = null,
  startedAt = null,
  occurredAt = null,
  createdBy = null,
}) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    challenge_id: challengeId,
    participant_id: participantId,
    value: Number(value) || 0,
    attempts: attempts === null || attempts === '' ? null : Number(attempts),
    checklist_item_id: checklistItemId,
    note: note || null,
    photo_path: photoPath,
    started_at: startedAt,
    occurred_at: occurredAt ?? now,
    created_by: createdBy,
    created_at: now,
  };
}

/** Schreibt über die Offline-Queue – funktioniert auch ohne Netz. */
export async function saveEntry(entry) {
  await enqueue({ type: 'insert', table: 'entries', payload: entry });
  return entry;
}

export async function deleteEntry(id) {
  await enqueue({ type: 'delete', table: 'entries', payload: { id } });
}

export async function updateEntry(id, patch) {
  await enqueue({ type: 'update', table: 'entries', payload: { id, ...patch } });
}

/* --------------------------------------------------------------------------
 * Beweisfotos (Bucket `proofs`, Pfad {event_id}/{challenge_id}/{uuid}.jpg)
 * -------------------------------------------------------------------------- */

export async function uploadPhoto(file, { eventId, challengeId }) {
  const ext = (file.name?.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${eventId}/${challengeId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from('proofs')
    .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

export async function signedPhotoUrl(path, expiresIn = 3600) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from('proofs').createSignedUrl(path, expiresIn);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export async function deletePhoto(path) {
  if (!path) return;
  await supabase.storage.from('proofs').remove([path]);
}
