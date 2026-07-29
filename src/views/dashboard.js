import * as state from '../state.js';
import { challengeCardHtml, patchChallengeCard } from '../components/challengeCard.js';
import { openQuickEntry } from '../components/quickEntry.js';
import { celebrate } from '../lib/confetti.js';
import { escapeHtml } from '../lib/format.js';

const FILTERS = [
  { key: 'all', label: 'Alle' },
  { key: 'active', label: 'Aktiv' },
  { key: 'done', label: 'Geschafft' },
  { key: 'mine', label: 'Meine Beiträge' },
];

export function render(container) {
  container.innerHTML = `
    <section class="view view--dashboard">
      <div class="summary card" data-summary></div>
      <div class="chips" role="tablist" aria-label="Filter">
        ${FILTERS.map(
          (filter) => `
          <button type="button" class="chip" role="tab" data-filter="${filter.key}">${escapeHtml(filter.label)}</button>`
        ).join('')}
      </div>
      <div class="challenge-list" data-list></div>
    </section>
  `;

  const list = container.querySelector('[data-list]');
  const summary = container.querySelector('[data-summary]');

  function renderSummary() {
    const { total, done, percent } = state.overallStats();
    summary.innerHTML = `
      <div class="summary__row">
        <div>
          <span class="summary__value">${done}<small> / ${total}</small></span>
          <span class="summary__label">Challenges geschafft</span>
        </div>
        <span class="summary__percent">${Math.round(percent)} %</span>
      </div>
      <div class="progress__track summary__track">
        <div class="progress__fill" style="width:${Math.round(percent)}%"></div>
      </div>
      <p class="summary__hint">Ihr zieht das zusammen durch – jeder Beitrag zählt gleich viel.</p>
    `;
  }

  function renderFilters() {
    container.querySelectorAll('[data-filter]').forEach((chip) => {
      const active = chip.dataset.filter === state.getState().filter;
      chip.classList.toggle('is-selected', active);
      chip.setAttribute('aria-selected', String(active));
    });
  }

  function renderList() {
    const challenges = state.visibleChallenges();
    if (!challenges.length) {
      list.innerHTML = `
        <div class="empty-state">
          <p class="empty-state__title">Noch nichts geplant</p>
          <p>Leg eure erste Challenge an – oder nimm eine aus den Vorlagen.</p>
          <a class="btn btn--accent" href="#/new">Challenge anlegen</a>
        </div>`;
      return;
    }
    const participants = state.getState().participants;
    list.innerHTML = challenges
      .map((challenge) => challengeCardHtml(challenge, state.progressOf(challenge), participants))
      .join('');
  }

  function patchCard(challengeId) {
    if (!challengeId) {
      renderList();
      renderSummary();
      return;
    }
    const card = list.querySelector(`[data-challenge-id="${challengeId}"]`);
    const challenge = state.challengeById(challengeId);
    if (!card || !challenge) {
      // Neue oder gefilterte Challenge: nur dann komplett neu rendern.
      renderList();
      renderSummary();
      return;
    }
    const result = patchChallengeCard(
      card,
      challenge,
      state.progressOf(challenge),
      state.getState().participants
    );
    renderSummary();
    if (result?.justCompleted) celebrate();
  }

  renderSummary();
  renderFilters();
  renderList();

  container.addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      state.setState({ filter: filter.dataset.filter });
      renderFilters();
      renderList();
      return;
    }
    const quickAdd = event.target.closest('[data-quick-add]');
    if (quickAdd) {
      event.preventDefault();
      openQuickEntry(quickAdd.dataset.quickAdd);
    }
  });

  const off = [
    state.on('entries:changed', patchCard),
    state.on('challenges:changed', () => {
      renderList();
      renderSummary();
    }),
    state.on('participants:changed', () => {
      renderList();
      renderSummary();
    }),
  ];

  return () => off.forEach((fn) => fn());
}
