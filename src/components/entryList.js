import { escapeHtml, formatDuration, formatNumber, formatRelativeTime, formatTime } from '../lib/format.js';
import { avatarHtml } from './avatar.js';
import { openSheet } from './sheet.js';
import { toast, errorToast } from './toast.js';
import * as state from '../state.js';
import * as entriesApi from '../api/entries.js';
import { describeError } from '../supabase.js';

/** "10:15 – 11:00" bei Zeitraum, sonst die Relativzeit ("vor 3 Min"). */
function entryTimeText(entry) {
  if (entry.started_at) {
    return `${formatTime(entry.started_at)} – ${formatTime(entry.occurred_at)}`;
  }
  return formatRelativeTime(entry.occurred_at);
}

function entryValueText(challenge, entry) {
  if (challenge.metric === 'binary') {
    return Number(entry.value) > 0 ? 'Geschafft ✅' : 'Fehlversuch ❌';
  }
  if (challenge.metric === 'duration') return formatDuration(entry.value);
  if (challenge.metric === 'checklist') {
    const item = state.checklistItemsFor(challenge.id).find((i) => i.id === entry.checklist_item_id);
    return item ? item.label : 'Checklisten-Punkt';
  }
  if (challenge.metric === 'hit_rate') {
    return `${formatNumber(entry.value)} / ${formatNumber(entry.attempts ?? 0)} Versuche`;
  }
  const unit = challenge.unit ? ` ${challenge.unit}` : '';
  return `${formatNumber(entry.value)}${unit}`;
}

export function entryListHtml(challenge) {
  const entries = [...state.entriesForChallenge(challenge.id)].sort((a, b) =>
    String(b.occurred_at).localeCompare(String(a.occurred_at))
  );
  if (!entries.length) {
    return '<p class="empty">Noch keine Einträge. Tippe auf +, um loszulegen.</p>';
  }

  return `
    <ul class="entry-list">
      ${entries
        .map((entry) => {
          const participant = state.participantById(entry.participant_id);
          return `
        <li class="entry" data-entry="${entry.id}">
          ${avatarHtml(participant, { size: 34 })}
          <div class="entry__body">
            <span class="entry__value">${escapeHtml(entryValueText(challenge, entry))}</span>
            <span class="entry__meta">
              ${escapeHtml(participant?.display_name ?? 'Unbekannt')} · ${escapeHtml(entryTimeText(entry))}
            </span>
            ${entry.note ? `<span class="entry__note">${escapeHtml(entry.note)}</span>` : ''}
            ${entry.photo_path ? '<button class="entry__photo-link" type="button" data-entry-photo>📷 Foto ansehen</button>' : ''}
          </div>
          <div class="entry__actions">
            ${['checklist', 'binary'].includes(challenge.metric) ? '' : '<button class="btn btn--icon" type="button" data-entry-edit aria-label="Bearbeiten">✎</button>'}
            <button class="btn btn--icon" type="button" data-entry-delete aria-label="Löschen">🗑</button>
          </div>
        </li>`;
        })
        .join('')}
    </ul>
  `;
}

/** Rendert die Liste in einen Container und hängt die Handler dran. */
export function renderEntryList(container, challenge) {
  container.innerHTML = entryListHtml(challenge);

  container.onclick = async (event) => {
    const row = event.target.closest('[data-entry]');
    if (!row) return;
    const entryId = row.dataset.entry;
    const entry = state.getState().entries.find((item) => item.id === entryId);
    if (!entry) return;

    if (event.target.closest('[data-entry-delete]')) {
      state.removeEntry(entryId);
      await entriesApi.deleteEntry(entryId);
      toast('Eintrag gelöscht.', {
        action: {
          label: 'Rückgängig',
          onClick: async () => {
            state.upsertEntry(entry);
            await entriesApi.saveEntry(entry);
          },
        },
        duration: 5000,
      });
      return;
    }

    if (event.target.closest('[data-entry-edit]')) {
      openEditSheet(challenge, entry);
      return;
    }

    if (event.target.closest('[data-entry-photo]')) {
      const url = await entriesApi.signedPhotoUrl(entry.photo_path);
      if (!url) {
        errorToast('Foto konnte nicht geladen werden.');
        return;
      }
      openSheet({
        title: 'Beweisfoto',
        body: `<img class="photo-full" src="${escapeHtml(url)}" alt="Beweisfoto" />`,
      });
    }
  };
}

function openEditSheet(challenge, entry) {
  const isDuration = challenge.metric === 'duration';
  openSheet({
    title: 'Eintrag bearbeiten',
    subtitle: challenge.title,
    body: `
      <label class="field">
        <span class="field__label">${isDuration ? 'Minuten' : escapeHtml(challenge.unit || 'Wert')}</span>
        <input class="input input--number input--hero" type="number" step="any" data-edit-value
               value="${isDuration ? Math.round((Number(entry.value) / 60) * 100) / 100 : Number(entry.value)}" />
      </label>
      ${
        challenge.metric === 'hit_rate'
          ? `<label class="field">
               <span class="field__label">Versuche</span>
               <input class="input input--number" type="number" min="0" data-edit-attempts value="${Number(entry.attempts ?? 0)}" />
             </label>`
          : ''
      }
      <label class="field">
        <span class="field__label">Notiz</span>
        <input class="input" type="text" data-edit-note value="${escapeHtml(entry.note ?? '')}" />
      </label>
    `,
    footer: '<button class="btn btn--accent btn--block btn--lg" type="button" data-edit-save>Speichern</button>',
    onMount(sheet, close) {
      sheet.querySelector('[data-edit-save]').addEventListener('click', async () => {
        const raw = Number(sheet.querySelector('[data-edit-value]').value) || 0;
        const value = isDuration ? Math.round(raw * 60) : raw;
        const attempts = sheet.querySelector('[data-edit-attempts]')
          ? Number(sheet.querySelector('[data-edit-attempts]').value) || 0
          : entry.attempts;
        const note = sheet.querySelector('[data-edit-note]').value.trim() || null;

        if (challenge.metric === 'hit_rate' && value > attempts) {
          errorToast('Es können nicht mehr Treffer als Versuche sein.');
          return;
        }

        const patch = { value, attempts, note };
        try {
          state.upsertEntry({ ...entry, ...patch });
          await entriesApi.updateEntry(entry.id, patch);
          close();
          toast('Gespeichert.', { variant: 'success' });
        } catch (error) {
          errorToast(describeError(error));
        }
      });
    },
  });
}
