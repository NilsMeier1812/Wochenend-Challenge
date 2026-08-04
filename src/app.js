import { supabase, isConfigured, describeError } from './supabase.js';
import { ensureSession, getStoredEventId, leaveEventLocally } from './auth.js';
import * as state from './state.js';
import * as eventsApi from './api/events.js';
import { initOfflineQueue, onQueueChange, flush } from './lib/offlineQueue.js';
import { registerServiceWorker } from './lib/pwa.js';
import { initAnalytics } from './lib/analytics.js';
import { parseRoute, HOME_URL } from './lib/routes.js';
import { openSheet } from './components/sheet.js';
import { toast, errorToast } from './components/toast.js';
import { escapeHtml, formatCountdown, toLocalInputValue, fromLocalInputValue } from './lib/format.js';
import { once } from './lib/dom.js';

let viewRoot = document.getElementById('view');
const appbar = document.getElementById('appbar');
const fab = document.getElementById('fab');

let disposeView = null;
let countdownTimer = null;

/* --------------------------------------------------------------------------
 * Router
 * -------------------------------------------------------------------------- */

const VIEWS = {
  dashboard: () => import('./views/dashboard.js'),
  challenge: () => import('./views/challengeDetail.js'),
  challengeForm: () => import('./views/challengeForm.js'),
  participants: () => import('./views/participants.js'),
  stats: () => import('./views/stats.js'),
};

async function renderRoute() {
  const route = parseRoute();
  const loader = VIEWS[route.name] ?? VIEWS.dashboard;

  disposeView?.();
  disposeView = null;

  // Die Views hängen ihre Klick-Handler per Delegation an den Container. Würde
  // hier nur innerHTML überschrieben, blieben diese Handler bestehen und
  // reagierten weiter auf gleichnamige Selektoren der nächsten View
  // (z. B. [data-add] auf Teilnehmer-Seite und Challenge-Detail). Ein frischer
  // Knoten nimmt alle alten Listener mit.
  const fresh = viewRoot.cloneNode(false);
  viewRoot.replaceWith(fresh);
  viewRoot = fresh;

  try {
    const module = await loader();
    disposeView = module.render(viewRoot, route) ?? null;
  } catch (error) {
    console.error('View konnte nicht geladen werden', error);
    viewRoot.innerHTML = `
      <section class="view">
        <div class="empty-state">
          <p class="empty-state__title">Da ging was schief</p>
          <p>${escapeHtml(describeError(error))}</p>
          <a class="btn btn--ghost" href="#/">Zum Dashboard</a>
        </div>
      </section>`;
  }

  fab.hidden = route.name !== 'dashboard';
  viewRoot.scrollTo?.({ top: 0 });
  window.scrollTo({ top: 0 });
}

/* --------------------------------------------------------------------------
 * Kopfzeile
 * -------------------------------------------------------------------------- */

function renderAppbar() {
  const { event } = state.getState();
  appbar.hidden = false;
  appbar.querySelector('[data-event-name]').textContent = event?.name ?? 'Event';
  renderCountdown();
}

function renderCountdown() {
  const { event } = state.getState();
  const target = appbar.querySelector('[data-countdown]');
  if (!target) return;
  if (!event?.ends_at) {
    target.textContent = event?.join_code ? `Code ${event.join_code}` : '';
    return;
  }
  const countdown = formatCountdown(event.ends_at);
  target.textContent = countdown === 'vorbei' ? 'Wochenende vorbei' : `noch ${countdown}`;
}

function renderSync(pending) {
  const badge = appbar.querySelector('[data-sync]');
  if (!badge) return;
  const online = navigator.onLine;

  if (pending > 0) {
    badge.hidden = false;
    badge.className = 'sync sync--pending';
    badge.textContent = `⏳ ${pending}`;
    badge.title = `${pending} Eintr${pending === 1 ? 'ag wartet' : 'äge warten'} auf die Synchronisierung`;
    return;
  }
  if (!online) {
    badge.hidden = false;
    badge.className = 'sync sync--offline';
    badge.textContent = 'offline';
    badge.title = 'Keine Verbindung – Eingaben werden lokal gespeichert';
    return;
  }
  badge.hidden = true;
}

/* --------------------------------------------------------------------------
 * Event-Menü
 * -------------------------------------------------------------------------- */

function openEventMenu() {
  const { event } = state.getState();
  if (!event) return;

  openSheet({
    title: event.name,
    subtitle: `Code ${event.join_code}`,
    body: `
      <div class="join-code join-code--display" data-code>${escapeHtml(event.join_code)}</div>
      <div class="menu-list">
        <button class="menu-item" type="button" data-share>📤 Code teilen</button>
        <button class="menu-item" type="button" data-edit>✎ Event bearbeiten</button>
        <button class="menu-item" type="button" data-sync-now>🔄 Jetzt synchronisieren</button>
        <button class="menu-item menu-item--danger" type="button" data-leave>🚪 Event wechseln</button>
      </div>
    `,
    onMount(sheet, close) {
      sheet.querySelector('[data-share]').addEventListener('click', async () => {
        const text = `Mach mit bei "${event.name}"! Code: ${event.join_code} – ${location.origin}`;
        try {
          if (navigator.share) await navigator.share({ title: 'Teamchallenge', text });
          else {
            await navigator.clipboard.writeText(text);
            toast('In die Zwischenablage kopiert.', { variant: 'success' });
          }
        } catch {
          /* Abbruch ist kein Fehler */
        }
      });

      sheet.querySelector('[data-sync-now]').addEventListener('click', async () => {
        await flush();
        close();
        toast('Synchronisiert.', { variant: 'success' });
      });

      sheet.querySelector('[data-leave]').addEventListener('click', () => {
        leaveEventLocally();
        location.href = HOME_URL;
      });

      sheet.querySelector('[data-edit]').addEventListener('click', () => {
        close();
        openEventEdit(event);
      });
    },
  });
}

function openEventEdit(event) {
  openSheet({
    title: 'Event bearbeiten',
    body: `
      <label class="field">
        <span class="field__label">Name</span>
        <input class="input input--hero-text" type="text" data-name maxlength="60"
               value="${escapeHtml(event.name)}" />
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field__label">Start</span>
          <input class="input" type="datetime-local" data-starts value="${escapeHtml(toLocalInputValue(event.starts_at))}" />
        </label>
        <label class="field">
          <span class="field__label">Ende</span>
          <input class="input" type="datetime-local" data-ends value="${escapeHtml(toLocalInputValue(event.ends_at))}" />
        </label>
      </div>
    `,
    footer: '<button class="btn btn--accent btn--block btn--lg" type="button" data-save>Speichern</button>',
    onMount(sheet, close) {
      sheet.querySelector('[data-save]').addEventListener(
        'click',
        once(async () => {
          const name = sheet.querySelector('[data-name]').value.trim();
          if (!name) {
            errorToast('Bitte einen Namen eingeben.');
            return;
          }
          try {
            const updated = await eventsApi.updateEvent(event.id, {
              name,
              starts_at: fromLocalInputValue(sheet.querySelector('[data-starts]').value),
              ends_at: fromLocalInputValue(sheet.querySelector('[data-ends]').value),
            });
            state.setState({ event: updated });
            renderAppbar();
            close();
            toast('Gespeichert.', { variant: 'success' });
          } catch (error) {
            errorToast(describeError(error));
          }
        })
      );
    },
  });
}

/* --------------------------------------------------------------------------
 * Start
 * -------------------------------------------------------------------------- */

function fatal(message, { back = true } = {}) {
  viewRoot.innerHTML = `
    <section class="view">
      <div class="empty-state">
        <p class="empty-state__title">${escapeHtml(message)}</p>
        ${back ? `<a class="btn btn--accent" href="${HOME_URL}">Zur Startseite</a>` : ''}
      </div>
    </section>`;
}

async function start() {
  registerServiceWorker();
  initAnalytics();

  if (!isConfigured) {
    location.replace(HOME_URL);
    return;
  }

  const eventId = getStoredEventId();
  if (!eventId) {
    location.replace(HOME_URL);
    return;
  }

  try {
    await ensureSession();
  } catch (error) {
    fatal(describeError(error));
    return;
  }

  initOfflineQueue(supabase);
  onQueueChange(renderSync);

  try {
    await state.loadEvent(eventId);
  } catch (error) {
    console.error('Event konnte nicht geladen werden', error);
    // Typischer Fall: Gerät ist (nicht mehr) Mitglied – zurück ins Onboarding.
    leaveEventLocally();
    fatal('Dieses Event ist für dieses Gerät nicht (mehr) freigegeben.');
    return;
  }

  renderAppbar();
  state.subscribeRealtime(eventId);

  appbar.querySelector('[data-event-menu]').addEventListener('click', openEventMenu);

  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('online', () => {
    renderSync(0);
    flush();
    toast('Wieder online – Einträge werden synchronisiert.');
  });
  window.addEventListener('offline', () => renderSync(0));

  state.on('state', renderCountdown);
  countdownTimer = setInterval(renderCountdown, 30_000);

  // Nach längerer Pause kann der Realtime-Stream Lücken haben: neu laden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      state.loadEvent(eventId).catch((error) => console.warn('Reload fehlgeschlagen', error));
    }
  });

  window.addEventListener('beforeunload', () => {
    clearInterval(countdownTimer);
    state.unsubscribeRealtime();
  });

  await renderRoute();
}

start();
