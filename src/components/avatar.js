import { escapeHtml, initials } from '../lib/format.js';

export function avatarHtml(participant, { size = 32, ring = true } = {}) {
  if (!participant) return '';
  const content = participant.avatar_emoji
    ? escapeHtml(participant.avatar_emoji)
    : escapeHtml(initials(participant.display_name));
  return `<span class="avatar${ring ? ' avatar--ring' : ''}" title="${escapeHtml(participant.display_name)}"
    style="--avatar-size:${size}px;--avatar-color:${escapeHtml(participant.color || '#888')}">${content}</span>`;
}

/**
 * Mini-Avatare der Beitragenden. Die Größe ist proportional zum Anteil am
 * gemeinsamen Ergebnis – bewusst keine Rangliste, nur Anteile.
 */
export function contributorsHtml(breakdown, participants) {
  const byId = new Map(participants.map((p) => [p.id, p]));
  const rows = breakdown
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  if (!rows.length) return '<span class="contributors__empty">Noch nichts beigetragen</span>';

  return `<div class="contributors">${rows
    .map((row) => {
      const size = 24 + Math.round(row.share * 18);
      return avatarHtml(byId.get(row.participantId), { size });
    })
    .join('')}</div>`;
}
