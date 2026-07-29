import { escapeHtml, formatCountdown } from '../lib/format.js';
import { METRICS } from '../lib/metrics.js';
import { progressBarHtml, patchProgressBar } from './progressBar.js';
import { contributorsHtml } from './avatar.js';

export function challengeCardHtml(challenge, progress, participants) {
  const metric = METRICS[challenge.metric] ?? METRICS.cumulative;
  const countdown = challenge.deadline ? formatCountdown(challenge.deadline) : null;

  return `
    <article class="card challenge-card${progress.isComplete ? ' is-complete' : ''}"
             data-challenge-id="${challenge.id}">
      <a class="challenge-card__main" href="#/c/${challenge.id}">
        <header class="challenge-card__head">
          <span class="challenge-card__icon" aria-hidden="true">${metric.icon}</span>
          <div class="challenge-card__titles">
            <h3 class="challenge-card__title">${escapeHtml(challenge.title)}</h3>
            <div class="challenge-card__meta">
              ${challenge.category ? `<span class="badge">${escapeHtml(challenge.category)}</span>` : ''}
              <span class="badge badge--ghost">${escapeHtml(metric.title)}</span>
              ${countdown ? `<span class="badge badge--ghost">⏳ ${escapeHtml(countdown)}</span>` : ''}
            </div>
          </div>
          ${progress.isComplete ? '<span class="challenge-card__done" aria-label="geschafft">✓</span>' : ''}
        </header>
        <div data-progress-slot>${progressBarHtml(progress)}</div>
      </a>
      <footer class="challenge-card__foot">
        <div data-contributors>${contributorsHtml(progress.breakdown, participants)}</div>
        <button class="btn btn--accent btn--round" type="button"
                data-quick-add="${challenge.id}" aria-label="Eintrag hinzufügen">+</button>
      </footer>
    </article>
  `;
}

/** Gezieltes Patchen einer einzelnen Card (Realtime, kein Full-Render). */
export function patchChallengeCard(card, challenge, progress, participants) {
  if (!card) return;
  patchProgressBar(card.querySelector('[data-progress-root]'), progress);

  const contributors = card.querySelector('[data-contributors]');
  if (contributors) contributors.innerHTML = contributorsHtml(progress.breakdown, participants);

  const wasComplete = card.classList.contains('is-complete');
  card.classList.toggle('is-complete', progress.isComplete);

  const head = card.querySelector('.challenge-card__head');
  const badge = card.querySelector('.challenge-card__done');
  if (progress.isComplete && !badge && head) {
    head.insertAdjacentHTML('beforeend', '<span class="challenge-card__done" aria-label="geschafft">✓</span>');
  } else if (!progress.isComplete && badge) {
    badge.remove();
  }

  const title = card.querySelector('.challenge-card__title');
  if (title && title.textContent !== challenge.title) title.textContent = challenge.title;

  return { justCompleted: progress.isComplete && !wasComplete };
}
