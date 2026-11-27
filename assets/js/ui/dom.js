// DOM helpers, toasts, modals, confirmations and the image lightbox.
// User content is always inserted as text nodes — never as HTML.
import { icon } from './icons.js';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' && 'value' in el) el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'open') el[k] = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === '') continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

export function btn(label, { kind = 'secondary', ic, onClick, title, type = 'button', size, disabled, class: extra, ...rest } = {}) {
  return h('button', { type, class: ['btn', `btn-${kind}`, size && `btn-${size}`, !label && 'btn-icon', extra], onClick, title: title || (!label ? rest['aria-label'] : null), disabled, ...rest },
    ic ? icon(ic, size === 'sm' ? 16 : 18) : null, label ? h('span', null, label) : null);
}

export function linkBtn(label, href, { kind = 'secondary', ic, size, ...rest } = {}) {
  return h('a', { href, class: ['btn', `btn-${kind}`, size && `btn-${size}`], ...rest }, ic ? icon(ic, size === 'sm' ? 16 : 18) : null, label ? h('span', null, label) : null);
}

export function badge(text, tone = 'neutral', ic) {
  return h('span', { class: `badge badge-${tone}` }, ic ? icon(ic, 13) : null, text);
}

export function emptyState({ ic = 'info', title, text, action }) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon(ic, 22)), h('h3', null, title), text ? h('p', null, text) : null, action || null);
}

export function spinner(text = 'Loading…') {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spin' }), text);
}

export function pageHeader(title, { sub, actions = [], back } = {}) {
  return h('header', { class: 'page-head' },
    h('div', { class: 'page-head-text' },
      back ? h('a', { class: 'back-link', href: back[1] }, icon('arrowLeft', 15), back[0]) : null,
      h('h1', null, title), sub ? h('p', { class: 'page-sub' }, sub) : null),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null);
}

/** pre-wrapped long text; empty -> muted dash */
export function prose(text, empty = '—') {
  const s = String(text ?? '').trim();
  return s ? h('div', { class: 'prose' }, s) : h('span', { class: 'muted' }, empty);
}

// ---------------------------------------------------------------- toasts ---
let toastRoot;
export function toast(message, type = 'success', ms = 3200) {
  if (!toastRoot) { toastRoot = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(toastRoot); }
  const t = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check', 16), h('span', null, message));
  toastRoot.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, type === 'error' ? Math.max(ms, 6000) : ms);
}

export function errorText(e) {
  if (!e) return 'Something went wrong';
  if (/Failed to fetch|NetworkError/i.test(e.message)) return 'Network error — check your connection and try again.';
  return e.message || String(e);
}

// ---------------------------------------------------------------- modals ---
const openModals = [];
export function modal({ title, body, actions = [], size = 'md', onClose, dismissable = true }) {
  const prevFocus = document.activeElement;
  const titleId = `m-${Math.random().toString(36).slice(2)}`;
  const close = () => {
    overlay.remove();
    openModals.splice(openModals.indexOf(api), 1);
    document.removeEventListener('keydown', onKey, true);
    if (!openModals.length) document.body.classList.remove('modal-open');
    onClose && onClose();
    prevFocus && prevFocus.focus && prevFocus.focus();
  };
  const onKey = (e) => {
    if (openModals[openModals.length - 1] !== api) return;
    if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = [...dialog.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  const foot = h('footer', { class: 'modal-foot' }, actions.map((a) => btn(a.label, { kind: a.kind || 'secondary', ic: a.ic, onClick: () => a.onClick ? a.onClick(api) : close(), disabled: a.disabled })));
  const dialog = h('div', { class: `modal modal-${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('header', { class: 'modal-head' }, h('h2', { id: titleId }, title), dismissable ? btn('', { kind: 'ghost', ic: 'x', 'aria-label': 'Close', onClick: () => close() }) : null),
    h('div', { class: 'modal-body' }, body),
    actions.length ? foot : null);
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => { if (e.target === overlay && dismissable) close(); } }, dialog);
  const api = { close, el: dialog, foot };
  openModals.push(api);
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => { const first = dialog.querySelector('.modal-body input, .modal-body textarea, .modal-body select, .modal-foot .btn-primary, .modal-foot .btn-danger'); (first || dialog).focus?.(); }, 20);
  return api;
}

/** resolves true/false. requireText: user must type this exact text to enable confirm. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, requireText, details }) {
  return new Promise((resolve) => {
    let ok = false;
    const input = requireText ? h('input', { class: 'input', 'aria-label': `Type ${requireText} to confirm`, autocomplete: 'off' }) : null;
    const body = h('div', { class: 'confirm-body' },
      typeof message === 'string' ? h('p', null, message) : message,
      details ? h('ul', { class: 'impact-list' }, details.map((d) => h('li', null, d))) : null,
      input ? h('label', { class: 'field' }, h('span', { class: 'label' }, `Type "${requireText}" to confirm`), input) : null);
    const m = modal({
      title, body, size: 'sm', onClose: () => resolve(ok),
      actions: [
        { label: 'Cancel', kind: 'secondary' },
        { label: confirmLabel, kind: danger ? 'danger' : 'primary', disabled: !!requireText, onClick: (api) => { ok = true; api.close(); } },
      ],
    });
    if (input) {
      const b = m.foot.lastChild;
      input.addEventListener('input', () => { b.disabled = input.value.trim() !== requireText.trim(); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !b.disabled) b.click(); });
    }
  });
}

// -------------------------------------------------------------- lightbox ---
/** items: [{src, caption, sub}] */
export function lightbox(items, start = 0) {
  let i = start;
  const img = h('img', { class: 'lb-img', alt: '' });
  const cap = h('div', { class: 'lb-cap' });
  const count = h('span', { class: 'lb-count' });
  const show = () => {
    const it = items[i];
    img.src = it.src; img.alt = it.caption || 'Screenshot';
    clear(cap).append(h('strong', null, it.caption || 'Untitled screenshot'), it.sub ? h('span', null, it.sub) : '');
    count.textContent = items.length > 1 ? `${i + 1} / ${items.length}` : '';
  };
  const go = (d) => { i = (i + d + items.length) % items.length; show(); };
  const close = () => { root.remove(); document.removeEventListener('keydown', key, true); document.body.classList.remove('modal-open'); };
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
  };
  const root = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Image viewer', onClick: (e) => { if (e.target === root || e.target.classList.contains('lb-stage')) close(); } },
    h('div', { class: 'lb-top' }, count,
      h('a', { class: 'btn btn-ghost-inv', href: '#', onClick: (e) => { e.preventDefault(); window.open(items[i].src, '_blank', 'noopener'); } }, icon('external', 16), h('span', null, 'Open original')),
      btn('', { kind: 'ghost-inv', ic: 'x', 'aria-label': 'Close viewer', onClick: close })),
    h('div', { class: 'lb-stage' },
      items.length > 1 ? btn('', { kind: 'ghost-inv', ic: 'chevronLeft', class: 'lb-prev', 'aria-label': 'Previous', onClick: () => go(-1) }) : null,
      img,
      items.length > 1 ? btn('', { kind: 'ghost-inv', ic: 'chevronRight', class: 'lb-next', 'aria-label': 'Next', onClick: () => go(1) }) : null),
    cap);
  document.body.appendChild(root);
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', key, true);
  show();
  root.querySelector('.lb-top .btn:last-child').focus();
}

/** simple dropdown menu attached to a button */
export function menuButton(label, items, { ic = 'more', kind = 'secondary' } = {}) {
  const wrap = h('div', { class: 'menu-wrap' });
  const list = h('div', { class: 'menu', role: 'menu', hidden: true });
  const close = () => { list.hidden = true; trigger.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const trigger = btn(label, { kind, ic, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label || 'More actions',
    onClick: () => {
      if (!list.hidden) return close();
      list.hidden = false; trigger.setAttribute('aria-expanded', 'true');
      setTimeout(() => document.addEventListener('click', outside, true));
      list.querySelector('button')?.focus();
    } });
  for (const it of items.filter(Boolean)) {
    if (it === '-') { list.appendChild(h('hr')); continue; }
    list.appendChild(h('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', onClick: () => { close(); it.onClick(); } }, it.ic ? icon(it.ic, 16) : null, it.label));
  }
  list.addEventListener('keydown', (e) => {
    const b = [...list.querySelectorAll('button')];
    const i = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
    if (e.key === 'Escape') { close(); trigger.focus(); }
  });
  wrap.append(trigger, list);
  return wrap;
}

export function tabs(items, active, onSelect) {
  return h('nav', { class: 'tabs', role: 'tablist' }, items.map((t) =>
    h('a', { href: t.href || '#', role: 'tab', 'aria-selected': String(t.id === active), class: t.id === active ? 'active' : '', onClick: t.href ? null : (e) => { e.preventDefault(); onSelect(t.id); } },
      t.label, t.count !== undefined ? h('span', { class: 'tab-count' }, String(t.count)) : null)));
}
