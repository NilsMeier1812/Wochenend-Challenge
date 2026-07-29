import * as state from '../state.js';
import * as participantsApi from '../api/participants.js';
import { PARTICIPANT_COLORS, AVATAR_EMOJIS } from '../api/participants.js';
import { openSheet } from '../components/sheet.js';
import { toast, errorToast } from '../components/toast.js';
import { avatarHtml } from '../components/avatar.js';
import { escapeHtml } from '../lib/format.js';
import { once } from '../lib/dom.js';
import { describeError } from '../supabase.js';

export function render(container) {
  container.innerHTML = `
    <section class="view">
      <header class="detail__head">
        <a class="btn btn--icon" href="#/" aria-label="Zurück">←</a>
        <h1 class="detail__title">Teilnehmer</h1>
      </header>
      <div class="card">
        <ul class="participant-list" data-list></ul>
      </div>
      <button class="btn btn--accent btn--block btn--lg" type="button" data-add>+ Teilnehmer hinzufügen</button>
      <p class="hint">Wer du bist, merkt sich die App pro Gerät – damit Schnelleingaben vorbelegt sind.</p>
    </section>
  `;

  const list = container.querySelector('[data-list]');

  function renderList() {
    const { participants, meParticipantId } = state.getState();
    if (!participants.length) {
      list.innerHTML = '<li class="empty">Noch niemand dabei. Leg euch an!</li>';
      return;
    }
    list.innerHTML = participants
      .map((participant) => {
        const isMe = participant.id === meParticipantId;
        const entryCount = state.getState().entries.filter((e) => e.participant_id === participant.id).length;
        return `
        <li class="participant" data-participant="${participant.id}">
          ${avatarHtml(participant, { size: 42 })}
          <div class="participant__body">
            <strong>${escapeHtml(participant.display_name)}${isMe ? ' <span class="badge badge--me">Ich</span>' : ''}</strong>
            <small>${entryCount} ${entryCount === 1 ? 'Eintrag' : 'Einträge'}</small>
          </div>
          <div class="participant__actions">
            ${isMe ? '' : '<button class="btn btn--ghost btn--sm" type="button" data-claim>Das bin ich</button>'}
            <button class="btn btn--icon" type="button" data-edit aria-label="Bearbeiten">✎</button>
            <button class="btn btn--icon" type="button" data-delete aria-label="Löschen">🗑</button>
          </div>
        </li>`;
      })
      .join('');
  }

  renderList();

  container.addEventListener('click', async (event) => {
    if (event.target.closest('[data-add]')) {
      openParticipantSheet(null);
      return;
    }
    const row = event.target.closest('[data-participant]');
    if (!row) return;
    const participant = state.participantById(row.dataset.participant);
    if (!participant) return;

    if (event.target.closest('[data-claim]')) {
      try {
        await participantsApi.claimParticipant(state.getState().eventId, participant.id);
        state.setMe(participant.id);
        toast(`Alles klar, ${participant.display_name}.`, { variant: 'success' });
      } catch (error) {
        errorToast(describeError(error));
      }
      return;
    }
    if (event.target.closest('[data-edit]')) {
      openParticipantSheet(participant);
      return;
    }
    if (event.target.closest('[data-delete]')) {
      const entryCount = state.getState().entries.filter((e) => e.participant_id === participant.id).length;
      const question = entryCount
        ? `${participant.display_name} hat ${entryCount} Einträge. Beim Löschen verschwinden sie mit. Trotzdem löschen?`
        : `${participant.display_name} wirklich löschen?`;
      if (!confirm(question)) return;
      try {
        await participantsApi.deleteParticipant(participant.id);
        state.removeParticipant(participant.id);
        toast('Teilnehmer gelöscht.');
      } catch (error) {
        errorToast(describeError(error));
      }
    }
  });

  const off = [
    state.on('participants:changed', renderList),
    state.on('entries:changed', renderList),
  ];
  return () => off.forEach((fn) => fn());
}

/** Sheet zum Anlegen/Bearbeiten – auch aus dem Onboarding heraus nutzbar. */
export function openParticipantSheet(participant, onSaved) {
  const isNew = !participant;
  const used = new Set(state.getState().participants.map((p) => p.color));
  const defaultColor =
    participant?.color ?? PARTICIPANT_COLORS.find((color) => !used.has(color)) ?? PARTICIPANT_COLORS[0];
  let color = defaultColor;
  let emoji = participant?.avatar_emoji ?? null;

  openSheet({
    title: isNew ? 'Teilnehmer hinzufügen' : 'Teilnehmer bearbeiten',
    body: `
      <label class="field">
        <span class="field__label">Name</span>
        <input class="input input--hero-text" type="text" data-name maxlength="40"
               placeholder="Name" value="${escapeHtml(participant?.display_name ?? '')}" />
      </label>
      <div class="field">
        <span class="field__label">Farbe</span>
        <div class="swatches" data-colors>
          ${PARTICIPANT_COLORS.map(
            (value) => `
            <button type="button" class="swatch${value === color ? ' is-selected' : ''}"
                    data-color="${value}" style="--swatch:${value}" aria-label="Farbe ${value}"></button>`
          ).join('')}
        </div>
      </div>
      <div class="field">
        <span class="field__label">Avatar <small>optional</small></span>
        <div class="emoji-grid" data-emojis>
          ${AVATAR_EMOJIS.map(
            (value) => `
            <button type="button" class="emoji${value === emoji ? ' is-selected' : ''}" data-emoji="${value}">${value}</button>`
          ).join('')}
        </div>
      </div>
    `,
    footer: '<button class="btn btn--accent btn--block btn--lg" type="button" data-save>Speichern</button>',
    onMount(sheet, close) {
      sheet.querySelector('[data-colors]').addEventListener('click', (event) => {
        const button = event.target.closest('[data-color]');
        if (!button) return;
        color = button.dataset.color;
        sheet.querySelectorAll('[data-color]').forEach((el) => el.classList.toggle('is-selected', el === button));
      });
      sheet.querySelector('[data-emojis]').addEventListener('click', (event) => {
        const button = event.target.closest('[data-emoji]');
        if (!button) return;
        emoji = emoji === button.dataset.emoji ? null : button.dataset.emoji;
        sheet.querySelectorAll('[data-emoji]').forEach((el) =>
          el.classList.toggle('is-selected', el.dataset.emoji === emoji)
        );
      });

      const save = once(async () => {
        const name = sheet.querySelector('[data-name]').value.trim();
        if (!name) {
          errorToast('Bitte einen Namen eingeben.');
          return;
        }
        try {
          if (isNew) {
            const created = await participantsApi.createParticipant(state.getState().eventId, {
              displayName: name,
              color,
              avatarEmoji: emoji,
            });
            state.upsertParticipant(created);
            close();
            onSaved?.(created);
          } else {
            const updated = await participantsApi.updateParticipant(participant.id, {
              display_name: name,
              color,
              avatar_emoji: emoji,
            });
            state.upsertParticipant(updated);
            close();
            onSaved?.(updated);
          }
          toast('Gespeichert.', { variant: 'success' });
        } catch (error) {
          errorToast(describeError(error));
        }
      });

      sheet.querySelector('[data-save]').addEventListener('click', save);
      sheet.querySelector('[data-name]').focus({ preventScroll: true });
    },
  });
}
