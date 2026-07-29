/** Kleine DOM-Helfer – kein Framework, aber auch kein jQuery-Wildwuchs. */

export const qs = (selector, root = document) => root.querySelector(selector);
export const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Erzeugt ein Element aus einem HTML-String (erstes Wurzelelement). */
export function fromHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

/** Event-Delegation: ein Listener für viele Buttons. */
export function delegate(root, eventName, selector, handler) {
  const listener = (event) => {
    const target = event.target.closest(selector);
    if (target && root.contains(target)) handler(event, target);
  };
  root.addEventListener(eventName, listener);
  return () => root.removeEventListener(eventName, listener);
}

/** Leichtes haptisches Feedback (Android; iOS ignoriert es still). */
export function haptic(pattern = 10) {
  if (navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* egal */
    }
  }
}

/** Verhindert Doppel-Submits bei schnellem Tippen. */
export function once(fn) {
  let running = false;
  return async (...args) => {
    if (running) return undefined;
    running = true;
    try {
      return await fn(...args);
    } finally {
      running = false;
    }
  };
}
