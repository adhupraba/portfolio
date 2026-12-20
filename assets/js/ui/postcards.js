import { prefersReducedMotion } from '../core/gl.js';

const FLY_MS = 700;
const FLY_BACK_MS = 560;
const MAT = 9; // must match the mat border on .lightbox__img / .lightbox__fly

/**
 * Postcard lightbox with a shared-element flight: the clicked photo lifts out
 * of its postcard and glides into the centre of the screen, while the scrim
 * and caption fade in. Closing (button, Esc, backdrop) flies it home again.
 * The dialog is a full-viewport top-layer stage, so the flying clone and the
 * custom cursor can both live above everything. Reduced motion gets a plain
 * instant modal.
 *
 * The flight geometry carries the postcard's collage tilt (rotation) and scale
 * so the clone leaves and lands exactly on the tilted photo instead of an
 * axis-aligned bounding box. While a photo is in flight its postcard image is
 * hidden, so the return only ever shows the flying clone — no ghost photo
 * underneath — and it swaps back the instant the clone lands.
 */
export function initPostcards() {
  const cards = Array.from(document.querySelectorAll('[data-lightbox]'));
  const dialog = document.getElementById('lightbox');
  if (!cards.length || !dialog || typeof dialog.showModal !== 'function') return;

  const img = document.getElementById('lightbox-img');
  const place = document.getElementById('lightbox-place');
  const caption = document.getElementById('lightbox-caption');
  const closeBtn = dialog.querySelector('[data-lightbox-close]');
  const reduceMotion = prefersReducedMotion();
  const canFly = typeof Element.prototype.animate === 'function';

  let opener = null;
  let awayCard = null;
  let fly = null;
  let anim = null;
  let closing = false;

  function thumbFrame(card) {
    const thumb = card.querySelector('img');
    return { thumb, frame: thumb ? thumb.parentElement || thumb : null };
  }

  /** Rotation + scale (if any) from an element's computed 2D transform. */
  function transformOf(el) {
    const transform = window.getComputedStyle(el).transform;
    if (!transform || transform === 'none') return { rotation: 0, scaleX: 1, scaleY: 1 };
    let a;
    let b;
    let c;
    let d;
    if (transform.startsWith('matrix(')) {
      [a, b, c, d] = transform.slice(7, -1).split(',').map(Number);
    } else if (transform.startsWith('matrix3d(')) {
      const m = transform.slice(9, -1).split(',').map(Number);
      a = m[0];
      b = m[1];
      c = m[4];
      d = m[5];
    } else {
      return { rotation: 0, scaleX: 1, scaleY: 1 };
    }
    return {
      rotation: (Math.atan2(b, a) * 180) / Math.PI,
      scaleX: Math.hypot(a, b) || 1,
      scaleY: Math.hypot(c, d) || 1,
    };
  }

  /**
   * Viewport box for a postcard photo, matching its tilted rendered frame.
   * Expanded by MAT so the flying clone's mat border sits outside the photo
   * and its image content lines up with the postcard crop when it lands.
   */
  function cardBox(card) {
    const { thumb, frame } = thumbFrame(card);
    if (!thumb || !frame) return null;
    const r = frame.getBoundingClientRect();
    const { rotation, scaleX, scaleY } = transformOf(card);
    const width = frame.offsetWidth * scaleX + MAT * 2;
    const height = frame.offsetHeight * scaleY + MAT * 2;
    return {
      left: r.left + r.width / 2 - width / 2,
      top: r.top + r.height / 2 - height / 2,
      width,
      height,
      rotation,
      thumb,
      frame,
    };
  }

  /** Viewport box for an unrotated element (the centred lightbox photo). */
  function elBox(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, rotation: 0 };
  }

  /** Hide the opener's photo so only the flying clone is visible in flight. */
  function hideCard(card) {
    if (awayCard && awayCard !== card) showCard();
    awayCard = card;
    card.classList.add('is-flying-out');
  }

  function showCard() {
    if (!awayCard) return;
    awayCard.classList.remove('is-flying-out');
    awayCard = null;
  }

  /** Fit the photo (plus its mat border) inside the viewport; returns box size in px. */
  function boxFor(thumb) {
    const w0 = Number(thumb?.getAttribute('width')) || 640;
    const h0 = Number(thumb?.getAttribute('height')) || 480;
    const ratio = w0 / h0;
    const maxW = Math.min(window.innerWidth * 0.88, 920);
    const maxH = window.innerHeight * 0.72;
    const pad = MAT * 2;
    let pw = maxW - pad;
    let ph = pw / ratio;
    if (ph > maxH - pad) {
      ph = maxH - pad;
      pw = ph * ratio;
    }
    return { w: Math.round(pw + pad), h: Math.round(ph + pad) };
  }

  function setContent(card) {
    const { thumb } = thumbFrame(card);
    if (!img || !thumb) return;
    const w = thumb.getAttribute('width');
    const h = thumb.getAttribute('height');
    if (w && h) {
      img.setAttribute('width', w);
      img.setAttribute('height', h);
      const box = boxFor(thumb);
      img.style.width = `${box.w}px`;
      img.style.height = `${box.h}px`;
    } else {
      img.style.width = '';
      img.style.height = '';
    }
    img.src = card.dataset.src || thumb.getAttribute('src') || '';
    img.alt = thumb.getAttribute('alt') || card.dataset.place || '';
    if (place) place.textContent = card.dataset.place || '';
    if (caption) caption.textContent = card.dataset.caption || '';
  }

  function cleanupFly() {
    if (anim) {
      anim.onfinish = null;
      try {
        anim.cancel();
      } catch (error) {
        /* ignore */
      }
      anim = null;
    }
    if (fly) {
      fly.remove();
      fly = null;
    }
  }

  function addFly(box, src) {
    const el = document.createElement('img');
    el.className = 'lightbox__fly';
    el.alt = '';
    el.setAttribute('aria-hidden', 'true');
    el.src = src;
    el.style.left = `${box.left}px`;
    el.style.top = `${box.top}px`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    el.style.transform = `rotate(${box.rotation || 0}deg)`;
    dialog.appendChild(el);
    fly = el;
    return el;
  }

  const frameAt = (box) => ({
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    transform: `rotate(${box.rotation || 0}deg)`,
  });
  const keyframes = (from, to) => [frameAt(from), frameAt(to)];

  function openLightbox(card) {
    if (dialog.open) return;
    opener = card;
    closing = false;
    cleanupFly();
    dialog.classList.remove('is-preparing', 'is-flying', 'is-closing');

    const { thumb, frame } = thumbFrame(card);
    if (!thumb || !frame || !img) return;
    setContent(card);

    if (reduceMotion || !canFly) {
      try {
        dialog.showModal();
      } catch (error) {
        dialog.setAttribute('open', '');
      }
      return;
    }

    const start = cardBox(card);
    dialog.classList.add('is-preparing');
    try {
      dialog.showModal();
    } catch (error) {
      dialog.setAttribute('open', '');
      dialog.classList.remove('is-preparing');
      return;
    }

    const target = elBox(img);
    if (!start || start.width < 4 || start.height < 4 || target.width < 4) {
      dialog.classList.remove('is-preparing');
      return;
    }

    hideCard(card);
    const flying = addFly(start, thumb.currentSrc || thumb.src);
    dialog.classList.add('is-flying');
    void dialog.offsetWidth; // commit the hidden start state before animating
    dialog.classList.remove('is-preparing'); // scrim + caption + close fade in

    anim = flying.animate(keyframes(start, target), {
      duration: FLY_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'both',
    });
    anim.onfinish = () => {
      if (fly !== flying) return;
      // Cross-fade the real photo in underneath, then drop the clone.
      dialog.classList.remove('is-flying');
      window.setTimeout(() => {
        if (fly === flying) cleanupFly();
      }, 300);
    };
  }

  function finishClose() {
    showCard();
    cleanupFly();
    dialog.classList.remove('is-preparing', 'is-flying', 'is-closing');
    closing = false;
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }

  function closeLightbox() {
    if (closing || !dialog.open) return;
    if (reduceMotion || !canFly || !img || !opener) {
      finishClose();
      return;
    }
    const dest = cardBox(opener);
    const target = elBox(img);
    if (!dest || target.width < 4 || dest.width < 4 || dest.height < 4) {
      finishClose();
      return;
    }

    closing = true;
    cleanupFly();
    dialog.classList.remove('is-preparing', 'is-flying');
    hideCard(opener);
    const flying = addFly(target, dest.thumb.currentSrc || dest.thumb.src);
    void dialog.offsetWidth;
    dialog.classList.add('is-flying', 'is-closing');

    anim = flying.animate(keyframes(target, dest), {
      duration: FLY_BACK_MS,
      easing: 'cubic-bezier(0.5, 0, 0.2, 1)',
      fill: 'both',
    });
    anim.onfinish = () => {
      if (fly === flying) finishClose();
    };
  }

  for (const card of cards) {
    card.addEventListener('click', () => openLightbox(card));
  }
  if (closeBtn) closeBtn.addEventListener('click', closeLightbox);

  // Backdrop click: the inner wrapper ignores pointer events, so clicks on
  // empty space land on the dialog itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeLightbox();
  });

  // Esc: intercept the native cancel so the photo can fly home first.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeLightbox();
  });

  dialog.addEventListener('close', () => {
    showCard();
    cleanupFly();
    dialog.classList.remove('is-preparing', 'is-flying', 'is-closing');
    closing = false;
    const target = opener;
    opener = null;
    if (target && typeof target.focus === 'function' && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  });
}
