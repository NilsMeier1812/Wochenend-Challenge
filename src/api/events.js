import { supabase } from '../supabase.js';

export async function createEvent({ name, startsAt = null, endsAt = null }) {
  const { data, error } = await supabase.rpc('create_event', {
    p_name: name,
    p_starts_at: startsAt,
    p_ends_at: endsAt,
  });
  if (error) throw error;
  return data;
}

export async function joinEvent(code) {
  const { data, error } = await supabase.rpc('join_event', { p_code: code });
  if (error) throw error;
  return data; // event_id
}

export async function myEvents() {
  const { data, error } = await supabase.rpc('my_events');
  if (error) throw error;
  return data ?? [];
}

export async function getEvent(eventId) {
  const { data, error } = await supabase.from('events').select('*').eq('id', eventId).single();
  if (error) throw error;
  return data;
}

export async function updateEvent(eventId, patch) {
  const { data, error } = await supabase
    .from('events')
    .update(patch)
    .eq('id', eventId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** Membership-Zeile des aktuellen Geräts (enthält participant_id). */
export async function myMembership(eventId) {
  const { data: session } = await supabase.auth.getSession();
  const uid = session?.session?.user?.id;
  if (!uid) return null;
  const { data, error } = await supabase
    .from('event_members')
    .select('*')
    .eq('event_id', eventId)
    .eq('auth_user_id', uid)
    .maybeSingle();
  if (error) throw error;
  return data;
}
