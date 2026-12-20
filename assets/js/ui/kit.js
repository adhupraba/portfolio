import { prefersReducedMotion } from '../core/gl.js';

/**
 * Skills wall: individual collage-style hover. Only the word under the cursor
 * lights up and swells; every other skill stays exactly where it sits. Colour
 * is a composited opacity clone and the movement is a transform, so hovering
 * never changes layout or shifts neighbouring entries. Touch devices keep the
 * static poster with all notes visible; reduced motion is likewise static.
 */
export function initKit() {
  const wall = document.querySelector('.kit__wall');
  const list = document.querySelector('.kit__groups');
  const words = Array.from(document.querySelectorAll('.kit-word'));
  if (!wall || !list || !words.length) return;
  if (prefersReducedMotion()) return;

  const finePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!finePointer) return;

  const items = words.map((el) => {
    const textEl = el.querySelector('.kit-word__text') || el;
    // Overlay a clone in the lit colour and cross-fade it with opacity, so
    // the word's glyph layer is never repainted during the hover animation.
    const litEl = document.createElement('span');
    litEl.className = 'kit-word__lit';
    litEl.setAttribute('aria-hidden', 'true');
    for (const node of Array.from(textEl.childNodes)) litEl.appendChild(node.cloneNode(true));
    textEl.appendChild(litEl);
    return {
      el,
      hi: 0,
      target: 0,
      active: false,
      hiText: '',
    };
  });

  let active = null;
  let raf = 0;
  let last = 0;

  function setActive(item) {
    if (active === item) return;
    active = item;
    for (const it of items) {
      const target = it === item ? 1 : 0;
      if (it.target !== target) {
        it.target = target;
        if (target) it.el.classList.add('is-active');
      }
    }
    kick();
  }

  function paint(it) {
    const hiText = it.hi.toFixed(3);
    if (hiText !== it.hiText) {
      it.hiText = hiText;
      it.el.style.setProperty('--hi', hiText);
    }
    const activeNow = it.hi > 0.002;
    if (activeNow !== it.active) {
      it.active = activeNow;
      it.el.classList.toggle('is-active', activeNow);
    }
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(Math.max((now - last) / 1000, 0.001), 0.05);
    last = now;
    let moving = false;

    for (const it of items) {
      const diff = it.target - it.hi;
      if (Math.abs(diff) < 0.0012) {
        if (diff !== 0) {
          it.hi = it.target;
          paint(it);
        }
        continue;
      }
      it.hi += diff * (1 - Math.exp(-10 * dt));
      if (Math.abs(it.target - it.hi) < 0.002) it.hi = it.target;
      paint(it);
      moving = true;
    }

    if (moving) raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (raf) return;
    last = performance.now() - 16;
    raf = requestAnimationFrame(frame);
  }

  for (const it of items) {
    it.el.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      setActive(it);
    });
    it.el.addEventListener('pointerleave', () => {
      if (active === it) setActive(null);
    });
  }
}
