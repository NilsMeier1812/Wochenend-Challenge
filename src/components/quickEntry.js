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
import { splitEvenly } from '../lib/split.js';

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
  const meId = state.getState().meParticipantId;
  const initial = meId && participants.some((p) => p.id === meId) ? meId : participants[0].id;

  // Mehrere Personen können denselben Eintrag gemeinsam erzeugen.
  const selected = new Set([initial]);
  // 'split'  = der Wert wird unter allen aufgeteilt (typisch: Teamziel)
  // 'each'   = jede Person bekommt den vollen Wert (typisch: Jeder-einzeln-Ziel)
  let shareMode = challenge.metric === 'per_person' ? 'each' : 'split';

  // Bei 'binary' ist ein Versuch ein Team-Ereignis: immer genau ein Entry.
  const isTeamEvent = challenge.metric === 'binary';

  const wasComplete = state.progressOf(challenge).isComplete;

  openSheet({
    title: challenge.title,
    subtitle: metric.title,
    body: `
      <div class="quick">
        ${participantChipsHtml(participants, selected)}
        <div data-share-mode hidden>${shareModeHtml(shareMode, challenge)}</div>
        <div class="quick__input" data-input-area>${inputAreaHtml(challenge)}</div>
        <details class="quick__details">
          <summary>Zeitraum, Notiz &amp; Foto</summary>
          <div class="field-row">
            <label class="field">
              <span class="field__label">Von <small>optional</small></span>
              <input class="input" type="time" data-time-from />
            </label>
            <label class="field">
              <span class="field__label">Bis <small>optional</small></span>
              <input class="input" type="time" data-time-to />
            </label>
          </div>
          <p class="hint" data-time-hint>Leer lassen = jetzt.</p>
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
      const shareModeBox = sheet.querySelector('[data-share-mode]');

      function renderShareMode() {
        // Nur sinnvoll, wenn wirklich mehrere Personen beteiligt sind.
        shareModeBox.hidden = isTeamEvent || selected.size < 2 || challenge.metric === 'checklist';
        shareModeBox.innerHTML = shareModeHtml(shareMode, challenge);
      }
      renderShareMode();

      sheet.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-participant]');
        if (chip) {
          const id = chip.dataset.participant;
          if (isTeamEvent) {
            // Ein Versuch gehört genau einer Person – reine Einfachauswahl.
            selected.clear();
            selected.add(id);
          } else if (selected.has(id)) {
            selected.delete(id);
          } else {
            selected.add(id);
          }
          sheet.querySelectorAll('[data-participant]').forEach((el) => {
            el.classList.toggle('is-selected', selected.has(el.dataset.participant));
            el.setAttribute('aria-pressed', String(selected.has(el.dataset.participant)));
          });
          renderShareMode();
          haptic(8);
          return;
        }

        const modeButton = event.target.closest('[data-share]');
        if (modeButton) {
          shareMode = modeButton.dataset.share;
          renderShareMode();
          haptic(8);
        }
      });

      const save = once(async () => {
        if (!selected.size) {
          errorToast('Wähle mindestens eine Person aus.');
          return;
        }

        const payload = controller.read();
        if (payload.error) {
          errorToast(payload.error);
          return;
        }

        const timespan = readTimespan(sheet);
        if (timespan.error) {
          errorToast(timespan.error);
          return;
        }

        const people = participants.filter((p) => selected.has(p.id)).map((p) => p.id);

        // 'binary' ändert zusätzlich den Status der Challenge.
        if (challenge.metric === 'binary' && payload.status) {
          try {
            const updated = await challengesApi.updateChallenge(challenge.id, { status: payload.status });
            state.upsertChallenge(updated);
          } catch (error) {
            errorToast(describeError(error));
            return;
          }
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
          // Wer bekommt diesen Eintrag? Bei Team-Ereignissen und Checklisten
          // genau eine Person, sonst alle ausgewählten.
          const targets = isTeamEvent || item.checklistItemId ? [people[0]] : people;
          const values =
            shareMode === 'split' && targets.length > 1
              ? splitEvenly(Number(item.value) || 0, targets.length)
              : targets.map(() => Number(item.value) || 0);
          const attemptValues =
            item.attempts === null || item.attempts === undefined
              ? targets.map(() => null)
              : shareMode === 'split' && targets.length > 1
                ? splitEvenly(Number(item.attempts) || 0, targets.length)
                : targets.map(() => Number(item.attempts) || 0);

          targets.forEach((participantId, index) => {
            const entry = entriesApi.buildEntry({
              challengeId: challenge.id,
              participantId,
              value: values[index],
              attempts: attemptValues[index],
              checklistItemId: item.checklistItemId ?? null,
              note,
              photoPath,
              startedAt: timespan.startedAt,
              occurredAt: timespan.occurredAt,
              createdBy: state.getState().userId,
            });
            state.upsertEntry(entry); // optimistisch
            created.push(entry);
          });
        }

        for (const entry of created) await entriesApi.saveEntry(entry);

        for (const entryId of payload.removeEntryIds ?? []) {
          const existing = state.getState().entries.find((e) => e.id === entryId);
          if (existing) removed.push(existing);
          state.removeEntry(entryId);
          await entriesApi.deleteEntry(entryId);
        }

        close();

        const nowComplete = state.progressOf(state.challengeById(challenge.id)).isComplete;
        if (nowComplete && !wasComplete) celebrate();

        const previousStatus = challenge.status;
        toast(summaryText(challenge, payload, created.length), {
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
              if (challenge.metric === 'binary' && payload.status) {
                try {
                  const reverted = await challengesApi.updateChallenge(challenge.id, {
                    status: previousStatus,
                  });
                  state.upsertChallenge(reverted);
                } catch (error) {
                  console.warn('Status konnte nicht zurückgesetzt werden', error);
                }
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

function summaryText(challenge, payload, entryCount) {
  if (challenge.metric === 'binary') {
    if (payload.status === 'completed') return 'Geschafft! 🎉';
    return 'Fehlversuch notiert.';
  }
  if (challenge.metric === 'checklist') {
    const added = payload.entries.length;
    const gone = payload.removeEntryIds?.length ?? 0;
    return `Checkliste aktualisiert (+${added}${gone ? `, -${gone}` : ''})`;
  }
  const total = payload.entries.reduce((acc, item) => acc + Number(item.value || 0), 0);
  const suffix = entryCount > 1 ? ` · auf ${entryCount} Personen` : '';
  if (challenge.metric === 'duration') return `${formatDuration(total)} gespeichert${suffix}`;
  if (challenge.metric === 'hit_rate') {
    const attempts = payload.entries.reduce((acc, item) => acc + Number(item.attempts || 0), 0);
    return `+${formatNumber(total)} Treffer bei ${formatNumber(attempts)} Versuchen${suffix}`;
  }
  return `+${formatNumber(total)} ${challenge.unit ?? ''}${suffix}`.trim();
}

/* --------------------------------------------------------------------------
 * Zeitraum
 * -------------------------------------------------------------------------- */

/** "10:15" + "11:00" -> ISO-Zeitstempel von heute. Über Mitternacht wird erkannt. */
function readTimespan(sheet) {
  const from = sheet.querySelector('[data-time-from]')?.value ?? '';
  const to = sheet.querySelector('[data-time-to]')?.value ?? '';
  const now = new Date();

  const at = (value) => {
    const [hours, minutes] = value.split(':').map(Number);
    const date = new Date(now);
    date.setHours(hours, minutes, 0, 0);
    return date;
  };

  if (!from && !to) return { startedAt: null, occurredAt: null };

  if (from && !to) {
    const start = at(from);
    if (start > now) start.setDate(start.getDate() - 1);
    return { startedAt: start.toISOString(), occurredAt: now.toISOString() };
  }

  if (!from && to) {
    const end = at(to);
    if (end > now) end.setDate(end.getDate() - 1);
    return { startedAt: null, occurredAt: end.toISOString() };
  }

  const start = at(from);
  const end = at(to);
  // Bis-Zeit vor Von-Zeit heißt: der Zeitraum lief über Mitternacht.
  if (end < start) end.setDate(end.getDate() + 1);
  return { startedAt: start.toISOString(), occurredAt: end.toISOString() };
}

/* --------------------------------------------------------------------------
 * Teilnehmer-Chips und Verteilung
 * -------------------------------------------------------------------------- */

function participantChipsHtml(participants, selected) {
  return `
    <div class="chips chips--scroll" role="group" aria-label="Wer war beteiligt?">
      ${participants
        .map(
          (participant) => `
        <button type="button" class="chip chip--participant${selected.has(participant.id) ? ' is-selected' : ''}"
                data-participant="${participant.id}" aria-pressed="${selected.has(participant.id)}"
                style="--chip-color:${escapeHtml(participant.color || '#888')}">
          ${avatarHtml(participant, { size: 24, ring: false })}
          <span>${escapeHtml(participant.display_name)}</span>
        </button>`
        )
        .join('')}
    </div>
  `;
}

function shareModeHtml(mode, challenge) {
  const unit = challenge.unit ? escapeHtml(challenge.unit) : 'Wert';
  return `
    <div class="segmented" role="group" aria-label="Wie wird der Wert verteilt?">
      <button type="button" class="seg${mode === 'split' ? ' is-selected' : ''}" data-share="split">
        Aufteilen
      </button>
      <button type="button" class="seg${mode === 'each' ? ' is-selected' : ''}" data-share="each">
        Jedem voll
      </button>
    </div>
    <p class="hint">${
      mode === 'split'
        ? `Der eingegebene ${unit}-Wert wird gleichmäßig auf die Ausgewählten verteilt.`
        : `Jede ausgewählte Person bekommt den vollen ${unit}-Wert gutgeschrieben.`
    }</p>
  `;
}

/* --------------------------------------------------------------------------
 * Metrik-spezifische Eingabe
 * -------------------------------------------------------------------------- */

function inputAreaHtml(challenge) {
  switch (challenge.metric) {
    case 'hit_rate':
      return `
        <div class="segmented">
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
        <p class="hint">Alternativ unten einfach „Von" und „Bis" eintragen – daraus wird die Dauer berechnet.</p>
      `;

    case 'binary':
      return `
        <div class="binary-buttons">
          <button type="button" class="btn btn--accent btn--lg btn--block" data-binary="completed">
            Geschafft ✅
          </button>
          <button type="button" class="btn btn--danger btn--lg btn--block" data-binary="attempt">
            Nicht geschafft – Versuch zählen ❌
          </button>
        </div>
        <p class="hint" data-binary-hint>
          Jeder Fehlversuch wird mitgezählt. Am Ende steht da, im wievielten Anlauf es geklappt hat.
        </p>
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

    // Stoppuhr (duration) – füllt beim Start/Stop auch die Zeitfelder.
    const display = sheet.querySelector('[data-stopwatch-display]');
    if (display) {
      const timeValue = (date) =>
        `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const render = () => {
        const seconds = stopwatch.elapsed + (stopwatch.running ? (Date.now() - stopwatch.startedAt) / 1000 : 0);
        display.textContent = formatDuration(seconds);
      };
      const toggleButton = sheet.querySelector('[data-stopwatch-toggle]');
      toggleButton?.addEventListener('click', () => {
        const fromField = sheet.querySelector('[data-time-from]');
        const toField = sheet.querySelector('[data-time-to]');
        if (stopwatch.running) {
          stopwatch.elapsed += (Date.now() - stopwatch.startedAt) / 1000;
          stopwatch.running = false;
          clearInterval(stopwatch.timer);
          toggleButton.textContent = 'Weiter';
          if (toField) toField.value = timeValue(new Date());
        } else {
          stopwatch.running = true;
          stopwatch.startedAt = Date.now();
          stopwatch.timer = setInterval(render, 200);
          toggleButton.textContent = 'Stop';
          if (fromField && !fromField.value) fromField.value = timeValue(new Date());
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
            binaryChoice === 'completed'
              ? 'Wird als geschafft gespeichert – der Versuch zählt mit.'
              : 'Wird als Fehlversuch gezählt, die Challenge bleibt offen.';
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
        let seconds =
          stopwatch.elapsed +
          (stopwatch.running ? (Date.now() - stopwatch.startedAt) / 1000 : 0) +
          manual * 60;

        // Ohne Stoppuhr und ohne manuelle Eingabe zählt der Zeitraum Von–Bis.
        if (seconds <= 0) {
          const span = readTimespan(sheet);
          if (!span.error && span.startedAt) {
            seconds = (new Date(span.occurredAt) - new Date(span.startedAt)) / 1000;
          }
        }
        if (seconds <= 0) return { error: 'Keine Zeit erfasst.' };
        return { entries: [{ value: Math.round(seconds) }] };
      }

      case 'binary': {
        if (!binaryChoice) return { error: 'Bitte „Geschafft" oder „Nicht geschafft" wählen.' };
        // Beide Fälle erzeugen einen Versuchs-Eintrag; nur „geschafft" setzt
        // zusätzlich den Status der Challenge.
        return {
          entries: [{ value: binaryChoice === 'completed' ? 1 : 0 }],
          status: binaryChoice === 'completed' ? 'completed' : null,
        };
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
