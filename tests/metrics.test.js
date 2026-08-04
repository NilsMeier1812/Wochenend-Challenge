import test from 'node:test';
import assert from 'node:assert/strict';

import { progressFor, cumulativeSeries, aggregateEntries } from '../src/lib/metrics.js';
import { splitEvenly } from '../src/lib/split.js';
import { normalizeRoute } from '../src/lib/analytics.js';

const participants = [
  { id: 'p1', display_name: 'Alice', color: '#b8f227' },
  { id: 'p2', display_name: 'Bob', color: '#38bdf8' },
];

function entry(overrides) {
  return {
    id: crypto.randomUUID(),
    challenge_id: 'c1',
    participant_id: 'p1',
    value: 0,
    attempts: null,
    checklist_item_id: null,
    occurred_at: new Date().toISOString(),
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */

test('cumulative summiert alle Werte zum Teamziel', () => {
  const challenge = { id: 'c1', metric: 'cumulative', target_value: 100, unit: 'km' };
  const entries = [entry({ value: 30 }), entry({ value: 20, participant_id: 'p2' })];

  const progress = progressFor(challenge, entries, participants);

  assert.equal(progress.current, 50);
  assert.equal(progress.percent, 50);
  assert.equal(progress.label, '50 / 100 km');
  assert.equal(progress.isComplete, false);
});

test('cumulative kappt den Prozentwert bei 100', () => {
  const challenge = { id: 'c1', metric: 'cumulative', target_value: 10, unit: 'km' };
  const progress = progressFor(challenge, [entry({ value: 25 })], participants);

  assert.equal(progress.percent, 100);
  assert.equal(progress.isComplete, true);
});

test('hit_rate zeigt Treffer, Versuche und Quote', () => {
  const challenge = { id: 'c1', metric: 'hit_rate', target_value: 200, unit: 'Treffer' };
  const entries = [
    entry({ value: 100, attempts: 300 }),
    entry({ value: 37, attempts: 102, participant_id: 'p2' }),
  ];

  const progress = progressFor(challenge, entries, participants);

  assert.equal(progress.current, 137);
  assert.equal(progress.label, '137 / 200 Treffer');
  assert.match(progress.secondary, /Quote 34 %/);
  assert.match(progress.secondary, /137\/402 Versuche/);
});

test('hit_rate kommt mit 0 Versuchen klar (keine Division durch 0)', () => {
  const challenge = { id: 'c1', metric: 'hit_rate', target_value: 50, unit: 'Treffer' };

  const leer = progressFor(challenge, [], participants);
  assert.equal(leer.current, 0);
  assert.equal(leer.percent, 0);
  assert.equal(leer.secondary, 'Noch keine Versuche erfasst');

  const nullVersuche = progressFor(challenge, [entry({ value: 0, attempts: 0 })], participants);
  assert.equal(nullVersuche.secondary, 'Noch keine Versuche erfasst');
  assert.ok(Number.isFinite(nullVersuche.percent));
});

test('streak zeigt das Maximum, nicht die Summe', () => {
  const challenge = { id: 'c1', metric: 'streak', target_value: 100, unit: 'Freiwürfe' };
  const entries = [entry({ value: 30 }), entry({ value: 42, participant_id: 'p2' }), entry({ value: 18 })];

  const progress = progressFor(challenge, entries, participants);

  assert.equal(progress.current, 42); // nicht 90
  assert.equal(progress.percent, 42);
  assert.equal(progress.isComplete, false);
});

test('streak-Breakdown nutzt die beste Serie pro Person', () => {
  const challenge = { id: 'c1', metric: 'streak', target_value: 50, unit: 'Würfe' };
  const entries = [
    entry({ value: 10 }),
    entry({ value: 25 }),
    entry({ value: 40, participant_id: 'p2' }),
  ];

  const progress = progressFor(challenge, entries, participants);
  const alice = progress.breakdown.find((row) => row.participantId === 'p1');

  assert.equal(alice.value, 25); // nicht 35
});

test('per_person gilt erst als geschafft, wenn alle ihr Ziel erreicht haben', () => {
  const challenge = { id: 'c1', metric: 'per_person', target_value: 20, unit: 'Klimmzüge' };

  const nurEiner = progressFor(
    challenge,
    [entry({ value: 20 }), entry({ value: 5, participant_id: 'p2' })],
    participants
  );
  assert.equal(nurEiner.isComplete, false);
  assert.equal(nurEiner.current, 1);
  assert.equal(nurEiner.target, 2);
  assert.equal(nurEiner.label, '1 von 2 haben 20 Klimmzüge');
  assert.equal(nurEiner.percent, 62.5); // (100 % + 25 %) / 2

  const alle = progressFor(
    challenge,
    [entry({ value: 20 }), entry({ value: 21, participant_id: 'p2' })],
    participants
  );
  assert.equal(alle.isComplete, true);
  assert.equal(alle.percent, 100);
});

test('per_person ohne Teilnehmer ist nicht "geschafft"', () => {
  const challenge = { id: 'c1', metric: 'per_person', target_value: 5, unit: 'km' };
  const progress = progressFor(challenge, [], []);

  assert.equal(progress.isComplete, false);
  assert.equal(progress.percent, 0);
});

test('duration rechnet in Sekunden und formatiert als Zeit', () => {
  const challenge = { id: 'c1', metric: 'duration', target_value: 3600, unit: 'Sekunden' };
  const progress = progressFor(challenge, [entry({ value: 900 }), entry({ value: 1800 })], participants);

  assert.equal(progress.current, 2700);
  assert.equal(progress.label, '45:00 / 1:00:00');
  assert.equal(progress.percent, 75);
});

test('binary hängt am Challenge-Status, nicht an Einträgen', () => {
  const offen = progressFor({ id: 'c1', metric: 'binary', status: 'active' }, [], participants);
  assert.equal(offen.percent, 0);
  assert.equal(offen.label, 'Noch offen');
  assert.equal(offen.isComplete, false);

  const fertig = progressFor({ id: 'c1', metric: 'binary', status: 'completed' }, [], participants);
  assert.equal(fertig.percent, 100);
  assert.equal(fertig.isComplete, true);

  const gescheitert = progressFor({ id: 'c1', metric: 'binary', status: 'failed' }, [], participants);
  assert.equal(gescheitert.label, 'Gescheitert');
  assert.equal(gescheitert.isComplete, false);
});

test('checklist zählt abgehakte Punkte, doppelte Einträge nur einmal', () => {
  const challenge = { id: 'c1', metric: 'checklist', target_value: null };
  const items = [{ id: 'i1' }, { id: 'i2' }, { id: 'i3' }];
  const entries = [
    entry({ value: 1, checklist_item_id: 'i1' }),
    entry({ value: 1, checklist_item_id: 'i1' }), // Duplikat
    entry({ value: 1, checklist_item_id: 'i2', participant_id: 'p2' }),
  ];

  const progress = progressFor(challenge, entries, participants, items);

  assert.equal(progress.current, 2);
  assert.equal(progress.target, 3);
  assert.equal(progress.label, '2 / 3 abgehakt');
  assert.equal(progress.isComplete, false);

  const alle = progressFor(
    challenge,
    [...entries, entry({ value: 1, checklist_item_id: 'i3' })],
    participants,
    items
  );
  assert.equal(alle.isComplete, true);
  assert.equal(alle.percent, 100);
});

test('checklist ohne Punkte ist nicht automatisch geschafft', () => {
  const progress = progressFor({ id: 'c1', metric: 'checklist' }, [], participants, []);
  assert.equal(progress.isComplete, false);
  assert.equal(progress.percent, 0);
});

test('Breakdown-Anteile summieren sich auf 1', () => {
  const challenge = { id: 'c1', metric: 'cumulative', target_value: 100, unit: 'km' };
  const entries = [entry({ value: 25 }), entry({ value: 75, participant_id: 'p2' })];

  const progress = progressFor(challenge, entries, participants);
  const summe = progress.breakdown.reduce((acc, row) => acc + row.share, 0);

  assert.ok(Math.abs(summe - 1) < 1e-9);
  assert.equal(progress.breakdown.find((r) => r.participantId === 'p1').share, 0.25);
});

test('aggregateEntries liefert die Werte der View challenge_progress', () => {
  const entries = [
    entry({ value: 10, attempts: 20, occurred_at: '2026-07-25T10:00:00.000Z' }),
    entry({ value: 30, attempts: 40, participant_id: 'p2', occurred_at: '2026-07-25T12:00:00.000Z' }),
  ];

  const agg = aggregateEntries(entries);

  assert.equal(agg.total_value, 40);
  assert.equal(agg.total_attempts, 60);
  assert.equal(agg.best_single, 30);
  assert.equal(agg.contributors, 2);
  assert.equal(agg.last_activity, '2026-07-25T12:00:00.000Z');
});

test('cumulativeSeries läuft kumulativ, bei streak als laufendes Maximum', () => {
  const entries = [
    entry({ value: 10, occurred_at: '2026-07-25T10:00:00.000Z' }),
    entry({ value: 5, occurred_at: '2026-07-25T11:00:00.000Z' }),
    entry({ value: 20, occurred_at: '2026-07-25T12:00:00.000Z' }),
  ];

  const kumulativ = cumulativeSeries({ metric: 'cumulative' }, entries);
  assert.deepEqual(kumulativ.map((p) => p.value), [10, 15, 35]);

  const serie = cumulativeSeries({ metric: 'streak' }, entries);
  assert.deepEqual(serie.map((p) => p.value), [10, 10, 20]);
});

/* --------------------------------------------------------------------------
 * binary mit Fehlversuch-Zähler
 * -------------------------------------------------------------------------- */

test('binary zählt Fehlversuche, solange die Challenge offen ist', () => {
  const challenge = { id: 'c1', metric: 'binary', status: 'active' };
  const entries = [entry({ value: 0 }), entry({ value: 0 }), entry({ value: 0, participant_id: 'p2' })];

  const progress = progressFor(challenge, entries, participants);

  assert.equal(progress.isComplete, false);
  assert.equal(progress.percent, 0);
  assert.equal(progress.label, 'Noch offen');
  assert.equal(progress.fails, 3);
  assert.equal(progress.attempts, 3);
  assert.equal(progress.secondary, '3 Fehlversuche bisher');
});

test('binary meldet, im wievielten Anlauf es geklappt hat', () => {
  const challenge = { id: 'c1', metric: 'binary', status: 'completed' };
  const entries = [entry({ value: 0 }), entry({ value: 0 }), entry({ value: 1 })];

  const progress = progressFor(challenge, entries, participants);

  assert.equal(progress.isComplete, true);
  assert.equal(progress.percent, 100);
  assert.equal(progress.attempts, 3);
  assert.equal(progress.fails, 2);
  assert.equal(progress.secondary, 'Geschafft im 3. Versuch (2 × danebengegangen)');
});

test('binary ohne Versuche hat keine Zusatzinfo', () => {
  const progress = progressFor({ id: 'c1', metric: 'binary', status: 'active' }, [], participants);
  assert.equal(progress.secondary, null);
  assert.equal(progress.fails, 0);
});

test('binary-Breakdown zeigt die Versuche pro Person', () => {
  const challenge = { id: 'c1', metric: 'binary', status: 'active' };
  const entries = [entry({ value: 0 }), entry({ value: 0 }), entry({ value: 0, participant_id: 'p2' })];

  const progress = progressFor(challenge, entries, participants);
  const alice = progress.breakdown.find((row) => row.participantId === 'p1');
  const bob = progress.breakdown.find((row) => row.participantId === 'p2');

  assert.equal(alice.value, 2);
  assert.equal(bob.value, 1);
});

/* --------------------------------------------------------------------------
 * Aufteilen eines Eintrags auf mehrere Personen
 * -------------------------------------------------------------------------- */

test('splitEvenly verteilt ganzzahlig ohne Verlust', () => {
  assert.deepEqual(splitEvenly(50, 3), [17, 17, 16]);
  assert.equal(splitEvenly(50, 3).reduce((a, b) => a + b, 0), 50);
  assert.deepEqual(splitEvenly(9, 3), [3, 3, 3]);
  assert.deepEqual(splitEvenly(1, 4), [1, 0, 0, 0]);
});

test('splitEvenly verteilt Dezimalwerte ohne Verlust', () => {
  const parts = splitEvenly(42.2, 3);
  assert.equal(parts.length, 3);
  assert.ok(Math.abs(parts.reduce((a, b) => a + b, 0) - 42.2) < 1e-9);
});

test('splitEvenly bei einer Person gibt den vollen Wert zurück', () => {
  assert.deepEqual(splitEvenly(50, 1), [50]);
  assert.deepEqual(splitEvenly(50, 0), [50]);
});

test('aufgeteilter Eintrag ergibt denselben Teamfortschritt wie ein einzelner', () => {
  const challenge = { id: 'c1', metric: 'cumulative', target_value: 100, unit: 'Körbe' };
  const geteilt = splitEvenly(50, 2).map((value, index) =>
    entry({ value, participant_id: participants[index].id })
  );

  const progress = progressFor(challenge, geteilt, participants);

  assert.equal(progress.current, 50);
  assert.equal(progress.breakdown.every((row) => row.value === 25), true);
});

/* --------------------------------------------------------------------------
 * Analytics: Routen-Normalisierung
 * -------------------------------------------------------------------------- */

test('normalizeRoute ersetzt UUIDs, damit die Statistik gruppierbar bleibt', () => {
  assert.equal(normalizeRoute('#/c/2b1f8c4a-1234-4abc-8def-0123456789ab'), '#/c/:id');
  assert.equal(normalizeRoute('#/edit/2B1F8C4A-1234-4ABC-8DEF-0123456789AB'), '#/edit/:id');
});

test('normalizeRoute laesst Routen ohne ID unveraendert', () => {
  assert.equal(normalizeRoute('#/'), '#/');
  assert.equal(normalizeRoute('#/stats'), '#/stats');
  assert.equal(normalizeRoute('#/participants'), '#/participants');
  assert.equal(normalizeRoute(''), '');
  assert.equal(normalizeRoute(undefined), '');
});
