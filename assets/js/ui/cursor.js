import { prefersReducedMotion } from '../core/gl.js';

const HOVER_SELECTOR = 'a, button, [role="button"], summary, label, select, .role__trigger';
const TEXT_SELECTOR = 'input, textarea, [contenteditable="true"]';

/**
 * Custom cursor (fine pointers only): a tight dot and a lagging ring that
 * expands over interactive items and shows labels on `[data-cursor]` targets.
 * Also adds a subtle magnetic pull to `.btn` elements.
 */
export function initCursor() {
  const root = document.documentElement;
  const finePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!finePointer || prefersReducedMotion()) return;

  const cursor = document.getElementById('cursor');
  if (!cursor) return;
  const dot = cursor.querySelector('.cursor__dot');
  const ring = cursor.querySelector('.cursor__ring');
  const label = cursor.querySelector('.cursor__label');

  root.classList.add('has-cursor');
  cursor.classList.add('is-hidden');

  /* ── Keep the cursor above native modal dialogs ──
     <dialog> lives in the browser's top layer, which paints over any z-index.
     The cursor element carries popover="manual", so when a dialog opens we
     re-show the popover after it to sit on top of the modal. Browsers without
     the Popover API fall back to the native cursor while a dialog is open. */
  const dialogs = Array.from(document.querySelectorAll('dialog'));
  const supportsPopover =
    typeof cursor.showPopover === 'function' && typeof cursor.hidePopover === 'function';

  function isPopoverOpen() {
    try {
      return cursor.matches(':popover-open');
    } catch (error) {
      return false;
    }
  }

  function syncTopLayer() {
    const modalOpen = dialogs.some((dialog) => dialog.open);
    if (modalOpen) {
      // A label like "View" belongs to the card underneath — drop it while the
      // modal is up; the next pointer move re-evaluates the element under the cursor.
      hoverEl = null;
      labelEl = null;
      cursor.classList.remove('is-hover', 'has-label');
    }
    if (!supportsPopover) {
      root.classList.toggle('has-cursor', !modalOpen);
      return;
    }
    if (modalOpen) {
      if (isPopoverOpen()) {
        try {
          cursor.hidePopover();
        } catch (error) {
          /* ignore */
        }
      }
      try {
        cursor.showPopover();
      } catch (error) {
        /* Popover failed — fall back to the native cursor over the modal. */
        root.classList.remove('has-cursor');
      }
    } else {
      if (isPopoverOpen()) {
        try {
          cursor.hidePopover();
        } catch (error) {
          /* ignore */
        }
      }
      root.classList.add('has-cursor');
    }
  }

  if (dialogs.length && typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(syncTopLayer);
    for (const dialog of dialogs) {
      observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }
  }

  let targetX = window.innerWidth / 2;
  let targetY = window.innerHeight / 2;
  let dotX = targetX;
  let dotY = targetY;
  let ringX = targetX;
  let ringY = targetY;
  let leftDocument = false;
  let overText = false;
  let hoverEl = null;
  let labelEl = null;
  let labelText = '';
  let hasMoved = false;
  let lastFrame = performance.now();

  function setCursorState() {
    // Dialogs no longer hide the cursor: it is promoted into the top layer
    // above the modal (see syncTopLayer) so it stays visible over them.
    cursor.classList.toggle('is-hidden', leftDocument || overText);
  }

  function applyTarget(target) {
    if (!hasMoved) {
      hasMoved = true;
      dotX = ringX = targetX;
      dotY = ringY = targetY;
    }
    if (!(target instanceof Element)) {
      hoverEl = null;
      labelEl = null;
      cursor.classList.remove('is-hover', 'has-label');
      return;
    }
    overText = Boolean(target.closest(TEXT_SELECTOR));
    if (overText) {
      hoverEl = null;
      labelEl = null;
      cursor.classList.remove('is-hover', 'has-label');
      return;
    }
    const labelled = target.closest('[data-cursor]');
    if (labelled) {
      if (labelEl !== labelled) {
        labelEl = labelled;
        hoverEl = null;
        labelText = labelled.dataset.cursorLabel || '';
        if (label) label.textContent = labelText;
        cursor.classList.toggle('has-label', Boolean(labelText));
        cursor.classList.toggle('is-hover', !labelText);
      }
      return;
    }
    if (labelEl) {
      labelEl = null;
      cursor.classList.remove('has-label');
    }
    const interactive = target.closest(HOVER_SELECTOR);
    if (interactive !== hoverEl) {
      hoverEl = interactive;
      cursor.classList.toggle('is-hover', Boolean(interactive));
    }
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      targetX = event.clientX;
      targetY = event.clientY;
      applyTarget(event.target);
      cursor.classList.remove('is-hidden');
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') return;
      cursor.classList.add('is-down');
      applyTarget(event.target);
    },
    { passive: true }
  );

  window.addEventListener(
    'pointerup',
    () => {
      cursor.classList.remove('is-down');
    },
    { passive: true }
  );

  root.addEventListener('pointerleave', () => {
    leftDocument = true;
    cursor.classList.add('is-hidden');
  });
  root.addEventListener('pointerenter', () => {
    leftDocument = false;
  });

  function frame(now) {
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    const kDot = 1 - Math.exp(-30 * dt);
    const kRing = 1 - Math.exp(-11 * dt);
    dotX += (targetX - dotX) * kDot;
    dotY += (targetY - dotY) * kDot;
    ringX += (targetX - ringX) * kRing;
    ringY += (targetY - ringY) * kRing;

    if (dot) dot.style.transform = `translate3d(${dotX.toFixed(2)}px, ${dotY.toFixed(2)}px, 0)`;
    if (ring) {
      ring.style.transform = `translate3d(${ringX.toFixed(2)}px, ${ringY.toFixed(2)}px, 0)`;
    }
    if (hasMoved) setCursorState();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ── Magnetic buttons ── */
  const magnets = Array.from(document.querySelectorAll('.btn'));
  const MAX_PULL = 7;
  for (const el of magnets) {
    let rect = null;
    el.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      rect = el.getBoundingClientRect();
    });
    el.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType === 'touch') return;
        if (!rect) rect = el.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const tx = Math.max(-MAX_PULL, Math.min(MAX_PULL, dx * 0.22));
        const ty = Math.max(-MAX_PULL, Math.min(MAX_PULL, dy * 0.3));
        el.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`;
      },
      { passive: true }
    );
    el.addEventListener('pointerleave', () => {
      rect = null;
      el.style.transform = '';
    });
  }
}
