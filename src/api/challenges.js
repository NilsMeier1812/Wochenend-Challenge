import { supabase } from '../supabase.js';

export async function listChallenges(eventId) {
  const { data, error } = await supabase
    .from('challenges')
    .select('*')
    .eq('event_id', eventId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function listChecklistItems(eventId) {
  // Über den Inner-Join auf challenges bleibt es ein Roundtrip und die RLS greift.
  const { data, error } = await supabase
    .from('checklist_items')
    .select('*, challenges!inner(event_id)')
    .eq('challenges.event_id', eventId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data ?? []).map(({ challenges, ...item }) => item);
}

export async function createChallenge(eventId, input) {
  const { checklistItems = [], ...challenge } = input;
  const { data, error } = await supabase
    .from('challenges')
    .insert({
      event_id: eventId,
      title: challenge.title,
      description: challenge.description || null,
      category: challenge.category || null,
      metric: challenge.metric,
      target_value: challenge.targetValue ?? null,
      unit: challenge.unit || null,
      deadline: challenge.deadline || null,
      sort_order: challenge.sortOrder ?? 0,
    })
    .select()
    .single();
  if (error) throw error;

  let items = [];
  if (challenge.metric === 'checklist' && checklistItems.length) {
    items = await replaceChecklistItems(data.id, checklistItems);
  }
  return { challenge: data, checklistItems: items };
}

export async function updateChallenge(id, patch) {
  const { data, error } = await supabase
    .from('challenges')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteChallenge(id) {
  const { error } = await supabase.from('challenges').delete().eq('id', id);
  if (error) throw error;
}

/** Ersetzt alle Checklisten-Punkte einer Challenge (einfacher als Diffing). */
export async function replaceChecklistItems(challengeId, labels) {
  const { error: delError } = await supabase
    .from('checklist_items')
    .delete()
    .eq('challenge_id', challengeId);
  if (delError) throw delError;

  const rows = labels
    .map((label, index) => ({ challenge_id: challengeId, label: String(label).trim(), sort_order: index }))
    .filter((row) => row.label.length > 0);
  if (!rows.length) return [];

  const { data, error } = await supabase.from('checklist_items').insert(rows).select();
  if (error) throw error;
  return data ?? [];
}
