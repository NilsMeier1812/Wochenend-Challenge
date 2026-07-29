import { escapeHtml } from '../lib/format.js';

/**
 * Fortschrittsbalken. Der Wert steckt zusätzlich in data-percent, damit ein
 * Realtime-Patch die Breite animiert von alt auf neu setzen kann, statt die
 * Card neu zu rendern.
 */
export function progressBarHtml(progress, { showLabel = true, large = false } = {}) {
  const percent = Math.round(progress.percent);
  const state = progress.isComplete ? ' is-complete' : '';
  return `
    <div class="progress${large ? ' progress--large' : ''}${state}" data-progress-root>
      ${
        showLabel
          ? `<div class="progress__labels">
               <span class="progress__value" data-progress-label>${escapeHtml(progress.label)}</span>
               <span class="progress__percent" data-progress-percent>${percent} %</span>
             </div>`
          : ''
      }
      <div class="progress__track" role="progressbar" aria-valuemin="0" aria-valuemax="100"
           aria-valuenow="${percent}" aria-label="${escapeHtml(progress.label)}">
        <div class="progress__fill" data-progress-fill style="width:${percent}%"></div>
      </div>
      ${
        progress.secondary
          ? `<p class="progress__secondary" data-progress-secondary>${escapeHtml(progress.secondary)}</p>`
          : '<p class="progress__secondary" data-progress-secondary hidden></p>'
      }
    </div>
  `;
}

/** Gezieltes Patchen ohne Re-Render – der Balken läuft per CSS-Transition. */
export function patchProgressBar(root, progress) {
  if (!root) return;
  const percent = Math.round(progress.percent);
  const fill = root.querySelector('[data-progress-fill]');
  const label = root.querySelector('[data-progress-label]');
  const percentEl = root.querySelector('[data-progress-percent]');
  const secondary = root.querySelector('[data-progress-secondary]');
  const track = root.querySelector('.progress__track');

  if (fill) fill.style.width = `${percent}%`;
  if (track) track.setAttribute('aria-valuenow', String(percent));
  if (label) label.textContent = progress.label;
  if (percentEl) percentEl.textContent = `${percent} %`;
  if (secondary) {
    if (progress.secondary) {
      secondary.textContent = progress.secondary;
      secondary.hidden = false;
    } else {
      secondary.hidden = true;
    }
  }
  root.classList.toggle('is-complete', progress.isComplete);
}
