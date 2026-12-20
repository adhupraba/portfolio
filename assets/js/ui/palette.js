import { prefersReducedMotion } from '../core/gl.js';

const RESUME_URL =
  'https://ewktwwctqmbnlsyn.public.blob.vercel-storage.com/portfolio/adharsh-resume.pdf';
const EMAIL = 'getmeadharsh@gmail.com';

const ITEMS = [
  {
    idx: '01',
    label: 'Work',
    meta: 'Section',
    kind: 'section',
    target: '#work',
    keys: 'experience jobs career history roles trajectory routing',
  },
  {
    idx: '02',
    label: 'Projects',
    meta: 'Section',
    kind: 'section',
    target: '#projects',
    keys: 'fshare discord breadit side projects specimens',
  },
  {
    idx: '03',
    label: 'Off-screen',
    meta: 'Section',
    kind: 'section',
    target: '#offscreen',
    keys: 'postcards travel lists anime movies series coding setup index',
  },
  {
    idx: '04',
    label: 'Contact',
    meta: 'Section',
    kind: 'section',
    target: '#contact',
    keys: 'email hello hire say hi',
  },
  {
    idx: '05',
    label: 'Skills',
    meta: 'Section',
    kind: 'section',
    target: '#skills',
    keys: 'skills tools field kit stack technologies icons',
  },
  {
    idx: '06',
    label: 'Back to top',
    meta: 'Hero',
    kind: 'section',
    target: '#top',
    keys: 'home start hero beginning',
  },
  {
    icon: 'arrow-ne',
    label: 'GitHub',
    meta: 'github.com/adhupraba',
    kind: 'link',
    href: 'https://github.com/adhupraba',
    keys: 'code repos source profile',
  },
  {
    icon: 'arrow-ne',
    label: 'LinkedIn',
    meta: 'linkedin.com/in/adharsh-sp',
    kind: 'link',
    href: 'https://www.linkedin.com/in/adharsh-sp/',
    keys: 'work connect profile network',
  },
  {
    icon: 'arrow-ne',
    label: 'LeetCode',
    meta: 'leetcode.com/u/adhupraba',
    kind: 'link',
    href: 'https://leetcode.com/u/adhupraba/',
    keys: 'dsa algorithms practice problems',
  },
  {
    icon: 'arrow-ne',
    label: 'Résumé',
    meta: 'PDF · new tab',
    kind: 'link',
    href: RESUME_URL,
    keys: 'cv pdf download resume',
  },
  {
    icon: 'arrow-ne',
    label: 'Send an email',
    meta: EMAIL,
    kind: 'link',
    href: `mailto:${EMAIL}`,
    keys: 'mail contact hello write',
  },
  {
    icon: 'copy',
    label: 'Copy email address',
    meta: EMAIL,
    kind: 'copy',
    keys: 'clipboard mail contact',
  },
];

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Small inline SVG icon referencing the sprite in index.html. */
function makeIcon(symbol) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${symbol}`);
  svg.appendChild(use);
  return svg;
}

function isTypingTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select'));
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (error) {
    return false;
  }
}

/** Build searchable jump targets from the page's projects, roles and skills. */
function buildDynamicItems() {
  const items = [];

  document.querySelectorAll('.project').forEach((project) => {
    const label = project.querySelector('.project__title')?.textContent.trim() || 'Project';
    const meta = project.querySelector('.project__meta')?.textContent.trim() || 'Project';
    const desc = project.querySelector('.project__desc')?.textContent.trim() || '';
    const stack = Array.from(project.querySelectorAll('.project__stack li'))
      .map((li) => li.textContent.trim())
      .join(' ');
    const features = Array.from(project.querySelectorAll('.project__features li'))
      .map((li) => li.textContent.trim())
      .join(' ');
    items.push({
      icon: 'arrow-down',
      label,
      meta: `Project · ${meta.replace(/^\d+\s*—\s*/, '')}`,
      kind: 'target',
      element: project,
      keys: `project work case ${label} ${desc} ${stack} ${features} ${meta}`.toLowerCase(),
    });
  });

  document.querySelectorAll('.role').forEach((role) => {
    const company = role.dataset.company || '';
    const roleTitle = role.dataset.role || '';
    const period = role.dataset.period || '';
    const focus = role.dataset.focus || '';
    items.push({
      icon: 'arrow-down',
      label: company,
      meta: `${roleTitle} · ${period}`,
      kind: 'target',
      openRole: true,
      element: role,
      keys: `role work experience job career ${company} ${roleTitle} ${period} ${focus}`.toLowerCase(),
    });
  });

  document.querySelectorAll('.kit-group').forEach((group) => {
    const category = group.querySelector('.kit-group__cat')?.textContent.trim() || '';
    group.querySelectorAll('.kit-word').forEach((word) => {
      const label = word.querySelector('.kit-word__text')?.textContent.trim() || '';
      if (!label) return;
      items.push({
        icon: 'arrow-down',
        label,
        meta: `Skill · ${category}`,
        kind: 'skill',
        element: word,
        section: document.getElementById('skills'),
        keys: `skill tool tech ${label} ${category}`.toLowerCase(),
      });
    });
  });

  return items;
}

/**
 * Command palette + copy-email actions + toast.
 * Opens with ⌘K / Ctrl+K, or `/` when not typing. Native <dialog> handles
 * focus trapping and returns focus to the opener on close.
 */
export function initPalette() {
  const dialog = document.getElementById('palette');
  const input = document.getElementById('palette-input');
  const list = document.getElementById('palette-list');
  const closeBtn = dialog?.querySelector('[data-palette-close]');
  const openers = Array.from(document.querySelectorAll('[data-open-palette]'));
  const toast = document.getElementById('toast');
  const reduceMotion = prefersReducedMotion();
  const allItems = ITEMS.concat(buildDynamicItems());
  const flashTimers = new WeakMap();

  /* ── Toast ── */
  let toastTimer = 0;
  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-on');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-on'), 2800);
  }

  /* ── Copy email buttons ── */
  const copyButtons = Array.from(document.querySelectorAll('[data-copy-email]'));
  for (const button of copyButtons) {
    let resetTimer = 0;
    button.addEventListener('click', async () => {
      const text = button.dataset.copyEmail || EMAIL;
      const ok = await copyText(text);
      const labelEl = button.querySelector('[data-copy-label]');
      showToast(ok ? `Email copied — ${text}` : `Couldn't copy — email is ${text}`);
      if (labelEl) {
        labelEl.textContent = ok ? 'Copied' : 'Copy failed';
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          labelEl.textContent = 'Copy email';
        }, 2200);
      }
    });
  }

  /* ── Palette ── */
  if (!dialog || !input || !list || typeof dialog.showModal !== 'function') return;

  let filtered = allItems.slice();
  let selectedIndex = 0;

  function scrollToSection(target) {
    const el = target === '#top' ? document.getElementById('top') : document.querySelector(target);
    if (!el) return;
    el.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
    try {
      history.replaceState(null, '', target);
    } catch (error) {
      /* file:// or sandboxed contexts can reject history updates */
    }
  }

  function flashSkill(el) {
    const previous = el.style.getPropertyValue('--hi');
    const hadPrevious = previous !== '';
    el.style.setProperty('--hi', '1');
    const oldTimer = flashTimers.get(el);
    if (oldTimer) window.clearTimeout(oldTimer);
    const timer = window.setTimeout(() => {
      flashTimers.delete(el);
      if (hadPrevious) el.style.setProperty('--hi', previous);
      else el.style.removeProperty('--hi');
    }, 1700);
    flashTimers.set(el, timer);
  }

  function jumpToElement(item) {
    if (!item.element || !item.element.isConnected) return;
    if (item.openRole) {
      const toggle = item.element.querySelector('[data-role-toggle]');
      if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    }
    const target = item.kind === 'skill' ? item.section || item.element : item.element;
    target.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    try {
      history.replaceState(null, '', item.kind === 'skill' ? '#skills' : item.openRole ? '#work' : '#projects');
    } catch (error) {
      /* ignore sandboxed history */
    }
    if (item.kind === 'skill') flashSkill(item.element);
  }

  function openExternal(href) {
    if (href.startsWith('mailto:')) {
      const link = document.createElement('a');
      link.href = href;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    window.open(href, '_blank', 'noopener,noreferrer');
  }

  function runItem(item) {
    closePalette();
    if (!item) return;
    if (item.kind === 'section') {
      // Let the dialog close first so scroll-padding and layout settle.
      window.setTimeout(() => scrollToSection(item.target), reduceMotion ? 0 : 40);
    } else if (item.kind === 'target' || item.kind === 'skill') {
      window.setTimeout(() => jumpToElement(item), reduceMotion ? 0 : 50);
    } else if (item.kind === 'link') {
      openExternal(item.href);
    } else if (item.kind === 'copy') {
      copyText(EMAIL).then((ok) => {
        showToast(ok ? `Email copied — ${EMAIL}` : `Couldn't copy — email is ${EMAIL}`);
      });
    }
  }

  function setSelected(index, { scroll = true } = {}) {
    if (!filtered.length) {
      selectedIndex = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    selectedIndex = ((index % filtered.length) + filtered.length) % filtered.length;
    const options = list.querySelectorAll('.palette__item');
    options.forEach((option, i) => {
      const active = i === selectedIndex;
      option.setAttribute('aria-selected', String(active));
      if (active) {
        input.setAttribute('aria-activedescendant', option.id);
        if (scroll) option.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function renderList() {
    const query = input.value.trim().toLowerCase();
    const tokens = query ? query.split(/\s+/) : [];
    const ranked = [];
    allItems.forEach((item, order) => {
      const label = item.label.toLowerCase();
      const meta = item.meta.toLowerCase();
      const haystack = `${label} ${item.keys} ${meta}`;
      if (tokens.length && !tokens.every((token) => haystack.includes(token))) return;
      let score = 0;
      if (tokens.length) {
        if (tokens.every((token) => label.includes(token))) score = 100;
        if (label.startsWith(query)) score += 50;
        if (tokens.every((token) => meta.includes(token))) score += 10;
      }
      ranked.push({ item, score, order });
    });
    ranked.sort((a, b) => b.score - a.score || a.order - b.order);
    filtered = ranked.map((entry) => entry.item);

    list.textContent = '';
    if (!filtered.length) {
      const empty = document.createElement('li');
      empty.className = 'palette__empty';
      empty.setAttribute('role', 'presentation');
      empty.textContent = 'No matches — try "kafka", "fshare" or "email".';
      list.appendChild(empty);
      selectedIndex = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((item, index) => {
      const option = document.createElement('li');
      option.className = 'palette__item';
      option.id = `palette-opt-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');

      const idx = document.createElement('span');
      idx.className = 'palette__item-idx';
      if (item.icon) idx.appendChild(makeIcon(item.icon));
      else idx.textContent = item.idx;

      const label = document.createElement('span');
      label.className = 'palette__item-label';
      label.textContent = item.label;

      const meta = document.createElement('span');
      meta.className = 'palette__item-meta';
      meta.textContent = item.meta;

      option.append(idx, label, meta);
      option.addEventListener('pointermove', () => {
        if (selectedIndex !== index) setSelected(index, { scroll: false });
      });
      option.addEventListener('click', () => runItem(item));
      frag.appendChild(option);
    });
    list.appendChild(frag);
    setSelected(0);
  }

  function openPalette() {
    if (dialog.open) return;
    input.value = '';
    renderList();
    try {
      dialog.showModal();
    } catch (error) {
      dialog.setAttribute('open', '');
    }
    input.setAttribute('aria-expanded', 'true');
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => input.focus({ preventScroll: true }));
  }

  function closePalette() {
    if (!dialog.open) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  dialog.addEventListener('close', () => {
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closePalette();
  });

  closeBtn?.addEventListener('click', closePalette);
  openers.forEach((opener) => opener.addEventListener('click', openPalette));

  input.addEventListener('input', renderList);

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected(selectedIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected(selectedIndex - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (selectedIndex >= 0) runItem(filtered[selectedIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
  });

  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'k') {
      event.preventDefault();
      if (dialog.open) closePalette();
      else openPalette();
      return;
    }
    if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (dialog.open || isTypingTarget(event.target)) return;
      event.preventDefault();
      openPalette();
    }
  });
}
