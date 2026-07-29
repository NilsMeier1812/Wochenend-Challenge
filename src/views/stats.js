import * as state from '../state.js';
import { ringHtml } from '../components/ring.js';
import { avatarHtml } from '../components/avatar.js';
import { escapeHtml, formatDuration, formatNumber, formatRelativeTime } from '../lib/format.js';
import { aggregateEntries } from '../lib/metrics.js';

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

export function render(container) {
  container.innerHTML = '<section class="view" data-stats></section>';
  const root = container.querySelector('[data-stats]');

  function renderStats() {
    const { entries, participants, challenges, event } = state.getState();
    const { total, done, percent } = state.overallStats();

    const activeHour = busiestHour(entries);
    const bestQuota = bestHitRate(challenges);
    const totalSeconds = challenges
      .filter((c) => c.metric === 'duration')
      .reduce((acc, c) => acc + aggregateEntries(state.entriesForChallenge(c.id)).total_value, 0);

    const contributions = participants
      .map((participant) => ({
        participant,
        count: entries.filter((entry) => entry.participant_id === participant.id).length,
      }))
      .filter((row) => row.count > 0);
    const maxCount = Math.max(1, ...contributions.map((row) => row.count));

    root.innerHTML = `
      <header class="detail__head">
        <a class="btn btn--icon" href="#/" aria-label="Zurück">←</a>
        <h1 class="detail__title">Eure Bilanz</h1>
      </header>

      <div class="card card--center">
        ${ringHtml(percent, {
          size: 210,
          caption: `${done} von ${total} Challenges`,
          sub: event?.name ?? '',
        })}
        <p class="stats__lead">Ihr habt zusammen <strong>${entries.length}</strong>
          ${entries.length === 1 ? 'Eintrag' : 'Einträge'} erfasst.</p>
      </div>

      <div class="stat-grid">
        <div class="card stat">
          <span class="stat__label">Eure aktivste Zeit</span>
          <strong class="stat__value">${activeHour ? escapeHtml(activeHour.label) : '–'}</strong>
          <small>${activeHour ? `${activeHour.count} Einträge` : 'noch keine Daten'}</small>
        </div>
        <div class="card stat">
          <span class="stat__label">Eure beste Quote</span>
          <strong class="stat__value">${bestQuota ? `${Math.round(bestQuota.quota * 100)} %` : '–'}</strong>
          <small>${bestQuota ? escapeHtml(bestQuota.title) : 'noch keine Treffer-Challenge'}</small>
        </div>
        <div class="card stat">
          <span class="stat__label">Gemeinsame Zeit</span>
          <strong class="stat__value">${formatDuration(totalSeconds)}</strong>
          <small>in Zeit-Challenges</small>
        </div>
        <div class="card stat">
          <span class="stat__label">Zuletzt passiert</span>
          <strong class="stat__value">${escapeHtml(lastActivity(entries))}</strong>
          <small>${entries.length ? 'letzter Eintrag' : 'noch nichts'}</small>
        </div>
      </div>

      <section class="card">
        <h2 class="section-title">Anteile am gemeinsamen Ergebnis</h2>
        ${
          contributions.length
            ? `<ul class="breakdown">
                ${contributions
                  .map(
                    (row) => `
                  <li class="breakdown__row">
                    <span class="breakdown__name">${avatarHtml(row.participant, { size: 26, ring: false })}
                      ${escapeHtml(row.participant.display_name)}</span>
                    <div class="breakdown__track">
                      <div class="breakdown__fill" style="width:${(row.count / maxCount) * 100}%;
                           background:${escapeHtml(row.participant.color || '#888')}"></div>
                    </div>
                    <span class="breakdown__value">${formatNumber(row.count)}<small>Einträge</small></span>
                  </li>`
                  )
                  .join('')}
              </ul>
              <p class="hint">Kein Ranking – nur, wie sich eure Beiträge verteilen.</p>`
            : '<p class="empty">Noch keine Beiträge.</p>'
        }
      </section>

      <section class="card">
        <h2 class="section-title">Timeline</h2>
        ${timelineHtml(entries)}
      </section>
    `;
  }

  renderStats();

  const off = [
    state.on('entries:changed', renderStats),
    state.on('challenges:changed', renderStats),
    state.on('participants:changed', renderStats),
  ];
  return () => off.forEach((fn) => fn());
}

function busiestHour(entries) {
  if (!entries.length) return null;
  const buckets = new Map();
  for (const entry of entries) {
    const date = new Date(entry.occurred_at);
    const key = `${date.getDay()}-${date.getHours()}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  let best = null;
  for (const [key, count] of buckets) {
    if (!best || count > best.count) {
      const [day, hour] = key.split('-').map(Number);
      best = { count, label: `${WEEKDAYS[day]} ${hour} Uhr` };
    }
  }
  return best;
}

function bestHitRate(challenges) {
  let best = null;
  for (const challenge of challenges) {
    if (challenge.metric !== 'hit_rate') continue;
    const agg = aggregateEntries(state.entriesForChallenge(challenge.id));
    if (!agg.total_attempts) continue;
    const quota = agg.total_value / agg.total_attempts;
    if (!best || quota > best.quota) best = { quota, title: challenge.title };
  }
  return best;
}

function lastActivity(entries) {
  if (!entries.length) return '–';
  const latest = entries.reduce((acc, entry) => (entry.occurred_at > acc ? entry.occurred_at : acc), entries[0].occurred_at);
  return formatRelativeTime(latest);
}

/** Stunden-Histogramm über den gesamten Zeitraum der Einträge. */
function timelineHtml(entries) {
  if (!entries.length) return '<p class="empty">Sobald ihr loslegt, füllt sich hier die Timeline.</p>';

  const times = entries.map((entry) => new Date(entry.occurred_at).getTime());
  const start = new Date(Math.min(...times));
  start.setMinutes(0, 0, 0);
  const end = new Date(Math.max(...times));
  const hours = Math.max(1, Math.ceil((end - start) / 3_600_000) + 1);
  const buckets = new Array(Math.min(hours, 72)).fill(0);

  for (const time of times) {
    const index = Math.min(buckets.length - 1, Math.floor((time - start.getTime()) / 3_600_000));
    buckets[index] += 1;
  }
  const max = Math.max(...buckets, 1);

  return `
    <div class="timeline" role="img" aria-label="Einträge pro Stunde">
      ${buckets
        .map((count, index) => {
          const hour = new Date(start.getTime() + index * 3_600_000);
          return `<span class="timeline__bar" style="height:${Math.max(4, (count / max) * 100)}%"
                   title="${escapeHtml(hour.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit' }))}: ${count}"></span>`;
        })
        .join('')}
    </div>
    <div class="timeline__axis">
      <span>${escapeHtml(start.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit' }))}</span>
      <span>${escapeHtml(end.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit' }))}</span>
    </div>
  `;
}
