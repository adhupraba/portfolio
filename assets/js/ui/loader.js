import { clamp } from '../core/gl.js';

const COUNT_MS = 1150;
const EXIT_UNLOCK_MS = 1350;

/**
 * Intro loader: counts 000 → 100, then splits into two ink panels.
 * Skipped for reduced motion and for revisits within the same session.
 * There is also an internal hard timeout so it can never lock the page.
 */
export function initLoader({ reduceMotion }) {
  const root = document.documentElement;
  const loader = document.getElementById('loader');
  const countEl = document.getElementById('loader-count');
  const barEl = document.getElementById('loader-bar');

  // `is-ready` lives on both <html> and <body>: the hero CSS choreography keys
  // off `.js .is-ready …`, which needs the two classes on nested elements.
  const unlock = () => {
    root.classList.remove('is-loading');
    root.classList.add('is-ready');
    document.body.classList.add('is-ready');
  };

  const revealHero = () => {
    root.classList.add('is-ready');
    document.body.classList.add('is-ready');
  };

  const markVisited = () => {
    try {
      sessionStorage.setItem('ap:visited', '1');
    } catch (error) {
      /* storage may be blocked — the loader still works */
    }
  };

  if (!loader || reduceMotion || root.classList.contains('is-returning')) {
    unlock();
    loader?.classList.add('is-done', 'is-gone');
    markVisited();
    return;
  }

  let finished = false;
  let rafId = 0;
  const started = performance.now();

  const finish = () => {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (countEl) countEl.textContent = '100';
    if (barEl) barEl.style.transform = 'scaleX(1)';
    markVisited();
    revealHero();
    loader.classList.add('is-done');
    window.setTimeout(() => {
      loader.classList.add('is-gone');
      root.classList.remove('is-loading');
    }, EXIT_UNLOCK_MS);
  };

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const tick = (now) => {
    if (finished) return;
    const elapsed = now - started;
    const t = clamp(elapsed / COUNT_MS, 0, 1);
    const p = easeOutCubic(t);
    if (countEl) countEl.textContent = String(Math.round(p * 100)).padStart(3, '0');
    if (barEl) barEl.style.transform = `scaleX(${p.toFixed(4)})`;

    const pageReady = document.readyState === 'complete';
    if (t >= 1 && (pageReady || elapsed > 2200)) {
      finish();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  // Hard time cap — even if rAF is throttled (background tab), never stay locked.
  window.setTimeout(finish, 3400);
}
