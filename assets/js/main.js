import { createTicker } from './core/ticker.js';
import { clamp, prefersReducedMotion } from './core/gl.js';
import { initLoader } from './ui/loader.js';
import { initHeader } from './ui/header.js';
import { initCursor } from './ui/cursor.js';
import { initReveals } from './ui/reveals.js';
import { initWork } from './ui/work.js';
import { initPostcards } from './ui/postcards.js';
import { initPalette } from './ui/palette.js';
import { initKit } from './ui/kit.js';
import { initAtlas } from './ui/atlas.js';
import { initHeroField } from './scenes/hero-field.js';
import { initWorkTrajectory } from './scenes/work-trajectory.js';
import { initContactEclipse } from './scenes/contact-eclipse.js';
import { initTravelAtlas } from './scenes/travel-atlas.js';
import { initArtifact } from './scenes/artifacts/index.js';

// Signals to the inline head script that the module booted, so the loader's
// fallback timeout never fires on a healthy page.
window.__apReady = true;

const reduceMotion = prefersReducedMotion();
const ticker = createTicker();

/** Run an initialiser in isolation so one failure never breaks the rest. */
function safe(label, fn) {
  try {
    return fn();
  } catch (error) {
    console.error(`[field-notes] ${label} failed to initialise`, error);
    return null;
  }
}

/* ── Chrome ── */
safe('loader', () => initLoader({ reduceMotion }));
safe('header', () => initHeader());
safe('cursor', () => initCursor());
safe('reveals', () => initReveals());
safe('kit', () => initKit());

/* ── Work sync (declared before UI so the callback can reference it) ── */
let trajectory = null;
let workUI = null;
safe('work', () => {
  workUI = initWork({
    onActiveChange(stop) {
      trajectory?.setActiveStop?.(stop);
    },
  });
});

/* ── WebGL scenes ── */
const heroScene = safe('hero scene', () =>
  initHeroField(document.getElementById('hero-canvas'), { ticker, reduceMotion })
);

trajectory = safe('trajectory scene', () =>
  initWorkTrajectory(document.getElementById('trajectory-canvas'), {
    ticker,
    reduceMotion,
    onSelectStop: (stop) => workUI?.selectStop?.(stop),
  })
);
// Make sure the scene matches the readout state present at boot (current stop).
if (trajectory) safe('trajectory initial stop', () => trajectory.setActiveStop(3));

const artifactCanvases = Array.from(document.querySelectorAll('[data-artifact]'));
for (const canvas of artifactCanvases) {
  const kind = canvas.dataset.artifact;
  const handle = safe(`${kind} specimen`, () => initArtifact(canvas, kind, { ticker, reduceMotion }));
  if (handle && typeof handle.react === 'function') {
    const links = canvas.closest('.project')?.querySelector('.project__links');
    if (links) {
      links.addEventListener('pointerenter', () => handle.react());
      links.addEventListener('focusin', () => handle.react());
      links.addEventListener('click', () => handle.react());
    }
  }
}

const atlasScene = safe('travel atlas', () =>
  initTravelAtlas(document.getElementById('atlas-canvas'), { ticker, reduceMotion })
);

const eclipse = safe('eclipse scene', () =>
  initContactEclipse(document.getElementById('eclipse-canvas'), { ticker, reduceMotion })
);
if (eclipse && typeof eclipse.react === 'function') {
  const email = document.querySelector('.contact__email');
  const copy = document.querySelector('[data-copy-email]');
  for (const el of [email, copy]) {
    if (!el) continue;
    el.addEventListener('pointerenter', () => eclipse.react());
    el.addEventListener('focusin', () => eclipse.react());
  }
  copy?.addEventListener('click', () => eclipse.react());
}

/* ── Overlays ── */
safe('postcards', () => initPostcards());
safe('atlas ui', () => initAtlas(atlasScene));
safe('palette', () => initPalette());

/* ── Hero scroll choreography ── */
if (heroScene && typeof heroScene.setScroll === 'function') {
  const heroSection = document.getElementById('top');
  let ticking = false;

  const updateHero = () => {
    ticking = false;
    if (!heroSection) return;
    const height = Math.max(heroSection.offsetHeight, 1);
    heroScene.setScroll(clamp(window.scrollY / height, 0, 1));
  };

  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(updateHero);
    },
    { passive: true }
  );
  window.addEventListener('resize', updateHero, { passive: true });
  updateHero();
}
