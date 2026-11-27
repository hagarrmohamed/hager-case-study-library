// Building blocks shared by several views.
import { app, go, replaceHash } from '../app/context.js';
import { h, append, btn, badge, clear, toast, errorText, confirmDialog, modal, emptyState, pageHeader, menuButton } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createForm } from '../ui/fields.js';
import { STATUSES, VISIBILITY, CONCLUSIONS, CATEGORIES, PLATFORMS, OBJECTIVES, TABLES, label } from '../core/schema.js';
import { matches } from '../core/search.js';
import { fmtDate, relTime, downloadBlob, debounce } from '../core/util.js';
import { FILTER_PRESETS, publishedState, experimentDate } from '../core/derive.js';
import { experimentsCsv } from '../core/backup.js';
import { ConflictError } from '../core/errors.js';

export const statusBadge = (s) => badge(label(STATUSES, s) || 'Draft', { running: 'accent', completed: 'good', inconclusive: 'warn', archived: 'neutral', planned: 'info' }[s] || 'neutral');
export const conclusionBadge = (c) => (c ? badge(label(CONCLUSIONS, c), { validated: 'good', partially: 'good', rejected: 'bad', inconclusive: 'warn', more_data: 'warn' }[c]) : null);

export function visibilityBadge(e) {
  const pub = publishedState(app.store, e.id);
  const v = e.visibility || 'private';
  return h('span', { class: 'vis' },
    badge(label(VISIBILITY, v), v === 'public' ? 'accent' : v === 'client' ? 'info' : 'neutral', v === 'public' ? 'globe' : v === 'client' ? 'share' : 'lock'),
    pub.public ? badge('Published', 'good', 'check') : null, pub.client ? badge('Shared', 'info') : null);
}

export function recordLink(table, id) {
  const r = app.store.get(table, id);
  if (!r) return h('span', { class: 'muted' }, '—');
  return h('a', { href: `#/${TABLES[table].route}/${id}` }, app.store.title(table, id));
}

const opt = (v, l, cur) => h('option', { value: v, selected: cur === v }, l);

/**
 * Filterable, sortable experiment table.
 * fixed: filters that are locked (e.g. {industry_id}) — not shown in the bar.
 */
export function experimentTable({ fixed = {}, query = {}, syncUrl = false, title } = {}) {
  const s = app.store;
  const f = {
    q: query.q || '', industry_id: query.industry || '', project_id: query.project || '', platform: query.platform || '',
    objective: query.objective || '', category: query.category || '', status: query.status || '', visibility: query.visibility || '',
    outcome: query.outcome || '', from: query.from || '', to: query.to || '', preset: query.f || '', sort: query.sort || 'updated',
    archived: query.archived === '1',
  };
  const root = h('div', { class: 'xtable' });
  const tableHost = h('div');
  const countEl = h('span', { class: 'muted small' });

  const uniq = (key) => [...new Set(s.all('experiments').map((e) => e[key]).filter(Boolean))].sort();

  function filtered() {
    let list = s.all('experiments');
    for (const [k, v] of Object.entries(fixed)) list = list.filter((e) => e[k] === v);
    if (!f.archived && f.status !== 'archived') list = list.filter((e) => e.status !== 'archived');
    if (f.industry_id) list = list.filter((e) => e.industry_id === f.industry_id);
    if (f.project_id) list = list.filter((e) => e.project_id === f.project_id);
    for (const k of ['platform', 'objective', 'category', 'status', 'visibility']) if (f[k]) list = list.filter((e) => e[k] === f[k]);
    if (f.outcome) list = list.filter((e) => (f.outcome === 'none' ? !e.conclusion : e.conclusion === f.outcome));
    if (f.from) list = list.filter((e) => experimentDate(e) >= f.from);
    if (f.to) list = list.filter((e) => experimentDate(e) <= f.to);
    if (f.preset && FILTER_PRESETS[f.preset]) list = list.filter(FILTER_PRESETS[f.preset][1]);
    if (f.q) {
      list = list.filter((e) => matches({ ...e, _ind: s.title('industries', e.industry_id), _proj: s.title('projects', e.project_id),
        _changes: s.all('change_log').filter((c) => c.experiment_id === e.id).map((c) => [c.description, c.reason, c.result].join(' ')).join(' ') }, f.q));
    }
    const key = { updated: (e) => e.updated_at, created: (e) => e.created_at, date: (e) => experimentDate(e) || '', title: (e) => (e.title || '').toLowerCase() }[f.sort] || ((e) => e.updated_at);
    list.sort((a, b) => (f.sort === 'title' ? key(a).localeCompare(key(b)) : String(key(b)).localeCompare(String(key(a)))));
    return list;
  }

  function sync() {
    if (!syncUrl) return;
    const p = new URLSearchParams();
    const map = { q: 'q', industry_id: 'industry', project_id: 'project', platform: 'platform', objective: 'objective', category: 'category', status: 'status', visibility: 'visibility', outcome: 'outcome', from: 'from', to: 'to', preset: 'f' };
    for (const [k, qk] of Object.entries(map)) if (f[k]) p.set(qk, f[k]);
    if (f.sort !== 'updated') p.set('sort', f.sort);
    if (f.archived) p.set('archived', '1');
    const base = location.hash.split('?')[0];
    replaceHash(p.toString() ? `${base}?${p}` : base);
  }

  function renderTable() {
    const list = filtered();
    countEl.textContent = `${list.length} experiment${list.length === 1 ? '' : 's'}`;
    clear(tableHost);
    if (!list.length) {
      const any = s.all('experiments').some((e) => Object.entries(fixed).every(([k, v]) => e[k] === v));
      tableHost.append(any
        ? emptyState({ ic: 'search', title: 'No experiments match these filters', text: 'Try removing a filter or changing the search.' })
        : emptyState({ ic: 'experiment', title: 'No experiments yet', text: 'Document your first test: the problem, the change, the evidence and what you learned.',
          action: h('a', { class: 'btn btn-primary', href: `#/experiments/new${fixed.industry_id ? `?industry=${fixed.industry_id}` : fixed.project_id ? `?project=${fixed.project_id}` : ''}` }, icon('plus', 18), 'New experiment') }));
      return;
    }
    tableHost.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-rows' },
      h('thead', null, h('tr', null, ['Experiment', fixed.industry_id ? null : 'Industry', 'Platform', 'Category', 'Status', 'Outcome', 'Visibility', 'Date', 'Updated'].filter(Boolean).map((t) => h('th', null, t)))),
      h('tbody', null, list.map((e) => h('tr', { class: 'row-link', onClick: (ev) => { if (!ev.target.closest('a')) go(`#/experiments/${e.id}`); } },
        h('td', { 'data-label': 'Experiment' }, h('a', { class: 'row-title', href: `#/experiments/${e.id}` }, e.title || 'Untitled experiment'),
          e.project_id ? h('div', { class: 'muted small' }, s.title('projects', e.project_id)) : null),
        fixed.industry_id ? null : h('td', { 'data-label': 'Industry' }, s.title('industries', e.industry_id)),
        h('td', { 'data-label': 'Platform' }, e.platform || '—'),
        h('td', { 'data-label': 'Category' }, e.category || '—'),
        h('td', { 'data-label': 'Status' }, statusBadge(e.status)),
        h('td', { 'data-label': 'Outcome' }, conclusionBadge(e.conclusion) || h('span', { class: 'muted' }, '—')),
        h('td', { 'data-label': 'Visibility' }, visibilityBadge(e)),
        h('td', { 'data-label': 'Date', class: 'nowrap' }, fmtDate(experimentDate(e))),
        h('td', { 'data-label': 'Updated', class: 'nowrap muted' }, relTime(e.updated_at))))))));
  }

  const onF = (k) => (e) => { f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; sync(); renderTable(); };
  const sel = (k, l, options) => h('label', { class: 'filter' }, h('span', { class: 'sr-only' }, l),
    h('select', { class: 'input input-sm', onChange: onF(k), 'aria-label': l }, opt('', l, f[k]), options.map(([v, t]) => opt(v, t, f[k]))));
  const industriesOpts = s.all('industries').sort((a, b) => a.name.localeCompare(b.name)).map((i) => [i.id, i.name]);
  const projOpts = s.all('projects').filter((p) => !fixed.industry_id || p.industry_id === fixed.industry_id).sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.id, p.name]);
  const q = h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search titles, notes, changes, results…', value: f.q, 'aria-label': 'Search experiments', onInput: debounce((e) => { f.q = e.target.value; sync(); renderTable(); }, 200) });

  const bar = h('div', { class: 'filters' },
    h('div', { class: 'filter filter-search' }, icon('search', 16), q),
    fixed.industry_id ? null : sel('industry_id', 'All industries', industriesOpts),
    fixed.project_id ? null : sel('project_id', 'All projects', projOpts),
    sel('platform', 'All platforms', [...new Set([...PLATFORMS, ...uniq('platform')])].map((x) => [x, x])),
    sel('objective', 'All objectives', [...new Set([...OBJECTIVES, ...uniq('objective')])].map((x) => [x, x])),
    sel('category', 'All categories', [...new Set([...CATEGORIES, ...uniq('category')])].map((x) => [x, x])),
    sel('status', 'Any status', STATUSES),
    sel('visibility', 'Any visibility', VISIBILITY),
    sel('outcome', 'Any outcome', [...CONCLUSIONS, ['none', 'No conclusion yet']]),
    sel('preset', 'All records', Object.entries(FILTER_PRESETS).map(([k, [l]]) => [k, l])),
    h('label', { class: 'filter filter-date' }, h('span', null, 'From'), h('input', { type: 'date', class: 'input input-sm', value: f.from, onInput: onF('from') })),
    h('label', { class: 'filter filter-date' }, h('span', null, 'To'), h('input', { type: 'date', class: 'input input-sm', value: f.to, onInput: onF('to') })),
    h('label', { class: 'filter' }, h('span', { class: 'sr-only' }, 'Sort'), h('select', { class: 'input input-sm', 'aria-label': 'Sort by', onChange: onF('sort') },
      opt('updated', 'Last updated', f.sort), opt('created', 'Date created', f.sort), opt('date', 'Experiment date', f.sort), opt('title', 'Title A–Z', f.sort))),
    h('label', { class: 'filter filter-check' }, h('input', { type: 'checkbox', checked: f.archived, onChange: onF('archived') }), 'Show archived'));

  append(root, [
    title ? h('div', { class: 'section-head' }, h('h2', null, title)) : null,
    bar,
    h('div', { class: 'xtable-meta' }, countEl,
      btn('Export CSV', { size: 'sm', kind: 'ghost', ic: 'download', onClick: () => downloadBlob(experimentsCsv(s, filtered()), `experiments-${new Date().toISOString().slice(0, 10)}.csv`) })),
    tableHost]);
  renderTable();
  return root;
}

/** handle a conflict when saving: reload / overwrite / cancel */
export async function saveWithConflict(table, rec) {
  try {
    return await app.store.save(table, rec);
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e;
    const choice = await new Promise((resolve) => {
      let c = 'cancel';
      modal({
        title: 'This record changed elsewhere', size: 'sm', onClose: () => resolve(c),
        body: h('p', null, 'It was saved from another tab or device after you opened it. Overwrite it with your version, or keep the other version? (Overwriting keeps the other version in the experiment history.)'),
        actions: [
          { label: 'Cancel' },
          { label: 'Keep other version', onClick: (m) => { c = 'reload'; m.close(); } },
          { label: 'Overwrite with mine', kind: 'danger', onClick: (m) => { c = 'force'; m.close(); } },
        ],
      });
    });
    if (choice === 'force') return app.store.save(table, rec, { force: true });
    if (choice === 'reload') { await app.store.reload(table); location.reload(); }
    return null;
  }
}

/**
 * Generic create/edit page for simple records.
 * o: {table, id, groups, defaults, back:[label,href], heading, after(rec, form) => nodes, onSaved(rec), actions(rec)}
 */
export function entityFormPage(o) {
  const s = app.store;
  const existing = o.id ? s.get(o.table, o.id) : null;
  if (o.id && !existing) return emptyState({ ic: 'alert', title: `${TABLES[o.table].label} not found`, text: 'It may have been deleted.', action: h('a', { class: 'btn', href: o.back[1] }, 'Back') });
  const form = createForm(o.groups, existing || o.defaults || {}, { store: s });
  const state = h('span', { class: 'save-state muted small', 'aria-live': 'polite' });
  form.onChange(() => { state.textContent = form.isDirty() ? 'Unsaved changes' : ''; });
  app.guard = () => form.isDirty();
  let saving = false;
  const save = async () => {
    if (saving || !form.validate()) return;
    saving = true; state.textContent = 'Saving…';
    try {
      const rec = await saveWithConflict(o.table, { ...(existing || {}), ...form.values, ...(o.beforeSave ? o.beforeSave(form.values) : {}) });
      if (!rec) { state.textContent = 'Not saved'; return; }
      form.markClean();
      state.textContent = 'Saved';
      toast(`${TABLES[o.table].label} saved`);
      app.guard = null;
      if (o.onSaved) o.onSaved(rec, !existing);
      else if (!existing) go(`#/${TABLES[o.table].route}/${rec.id}`);
    } catch (e) {
      state.textContent = 'Not saved';
      toast(errorText(e), 'error');
    } finally { saving = false; }
  };
  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } };
  const page = h('div', { class: 'page page-form', onKeydown: onKey },
    pageHeader(o.heading || (existing ? s.title(o.table, existing.id) : `New ${TABLES[o.table].label.toLowerCase()}`), {
      back: o.back, sub: o.sub,
      actions: [...(existing && o.actions ? o.actions(existing) : []), existing ? deleteMenu(o.table, existing, o.back[1]) : null].filter(Boolean),
    }),
    h('form', { class: 'card form-card', onSubmit: (e) => { e.preventDefault(); save(); } }, form.el,
      h('div', { class: 'form-actions sticky-actions' }, state,
        h('a', { class: 'btn btn-secondary', href: o.back[1] }, 'Cancel'),
        btn('Save', { kind: 'primary', ic: 'save', type: 'submit' }))),
    existing && o.after ? o.after(existing, form) : null);
  return page;
}

export function deleteMenu(table, rec, afterHref) {
  const items = [];
  if ('archived' in rec || ['industries', 'projects'].includes(table)) {
    items.push({ label: rec.archived ? 'Unarchive' : 'Archive', ic: 'archive', onClick: async () => {
      try { await app.store.patch(table, rec.id, { archived: !rec.archived }); toast(rec.archived ? 'Restored from archive' : 'Archived — hidden from lists but nothing is deleted'); go(location.hash); }
      catch (e) { toast(errorText(e), 'error'); }
    } });
  }
  if (['industries', 'experiments', 'creatives', 'research', 'insights', 'projects'].includes(table)) {
    items.push({ label: 'Duplicate', ic: 'copy', onClick: async () => {
      try { const c = await app.store.duplicate(table, rec.id); toast('Duplicated'); go(`#/${TABLES[table].route}/${c.id}${table === 'experiments' ? '/edit' : ''}`); }
      catch (e) { toast(errorText(e), 'error'); }
    } });
  }
  items.push('-', { label: 'Delete…', ic: 'trash', danger: true, onClick: () => deleteRecordFlow(table, rec, afterHref) });
  return menuButton('', items);
}

export async function deleteRecordFlow(table, rec, afterHref) {
  const s = app.store;
  const im = s.impact(table, rec.id);
  const name = s.title(table, rec.id);
  const details = [];
  if (table === 'industries') {
    details.push(`${im.projects} project(s) and ${im.experiments} experiment(s) in this industry will be permanently deleted`);
    if (im.changes) details.push(`${im.changes} change log entr${im.changes === 1 ? 'y' : 'ies'}`);
    if (im.unlinked) details.push(`${im.unlinked} creative / research / insight record(s) will be kept but no longer linked to an industry`);
  }
  if (table === 'experiments' && im.changes) details.push(`${im.changes} change log entr${im.changes === 1 ? 'y' : 'ies'} will be deleted`);
  if (table === 'projects' && im.unlinkedExperiments) details.push(`${im.unlinkedExperiments} experiment(s) will be kept and simply detached from this project`);
  if (im.files) details.push(`${im.files} uploaded file(s) will be permanently deleted from storage`);
  if (im.versions) details.push(`${im.versions} public/client version(s) will be deleted${im.published ? `, ${im.published} of them currently published (they will be unpublished)` : ''}`);
  const heavy = table === 'industries' || im.files > 0 || im.published > 0;
  const ok = await confirmDialog({
    title: `Delete ${TABLES[table].label.toLowerCase()}?`, danger: true, confirmLabel: 'Delete permanently',
    message: h('div', null, h('p', null, `“${name}” will be permanently deleted. This cannot be undone.`),
      table === 'industries' || table === 'projects' ? h('p', { class: 'muted small' }, 'Tip: Archive hides it without deleting anything. Settings & Backup can export everything first.') : null),
    details: details.length ? details : null,
    requireText: heavy ? (table === 'industries' ? rec.name : 'DELETE') : null,
  });
  if (!ok) return;
  try {
    await s.deleteRecord(table, rec.id);
    toast('Deleted');
    app.guard = null;
    go(afterHref);
  } catch (e) { toast(`Delete failed: ${errorText(e)}`, 'error'); }
}

/** linked-record chips + a picker to add/remove links */
export function linkPicker({ table, id, other, title, emptyText }) {
  const s = app.store;
  const root = h('div', { class: 'link-picker' });
  const render = () => {
    const linked = s.linked(table, id, other).filter(Boolean);
    clear(root).append(
      h('div', { class: 'link-picker-head' }, h('h3', null, title), btn('Link…', { size: 'sm', ic: 'link', onClick: pick })),
      linked.length ? h('ul', { class: 'linked-list' }, linked.map((r) => h('li', null,
        h('a', { href: `#/${TABLES[other].route}/${r.id}` }, s.title(other, r.id)),
        other === 'experiments' ? statusBadge(r.status) : null,
        btn('', { size: 'sm', kind: 'ghost', ic: 'x', 'aria-label': `Unlink ${s.title(other, r.id)}`, onClick: async () => { await s.unlink(table, id, other, r.id); render(); } }))))
        : h('p', { class: 'muted small' }, emptyText || 'Nothing linked yet.'));
  };
  const pick = () => {
    const cur = new Set(s.linked(table, id, other).map((r) => r.id));
    const list = s.all(other).filter((r) => !(other === table && r.id === id));
    const q = h('input', { type: 'search', class: 'input', placeholder: 'Filter…', 'aria-label': 'Filter records' });
    const box = h('div', { class: 'pick-list' });
    const fill = () => {
      clear(box);
      const vis = list.filter((r) => matches(r, q.value, [TABLES[other].title, 'tags']));
      if (!vis.length) box.append(h('p', { class: 'muted' }, list.length ? 'No matches.' : `No ${TABLES[other].plural.toLowerCase()} yet.`));
      vis.forEach((r) => box.append(h('label', { class: 'pick-row' }, h('input', { type: 'checkbox', checked: cur.has(r.id), onChange: (e) => { if (e.target.checked) cur.add(r.id); else cur.delete(r.id); } }),
        h('span', null, s.title(other, r.id)), r.industry_id && other !== 'industries' ? h('span', { class: 'muted small' }, s.title('industries', r.industry_id)) : null)));
    };
    q.addEventListener('input', fill);
    fill();
    modal({ title, size: 'md', body: h('div', { class: 'stack' }, q, box), actions: [{ label: 'Cancel' }, { label: 'Save links', kind: 'primary', onClick: async (m) => {
      try { await s.setLinks(table, id, other, [...cur]); m.close(); render(); toast('Links updated'); } catch (e) { toast(errorText(e), 'error'); }
    } }] });
  };
  render();
  return root;
}

/** read-only label/value grid for a record */
export function detailGrid(rec, fields) {
  const rows = fields.filter((f) => {
    const v = rec[f.k];
    return !(v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length));
  });
  if (!rows.length) return h('p', { class: 'muted' }, 'Nothing recorded yet.');
  return h('dl', { class: 'details' }, rows.map((f) => {
    let v = rec[f.k];
    if (f.type === 'industry') v = recordLink('industries', v);
    else if (f.type === 'project') v = recordLink('projects', v);
    else if (f.type === 'date') v = fmtDate(v);
    else if (f.type === 'select') v = label((f.options || []).map((o) => (Array.isArray(o) ? o : [o, o])), v);
    else if (f.type === 'tags') v = h('span', { class: 'chips' }, v.map((t) => h('span', { class: 'chip chip-static' }, t)));
    else if (f.type === 'url') v = h('a', { href: v, target: '_blank', rel: 'noopener noreferrer' }, v);
    return h('div', { class: ['detail', f.type === 'textarea' ? 'detail-wide' : '', f.tone && `tone-${f.tone}`] },
      h('dt', null, f.label), h('dd', null, typeof v === 'string' ? h('div', { class: 'prose' }, v) : v));
  }));
}
