import { escapeHtml, formatDuration, formatNumber, formatTime } from '../lib/format.js';

const W = 320;
const H = 150;
const PAD = { top: 12, right: 10, bottom: 22, left: 10 };

function yLabel(challenge, value) {
  return challenge.metric === 'duration' ? formatDuration(value) : formatNumber(value);
}

/**
 * Verlaufskurve: kumulativer Fortschritt über die Zeit.
 * Zusätzlich als gestrichelte Trendlinie die Rate, die bis zur Deadline nötig ist.
 */
export function historyChartHtml(challenge, points, { startAt } = {}) {
  if (!points.length) {
    return '<p class="empty">Sobald Einträge da sind, siehst du hier den Verlauf.</p>';
  }

  const target = Number(challenge.target_value) || 0;
  const deadline = challenge.deadline ? new Date(challenge.deadline).getTime() : null;

  const t0 = Math.min(points[0].t, startAt ? new Date(startAt).getTime() : points[0].t);
  const lastT = points[points.length - 1].t;
  const t1 = Math.max(lastT, deadline ?? Date.now(), t0 + 60_000);
  const maxY = Math.max(target, ...points.map((p) => p.value), 1);

  const x = (t) => PAD.left + ((t - t0) / (t1 - t0)) * (W - PAD.left - PAD.right);
  const y = (v) => H - PAD.bottom - (v / maxY) * (H - PAD.top - PAD.bottom);

  // Treppenlinie: der Fortschritt springt bei jedem Eintrag.
  let d = `M ${x(t0)} ${y(0)}`;
  let prev = 0;
  for (const point of points) {
    d += ` L ${x(point.t)} ${y(prev)} L ${x(point.t)} ${y(point.value)}`;
    prev = point.value;
  }
  d += ` L ${x(Math.max(lastT, Date.now()))} ${y(prev)}`;

  const areaPath = `${d} L ${x(Math.max(lastT, Date.now()))} ${y(0)} L ${x(t0)} ${y(0)} Z`;

  const trend =
    target > 0 && deadline && deadline > t0
      ? `<line class="chart__trend" x1="${x(t0)}" y1="${y(0)}" x2="${x(deadline)}" y2="${y(target)}" />`
      : '';

  const targetLine =
    target > 0
      ? `<line class="chart__target" x1="${PAD.left}" y1="${y(target)}" x2="${W - PAD.right}" y2="${y(target)}" />`
      : '';

  return `
    <figure class="chart">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
           aria-label="Verlauf des Fortschritts über die Zeit">
        <path class="chart__area" d="${areaPath}" />
        ${targetLine}
        ${trend}
        <path class="chart__line" d="${d}" />
      </svg>
      <figcaption class="chart__legend">
        <span><i class="dot dot--accent"></i> Fortschritt (${escapeHtml(yLabel(challenge, prev))})</span>
        ${target ? `<span><i class="dot dot--target"></i> Ziel ${escapeHtml(yLabel(challenge, target))}</span>` : ''}
        ${trend ? '<span><i class="dot dot--trend"></i> nötige Rate bis Deadline</span>' : ''}
        <span class="chart__times">${escapeHtml(formatTime(new Date(t0).toISOString()))} – ${escapeHtml(
          formatTime(new Date(t1).toISOString())
        )}</span>
      </figcaption>
    </figure>
  `;
}

/** Horizontales Balkendiagramm der Beiträge – Anteile, keine Platzierungen. */
export function breakdownHtml(challenge, progress, participants) {
  const byId = new Map(participants.map((p) => [p.id, p]));
  const rows = progress.breakdown;
  if (!rows.length) return '<p class="empty">Noch keine Beiträge.</p>';

  const isPerPerson = challenge.metric === 'per_person';
  const max = Math.max(...rows.map((row) => row.value), 1);

  return `
    <ul class="breakdown">
      ${rows
        .map((row) => {
          const participant = byId.get(row.participantId);
          if (!participant) return '';
          const width = isPerPerson ? row.personPercent : (row.value / max) * 100;
          const valueText = yLabel(challenge, row.value);
          const extra = isPerPerson
            ? `${Math.round(row.personPercent)} %`
            : challenge.metric === 'binary'
              ? `${row.value === 1 ? 'Versuch' : 'Versuche'}`
              : `${Math.round(row.share * 100)} % Anteil`;
          return `
          <li class="breakdown__row${row.done ? ' is-done' : ''}">
            <span class="breakdown__name">
              ${escapeHtml(participant.avatar_emoji ?? '')} ${escapeHtml(participant.display_name)}
            </span>
            <div class="breakdown__track">
              <div class="breakdown__fill" style="width:${Math.max(0, Math.min(100, width))}%;
                   background:${escapeHtml(participant.color || '#888')}"></div>
            </div>
            <span class="breakdown__value">${escapeHtml(valueText)}<small>${escapeHtml(extra)}</small></span>
          </li>`;
        })
        .join('')}
    </ul>
  `;
}
