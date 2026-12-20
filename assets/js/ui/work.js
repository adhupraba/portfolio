import { prefersReducedMotion } from '../core/gl.js';

const STOP_STATUS = ['First stop', 'Second stop', 'Third stop', 'Current stop'];

/**
 * Work section logic: role disclosures (animated grid-row accordions), active
 * role highlighting, and live sync between the role ledger, the trajectory
 * readout and the WebGL scene via `onActiveChange(stop)`.
 *
 * Stop indices: 0 Codingmart → 1 Better Ed → 2 Novo → 3 IDFC FIRST Bank.
 */
export function initWork({ onActiveChange } = {}) {
  const rolesContainer = document.getElementById('roles');
  const roles = Array.from(document.querySelectorAll('.role'));
  if (!rolesContainer || !roles.length) return;

  const readout = document.querySelector('.route__readout');
  const stopEl = document.getElementById('route-stop');
  const statusEl = document.getElementById('route-status');
  const companyEl = document.getElementById('route-company');
  const roleEl = document.getElementById('route-role');
  const periodEl = document.getElementById('route-period');
  const focusEl = document.getElementById('route-focus');
  const dots = Array.from(document.querySelectorAll('#route-dots span'));
  const routeTags = Array.from(document.querySelectorAll('.route-tag'));
  const toggles = Array.from(document.querySelectorAll('[data-role-toggle]'));

  const DEFAULT_STOP = 3; // IDFC FIRST Bank — current role

  const roleData = new Map();
  for (const role of roles) {
    const idx = Number(role.dataset.index);
    roleData.set(idx, {
      company: role.dataset.company || '',
      role: role.dataset.role || '',
      period: role.dataset.period || '',
      focus: role.dataset.focus || '',
    });
  }

  let shown = -1;
  let pending = -1;
  let pendingTimer = 0;

  function paintReadout(stop) {
    const data = roleData.get(stop);
    if (!data) return;
    if (stopEl) stopEl.textContent = String(stop + 1).padStart(2, '0');
    if (statusEl) statusEl.textContent = STOP_STATUS[stop] || 'Stop';
    if (companyEl) companyEl.textContent = data.company;
    if (roleEl) roleEl.textContent = data.role;
    if (periodEl) periodEl.textContent = data.period;
    if (focusEl) focusEl.textContent = data.focus;
    dots.forEach((dot, index) => dot.classList.toggle('is-on', index === stop));
    shown = stop;
  }

  function showReadout(stop, { instant = false } = {}) {
    if (!readout || instant || shown === -1) {
      window.clearTimeout(pendingTimer);
      pending = -1;
      readout?.classList.remove('is-changing');
      paintReadout(stop);
      return;
    }
    if (stop === shown) {
      if (pending !== -1) {
        window.clearTimeout(pendingTimer);
        pending = -1;
        readout.classList.remove('is-changing');
      }
      return;
    }
    if (pending === stop) return;
    pending = stop;
    readout.classList.add('is-changing');
    window.clearTimeout(pendingTimer);
    pendingTimer = window.setTimeout(() => {
      const target = pending;
      pending = -1;
      paintReadout(target);
      const settle = () => {
        if (pending === -1) readout.classList.remove('is-changing');
      };
      requestAnimationFrame(settle);
    }, 180);
  }

  /* ── Active stop state ── */
  let pinnedStop = DEFAULT_STOP;
  let visibleStop = -1;

  function setVisibleStop(stop) {
    visibleStop = stop;
    for (const role of roles) {
      role.classList.toggle('is-active', Number(role.dataset.index) === stop);
    }
    for (const tag of routeTags) {
      tag.classList.toggle('is-active', Number(tag.dataset.tag) === stop);
    }
    showReadout(stop);
    if (typeof onActiveChange === 'function') onActiveChange(stop);
  }

  function setPinnedStop(stop) {
    pinnedStop = stop;
    if (visibleStop !== stop) setVisibleStop(stop);
  }

  /* ── Disclosures ── */
  const openToggles = [];

  for (const toggle of toggles) {
    const role = toggle.closest('.role');
    if (!role) continue;
    const idx = Number(role.dataset.index);

    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      toggle.setAttribute('aria-expanded', String(next));
      role.classList.toggle('is-open', next);

      const existing = openToggles.indexOf(toggle);
      if (next) {
        if (existing === -1) openToggles.push(toggle);
        setPinnedStop(idx);
      } else {
        if (existing !== -1) openToggles.splice(existing, 1);
        if (pinnedStop === idx) {
          const fallbackToggle = openToggles[openToggles.length - 1];
          const fallbackRole = fallbackToggle?.closest('.role');
          const fallbackStop = fallbackRole ? Number(fallbackRole.dataset.index) : DEFAULT_STOP;
          pinnedStop = fallbackStop;
          if (visibleStop !== pinnedStop) setVisibleStop(pinnedStop);
        }
      }
    });
  }

  /* ── Route tags: preview + jump to role ── */
  function selectStop(stop, { scroll = true } = {}) {
    const index = Number(stop);
    const role = roles.find((item) => Number(item.dataset.index) === index);
    if (!role) return;
    const toggle = role.querySelector('[data-role-toggle]');
    if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    setPinnedStop(index);
    if (scroll) {
      role.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'center',
      });
    }
  }

  for (const tag of routeTags) {
    const idx = Number(tag.dataset.tag);
    tag.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      if (visibleStop !== idx) setVisibleStop(idx);
    });
    tag.addEventListener('focus', () => {
      if (visibleStop !== idx) setVisibleStop(idx);
    });
    tag.addEventListener('click', () => selectStop(idx));
  }

  const tagsContainer = document.querySelector('.route__tags');
  tagsContainer?.addEventListener('pointerleave', () => {
    if (visibleStop !== pinnedStop) setVisibleStop(pinnedStop);
  });
  tagsContainer?.addEventListener('focusout', () => {
    window.setTimeout(() => {
      if (!tagsContainer.contains(document.activeElement) && visibleStop !== pinnedStop) {
        setVisibleStop(pinnedStop);
      }
    }, 0);
  });

  /* ── Hover / focus preview ── */
  for (const role of roles) {
    const idx = Number(role.dataset.index);
    role.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      if (visibleStop !== idx) setVisibleStop(idx);
    });
    role.addEventListener('focusin', () => {
      if (visibleStop !== idx) setVisibleStop(idx);
    });
  }

  rolesContainer.addEventListener('pointerleave', () => {
    if (visibleStop !== pinnedStop) setVisibleStop(pinnedStop);
  });

  rolesContainer.addEventListener('focusout', () => {
    window.setTimeout(() => {
      if (!rolesContainer.contains(document.activeElement) && visibleStop !== pinnedStop) {
        setVisibleStop(pinnedStop);
      }
    }, 0);
  });

  /* ── Initial paint ── */
  const initialIndex = roles.some((role) => Number(role.dataset.index) === DEFAULT_STOP)
    ? DEFAULT_STOP
    : Number(roles[0].dataset.index);
  pinnedStop = initialIndex;
  setVisibleStop(initialIndex);
  // The first paint is always instant (shown === -1), so the readout is settled.

  return { selectStop };
}
