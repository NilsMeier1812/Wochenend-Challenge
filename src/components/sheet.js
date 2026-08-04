import { escapeHtml } from '../lib/format.js';

/**
 * Bottom Sheet. Ein einziges Sheet gleichzeitig, schließt per Backdrop,
 * Escape oder Swipe nach unten.
 */
let current = null;

export function openSheet({ title, subtitle = '', body = '', footer = '', onMount, onClose }) {
  closeSheet();

  const root = document.createElement('div');
  root.className = 'sheet-backdrop';
  root.innerHTML = `
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="sheet__grabber" data-sheet-grab></div>
      <header class="sheet__head">
        <div>
          <h2 class="sheet__title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="sheet__subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button class="btn btn--icon" type="button" data-sheet-close aria-label="Schließen">✕</button>
      </header>
      <div class="sheet__body">${body}</div>
      ${footer ? `<footer class="sheet__foot">${footer}</footer>` : ''}
    </section>
  `;

  document.body.appendChild(root);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => root.classList.add('is-open'));

  const sheet = root.querySelector('.sheet');

  const close = () => {
    if (current !== handle) return;
    current = null;
    root.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', close);
    setTimeout(() => root.remove(), 220);
    onClose?.();
  };

  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  // Beim Routenwechsel – etwa durch die Zurück-Geste des Browsers – darf das
  // Sheet nicht über der neuen Ansicht stehen bleiben.
  window.addEventListener('hashchange', close);

  root.addEventListener('click', (event) => {
    if (event.target === root) close();
  });
  root.querySelector('[data-sheet-close]').addEventListener('click', close);

  // Swipe-to-close am Grabber
  const grabber = root.querySelector('[data-sheet-grab]');
  let startY = null;
  grabber.addEventListener('pointerdown', (event) => {
    startY = event.clientY;
    grabber.setPointerCapture(event.pointerId);
  });
  grabber.addEventListener('pointermove', (event) => {
    if (startY === null) return;
    const delta = Math.max(0, event.clientY - startY);
    sheet.style.transform = `translateY(${delta}px)`;
  });
  grabber.addEventListener('pointerup', (event) => {
    if (startY === null) return;
    const delta = event.clientY - startY;
    sheet.style.transform = '';
    startY = null;
    if (delta > 90) close();
  });

  const handle = { root, sheet, close };
  current = handle;
  onMount?.(sheet, close);
  return handle;
}

export function closeSheet() {
  current?.close();
}
