import { escapeHtml } from '../lib/format.js';

/** Großer Fortschritts-Ring (Statistik-Screen). */
export function ringHtml(percent, { size = 200, stroke = 16, caption = '', sub = '' } = {}) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 100);

  return `
    <div class="ring" style="--ring-size:${size}px">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img"
           aria-label="Gesamtfortschritt ${Math.round(value)} Prozent">
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" class="ring__track" stroke-width="${stroke}" />
        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" class="ring__fill" stroke-width="${stroke}"
                stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
                transform="rotate(-90 ${size / 2} ${size / 2})" />
      </svg>
      <div class="ring__center">
        <strong class="ring__value">${Math.round(value)}<small>%</small></strong>
        ${caption ? `<span class="ring__caption">${escapeHtml(caption)}</span>` : ''}
        ${sub ? `<span class="ring__sub">${escapeHtml(sub)}</span>` : ''}
      </div>
    </div>
  `;
}
