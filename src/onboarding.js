import { isConfigured, describeError } from './supabase.js';
import { ensureSession, setStoredEventId, setStoredParticipantId, getStoredEventId } from './auth.js';
import * as eventsApi from './api/events.js';
import * as participantsApi from './api/participants.js';
import * as state from './state.js';
import { openParticipantSheet } from './views/participants.js';
import { avatarHtml } from './components/avatar.js';
import { errorToast, toast } from './components/toast.js';
import { escapeHtml, formatDateTime } from './lib/format.js';
import { once } from './lib/dom.js';
import { APP_URL } from './lib/routes.js';
import { registerServiceWorker } from './lib/pwa.js';
import { initAnalytics } from './lib/analytics.js';

const root = document.getElementById('onboarding');

function setView(html) {
  root.innerHTML = html;
}

function configError() {
  setView(`
    <section class="onboarding__card card">
      <h1 class="onboarding__title">Fast fertig</h1>
      <p>Diese App braucht noch ihre Supabase-Zugangsdaten.</p>
      <ol class="setup-list">
        <li>Supabase-Projekt anlegen</li>
        <li><code>supabase/migrations/0001_init.sql</code> und <code>0002_storage.sql</code> ausführen</li>
        <li>Auth → Providers → <strong>Anonymous sign-ins</strong> aktivieren</li>
        <li><code>VITE_SUPABASE_URL</code> und <code>VITE_SUPABASE_ANON_KEY</code> setzen
            (lokal in <code>.env.local</code>, in Vercel als Environment Variables)</li>
      </ol>
      <p class="hint">Details stehen in der README.</p>
    </section>
  `);
}

async function start() {
  registerServiceWorker();
  initAnalytics();

  if (!isConfigured) {
    configError();
    return;
  }

  try {
    await ensureSession();
  } catch (error) {
    setView(`
      <section class="onboarding__card card">
        <h1 class="onboarding__title">Anmeldung fehlgeschlagen</h1>
        <p>${escapeHtml(describeError(error))}</p>
        <button class="btn btn--accent btn--block" type="button" onclick="location.reload()">Nochmal versuchen</button>
      </section>
    `);
    return;
  }

  let events = [];
  try {
    events = await eventsApi.myEvents();
  } catch (error) {
    console.warn('Bisherige Events konnten nicht geladen werden', error);
  }

  renderHome(events);
}

function renderHome(events) {
  const lastEventId = getStoredEventId();
  setView(`
    <section class="onboarding__hero">
      <span class="onboarding__logo" aria-hidden="true">🏆</span>
      <h1 class="onboarding__title">Teamchallenge</h1>
      <p class="onboarding__claim">Ein Wochenende, ein Team, ein gemeinsames Ziel.</p>
    </section>

    <section class="onboarding__actions">
      <button class="btn btn--accent btn--block btn--lg" type="button" data-create>Event erstellen</button>
      <button class="btn btn--ghost btn--block btn--lg" type="button" data-join>Event beitreten</button>
    </section>

    ${
      events.length
        ? `<section class="onboarding__recent card">
            <h2 class="section-title">Zuletzt dabei</h2>
            <ul class="event-list">
              ${events
                .map(
                  (event) => `
                <li>
                  <button class="event-row${event.id === lastEventId ? ' is-current' : ''}" type="button"
                          data-open-event="${event.id}">
                    <span class="event-row__body">
                      <strong>${escapeHtml(event.name)}</strong>
                      <small>Code ${escapeHtml(event.join_code)}${
                        event.ends_at ? ` · bis ${escapeHtml(formatDateTime(event.ends_at))}` : ''
                      }</small>
                    </span>
                    <span aria-hidden="true">→</span>
                  </button>
                </li>`
                )
                .join('')}
            </ul>
          </section>`
        : ''
    }
  `);

  root.querySelector('[data-create]').addEventListener('click', renderCreate);
  root.querySelector('[data-join]').addEventListener('click', renderJoin);
  root.querySelectorAll('[data-open-event]').forEach((button) => {
    button.addEventListener('click', () => enterEvent(button.dataset.openEvent));
  });
}

function renderCreate() {
  setView(`
    <section class="onboarding__card card">
      <div class="onboarding__head">
        <button class="btn btn--icon onboarding__back" type="button" data-back aria-label="Zurück">←</button>
        <h1 class="onboarding__title">Neues Event</h1>
      </div>
      <form data-form>
        <label class="field">
          <span class="field__label">Wie heißt euer Wochenende?</span>
          <input class="input input--hero-text" type="text" name="name" maxlength="60" required
                 placeholder="Bolzplatz-Bootcamp" autocomplete="off" />
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field__label">Start <small>optional</small></span>
            <input class="input" type="datetime-local" name="starts" />
          </label>
          <label class="field">
            <span class="field__label">Ende <small>optional</small></span>
            <input class="input" type="datetime-local" name="ends" />
          </label>
        </div>
        <button class="btn btn--accent btn--block btn--lg" type="submit">Event erstellen</button>
      </form>
    </section>
  `);

  root.querySelector('[data-back]').addEventListener('click', () => start());

  const form = root.querySelector('[data-form]');
  form.addEventListener(
    'submit',
    once(async (event) => {
      event.preventDefault();
      const name = form.elements.name.value.trim();
      if (!name) {
        errorToast('Bitte einen Namen eingeben.');
        return;
      }
      const startsRaw = form.elements.starts.value;
      const endsRaw = form.elements.ends.value;
      try {
        const created = await eventsApi.createEvent({
          name,
          startsAt: startsRaw ? new Date(startsRaw).toISOString() : null,
          endsAt: endsRaw ? new Date(endsRaw).toISOString() : null,
        });
        renderCodeReveal(created);
      } catch (error) {
        errorToast(describeError(error));
      }
    })
  );

  form.elements.name.focus();
}

function renderCodeReveal(event) {
  setView(`
    <section class="onboarding__card card card--center">
      <h1 class="onboarding__title">${escapeHtml(event.name)}</h1>
      <p>Mit diesem Code kommen die anderen rein:</p>
      <div class="join-code join-code--display">${escapeHtml(event.join_code)}</div>
      <button class="btn btn--ghost btn--block" type="button" data-share>Code teilen</button>
      <button class="btn btn--accent btn--block btn--lg" type="button" data-continue>Weiter</button>
    </section>
  `);

  root.querySelector('[data-share]').addEventListener('click', async () => {
    const text = `Mach mit bei "${event.name}"! Code: ${event.join_code} – ${location.origin}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Teamchallenge', text });
      } else {
        await navigator.clipboard.writeText(text);
        toast('In die Zwischenablage kopiert.', { variant: 'success' });
      }
    } catch {
      /* Abbruch durch den Nutzer ist kein Fehler */
    }
  });

  root.querySelector('[data-continue]').addEventListener('click', () => enterEvent(event.id));
}

function renderJoin() {
  setView(`
    <section class="onboarding__card card">
      <div class="onboarding__head">
        <button class="btn btn--icon onboarding__back" type="button" data-back aria-label="Zurück">←</button>
        <h1 class="onboarding__title">Event beitreten</h1>
      </div>
      <p>Gib den 6-stelligen Code ein, den ihr bekommen habt.</p>
      <form data-form>
        <input class="input join-code" type="text" name="code" inputmode="text" autocapitalize="characters"
               autocomplete="off" spellcheck="false" maxlength="6" placeholder="ABC123"
               aria-label="Join-Code" />
        <button class="btn btn--accent btn--block btn--lg" type="submit">Beitreten</button>
      </form>
    </section>
  `);

  root.querySelector('[data-back]').addEventListener('click', () => start());

  const form = root.querySelector('[data-form]');
  const input = form.elements.code;

  input.addEventListener('input', () => {
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  });

  form.addEventListener(
    'submit',
    once(async (event) => {
      event.preventDefault();
      const code = input.value.trim();
      if (code.length !== 6) {
        errorToast('Der Code hat 6 Zeichen.');
        return;
      }
      try {
        const eventId = await eventsApi.joinEvent(code);
        await enterEvent(eventId);
      } catch (error) {
        errorToast(describeError(error));
      }
    })
  );

  input.focus();
}

/** Nach Beitritt/Erstellung: "Wer bist du?" */
async function enterEvent(eventId) {
  setStoredEventId(eventId);
  let participants = [];
  let membership = null;
  try {
    [participants, membership] = await Promise.all([
      participantsApi.listParticipants(eventId),
      eventsApi.myMembership(eventId).catch(() => null),
    ]);
  } catch (error) {
    errorToast(describeError(error));
    return;
  }

  // Teilweise State füllen, damit das Teilnehmer-Sheet damit arbeiten kann.
  state.setState({ eventId, participants });

  if (membership?.participant_id && participants.some((p) => p.id === membership.participant_id)) {
    setStoredParticipantId(eventId, membership.participant_id);
    goToApp();
    return;
  }

  renderWhoAreYou(eventId);
}

function renderWhoAreYou(eventId) {
  const participants = state.getState().participants;

  setView(`
    <section class="onboarding__card card">
      <h1 class="onboarding__title">Wer bist du?</h1>
      <p>Damit deine Schnelleingaben schon vorbelegt sind.</p>
      <ul class="participant-picker" data-picker>
        ${participants
          .map(
            (participant) => `
          <li>
            <button class="participant-pick" type="button" data-pick="${participant.id}">
              ${avatarHtml(participant, { size: 40 })}
              <span>${escapeHtml(participant.display_name)}</span>
            </button>
          </li>`
          )
          .join('')}
      </ul>
      <button class="btn btn--accent btn--block btn--lg" type="button" data-new>+ Neu anlegen</button>
      <button class="btn btn--ghost btn--block" type="button" data-skip>Später entscheiden</button>
    </section>
  `);

  root.querySelector('[data-picker]')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-pick]');
    if (!button) return;
    await claimAndGo(eventId, button.dataset.pick);
  });

  root.querySelector('[data-new]').addEventListener('click', () => {
    openParticipantSheet(null, async (created) => {
      await claimAndGo(eventId, created.id);
    });
  });

  root.querySelector('[data-skip]').addEventListener('click', () => goToApp());
}

async function claimAndGo(eventId, participantId) {
  try {
    await participantsApi.claimParticipant(eventId, participantId);
  } catch (error) {
    console.warn('claim_participant fehlgeschlagen', error);
  }
  setStoredParticipantId(eventId, participantId);
  goToApp();
}

function goToApp() {
  location.href = APP_URL;
}

start();
