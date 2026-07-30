import { formatDuration, formatNumber } from './format.js';

/**
 * Die einzige Stelle mit Metrik-Logik. Views und UI dürfen sie nicht duplizieren.
 *
 * computeProgress(challenge, aggregate, participantRows, participants, checklistItems) -> {
 *   current, target, percent, label, secondary, isComplete, breakdown
 * }
 */

export const METRICS = {
  cumulative: {
    key: 'cumulative',
    title: 'Zusammen sammeln',
    example: 'z. B. 40 km laufen',
    icon: '➕',
    hint: 'Alle Werte addieren sich zu einem gemeinsamen Ziel.',
    defaultUnit: 'Stück',
  },
  hit_rate: {
    key: 'hit_rate',
    title: 'Treffer & Versuche',
    example: 'z. B. 200 Dreier',
    icon: '🎯',
    hint: 'Zählt Treffer und Versuche – daraus ergibt sich die Quote.',
    defaultUnit: 'Treffer',
  },
  streak: {
    key: 'streak',
    title: 'Serie',
    example: 'z. B. 100 Freiwürfe am Stück',
    icon: '🔥',
    hint: 'Es zählt die längste ununterbrochene Serie, nicht die Summe.',
    defaultUnit: 'am Stück',
  },
  per_person: {
    key: 'per_person',
    title: 'Jeder einzeln',
    example: 'z. B. jeder 20 Klimmzüge',
    icon: '👥',
    hint: 'Jede Person muss das Ziel für sich erreichen.',
    defaultUnit: 'Stück',
  },
  duration: {
    key: 'duration',
    title: 'Zeit',
    example: 'z. B. 60 min meditieren',
    icon: '⏱️',
    hint: 'Gestoppte Zeit, die sich zum Teamziel summiert.',
    defaultUnit: 'Minuten',
  },
  binary: {
    key: 'binary',
    title: 'Geschafft / Nicht geschafft',
    example: 'z. B. Minecraft ohne Tod',
    icon: '✅',
    hint: 'Kein Zähler – nur der Status zählt.',
    defaultUnit: null,
  },
  checklist: {
    key: 'checklist',
    title: 'Checkliste',
    example: 'z. B. 12 Foto-Motive',
    icon: '📋',
    hint: 'Eine Liste von Teilaufgaben, die alle abgehakt werden müssen.',
    defaultUnit: 'Punkte',
  },
};

export const METRIC_ORDER = [
  'cumulative',
  'hit_rate',
  'streak',
  'per_person',
  'duration',
  'binary',
  'checklist',
];

/** Aggregat über alle Entries einer Challenge (entspricht View `challenge_progress`). */
export function aggregateEntries(entries = []) {
  let totalValue = 0;
  let totalAttempts = 0;
  let bestSingle = 0;
  let failedCount = 0;
  let lastActivity = null;
  const contributors = new Set();
  const checklistDone = new Set();

  for (const entry of entries) {
    const value = Number(entry.value) || 0;
    totalValue += value;
    totalAttempts += Number(entry.attempts) || 0;
    if (value > bestSingle) bestSingle = value;
    if (value <= 0) failedCount += 1; // bei 'binary': ein Fehlversuch
    if (entry.participant_id) contributors.add(entry.participant_id);
    if (entry.checklist_item_id) checklistDone.add(entry.checklist_item_id);
    if (!lastActivity || entry.occurred_at > lastActivity) lastActivity = entry.occurred_at;
  }

  return {
    total_value: totalValue,
    total_attempts: totalAttempts,
    best_single: bestSingle,
    failed_count: failedCount,
    contributors: contributors.size,
    last_activity: lastActivity,
    checklist_done: checklistDone,
    entry_count: entries.length,
  };
}

/** Aggregat pro Teilnehmer (entspricht View `participant_progress`). */
export function aggregateByParticipant(entries = []) {
  const map = new Map();
  for (const entry of entries) {
    const id = entry.participant_id;
    if (!id) continue;
    let row = map.get(id);
    if (!row) {
      row = {
        participant_id: id,
        total_value: 0,
        total_attempts: 0,
        best_value: 0,
        entry_count: 0,
        checklist_done: new Set(),
      };
      map.set(id, row);
    }
    const value = Number(entry.value) || 0;
    row.total_value += value;
    row.total_attempts += Number(entry.attempts) || 0;
    row.best_value = Math.max(row.best_value, value);
    row.entry_count += 1;
    if (entry.checklist_item_id) row.checklist_done.add(entry.checklist_item_id);
  }
  return [...map.values()];
}

function clampPercent(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function unitLabel(challenge) {
  return challenge.unit ? ` ${challenge.unit}` : '';
}

/**
 * @param {object} challenge      Challenge-Zeile
 * @param {object} agg            aggregateEntries(...)
 * @param {Array}  participantRows aggregateByParticipant(...)
 * @param {Array}  participants   alle Teilnehmer des Events
 * @param {Array}  checklistItems Checklisten-Punkte dieser Challenge
 */
export function computeProgress(challenge, agg, participantRows = [], participants = [], checklistItems = []) {
  const target = Number(challenge.target_value) || 0;
  const rowsById = new Map(participantRows.map((row) => [row.participant_id, row]));

  const baseBreakdown = (valueOf) => {
    const rows = participants.map((participant) => {
      const row = rowsById.get(participant.id);
      return {
        participantId: participant.id,
        value: row ? valueOf(row) : 0,
        attempts: row?.total_attempts ?? 0,
        entryCount: row?.entry_count ?? 0,
        share: 0,
      };
    });
    const sum = rows.reduce((acc, row) => acc + row.value, 0);
    for (const row of rows) row.share = sum > 0 ? row.value / sum : 0;
    return rows;
  };

  switch (challenge.metric) {
    case 'hit_rate': {
      const current = agg.total_value;
      const attempts = agg.total_attempts;
      const quota = attempts > 0 ? current / attempts : null;
      return {
        current,
        target,
        percent: target > 0 ? clampPercent((current / target) * 100) : 0,
        label: `${formatNumber(current)} / ${formatNumber(target)}${unitLabel(challenge)}`,
        secondary:
          quota === null
            ? 'Noch keine Versuche erfasst'
            : `Quote ${Math.round(quota * 100)} % (${formatNumber(current)}/${formatNumber(attempts)} Versuche)`,
        isComplete: target > 0 && current >= target,
        breakdown: baseBreakdown((row) => row.total_value),
      };
    }

    case 'streak': {
      // Maximum, nicht Summe: jeder Entry ist ein Serienversuch.
      const current = agg.best_single;
      return {
        current,
        target,
        percent: target > 0 ? clampPercent((current / target) * 100) : 0,
        label: `Beste Serie: ${formatNumber(current)} / ${formatNumber(target)}${unitLabel(challenge)}`,
        secondary: agg.entry_count > 0 ? `${agg.entry_count} Versuche erfasst` : null,
        isComplete: target > 0 && current >= target,
        breakdown: baseBreakdown((row) => row.best_value),
      };
    }

    case 'per_person': {
      const breakdown = participants.map((participant) => {
        const row = rowsById.get(participant.id);
        const value = row?.total_value ?? 0;
        const ratio = target > 0 ? Math.min(value / target, 1) : 0;
        return {
          participantId: participant.id,
          value,
          attempts: row?.total_attempts ?? 0,
          entryCount: row?.entry_count ?? 0,
          share: ratio,
          personPercent: clampPercent(ratio * 100),
          done: target > 0 && value >= target,
        };
      });
      const done = breakdown.filter((row) => row.done).length;
      const percent =
        breakdown.length > 0
          ? clampPercent((breakdown.reduce((acc, row) => acc + row.share, 0) / breakdown.length) * 100)
          : 0;
      return {
        current: done,
        target: breakdown.length,
        percent,
        label: `${done} von ${breakdown.length} haben ${formatNumber(target)}${unitLabel(challenge)}`,
        secondary: `Im Schnitt ${Math.round(percent)} % pro Person`,
        isComplete: breakdown.length > 0 && done === breakdown.length,
        breakdown,
      };
    }

    case 'duration': {
      const current = agg.total_value; // Sekunden
      return {
        current,
        target,
        percent: target > 0 ? clampPercent((current / target) * 100) : 0,
        label: `${formatDuration(current)} / ${formatDuration(target)}`,
        secondary: agg.contributors > 0 ? `${agg.contributors} haben mitgemacht` : null,
        isComplete: target > 0 && current >= target,
        breakdown: baseBreakdown((row) => row.total_value),
      };
    }

    case 'binary': {
      // Jeder Entry ist ein Versuch: value 1 = geklappt, value 0 = Fehlversuch.
      // Der Status der Challenge entscheidet über den Fortschritt, die Entries
      // liefern die Anzahl der Anläufe bis dahin.
      const complete = challenge.status === 'completed';
      const failed = challenge.status === 'failed';
      const attempts = agg.entry_count;
      const fails = agg.failed_count;

      let secondary = null;
      if (complete && attempts > 0) {
        secondary = `Geschafft im ${attempts}. Versuch${fails > 0 ? ` (${fails} × danebengegangen)` : ''}`;
      } else if (fails > 0) {
        secondary = `${fails} ${fails === 1 ? 'Fehlversuch' : 'Fehlversuche'} bisher`;
      }

      return {
        current: complete ? 1 : 0,
        target: 1,
        percent: complete ? 100 : 0,
        label: complete ? 'Geschafft' : failed ? 'Gescheitert' : 'Noch offen',
        secondary,
        attempts,
        fails,
        isComplete: complete,
        breakdown: baseBreakdown((row) => row.entry_count),
      };
    }

    case 'checklist': {
      const total = checklistItems.length;
      const current = agg.checklist_done.size;
      return {
        current,
        target: total,
        percent: total > 0 ? clampPercent((current / total) * 100) : 0,
        label: `${current} / ${total} abgehakt`,
        secondary: total === 0 ? 'Noch keine Punkte angelegt' : null,
        isComplete: total > 0 && current >= total,
        breakdown: baseBreakdown((row) => row.checklist_done.size),
      };
    }

    case 'cumulative':
    default: {
      const current = agg.total_value;
      return {
        current,
        target,
        percent: target > 0 ? clampPercent((current / target) * 100) : 0,
        label: `${formatNumber(current)} / ${formatNumber(target)}${unitLabel(challenge)}`,
        secondary: agg.contributors > 0 ? `${agg.contributors} haben beigetragen` : null,
        isComplete: target > 0 && current >= target,
        breakdown: baseBreakdown((row) => row.total_value),
      };
    }
  }
}

/** Bequemer Einstieg: rechnet direkt aus den Roh-Entries. */
export function progressFor(challenge, entries, participants, checklistItems = []) {
  const agg = aggregateEntries(entries);
  const rows = aggregateByParticipant(entries);
  return computeProgress(challenge, agg, rows, participants, checklistItems);
}

/** Kumulativer Verlauf über die Zeit – Basis für die Verlaufskurve. */
export function cumulativeSeries(challenge, entries) {
  const sorted = [...entries].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
  const points = [];
  let running = 0;
  for (const entry of sorted) {
    const value = Number(entry.value) || 0;
    if (challenge.metric === 'streak') {
      running = Math.max(running, value);
    } else if (challenge.metric === 'checklist') {
      running += 1;
    } else {
      running += value;
    }
    points.push({ t: new Date(entry.occurred_at).getTime(), value: running });
  }
  return points;
}
