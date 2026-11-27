// Schema-driven forms with dirty tracking.
import { h, badge, clear } from './dom.js';
import { icon } from './icons.js';
import { clone } from '../core/util.js';

let seq = 0;

export function autogrow(ta) {
  const fit = () => {
    if (!ta.isConnected) return;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight + 2}px`;
  };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  if ('ResizeObserver' in window) {
    let w = 0;
    new ResizeObserver(([e]) => { if (Math.abs(e.contentRect.width - w) > 4) { w = e.contentRect.width; fit(); } }).observe(ta);
  }
  return ta;
}

const optPairs = (opts) => (opts || []).map((o) => (Array.isArray(o) ? o : [o, o]));

export function tagsInput(value, onChange, { suggestions = [], id, placeholder = 'Add tag and press Enter' } = {}) {
  let tags = Array.isArray(value) ? [...value] : [];
  const listId = `dl-${++seq}`;
  const chips = h('div', { class: 'chips' });
  const input = h('input', { class: 'tag-input', id, placeholder, list: suggestions.length ? listId : null, 'aria-label': 'Add tag' });
  const render = () => {
    clear(chips);
    tags.forEach((t, i) => chips.appendChild(h('span', { class: 'chip' }, t,
      h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove tag ${t}`, onClick: () => { tags.splice(i, 1); render(); onChange([...tags]); } }, icon('x', 12)))));
  };
  const add = () => {
    const parts = input.value.split(',').map((s) => s.trim()).filter(Boolean);
    let changed = false;
    for (const p of parts) if (!tags.some((t) => t.toLowerCase() === p.toLowerCase())) { tags.push(p); changed = true; }
    input.value = '';
    if (changed) { render(); onChange([...tags]); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
    else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); render(); onChange([...tags]); }
  });
  input.addEventListener('blur', add);
  render();
  const el = h('div', { class: 'tags-box', onClick: (e) => { if (e.target === el || e.target === chips) input.focus(); } }, chips, input,
    suggestions.length ? h('datalist', { id: listId }, suggestions.map((s) => h('option', { value: s }))) : null);
  el.setTags = (t) => { tags = [...(t || [])]; render(); };
  return el;
}

/**
 * @param {Array} groups  [{title?, fields:[...]}] or a flat field list
 * @param {object} initial  starting values
 * @param {{store, onChange?, grid?:boolean}} ctx
 */
export function createForm(groups, initial, ctx = {}) {
  const fields = Array.isArray(groups[0]?.fields) ? groups.flatMap((g) => g.fields) : groups;
  const vals = clone(initial) || {};
  let base = JSON.stringify(pick(vals, fields));
  const refreshers = [];
  const controls = {};
  const listeners = new Set(ctx.onChange ? [ctx.onChange] : []);

  const changed = (k) => {
    refreshers.forEach((r) => r(k));
    listeners.forEach((fn) => fn(k, vals));
  };

  function control(f) {
    const id = `f-${f.k}-${++seq}`;
    const set = (v) => { vals[f.k] = v; changed(f.k); };
    let el;
    switch (f.type) {
      case 'textarea': {
        el = autogrow(h('textarea', { id, rows: f.rows || 5, class: ['input', 'textarea', f.big && 'textarea-big'], placeholder: f.ph || '', onInput: (e) => set(e.target.value) }));
        el.value = vals[f.k] ?? '';
        break;
      }
      case 'select': {
        el = h('select', { id, class: 'input', onChange: (e) => set(e.target.value || null) },
          h('option', { value: '' }, '—'),
          optPairs(f.options).map(([v, l]) => h('option', { value: v, selected: vals[f.k] === v }, l)));
        break;
      }
      case 'combo': {
        const custom = ctx.store && f.customKey ? ctx.store.setting(`custom_${f.customKey}`, []) : [];
        const opts = [...new Set([...(f.options || []), ...custom])];
        const cur = vals[f.k] ?? '';
        const isCustom = cur && !opts.includes(cur);
        const txt = h('input', { class: 'input combo-text', 'aria-label': `${f.label} (custom)`, placeholder: 'Type a custom value', value: isCustom ? cur : '', hidden: !isCustom, onInput: (e) => set(e.target.value) });
        const sel = h('select', { id, class: 'input', onChange: (e) => {
          if (e.target.value === '__custom') { txt.hidden = false; txt.focus(); set(txt.value || null); }
          else { txt.hidden = true; set(e.target.value || null); }
        } }, h('option', { value: '' }, '—'), opts.map((o) => h('option', { value: o, selected: cur === o }, o)),
        h('option', { value: '__custom', selected: isCustom }, 'Custom…'));
        el = h('div', { class: 'combo' }, sel, txt);
        break;
      }
      case 'tags':
        el = tagsInput(vals[f.k], (t) => set(t), { id, suggestions: f.suggestions || [] });
        break;
      case 'check':
        el = h('input', { id, type: 'checkbox', checked: !!vals[f.k], onChange: (e) => set(e.target.checked) });
        break;
      case 'industry': {
        const sel = h('select', { id, class: 'input', required: f.required, onChange: (e) => set(e.target.value || null) });
        const fill = () => {
          const list = ctx.store.all('industries').filter((i) => !i.archived || i.id === vals[f.k]).sort((a, b) => a.name.localeCompare(b.name));
          clear(sel).append(h('option', { value: '' }, list.length ? 'Choose an industry…' : 'No industries yet — create one first'),
            ...list.map((i) => h('option', { value: i.id, selected: vals[f.k] === i.id }, i.name + (i.archived ? ' (archived)' : ''))));
        };
        fill();
        el = sel;
        break;
      }
      case 'project': {
        const sel = h('select', { id, class: 'input', onChange: (e) => set(e.target.value || null) });
        const fill = () => {
          const list = ctx.store.all('projects').filter((p) => (!vals.industry_id || p.industry_id === vals.industry_id) && (!p.archived || p.id === vals[f.k]))
            .sort((a, b) => a.name.localeCompare(b.name));
          if (vals[f.k] && !list.some((p) => p.id === vals[f.k])) vals[f.k] = null;
          clear(sel).append(h('option', { value: '' }, list.length ? 'No project' : vals.industry_id ? 'No projects in this industry' : 'Choose an industry first'),
            ...list.map((p) => h('option', { value: p.id, selected: vals[f.k] === p.id }, p.name)));
        };
        fill();
        refreshers.push((k) => { if (k === 'industry_id') fill(); });
        el = sel;
        break;
      }
      case 'date':
        el = h('input', { id, type: 'date', class: 'input', value: vals[f.k] || '', onInput: (e) => set(e.target.value || null) });
        break;
      case 'datetime':
        el = h('input', { id, type: 'datetime-local', class: 'input', value: (vals[f.k] || '').slice(0, 16), onInput: (e) => set(e.target.value || null) });
        break;
      default:
        el = h('input', { id, type: f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : f.type === 'number' ? 'number' : 'text',
          class: 'input', value: vals[f.k] ?? '', placeholder: f.ph || '', required: f.required, onInput: (e) => set(e.target.value) });
    }
    controls[f.k] = el;
    return { el, id };
  }

  function field(f) {
    const { el, id } = control(f);
    return h('div', { class: ['field', f.size === 'sm' ? 'span-1' : 'span-2', f.tone && `tone-${f.tone}`], dataset: { key: f.k } },
      h('label', { class: 'label', for: id },
        h('span', null, f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
        f.tone === 'fact' ? badge('Evidence', 'fact') : f.tone === 'assumption' ? badge('Assumption', 'assumption') : null),
      el,
      f.hint ? h('p', { class: 'hint' }, f.hint) : null,
      h('p', { class: 'field-error', hidden: true }));
  }

  const renderGroup = (g) => h('div', { class: 'form-grid' }, g.fields.map(field));
  let el = null;
  const build = () => Array.isArray(groups[0]?.fields)
    ? h('div', { class: 'form' }, groups.map((g) => h('section', { class: 'form-group' }, g.title && groups.length > 1 ? h('h3', { class: 'form-group-title' }, g.title) : null, renderGroup(g))))
    : h('div', { class: 'form' }, renderGroup({ fields }));

  return {
    get el() { return el || (el = build()); },
    values: vals,
    field,
    renderGroup,
    isDirty: () => JSON.stringify(pick(vals, fields)) !== base,
    markClean: () => { base = JSON.stringify(pick(vals, fields)); },
    onChange: (fn) => listeners.add(fn),
    focus: (k) => { const c = controls[k]; (c?.querySelector?.('input,select,textarea') || c)?.focus?.(); },
    validate() {
      let ok = true;
      const root = el || document;
      root.querySelectorAll('.field-error').forEach((p) => { p.hidden = true; });
      for (const f of fields) {
        let msg = '';
        const v = vals[f.k];
        if (f.required && (v === null || v === undefined || String(v).trim() === '')) msg = `${f.label.replace(/^\d+\.\s*/, '')} is required.`;
        else if (f.type === 'email' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) msg = 'Enter a valid email address.';
        else if (f.type === 'url' && v && !/^https?:\/\/\S+$/i.test(v)) msg = 'Enter a full URL starting with http:// or https://';
        if (msg) {
          ok = false;
          const box = root.querySelector(`[data-key="${f.k}"] .field-error`);
          if (box) { box.textContent = msg; box.hidden = false; }
        }
      }
      if (!ok) root.querySelector('.field-error:not([hidden])')?.closest('.field')?.querySelector('input,select,textarea')?.focus();
      return ok;
    },
  };
}

function pick(vals, fields) {
  const o = {};
  for (const f of fields) {
    const v = vals[f.k];
    o[f.k] = v === undefined || v === '' ? null : v;
  }
  return o;
}
