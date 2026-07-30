import * as state from '../state.js';
import * as challengesApi from '../api/challenges.js';
import { progressBarHtml, patchProgressBar } from '../components/progressBar.js';
import { breakdownHtml, historyChartHtml } from '../components/chart.js';
import { renderEntryList } from '../components/entryList.js';
import { openQuickEntry } from '../components/quickEntry.js';
import { toast, errorToast } from '../components/toast.js';
import { escapeHtml, formatCountdown, formatDateTime } from '../lib/format.js';
import { METRICS, cumulativeSeries } from '../lib/metrics.js';
import { describeError } from '../supabase.js';
import { celebrate } from '../lib/confetti.js';

export function render(container, { id }) {
  const challenge = state.challengeById(id);
  if (!challenge) {
    container.innerHTML = `
      <section class="view">
        <div class="empty-state">
          <p class="empty-state__title">Challenge nicht gefunden</p>
          <a class="btn btn--ghost" href="#/">Zurück zum Dashboard</a>
        </div>
      </section>`;
    return () => {};
  }

  const metric = METRICS[challenge.metric] ?? METRICS.cumulative;

  container.innerHTML = `
    <section class="view view--detail">
      <header class="detail__head">
        <a class="btn btn--icon" href="#/" aria-label="Zurück">←</a>
        <div class="detail__titles">
          <h1 class="detail__title">${escapeHtml(challenge.title)}</h1>
          <div class="challenge-card__meta">
            ${challenge.category ? `<span class="badge">${escapeHtml(challenge.category)}</span>` : ''}
            <span class="badge badge--ghost">${escapeHtml(metric.icon)} ${escapeHtml(metric.title)}</span>
            ${
              challenge.deadline
                ? `<span class="badge badge--ghost">⏳ ${escapeHtml(formatCountdown(challenge.deadline) ?? '')}</span>`
                : ''
            }
          </div>
        </div>
        <button class="btn btn--icon" type="button" data-menu aria-label="Optionen">⋯</button>
      </header>

      ${challenge.description ? `<p class="detail__description">${escapeHtml(challenge.description)}</p>` : ''}

      <div class="card" data-progress-card></div>

      <section class="card">
        <h2 class="section-title">Wer hat was beigetragen</h2>
        <div data-breakdown></div>
      </section>

      <section class="card">
        <h2 class="section-title">Verlauf</h2>
        <div data-chart></div>
      </section>

      <section class="card">
        <h2 class="section-title">Einträge</h2>
        <div data-entries></div>
      </section>

      ${
        challenge.deadline
          ? `<p class="detail__deadline">Deadline: ${escapeHtml(formatDateTime(challenge.deadline))}</p>`
          : ''
      }

      <button class="fab" type="button" data-add aria-label="Eintrag hinzufügen">+</button>
    </section>
  `;

  const progressCard = container.querySelector('[data-progress-card]');
  const breakdownSlot = container.querySelector('[data-breakdown]');
  const chartSlot = container.querySelector('[data-chart]');
  const entriesSlot = container.querySelector('[data-entries]');

  let lastComplete = null;

  function renderAll() {
    const current = state.challengeById(id);
    if (!current) return;
    const progress = state.progressOf(current);
    const participants = state.getState().participants;

    if (!progressCard.querySelector('[data-progress-root]')) {
      progressCard.innerHTML = progressBarHtml(progress, { large: true });
    } else {
      patchProgressBar(progressCard.querySelector('[data-progress-root]'), progress);
    }

    breakdownSlot.innerHTML = breakdownHtml(current, progress, participants);
    chartSlot.innerHTML = historyChartHtml(current, cumulativeSeries(current, state.entriesForChallenge(id)), {
      startAt: state.getState().event?.starts_at,
    });
    renderEntryList(entriesSlot, current);

    if (lastComplete === false && progress.isComplete) celebrate();
    lastComplete = progress.isComplete;
  }

  renderAll();

  container.querySelector('[data-add]')?.addEventListener('click', () => openQuickEntry(id));
  container.querySelector('[data-menu]')?.addEventListener('click', () => openMenu(challenge));

  const off = [
    state.on('entries:changed', (changedId) => {
      if (!changedId || changedId === id) renderAll();
    }),
    state.on('challenges:changed', () => renderAll()),
    state.on('participants:changed', () => renderAll()),
  ];

  return () => off.forEach((fn) => fn());
}

function openMenu(challenge) {
  import('../components/sheet.js').then(({ openSheet }) => {
    const isArchived = challenge.status === 'archived';
    openSheet({
      title: 'Challenge',
      subtitle: challenge.title,
      body: `
        <div class="menu-list">
          <a class="menu-item" href="#/edit/${challenge.id}">✎ Bearbeiten</a>
          ${
            challenge.metric === 'binary'
              ? `<button class="menu-item" type="button" data-status="${
                  challenge.status === 'failed' ? 'active' : 'failed'
                }">
                   ${challenge.status === 'failed' ? '↩ Wieder öffnen' : '🏳️ Endgültig gescheitert'}
                 </button>`
              : ''
          }
          <button class="menu-item" type="button" data-archive>
            ${isArchived ? '↩ Wiederherstellen' : '📦 Archivieren'}
          </button>
          <button class="menu-item menu-item--danger" type="button" data-delete>🗑 Löschen</button>
        </div>
      `,
      onMount(sheet, close) {
        sheet.querySelector('[data-status]')?.addEventListener('click', async (event) => {
          const status = event.currentTarget.dataset.status;
          try {
            const updated = await challengesApi.updateChallenge(challenge.id, { status });
            state.upsertChallenge(updated);
            close();
            toast(status === 'failed' ? 'Als gescheitert markiert.' : 'Wieder offen.');
          } catch (error) {
            errorToast(describeError(error));
          }
        });

        sheet.querySelector('[data-archive]').addEventListener('click', async () => {
          try {
            const updated = await challengesApi.updateChallenge(challenge.id, {
              status: isArchived ? 'active' : 'archived',
            });
            state.upsertChallenge(updated);
            close();
            toast(isArchived ? 'Wiederhergestellt.' : 'Archiviert.');
            if (!isArchived) location.hash = '#/';
          } catch (error) {
            errorToast(describeError(error));
          }
        });
        sheet.querySelector('[data-delete]').addEventListener('click', async () => {
          const entryCount = state.entriesForChallenge(challenge.id).length;
          const question = entryCount
            ? `Diese Challenge und ${entryCount} Einträge wirklich löschen?`
            : 'Diese Challenge wirklich löschen?';
          if (!confirm(question)) return;
          try {
            await challengesApi.deleteChallenge(challenge.id);
            state.removeChallenge(challenge.id);
            close();
            location.hash = '#/';
            toast('Challenge gelöscht.');
          } catch (error) {
            errorToast(describeError(error));
          }
        });
      },
    });
  });
}
