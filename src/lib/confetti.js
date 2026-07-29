/**
 * Konfetti bei erreichter Challenge. Bewusst winzig und ohne Dependency:
 * ein Canvas-Overlay, das sich nach der Animation selbst entfernt.
 */

const COLORS = ['#b8f227', '#38bdf8', '#fb7185', '#fbbf24', '#a78bfa', '#34d399'];

export function celebrate({ particles = 90, duration = 2200 } = {}) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const pieces = Array.from({ length: particles }, () => ({
    x: width / 2 + (Math.random() - 0.5) * width * 0.5,
    y: height * 0.45 + (Math.random() - 0.5) * 40,
    vx: (Math.random() - 0.5) * 9,
    vy: Math.random() * -11 - 4,
    size: 5 + Math.random() * 7,
    rotation: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.35,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));

  const start = performance.now();

  function frame(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      piece.vy += 0.32; // Gravitation
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.rotation += piece.vr;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rotation);
      ctx.globalAlpha = Math.max(0, 1 - elapsed / duration);
      ctx.fillStyle = piece.color;
      ctx.fillRect(-piece.size / 2, -piece.size / 2, piece.size, piece.size * 0.6);
      ctx.restore();
    }
    if (elapsed < duration) {
      requestAnimationFrame(frame);
    } else {
      canvas.remove();
    }
  }
  requestAnimationFrame(frame);

  if (navigator.vibrate) {
    try {
      navigator.vibrate([25, 40, 25, 40, 90]);
    } catch {
      /* egal */
    }
  }
}
