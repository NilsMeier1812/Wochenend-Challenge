import { escapeHtml } from '../lib/format.js';

let container = null;

/**
 * Toasts mit Undo-Aktion, die gerade offen sind.
 * Es darf immer nur einer sichtbar sein: zwei gestapelte "Rückgängig"-Buttons
 * sind nicht unterscheidbar, und ein Fehlgriff löscht den falschen Eintrag.
 */
const openActionToasts = new Set();

function ensureContainer() {
  if (container && document.body.contains(container)) return container;
  container = document.createElement('div');
  container.className = 'toast-stack';
  document.body.appendChild(container);
  return container;
}

/**
 * Toast anzeigen.
 * @param {string} message
 * @param {{ variant?: 'info'|'success'|'error', duration?: number,
 *           action?: { label: string, onClick: () => void } }} options
 */
export function toast(message, options = {}) {
  const { variant = 'info', duration = 3000, action = null } = options;
  const root = ensureContainer();

  if (action) {
    for (const dismissOther of [...openActionToasts]) dismissOther();
  }

  const element = document.createElement('div');
  element.className = `toast toast--${variant}`;
  element.innerHTML = `
    <span class="toast__text">${escapeHtml(message)}</span>
    ${action ? `<button class="toast__action" type="button">${escapeHtml(action.label)}</button>` : ''}
    ${action ? `<span class="toast__timer" style="animation-duration:${duration}ms"></span>` : ''}
  `;

  let timer = null;
  const dismiss = () => {
    if (timer) clearTimeout(timer);
    openActionToasts.delete(dismiss);
    element.classList.add('toast--out');
    setTimeout(() => element.remove(), 200);
  };

  if (action) {
    openActionToasts.add(dismiss);
    element.querySelector('.toast__action').addEventListener('click', () => {
      dismiss();
      action.onClick();
    });
  }

  root.appendChild(element);
  // Mehr als drei gleichzeitig verdecken die halbe App – ältesten rauswerfen.
  while (root.children.length > 3) root.firstElementChild.remove();
  requestAnimationFrame(() => element.classList.add('toast--in'));
  timer = setTimeout(dismiss, duration);

  return dismiss;
}

export function errorToast(message) {
  return toast(message, { variant: 'error', duration: 5000 });
}

export function successToast(message) {
  return toast(message, { variant: 'success' });
}
