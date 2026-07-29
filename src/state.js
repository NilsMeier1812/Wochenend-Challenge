import { supabase } from './supabase.js';
import * as eventsApi from './api/events.js';
import * as participantsApi from './api/participants.js';
import * as challengesApi from './api/challenges.js';
import * as entriesApi from './api/entries.js';
import { progressFor } from './lib/metrics.js';
import { getStoredParticipantId, setStoredParticipantId } from './auth.js';

/* --------------------------------------------------------------------------
 * Zentraler App-State + winziges Pub/Sub
 * Views abonnieren gezielt einzelne Kanäle, damit ein Realtime-Event nicht die
 * komplette Seite neu rendert (Flackern).
 * -------------------------------------------------------------------------- */

const state = {
  userId: null,
  eventId: null,
  event: null,
  participants: [],
  challenges: [],
  checklistItems: [],
  entries: [],
  meParticipantId: null,
  filter: 'all',
  pending: 0,
  online: navigator.onLine,
  loaded: false,
};

const handlers = new Map();

export function on(channel, handler) {
  if (!handlers.has(channel)) handlers.set(channel, new Set());
  handlers.get(channel).add(handler);
  return () => handlers.get(channel)?.delete(handler);
}

export function emit(channel, payload) {
  for (const handler of handlers.get(channel) ?? []) {
    try {
      handler(payload);
    } catch (error) {
      console.error(`Fehler im Handler für "${channel}"`, error);
    }
  }
}

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  emit('state', state);
}

/* --------------------------------------------------------------------------
 * Selektoren
 * -------------------------------------------------------------------------- */

export function participantById(id) {
  return state.participants.find((p) => p.id === id) ?? null;
}

export function challengeById(id) {
  return state.challenges.find((c) => c.id === id) ?? null;
}

export function entriesForChallenge(challengeId) {
  return state.entries.filter((entry) => entry.challenge_id === challengeId);
}

export function checklistItemsFor(challengeId) {
  return state.checklistItems
    .filter((item) => item.challenge_id === challengeId)
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function progressOf(challenge) {
  return progressFor(
    challenge,
    entriesForChallenge(challenge.id),
    state.participants,
    checklistItemsFor(challenge.id)
  );
}

export function me() {
  return participantById(state.meParticipantId);
}

/** Challenges, die aktuell sichtbar sein sollen (Filter-Chips). */
export function visibleChallenges() {
  const list = state.challenges.filter((c) => c.status !== 'archived');
  switch (state.filter) {
    case 'active':
      return list.filter((c) => !progressOf(c).isComplete && c.status !== 'failed');
    case 'done':
      return list.filter((c) => progressOf(c).isComplete);
    case 'mine':
      return list.filter((c) =>
        entriesForChallenge(c.id).some((entry) => entry.participant_id === state.meParticipantId)
      );
    default:
      return list;
  }
}

export function overallStats() {
  const list = state.challenges.filter((c) => c.status !== 'archived');
  const done = list.filter((c) => progressOf(c).isComplete).length;
  const percent = list.length
    ? list.reduce((acc, c) => acc + progressOf(c).percent, 0) / list.length
    : 0;
  return { total: list.length, done, percent };
}

/* --------------------------------------------------------------------------
 * Laden
 * -------------------------------------------------------------------------- */

export async function loadEvent(eventId) {
  const { data: session } = await supabase.auth.getSession();
  const userId = session?.session?.user?.id ?? null;

  const [event, participants, challenges, checklistItems, entries, membership] = await Promise.all([
    eventsApi.getEvent(eventId),
    participantsApi.listParticipants(eventId),
    challengesApi.listChallenges(eventId),
    challengesApi.listChecklistItems(eventId),
    entriesApi.listEntries(eventId),
    eventsApi.myMembership(eventId).catch(() => null),
  ]);

  const stored = getStoredParticipantId(eventId);
  const meId =
    membership?.participant_id ??
    (stored && participants.some((p) => p.id === stored) ? stored : null);

  setState({
    userId,
    eventId,
    event,
    participants,
    challenges,
    checklistItems,
    entries,
    meParticipantId: meId,
    loaded: true,
  });

  // Nach einem (Re-)Load sollen alle offenen Views ihren Stand neu zeichnen.
  emit('loaded', state);
  emit('participants:changed', null);
  emit('challenges:changed', null);
  emit('entries:changed', null);
  return state;
}

export function setMe(participantId) {
  setStoredParticipantId(state.eventId, participantId);
  setState({ meParticipantId: participantId });
  emit('participants:changed', null);
}

/* --------------------------------------------------------------------------
 * Lokale Mutationen (optimistic updates + Realtime-Patches laufen hier durch)
 * -------------------------------------------------------------------------- */

function upsertInto(list, row) {
  const index = list.findIndex((item) => item.id === row.id);
  if (index === -1) return [...list, row];
  const next = [...list];
  next[index] = { ...next[index], ...row };
  return next;
}

export function upsertEntry(entry) {
  state.entries = upsertInto(state.entries, entry);
  emit('entries:changed', entry.challenge_id);
  emit('state', state);
}

export function removeEntry(entryId) {
  const entry = state.entries.find((item) => item.id === entryId);
  state.entries = state.entries.filter((item) => item.id !== entryId);
  emit('entries:changed', entry?.challenge_id ?? null);
  emit('state', state);
}

export function upsertChallenge(challenge) {
  state.challenges = upsertInto(state.challenges, challenge);
  emit('challenges:changed', challenge.id);
  emit('state', state);
}

export function removeChallenge(challengeId) {
  state.challenges = state.challenges.filter((item) => item.id !== challengeId);
  state.entries = state.entries.filter((item) => item.challenge_id !== challengeId);
  state.checklistItems = state.checklistItems.filter((item) => item.challenge_id !== challengeId);
  emit('challenges:changed', null);
  emit('state', state);
}

export function upsertParticipant(participant) {
  state.participants = upsertInto(state.participants, participant);
  emit('participants:changed', participant.id);
  emit('state', state);
}

export function removeParticipant(participantId) {
  state.participants = state.participants.filter((item) => item.id !== participantId);
  state.entries = state.entries.filter((item) => item.participant_id !== participantId);
  if (state.meParticipantId === participantId) state.meParticipantId = null;
  emit('participants:changed', null);
  emit('state', state);
}

export function setChecklistItems(challengeId, items) {
  state.checklistItems = [
    ...state.checklistItems.filter((item) => item.challenge_id !== challengeId),
    ...items,
  ];
  emit('challenges:changed', challengeId);
  emit('state', state);
}

/* --------------------------------------------------------------------------
 * Realtime
 * -------------------------------------------------------------------------- */

let channel = null;

export function subscribeRealtime(eventId) {
  if (channel) supabase.removeChannel(channel);

  const knownChallenge = (id) => state.challenges.some((c) => c.id === id);

  channel = supabase
    .channel(`event:${eventId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'entries' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const id = payload.old?.id;
        if (id && state.entries.some((entry) => entry.id === id)) removeEntry(id);
        return;
      }
      const row = payload.new;
      // Entries tragen keine event_id – gegen die bekannten Challenges filtern.
      if (!row || !knownChallenge(row.challenge_id)) return;
      upsertEntry(row);
    })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'challenges', filter: `event_id=eq.${eventId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          if (payload.old?.id) removeChallenge(payload.old.id);
          return;
        }
        if (payload.new) upsertChallenge(payload.new);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'participants', filter: `event_id=eq.${eventId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          if (payload.old?.id) removeParticipant(payload.old.id);
          return;
        }
        if (payload.new) upsertParticipant(payload.new);
      }
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'checklist_items' }, (payload) => {
      const row = payload.new ?? payload.old;
      if (!row || !knownChallenge(row.challenge_id)) return;
      if (payload.eventType === 'DELETE') {
        state.checklistItems = state.checklistItems.filter((item) => item.id !== row.id);
      } else {
        state.checklistItems = upsertInto(state.checklistItems, payload.new);
      }
      emit('challenges:changed', row.challenge_id);
      emit('state', state);
    })
    .subscribe((status) => {
      emit('realtime:status', status);
    });

  return channel;
}

export function unsubscribeRealtime() {
  if (channel) {
    supabase.removeChannel(channel);
    channel = null;
  }
}
