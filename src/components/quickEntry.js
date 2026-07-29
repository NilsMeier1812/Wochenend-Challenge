import { openSheet } from './sheet.js';
import { toast, errorToast } from './toast.js';
import { avatarHtml } from './avatar.js';
import { escapeHtml, formatDuration, formatNumber } from '../lib/format.js';
import { METRICS } from '../lib/metrics.js';
import { haptic, once } from '../lib/dom.js';
import { celebrate } from '../lib/confetti.js';
import * as state from '../state.js';
import * as entriesApi from '../api/entries.js';
import * as challengesApi from '../api/challenges.js';
import { describeError } from '../supabase.js';

const QUICK_STEPS = [1, 5, 10, 25];

/** Öffnet das Quick-Entry Bottom Sheet für eine Challenge. */
export function openQuickEntry(challengeId) {
  const challenge = state.challengeById(challengeId);
  if (!challenge) return;

  const participants = state.getState().participants;
  if (!participants.length) {
    errorToast('Lege zuerst Teilnehmer an.');
    location.hash = '#/participants';
    return;
  }

  const metric = METRICS[challenge.metric] ?? METRICS.cumulative;
  let selectedParticipant =
    state.getState().meParticipantId && participants.some((p) => p.id === state.getState().meParticipantId)
      ? state.getState().meParticipantId
      : participants[0].id;

  const wasComplete = state.progressOf(challenge).isComplete;

  openSheet({
    title: challenge.title,
    subtitle: metric.title,
    body: `
      <div class="quick">
        ${participantChipsHtml(participants, selectedParticipant)}
        <div class="quick__input" data-input-area>${inputAreaHtml(challenge)}</div>
        <details class="quick__details">
          <summary>Notiz &amp; Foto</summary>
          <label class="field">
            <span class="field__label">Notiz</span>
            <input class="input" type="text" data-note placeholder="z. B. am Korb hinterm Haus" />
          </label>
          <label class="field">
            <span class="field__label">Beweisfoto</span>
            <input class="input" type="file" accept="image/*" capture="environment" data-photo />
          </label>
        </details>
      </div>
    `,
    footer: `
      <button class="btn btn--accent btn--block btn--lg" type="button" data-save>Speichern</button>
    `,
    onMount(sheet, close) {
      const controller = createInputController(challenge, sheet);

      sheet.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-participant]');
        if (chip) {
          selectedParticipant = chip.dataset.participant;
          sheet.querySelectorAll('[data-participant]').forEach((el) => {
            el.classList.toggle('is-selected', el.dataset.participant === selectedParticipant);
          });
          haptic(8);
        }
      });

      const save = once(async () => {
        const payload = controller.read();
        if (payload.error) {
          errorToast(payload.error);
          return;
        }

        // Binary läuft über den Challenge-Status, nicht über Entries.
        if (challenge.metric === 'binary') {
          try {
            const updated = await challengesApi.updateChallenge(challenge.id, { status: payload.status });
            state.upsertChallenge(updated);
            close();
            if (payload.status === 'completed') celebrate();
            toast(payload.status === 'completed' ? 'Geschafft! 🎉' : 'Als gescheitert markiert.', {
              variant: payload.status === 'completed' ? 'success' : 'info',
            });
          } catch (error) {
            errorToast(describeError(error));
          }
          return;
        }

        const note = sheet.querySelector('[data-note]')?.value.trim() || null;
        const photoInput = sheet.querySelector('[data-photo]');
        let photoPath = null;
        if (photoInput?.files?.length) {
          try {
            photoPath = await entriesApi.uploadPhoto(photoInput.files[0], {
              eventId: state.getState().eventId,
              challengeId: challenge.id,
            });
          } catch (error) {
            console.warn('Foto-Upload fehlgeschlagen', error);
            toast('Foto konnte nicht hochgeladen werden – Eintrag wird trotzdem gespeichert.', {
              variant: 'error',
            });
          }
        }

        const created = [];
        const removed = [];

        for (const item of payload.entries) {
          const entry = entriesApi.buildEntry({
            challengeId: challenge.id,
            participantId: selectedParticipant,
            value: item.value,
            attempts: item.attempts ?? null,
            checklistItemId: item.checklistItemId ?? null,
            note,
            photoPath,
            createdBy: state.getState().userId,
          });
          state.upsertEntry(entry); // optimistisch
          await entriesApi.saveEntry(entry);
          created.push(entry);
        }

        for (const entryId of payload.removeEntryIds ?? []) {
          const existing = state.getState().entries.find((e) => e.id === entryId);
          if (existing) removed.push(existing);
          state.removeEntry(entryId);
          await entriesApi.deleteEntry(entryId);
        }

        close();

        const nowComplete = state.progressOf(state.challengeById(challenge.id)).isComplete;
        if (nowComplete && !wasComplete) celebrate();

        toast(summaryText(challenge, payload), {
          variant: 'success',
          duration: 5000,
          action: {
            label: 'Rückgängig',
            onClick: async () => {
              for (const entry of created) {
                state.removeEntry(entry.id);
                await entriesApi.deleteEntry(entry.id);
              }
              for (const entry of removed) {
                state.upsertEntry(entry);
                await entriesApi.saveEntry(entry);
              }
              toast('Rückgängig gemacht.');
            },
          },
        });
      });

      sheet.querySelector('[data-save]')?.addEventListener('click', save);
      controller.mount();
    },
  });
}

function summaryText(challenge, payload) {
  if (challenge.metric === 'checklist') {
    const added = payload.entries.length;
    const gone = payload.removeEntryIds?.length ?? 0;
    return `Checkliste aktualisiert (+${added}${gone ? `, -${gone}` : ''})`;
  }
  const total = payload.entries.reduce((acc, item) => acc + Number(item.value || 0), 0);
  if (challenge.metric === 'duration') return `${formatDuration(total)} gespeichert`;
  if (challenge.metric === 'hit_rate') {
    const attempts = payload.entries.reduce((acc, item) => acc + Number(item.attempts || 0), 0);
    return `+${formatNumber(total)} Treffer bei ${formatNumber(attempts)} Versuchen`;
  }
  return `+${formatNumber(total)} ${challenge.unit ?? ''}`.trim();
}

/* --------------------------------------------------------------------------
 * Teilnehmer-Chips
 * -------------------------------------------------------------------------- */

function participantChipsHtml(participants, selectedId) {
  return `
    <div class="chips chips--scroll" role="group" aria-label="Wer war das?">
      ${participants
        .map(
          (participant) => `
        <button type="button" class="chip chip--participant${participant.id === selectedId ? ' is-selected' : ''}"
                data-participant="${participant.id}"
                style="--chip-color:${escapeHtml(participant.color || '#888')}">
          ${avatarHtml(participant, { size: 24, ring: false })}
          <span>${escapeHtml(participant.display_name)}</span>
        </button>`
        )
        .join('')}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * Metrik-spezifische Eingabe
 * -------------------------------------------------------------------------- */

function inputAreaHtml(challenge) {
  switch (challenge.metric) {
    case 'hit_rate':
      return `
        <div class="tally-toggle">
          <button type="button" class="seg is-selected" data-mode="counter">Zähler</button>
          <button type="button" class="seg" data-mode="tally">Tally-Modus</button>
        </div>
        <div data-mode-panel="counter">
          <div class="counter-grid">
            ${counterHtml('hits', 'Treffer', 0)}
            ${counterHtml('attempts', 'Versuche', 0)}
          </div>
        </div>
        <div data-mode-panel="tally" hidden>
          <div class="tally" data-tally>
            <div class="tally__numbers">
              <span><strong data-tally-hits>0</strong><small>Treffer</small></span>
              <span><strong data-tally-attempts>0</strong><small>Versuche</small></span>
            </div>
            <p class="tally__hint">Tippen = Versuch · Gedrückt halten oder nach oben wischen = Treffer</p>
          </div>
          <button type="button" class="btn btn--ghost btn--block" data-tally-reset>Zurücksetzen</button>
        </div>
      `;

    case 'duration':
      return `
        <div class="stopwatch">
          <div class="stopwatch__display" data-stopwatch-display>00:00</div>
          <div class="stopwatch__buttons">
            <button type="button" class="btn btn--accent btn--lg" data-stopwatch-toggle>Start</button>
            <button type="button" class="btn btn--ghost btn--lg" data-stopwatch-reset>Reset</button>
          </div>
        </div>
        <label class="field">
          <span class="field__label">oder manuell (Minuten)</span>
          <input class="input input--number" type="number" inputmode="decimal" min="0" step="0.5"
                 data-manual-minutes placeholder="0" />
        </label>
      `;

    case 'binary':
      return `
        <div class="binary-buttons">
          <button type="button" class="btn btn--accent btn--lg btn--block" data-binary="completed">Geschafft ✅</button>
          <button type="button" class="btn btn--danger btn--lg btn--block" data-binary="failed">Gescheitert ❌</button>
        </div>
        <p class="hint" data-binary-hint>Wähle einen Status und tippe auf Speichern.</p>
      `;

    case 'checklist': {
      const items = state.checklistItemsFor(challenge.id);
      if (!items.length) {
        return '<p class="hint">Diese Checkliste hat noch keine Punkte. Bearbeite die Challenge, um welche anzulegen.</p>';
      }
      const entries = state.entriesForChallenge(challenge.id);
      const doneBy = new Map(entries.filter((e) => e.checklist_item_id).map((e) => [e.checklist_item_id, e]));
      return `
        <ul class="checklist">
          ${items
            .map((item) => {
              const entry = doneBy.get(item.id);
              const participant = entry ? state.participantById(entry.participant_id) : null;
              return `
              <li>
                <label class="checkline">
                  <input type="checkbox" data-checklist-item="${item.id}" ${entry ? 'checked' : ''}
                         data-entry-id="${entry?.id ?? ''}" />
                  <span class="checkline__label">${escapeHtml(item.label)}</span>
                  ${participant ? avatarHtml(participant, { size: 22, ring: false }) : ''}
                </label>
              </li>`;
            })
            .join('')}
        </ul>
      `;
    }

    case 'streak':
      return `
        <label class="field">
          <span class="field__label">Erreichte Serienlänge</span>
          <input class="input input--number input--hero" type="number" inputmode="numeric" min="0"
                 data-value placeholder="0" />
        </label>
        ${quickStepsHtml()}
        <p class="hint">Es zählt die längste Serie – nicht die Summe aller Versuche.</p>
      `;

    case 'per_person':
    case 'cumulative':
    default:
      return `
        <label class="field">
          <span class="field__label">${escapeHtml(challenge.unit || 'Wert')}</span>
          <input class="input input--number input--hero" type="number" inputmode="decimal" step="any" min="0"
                 data-value placeholder="0" />
        </label>
        ${quickStepsHtml()}
      `;
  }
}

function quickStepsHtml() {
  return `
    <div class="quick-steps">
      ${QUICK_STEPS.map((step) => `<button type="button" class="btn btn--step" data-step="${step}">+${step}</button>`).join('')}
      <button type="button" class="btn btn--step btn--step-clear" data-step-clear>C</button>
    </div>
  `;
}

function counterHtml(key, label, initial) {
  return `
    <div class="counter" data-counter="${key}">
      <span class="counter__label">${escapeHtml(label)}</span>
      <div class="counter__row">
        <button type="button" class="btn btn--round btn--ghost" data-counter-dec aria-label="${escapeHtml(label)} weniger">−</button>
        <input class="input input--number counter__value" type="number" inputmode="numeric" min="0"
               value="${initial}" data-counter-value />
        <button type="button" class="btn btn--round btn--accent" data-counter-inc aria-label="${escapeHtml(label)} mehr">+</button>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * Verhalten der Eingabefelder
 * -------------------------------------------------------------------------- */

function createInputController(challenge, sheet) {
  const metric = challenge.metric;

  const numberInput = () => sheet.querySelector('[data-value]');
  const counterValue = (key) =>
    Number(sheet.querySelector(`[data-counter="${key}"] [data-counter-value]`)?.value ?? 0) || 0;
  const setCounter = (key, value) => {
    const input = sheet.querySelector(`[data-counter="${key}"] [data-counter-value]`);
    if (input) input.value = String(Math.max(0, value));
  };

  let tally = { hits: 0, attempts: 0 };
  let mode = 'counter';
  let stopwatch = { running: false, elapsed: 0, startedAt: 0, timer: null };
  let binaryChoice = null;

  function mount() {
    // Zahlenfeld + Schnellwahl
    sheet.querySelectorAll('[data-step]').forEach((button) => {
      button.addEventListener('click', () => {
        const input = numberInput();
        if (!input) return;
        input.value = String((Number(input.value) || 0) + Number(button.dataset.step));
        haptic(8);
      });
    });
    sheet.querySelector('[data-step-clear]')?.addEventListener('click', () => {
      const input = numberInput();
      if (input) input.value = '';
    });

    // Zähler (hit_rate)
    sheet.querySelectorAll('[data-counter]').forEach((counter) => {
      const key = counter.dataset.counter;
      counter.querySelector('[data-counter-inc]')?.addEventListener('click', () => {
        setCounter(key, counterValue(key) + 1);
        if (key === 'hits') setCounter('attempts', Math.max(counterValue('attempts'), counterValue('hits')));
        haptic(10);
      });
      counter.querySelector('[data-counter-dec]')?.addEventListener('click', () => {
        setCounter(key, counterValue(key) - 1);
        haptic(6);
      });
    });

    // Modus-Umschalter Zähler / Tally
    sheet.querySelectorAll('[data-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        mode = button.dataset.mode;
        sheet.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('is-selected', b === button));
        sheet.querySelectorAll('[data-mode-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.modePanel !== mode;
        });
      });
    });

    // Tally-Fläche: Tap = Versuch, Halten/Swipe hoch = Treffer
    const tallyArea = sheet.querySelector('[data-tally]');
    if (tallyArea) {
      let downAt = 0;
      let downY = 0;
      let holdTimer = null;
      let counted = false;

      const renderTally = () => {
        sheet.querySelector('[data-tally-hits]').textContent = String(tally.hits);
        sheet.querySelector('[data-tally-attempts]').textContent = String(tally.attempts);
      };

      const registerHit = () => {
        if (counted) return;
        counted = true;
        tally.hits += 1;
        tally.attempts += 1;
        renderTally();
        tallyArea.classList.add('is-hit');
        setTimeout(() => tallyArea.classList.remove('is-hit'), 180);
        haptic([12, 30, 12]);
      };

      const registerMiss = () => {
        if (counted) return;
        counted = true;
        tally.attempts += 1;
        renderTally();
        tallyArea.classList.add('is-tap');
        setTimeout(() => tallyArea.classList.remove('is-tap'), 120);
        haptic(10);
      };

      tallyArea.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        downAt = Date.now();
        downY = event.clientY;
        counted = false;
        holdTimer = setTimeout(registerHit, 400);
      });
      tallyArea.addEventListener('pointermove', (event) => {
        if (!downAt) return;
        if (downY - event.clientY > 45) {
          clearTimeout(holdTimer);
          registerHit();
        }
      });
      const finish = () => {
        clearTimeout(holdTimer);
        if (downAt && !counted) registerMiss();
        downAt = 0;
      };
      tallyArea.addEventListener('pointerup', finish);
      tallyArea.addEventListener('pointercancel', finish);
      tallyArea.addEventListener('pointerleave', finish);

      sheet.querySelector('[data-tally-reset]')?.addEventListener('click', () => {
        tally = { hits: 0, attempts: 0 };
        renderTally();
      });
    }

    // Stoppuhr (duration)
    const display = sheet.querySelector('[data-stopwatch-display]');
    if (display) {
      const render = () => {
        const seconds = stopwatch.elapsed + (stopwatch.running ? (Date.now() - stopwatch.startedAt) / 1000 : 0);
        display.textContent = formatDuration(seconds);
      };
      const toggleButton = sheet.querySelector('[data-stopwatch-toggle]');
      toggleButton?.addEventListener('click', () => {
        if (stopwatch.running) {
          stopwatch.elapsed += (Date.now() - stopwatch.startedAt) / 1000;
          stopwatch.running = false;
          clearInterval(stopwatch.timer);
          toggleButton.textContent = 'Weiter';
        } else {
          stopwatch.running = true;
          stopwatch.startedAt = Date.now();
          stopwatch.timer = setInterval(render, 200);
          toggleButton.textContent = 'Stop';
        }
        haptic(12);
        render();
      });
      sheet.querySelector('[data-stopwatch-reset]')?.addEventListener('click', () => {
        clearInterval(stopwatch.timer);
        stopwatch = { running: false, elapsed: 0, startedAt: 0, timer: null };
        if (toggleButton) toggleButton.textContent = 'Start';
        render();
      });
    }

    // Binary
    sheet.querySelectorAll('[data-binary]').forEach((button) => {
      button.addEventListener('click', () => {
        binaryChoice = button.dataset.binary;
        sheet.querySelectorAll('[data-binary]').forEach((b) => b.classList.toggle('is-selected', b === button));
        const hint = sheet.querySelector('[data-binary-hint]');
        if (hint) {
          hint.textContent =
            binaryChoice === 'completed' ? 'Als geschafft speichern.' : 'Als gescheitert speichern.';
        }
      });
    });

    numberInput()?.focus({ preventScroll: true });
  }

  function read() {
    switch (metric) {
      case 'hit_rate': {
        const hits = mode === 'tally' ? tally.hits : counterValue('hits');
        const attempts = mode === 'tally' ? tally.attempts : counterValue('attempts');
        if (hits === 0 && attempts === 0) return { error: 'Nichts zu speichern.' };
        if (hits > attempts) return { error: 'Es können nicht mehr Treffer als Versuche sein.' };
        return { entries: [{ value: hits, attempts }] };
      }

      case 'duration': {
        const manual = Number(sheet.querySelector('[data-manual-minutes]')?.value ?? 0) || 0;
        const seconds =
          stopwatch.elapsed +
          (stopwatch.running ? (Date.now() - stopwatch.startedAt) / 1000 : 0) +
          manual * 60;
        if (seconds <= 0) return { error: 'Keine Zeit erfasst.' };
        return { entries: [{ value: Math.round(seconds) }] };
      }

      case 'binary': {
        if (!binaryChoice) return { error: 'Bitte Geschafft oder Gescheitert wählen.' };
        return { entries: [], status: binaryChoice };
      }

      case 'checklist': {
        const entries = [];
        const removeEntryIds = [];
        sheet.querySelectorAll('[data-checklist-item]').forEach((box) => {
          const hadEntry = Boolean(box.dataset.entryId);
          if (box.checked && !hadEntry) {
            entries.push({ value: 1, checklistItemId: box.dataset.checklistItem });
          } else if (!box.checked && hadEntry) {
            removeEntryIds.push(box.dataset.entryId);
          }
        });
        if (!entries.length && !removeEntryIds.length) return { error: 'Nichts geändert.' };
        return { entries, removeEntryIds };
      }

      default: {
        const value = Number(numberInput()?.value ?? 0);
        if (!value || value <= 0) return { error: 'Bitte einen Wert eingeben.' };
        return { entries: [{ value }] };
      }
    }
  }

  return { mount, read };
}
