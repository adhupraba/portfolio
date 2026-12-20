import { clamp, prefersReducedMotion } from '../core/gl.js';

/**
 * Scroll reveals for `[data-reveal]` elements (up / fade / mask / clip) with
 * per-parent staggering, plus subtle pointer tilt on `[data-tilt]` cards.
 */
export function initReveals() {
  const items = Array.from(document.querySelectorAll('[data-reveal]'));
  const reduceMotion = prefersReducedMotion();

  // Stagger siblings inside the same parent: 70ms apart, capped.
  const groups = new Map();
  for (const item of items) {
    const parent = item.parentElement;
    const index = groups.get(parent) || 0;
    groups.set(parent, index + 1);
    if (index > 0 && !item.style.getPropertyValue('--rd')) {
      item.style.setProperty('--rd', `${Math.min(index, 6) * 70}ms`);
    }
  }

  if (reduceMotion || typeof IntersectionObserver === 'undefined') {
    for (const item of items) item.classList.add('is-in');
  } else {
    // Clip-path'd targets report zero intersection while clipped, so observe
    // their parent and reveal all clip children together when it enters view.
    const clipProxies = new Map();
    const direct = [];
    for (const item of items) {
      if (item.dataset.reveal === 'clip' && item.parentElement) {
        const proxy = item.parentElement;
        if (!clipProxies.has(proxy)) clipProxies.set(proxy, []);
        clipProxies.get(proxy).push(item);
      } else {
        direct.push(item);
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target;
          const clipItems = clipProxies.get(target);
          if (clipItems) {
            for (const item of clipItems) item.classList.add('is-in');
            clipProxies.delete(target);
          } else {
            target.classList.add('is-in');
          }
          observer.unobserve(target);
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -5% 0px' }
    );
    for (const item of direct) observer.observe(item);
    for (const proxy of clipProxies.keys()) observer.observe(proxy);
  }

  /* ── Tilt cards ── */
  const finePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (reduceMotion || !finePointer) return;

  const cards = Array.from(document.querySelectorAll('[data-tilt]'));
  for (const card of cards) {
    const host = card.closest('.project__visual') || card;
    let raf = 0;
    let nextX = 0;
    let nextY = 0;

    const paint = () => {
      raf = 0;
      card.style.setProperty('--ry', `${(nextX * 6.5).toFixed(2)}deg`);
      card.style.setProperty('--rx', `${(-nextY * 5.5).toFixed(2)}deg`);
    };

    host.addEventListener(
      'pointermove',
      (event) => {
        const rect = card.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        nextX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        nextY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
        if (!raf) raf = requestAnimationFrame(paint);
      },
      { passive: true }
    );

    host.addEventListener('pointerleave', () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--rx', '0deg');
    });
  }
}
