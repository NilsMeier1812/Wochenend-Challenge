import { supabase } from '../supabase.js';

/** Palette für neue Teilnehmer – kräftig und im Dark Mode gut unterscheidbar. */
export const PARTICIPANT_COLORS = [
  '#b8f227', // lime
  '#38bdf8', // sky
  '#fb7185', // rose
  '#fbbf24', // amber
  '#a78bfa', // violet
  '#34d399', // emerald
  '#f97316', // orange
  '#22d3ee', // cyan
];

export const AVATAR_EMOJIS = [
  '🏀', '⚽️', '🎯', '🎳', '🏓', '🏃', '💪', '🍕',
  '🎮', '🎨', '🔥', '🚀', '🦊', '🐻', '🦁', '🐸',
];

export async function listParticipants(eventId) {
  const { data, error } = await supabase
    .from('participants')
    .select('*')
    .eq('event_id', eventId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function createParticipant(eventId, { displayName, color, avatarEmoji }) {
  const { data, error } = await supabase
    .from('participants')
    .insert({
      event_id: eventId,
      display_name: displayName,
      color: color ?? PARTICIPANT_COLORS[0],
      avatar_emoji: avatarEmoji ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateParticipant(id, patch) {
  const { data, error } = await supabase
    .from('participants')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteParticipant(id) {
  const { error } = await supabase.from('participants').delete().eq('id', id);
  if (error) throw error;
}

/** "Ich bin dieser Teilnehmer" – setzt event_members.participant_id. */
export async function claimParticipant(eventId, participantId) {
  const { error } = await supabase.rpc('claim_participant', {
    p_event_id: eventId,
    p_participant_id: participantId,
  });
  if (error) throw error;
}
