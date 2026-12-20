import * as THREE from 'three';

/** True when the visitor asked for reduced motion. */
export function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** True for phones/tablets and other small-viewport devices. */
export function isCompactViewport() {
  return window.matchMedia('(max-width: 760px)').matches;
}

/** Frame-rate independent exponential smoothing. */
export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Create a renderer without ever throwing. Returns null when WebGL is
 * unavailable so callers can fall back to CSS-only backgrounds.
 */
export function createRenderer(canvas, options = {}) {
  if (!canvas) return null;
  const {
    alpha = true,
    antialias = true,
    dprCap = 1.75,
    clearColor = 0x000000,
    clearAlpha = 0,
    powerPreference = 'high-performance',
  } = options;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha,
      antialias,
      powerPreference,
      premultipliedAlpha: true,
    });
  } catch (error) {
    document.documentElement.classList.add('webgl-fallback');
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  renderer.setClearColor(clearColor, clearAlpha);
  return renderer;
}

/**
 * Observe an element's box and call `cb(width, height)` on change.
 * Zero-sized boxes (hidden tabs, display:none) are skipped.
 */
export function observeSize(element, cb) {
  if (!element) return { disconnect() {} };
  let lastW = 0;
  let lastH = 0;

  const emit = () => {
    const w = element.clientWidth;
    const h = element.clientHeight;
    if (w < 2 || h < 2) return;
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    cb(w, h);
  };

  if (typeof ResizeObserver === 'undefined') {
    const onResize = () => emit();
    window.addEventListener('resize', onResize, { passive: true });
    emit();
    return { disconnect: () => window.removeEventListener('resize', onResize) };
  }

  const observer = new ResizeObserver(emit);
  observer.observe(element);
  emit();
  return observer;
}

/** Call `cb(true|false)` whenever the element enters or leaves the viewport. */
export function observeVisibility(element, cb, options = {}) {
  if (!element || typeof IntersectionObserver === 'undefined') {
    if (cb) cb(true);
    return { disconnect() {} };
  }
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      cb(entry.isIntersecting);
    },
    { rootMargin: options.rootMargin || '120px 0px', threshold: options.threshold ?? 0 }
  );
  observer.observe(element);
  return observer;
}

/** Add a soft radial sprite texture (white, tinted at the material level). */
export function makeGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const radius = size / 2;
  const gradient = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.62)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.2)');
  gradient.addColorStop(0.72, 'rgba(255,255,255,0.045)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Keep the GPU context loss from bubbling up as noise. */
export function guardContext(canvas, handlers = {}) {
  if (!canvas) return;
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      handlers.onLost?.();
    },
    false
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      handlers.onRestored?.();
    },
    false
  );
}

/** Shared palette as THREE.Color instances (cloned by callers before mutating). */
export const PALETTE = {
  ink: 0x0e0f0c,
  bone: 0xece5d3,
  paper: 0xefe9dc,
  vermilion: 0xff4b1f,
  ember: 0xd63a12,
  lime: 0xd8ff4a,
  umber: 0x3a1c10,
};
