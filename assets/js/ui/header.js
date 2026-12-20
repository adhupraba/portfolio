import { clamp } from '../core/gl.js';

/**
 * Fixed header: theme switching across dark/light sections, scroll progress,
 * active nav link, mobile menu, platform-aware shortcut hint and the live
 * IST clock.
 */
export function initHeader() {
  const root = document.documentElement;
  const header = document.getElementById('site-header');
  const progressBar = document.getElementById('scroll-progress-bar');
  const navLinks = Array.from(document.querySelectorAll('[data-nav]'));
  const sections = Array.from(document.querySelectorAll('[data-section]'));
  const menuToggle = document.getElementById('menu-toggle');
  const menu = document.getElementById('mobile-menu');
  const menuLinks = Array.from(document.querySelectorAll('[data-menu-link]'));
  const menuLabel = menuToggle?.querySelector('.menu-toggle__label');
  const kbdHints = Array.from(document.querySelectorAll('[data-kbd-mod]'));

  /* ── Platform shortcut hint ── */
  const platform =
    navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  const isMac = /mac|iphone|ipad|ipod/i.test(platform);
  if (!isMac) {
    kbdHints.forEach((hint) => {
      hint.textContent = 'Ctrl K';
    });
  }

  /* ── Scroll state (progress, theme, active link) ── */
  let ticking = false;

  function update() {
    ticking = false;
    const y = window.scrollY || window.pageYOffset || 0;
    const doc = document.documentElement;
    const max = Math.max(doc.scrollHeight - window.innerHeight, 1);
    const progress = clamp(y / max, 0, 1);

    if (progressBar) progressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
    header?.classList.toggle('is-scrolled', y > 28);

    // Theme just below the header edge. Reading offsetHeight after toggling
    // `is-scrolled` reflects the current (compact or tall) header height.
    const probe = (header ? header.offsetHeight : 60) + 16;
    let theme = '';

    // Prefer whatever themed element is actually painted under the header's
    // lower edge — this also handles bands that switch theme internally, like
    // the skills section's paper-to-ink stage.
    if (typeof document.elementsFromPoint === 'function') {
      const x = Math.min(window.innerWidth / 2, Math.max(0, window.innerWidth - 8));
      const stack = document.elementsFromPoint(x, probe);
      for (const el of stack) {
        if (header && header.contains(el)) continue;
        const themed = el.closest ? el.closest('[data-theme]') : null;
        if (themed) {
          theme = themed.dataset.theme || '';
          if (theme) break;
        }
      }
    }

    // Fallback: the chapter section crossing the probe line.
    if (!theme) {
      for (const section of sections) {
        const rect = section.getBoundingClientRect();
        if (rect.top <= probe && rect.bottom > probe) {
          theme = section.dataset.theme || 'dark';
          break;
        }
      }
    }
    if (!theme) theme = 'dark';
    if (header && header.dataset.theme !== theme) header.dataset.theme = theme;

    // Active nav link — section crossing the upper-middle band of the viewport
    const focusLine = window.innerHeight * 0.42;
    let activeId = '';
    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      if (rect.top <= focusLine && rect.bottom > focusLine) {
        activeId = section.id;
        break;
      }
    }
    for (const link of navLinks) {
      const isActive = link.getAttribute('href') === `#${activeId}`;
      link.classList.toggle('is-active', isActive);
      if (isActive) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  function requestUpdate() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate, { passive: true });
  window.addEventListener('load', requestUpdate);
  update();

  /* ── Mobile menu ── */
  if (menuToggle && menu) {
    let closeTimer = 0;

    const isOpen = () => menuToggle.getAttribute('aria-expanded') === 'true';

    function openMenu() {
      window.clearTimeout(closeTimer);
      menu.hidden = false;
      // Force a reflow so the opening opacity transition runs.
      void menu.offsetWidth;
      menu.classList.add('is-open');
      menuToggle.setAttribute('aria-expanded', 'true');
      if (menuLabel) menuLabel.textContent = 'Close';
      root.classList.add('menu-open');
      document.body.classList.add('menu-open');
      window.setTimeout(() => menuLinks[0]?.focus({ preventScroll: true }), 80);
    }

    function closeMenu({ restoreFocus = true } = {}) {
      if (!isOpen()) return;
      menu.classList.remove('is-open');
      menuToggle.setAttribute('aria-expanded', 'false');
      if (menuLabel) menuLabel.textContent = 'Menu';
      root.classList.remove('menu-open');
      document.body.classList.remove('menu-open');
      closeTimer = window.setTimeout(() => {
        if (!isOpen()) menu.hidden = true;
      }, 420);
      if (restoreFocus) menuToggle.focus({ preventScroll: true });
    }

    menuToggle.addEventListener('click', () => {
      if (isOpen()) closeMenu();
      else openMenu();
    });

    menuLinks.forEach((link) => {
      link.addEventListener('click', () => closeMenu({ restoreFocus: false }));
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) {
        event.preventDefault();
        closeMenu();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 980 && isOpen()) closeMenu({ restoreFocus: false });
    });

    // If focus tabbing leaves the menu, keep it simple: only Esc / toggle close it.
  }

  /* ── Live IST clock ── */
  const clocks = Array.from(document.querySelectorAll('[data-clock]'));
  if (clocks.length) {
    let formatter = null;
    try {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    } catch (error) {
      formatter = null;
    }

    const readIst = () => {
      const now = new Date();
      if (formatter) return formatter.format(now);
      // Fallback: manual UTC + 5:30
      const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(ist.getHours())}:${pad(ist.getMinutes())}:${pad(ist.getSeconds())}`;
    };

    const paintClock = () => {
      const text = readIst();
      for (const clock of clocks) clock.textContent = text;
    };

    paintClock();
    window.setInterval(paintClock, 1000);
  }
}
