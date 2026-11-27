// The experiment editor — the main working surface of the library.
import { app, go, replaceHash } from '../app/context.js';
import { h, btn, clear, toast, errorText, confirmDialog, modal, emptyState, menuButton, badge, linkBtn } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createForm } from '../ui/fields.js';
import { evidenceGallery, compareView, referencesPanel } from '../ui/gallery.js';
import { metricsEditor } from '../ui/metrics-ui.js';
import { EXPERIMENT_SECTIONS, CHANGE_FIELDS, VISIBILITY, TABLES, flatten } from '../core/schema.js';
import { normalizeMetrics, emptyMetrics } from '../core/metrics.js';
import { clone, debounce, fmtDateTime, isBlank, downloadBlob, slugify } from '../core/util.js';
import { missingInfo } from '../core/derive.js';
import { experimentJson } from '../core/backup.js';
import { saveWithConflict, deleteRecordFlow, linkPicker } from './common.js';
import { publishingCard } from './publishing.js';

const AUTOSAVE_MS = 20000;

export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

export function render({ id, query }) {
  const s = app.store;
  let rec = id ? s.get('experiments', id) : null;
  if (id && !rec) return emptyState({ ic: 'alert', title: 'Experiment not found', text: 'It may have been deleted.', action: linkBtn('All experiments', '#/experiments') });

  const proj = s.get('projects', query.project);
  const initial = rec ? clone(rec) : {
    status: 'draft', visibility: 'private', title: '',
    industry_id: query.industry || proj?.industry_id || (s.all('industries').filter((i) => !i.archived).length === 1 ? s.all('industries').find((i) => !i.archived).id : null),
    project_id: proj?.id || null, metrics: emptyMetrics(),
  };
  const groups = EXPERIMENT_SECTIONS.filter((x) => x.fields.length);
  const form = createForm(groups, initial, { store: s });
  const vals = form.values;
  vals.visibility = vals.visibility || 'private';
  const mstate = { metrics: normalizeMetrics(initial.metrics) };
  let metricsBase = JSON.stringify(mstate.metrics);
  let baseVis = vals.visibility;
  const openForms = new Set();

  // ---- recovered draft / restored revision applied on top of the saved record
  const draftKey = `hcsl-draft-${rec ? rec.id : 'new'}`;
  const applyKey = sessionStorage.getItem('hcsl-apply');
  let recovered = null;
  if (applyKey === draftKey || (rec && applyKey === `hcsl-restore-${rec.id}`)) {
    sessionStorage.removeItem('hcsl-apply');
    const src = applyKey === draftKey ? JSON.parse(localStorage.getItem(draftKey) || 'null') : JSON.parse(sessionStorage.getItem(applyKey) || 'null');
    if (src) {
      Object.assign(vals, src.vals);
      if (src.metrics) mstate.metrics = normalizeMetrics(src.metrics);
      recovered = applyKey === draftKey ? 'draft' : 'revision';
    }
    sessionStorage.removeItem(`hcsl-restore-${rec?.id}`);
  }
  let draftOffer = null;
  if (!recovered) {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (d && (!rec || d.at > rec.updated_at) && (JSON.stringify(d.vals) !== JSON.stringify(Object.fromEntries(Object.keys(d.vals).map((k) => [k, vals[k] ?? null]))) || JSON.stringify(normalizeMetrics(d.metrics)) !== metricsBase)) draftOffer = d;
    } catch { /* ignore corrupt draft */ }
  }

  const isDirty = () => form.isDirty() || JSON.stringify(mstate.metrics) !== metricsBase || vals.visibility !== baseVis || [...openForms].some((f) => f.isDirty());
  app.guard = isDirty;

  // ---------------------------------------------------------------- saving --
  const stateEl = h('span', { class: 'save-state', 'aria-live': 'polite' });
  const setState = (t, tone = '') => { stateEl.textContent = t; stateEl.dataset.tone = tone; };
  let saving = null;

  async function save({ auto = false } = {}) {
    if (saving) return saving;
    if (!vals.industry_id) {
      if (!auto) {
        toast('Choose an industry first — every experiment belongs to one.', 'error');
        document.getElementById('sec-A')?.scrollIntoView({ behavior: 'smooth' });
        form.focus('industry_id');
      }
      return null;
    }
    saving = (async () => {
      setState(auto ? 'Autosaving…' : 'Saving…');
      try {
        const data = { ...(rec || {}), ...vals, metrics: clone(mstate.metrics), title: (vals.title || '').trim() || 'Untitled experiment' };
        delete data.created_at; delete data.updated_at;
        if (rec) data.id = rec.id;
        const saved = await saveWithConflict('experiments', data);
        if (!saved) { setState('Not saved', 'warn'); return null; }
        const wasNew = !rec;
        rec = saved;
        if (!vals.title) vals.title = saved.title;
        form.markClean();
        metricsBase = JSON.stringify(mstate.metrics);
        baseVis = saved.visibility;
        localStorage.removeItem(draftKey);
        localStorage.removeItem(`hcsl-draft-${rec.id}`);
        setState(`${auto ? 'Autosaved' : 'Saved'} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, 'ok');
        if (wasNew) {
          replaceHash(`#/experiments/${rec.id}/edit`);
          refreshAfterFirstSave();
        }
        updateTitle();
        return rec;
      } catch (e) {
        setState('Not saved', 'warn');
        toast(`Save failed: ${errorText(e)}`, 'error');
        return null;
      } finally { saving = null; }
    })();
    return saving;
  }

  const autosave = debounce(() => { if (rec && isDirty() && !openForms.size) save({ auto: true }); }, AUTOSAVE_MS);
  const keepDraft = debounce(() => {
    if (!isDirty()) return;
    try { localStorage.setItem(rec ? `hcsl-draft-${rec.id}` : draftKey, JSON.stringify({ at: new Date().toISOString(), vals: pickFormVals(), metrics: mstate.metrics })); } catch { /* storage full */ }
  }, 1200);
  function pickFormVals() { const o = {}; for (const g of groups) for (const f of g.fields) o[f.k] = vals[f.k] ?? null; o.visibility = vals.visibility; return o; }

  const onAnyChange = () => {
    if (isDirty()) setState('Unsaved changes', 'warn');
    keepDraft(); autosave(); updateProgress(); updateTitle();
  };
  form.onChange(onAnyChange);

  const ensureOwner = async () => { const r = rec || (await save()); return r ? { table: 'experiments', id: r.id } : null; };

  // ------------------------------------------------------------ top bar --
  const titleEl = h('span', { class: 'editor-title' });
  const updateTitle = () => { titleEl.textContent = (vals.title || '').trim() || (rec ? rec.title : 'New experiment'); };
  updateTitle();

  const visButtons = VISIBILITY.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(vals.visibility === v), dataset: { v },
    onClick: () => setVisibility(v) }, icon(v === 'private' ? 'lock' : v === 'client' ? 'share' : 'globe', 15), h('span', null, l)));
  const visHelp = h('div', { class: 'vis-help', hidden: vals.visibility === 'private' });
  const drawVisHelp = () => {
    visButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === vals.visibility)));
    clear(visHelp);
    visHelp.hidden = vals.visibility === 'private';
    if (vals.visibility === 'private') return;
    visHelp.append(icon('info', 16), h('span', null, vals.visibility === 'public'
      ? 'Marked Public. Nothing is visible yet: prepare a separate public version, choose exactly what to include, then publish it.'
      : 'Marked Client-only. Prepare a client version, then add it to a client share for a specific client.'),
    btn(`${rec && s.all('case_study_versions').some((x) => x.experiment_id === rec.id && x.audience === (vals.visibility === 'public' ? 'public' : 'client')) ? 'Open' : 'Prepare'} ${vals.visibility === 'public' ? 'public' : 'client'} version`, { size: 'sm', kind: 'primary', onClick: async () => {
      const r = rec && !isDirty() ? rec : await save();
      if (r) go(`#/publish/new?exp=${r.id}&audience=${vals.visibility === 'public' ? 'public' : 'client'}`);
    } }));
  };
  async function setVisibility(v) {
    if (v === vals.visibility) return;
    if (v === 'private' && rec) {
      const live = s.all('case_study_versions').filter((x) => x.experiment_id === rec.id && s.get('published_case_studies', x.id));
      if (live.length) {
        const ok = await confirmDialog({ title: 'Make this experiment private?', message: `${live.length} version(s) of this experiment are currently published or shared. Making it private will unpublish them now.`, confirmLabel: 'Unpublish and make private', danger: true });
        if (!ok) return;
        try { for (const x of live) await s.unpublish(x.id); toast('Unpublished'); } catch (e) { toast(errorText(e), 'error'); return; }
      }
    }
    vals.visibility = v;
    drawVisHelp();
    onAnyChange();
  }
  drawVisHelp();

  const bar = h('div', { class: 'editor-bar' },
    h('div', { class: 'editor-bar-left' },
      h('a', { class: 'btn btn-ghost btn-icon', href: rec ? `#/experiments/${rec.id}` : '#/experiments', 'aria-label': 'Back to record', title: 'Back to record' }, icon('arrowLeft', 18)),
      h('div', { class: 'editor-title-wrap' }, h('span', { class: 'muted small' }, rec ? 'Editing experiment' : 'New experiment'), titleEl)),
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Visibility' }, visButtons),
    h('div', { class: 'editor-bar-right' },
      stateEl,
      btn('Save', { kind: 'primary', ic: 'save', onClick: () => save(), title: 'Save (Ctrl+S)' }),
      menuButton('', [
        { label: 'View record', ic: 'eye', onClick: () => rec ? go(`#/experiments/${rec.id}`) : toast('Save first', 'info') },
        { label: 'Version history', ic: 'history', onClick: () => rec ? showHistory() : toast('No history yet — save first', 'info') },
        { label: 'Duplicate', ic: 'copy', onClick: async () => { if (!rec) return toast('Save first', 'info'); if (isDirty() && !(await save())) return; const c = await s.duplicate('experiments', rec.id); go(`#/experiments/${c.id}/edit`); } },
        { label: 'Export as JSON', ic: 'download', onClick: () => rec ? downloadBlob(experimentJson(s, rec.id), `${slugify(rec.title)}.json`) : toast('Save first', 'info') },
        { label: 'Print / PDF', ic: 'print', onClick: () => rec ? go(`#/experiments/${rec.id}?print=1`) : toast('Save first', 'info') },
        '-',
        { label: 'Archive', ic: 'archive', onClick: () => { vals.status = 'archived'; const sel = document.querySelector('#sec-A [data-key="status"] select'); if (sel) sel.value = 'archived'; onAnyChange(); toast('Status set to Archived — save to keep it', 'info'); } },
        { label: 'Delete…', ic: 'trash', danger: true, onClick: () => rec ? deleteRecordFlow('experiments', rec, '#/experiments') : go('#/experiments') },
      ])),
    visHelp);

  // ----------------------------------------------------------- sections --
  const navEl = h('nav', { class: 'editor-nav', 'aria-label': 'Experiment sections' });
  const sectionEls = {};
  const metricEditors = {};
  let changelog;
  let afterGallery;
  let compare;
  const galleries = [];

  function sectionFilled(sec) {
    const f = sec.fields.filter((x) => !isBlank(vals[x.k])).length;
    return [f, sec.fields.length];
  }

  function buildSection(sec) {
    const parts = [];
    const fieldsEl = sec.fields.length ? form.renderGroup(sec) : null;
    const gallery = sec.gallery ? evidenceGallery({
      store: s, owner: rec ? { table: 'experiments', id: rec.id } : null, ensureOwner, section: sec.gallery.section,
      title: sec.gallery.title, text: sec.gallery.text, extra: !!sec.gallery.extra,
      changes: () => s.all('change_log').filter((c) => c.experiment_id === rec?.id).sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)))
        .map((c) => ({ id: c.id, label: `${c.logged_at ? fmtDateTime(c.logged_at) : 'Undated'} — ${(c.description || '').slice(0, 60)}` })),
      onUploaded: () => { compare?.refresh(); updateProgress(); },
    }) : null;
    if (gallery) galleries.push(gallery);
    if (sec.gallery?.section === 'after') afterGallery = gallery;

    if (sec.id === 'C') parts.push(fieldsEl, gallery);
    else if (sec.id === 'F') parts.push(metricsBlock('before'), gallery);
    else if (sec.id === 'H') { compare = rec ? compareView(s, rec.id) : null; parts.push(gallery, compare || h('p', { class: 'muted' }, 'The before/after comparison appears once screenshots are added.')); }
    else if (sec.id === 'I') parts.push(metricsBlock('after'), fieldsEl);
    else if (sec.id === 'G') { changelog = changeLogBlock(); parts.push(fieldsEl, changelog); }
    else if (sec.id === 'K') parts.push(fieldsEl, relatedBlock());
    else if (sec.id === 'L') parts.push(referencesPanel({ store: s, owner: rec ? { table: 'experiments', id: rec.id } : null, ensureOwner }), fieldsEl);
    else parts.push(fieldsEl, gallery);

    const progress = h('span', { class: 'sec-progress' });
    const head = h('div', { class: 'sec-head' }, h('span', { class: 'sec-letter' }, sec.id), h('h2', null, sec.title), progress);
    let el;
    if (sec.collapsible) {
      const [filled] = sectionFilled(sec);
      el = h('details', { class: ['card', 'ed-section', sec.emphasis && 'ed-emphasis'], id: `sec-${sec.id}`, open: filled > 0 || !!rec?.[`_open_${sec.id}`] },
        h('summary', null, head, h('span', { class: 'muted small sec-toggle' }, 'Show / hide')), h('div', { class: 'sec-body' }, parts));
    } else {
      el = h('section', { class: ['card', 'ed-section', sec.emphasis && 'ed-emphasis'], id: `sec-${sec.id}` }, head, h('div', { class: 'sec-body' }, parts));
    }
    sectionEls[sec.id] = { el, progress, sec };
    return el;
  }

  function metricsBlock(mode) {
    let rows = mstate.metrics.rows.length;
    const ed = metricsEditor({ state: mstate, mode, currency: app.currency(), onChange: () => {
      onAnyChange();
      const other = metricEditors[mode === 'before' ? 'after' : 'before'];
      if (mode === 'before' || mstate.metrics.rows.length !== rows) { clearTimeout(ed._t); ed._t = setTimeout(() => other?.refresh(), 350); }
      rows = mstate.metrics.rows.length;
    } });
    metricEditors[mode] = ed;
    return ed;
  }

  function relatedBlock() {
    if (!rec) return h('p', { class: 'muted small' }, 'Save the experiment to link related experiments, creatives and research.');
    return h('div', { class: 'related-grid' },
      linkPicker({ table: 'experiments', id: rec.id, other: 'experiments', title: 'Related experiments' }),
      linkPicker({ table: 'experiments', id: rec.id, other: 'creatives', title: 'Creatives used' }),
      linkPicker({ table: 'experiments', id: rec.id, other: 'research', title: 'Market research' }),
      linkPicker({ table: 'experiments', id: rec.id, other: 'insights', title: 'Insights' }));
  }

  // ---------------------------------------------------------- change log --
  function changeLogBlock() {
    const root = h('div', { class: 'changelog' });
    const listEl = h('ol', { class: 'timeline' });
    const entries = () => (rec ? s.all('change_log').filter((c) => c.experiment_id === rec.id).sort((a, b) => String(a.logged_at || a.created_at).localeCompare(String(b.logged_at || b.created_at))) : []);

    function entryForm(c, onDone) {
      const f = createForm(CHANGE_FIELDS, c ? { ...c, logged_at: toLocalInput(c.logged_at) } : { logged_at: toLocalInput(new Date().toISOString()) }, { store: s });
      openForms.add(f);
      const done = () => { openForms.delete(f); onDone(); };
      const saveEntry = async () => {
        const owner = await ensureOwner();
        if (!owner) return;
        const v = { ...f.values, logged_at: fromLocalInput(f.values.logged_at) };
        try {
          if (c) {
            const prev = Object.fromEntries(CHANGE_FIELDS.map((x) => [x.k, c[x.k] ?? null]));
            const changed = CHANGE_FIELDS.some((x) => JSON.stringify(prev[x.k]) !== JSON.stringify(v[x.k] ?? null));
            if (changed) await saveWithConflict('change_log', { ...c, ...v, history: [...(c.history || []), { ...prev, replaced_at: new Date().toISOString() }] });
          } else {
            await s.save('change_log', { experiment_id: owner.id, ...v, history: [] });
          }
          toast(c ? 'Change log entry updated (previous version kept)' : 'Change logged');
          done(); draw();
        } catch (e) { toast(errorText(e), 'error'); }
      };
      return h('div', { class: 'entry-form card-inset' }, f.el,
        h('div', { class: 'form-actions' }, btn('Cancel', { onClick: async () => {
          if (f.isDirty() && !(await confirmDialog({ title: 'Discard this entry?', message: 'Your unsaved text in this change log entry will be lost.', confirmLabel: 'Discard', danger: true }))) return;
          done(); draw();
        } }), btn(c ? 'Save entry' : 'Add entry', { kind: 'primary', ic: 'save', onClick: saveEntry })));
    }

    function entryView(c) {
      const li = h('li', { class: 'timeline-item' });
      const show = () => {
        clear(li).append(
          h('div', { class: 'timeline-dot' }),
          h('div', { class: 'timeline-body' },
            h('div', { class: 'timeline-head' },
              h('time', null, c.logged_at ? fmtDateTime(c.logged_at) : 'No timestamp'),
              c.history?.length ? h('button', { type: 'button', class: 'link-like small', onClick: () => showEntryHistory(c) }, `Edited ${c.history.length}× — view earlier versions`) : null,
              h('div', { class: 'timeline-actions' },
                btn('Edit', { size: 'sm', kind: 'ghost', ic: 'edit', onClick: () => { clear(li).append(entryForm(c, () => {})); } }),
                btn('', { size: 'sm', kind: 'ghost-danger', ic: 'trash', 'aria-label': 'Delete entry', onClick: async () => {
                  if (!(await confirmDialog({ title: 'Delete this change log entry?', message: 'The entry and its edit history will be deleted. Screenshots attached to it stay on the experiment.', confirmLabel: 'Delete entry', danger: true }))) return;
                  try { await s.deleteRecord('change_log', c.id); draw(); afterGallery?.refresh(); } catch (e) { toast(errorText(e), 'error'); }
                } }))),
            h('div', { class: 'prose strong' }, c.description || h('span', { class: 'muted' }, 'No description')),
            h('dl', { class: 'entry-grid' },
              [['Reason', c.reason], ['Previous value', c.previous], ['New value', c.new_value], ['Supporting evidence', c.evidence], ['Result observed afterward', c.result]]
                .filter(([, v]) => !isBlank(v)).map(([l, v]) => h('div', null, h('dt', null, l), h('dd', { class: 'prose' }, v)))),
            evidenceGallery({ store: s, owner: { table: 'experiments', id: rec.id }, meta: { change_log_id: c.id }, section: 'change', compact: true,
              title: 'Screenshots for this change', filter: (a) => a.change_log_id === c.id })));
      };
      show();
      return li;
    }

    function showEntryHistory(c) {
      modal({ title: 'Earlier versions of this entry', size: 'lg', actions: [{ label: 'Close' }],
        body: h('div', { class: 'stack' }, [...(c.history || [])].reverse().map((v) => h('div', { class: 'card-inset' },
          h('p', { class: 'muted small' }, `Replaced ${fmtDateTime(v.replaced_at)}`),
          h('dl', { class: 'entry-grid' }, CHANGE_FIELDS.filter((x) => !isBlank(v[x.k])).map((x) => h('div', null, h('dt', null, x.label), h('dd', { class: 'prose' }, x.k === 'logged_at' ? fmtDateTime(v[x.k]) : v[x.k]))))))) });
    }

    const newHost = h('div');
    function draw() {
      clear(listEl);
      const list = entries();
      if (!list.length) listEl.append(h('li', { class: 'muted small timeline-empty' }, 'No changes logged yet. Log each change as you make it — timestamp, what, why, before → after, and what you saw afterward.'));
      list.forEach((c) => listEl.append(entryView(c)));
      afterGallery?.refresh();
    }
    root.append(
      h('div', { class: 'changelog-head' }, h('div', null, h('h3', null, icon('history', 18), 'Change log'), h('p', { class: 'muted small' }, 'Record every change separately. Edits keep the previous version.')),
        btn('Add change log entry', { ic: 'plus', onClick: () => { if (newHost.childElementCount) return; newHost.append(entryForm(null, () => clear(newHost))); newHost.querySelector('textarea')?.focus(); } })),
      newHost, listEl);
    draw();
    root.redraw = draw;
    return root;
  }

  // -------------------------------------------------------------- history --
  async function showHistory() {
    let revs;
    try { revs = await s.a.revisions(rec.id); } catch (e) { return toast(errorText(e), 'error'); }
    const cur = s.get('experiments', rec.id);
    const allFields = EXPERIMENT_SECTIONS.flatMap((x) => x.fields);
    const body = h('div', { class: 'stack' });
    if (!revs.length) body.append(h('p', { class: 'muted' }, 'No earlier versions yet. A copy of the previous version is kept automatically when you save (at most one every 10 minutes).'));
    for (const r of revs) {
      const snap = flatten('experiments', r.snapshot);
      const diff = allFields.filter((f) => JSON.stringify(snap[f.k] ?? null) !== JSON.stringify(cur[f.k] ?? null));
      const metricsChanged = JSON.stringify(normalizeMetrics(snap.metrics)) !== JSON.stringify(normalizeMetrics(cur.metrics));
      body.append(h('details', { class: 'rev' },
        h('summary', null, h('strong', null, fmtDateTime(r.created_at)), h('span', { class: 'muted small' }, ` · version saved before this time · ${diff.length + (metricsChanged ? 1 : 0)} field(s) differ from now`)),
        h('div', { class: 'rev-body' },
          diff.length || metricsChanged ? h('dl', { class: 'entry-grid' }, diff.map((f) => h('div', null, h('dt', null, f.label), h('dd', { class: 'prose' }, Array.isArray(snap[f.k]) ? snap[f.k].join(', ') : String(snap[f.k] ?? '— (empty)')))),
            metricsChanged ? h('div', null, h('dt', null, 'Metrics'), h('dd', null, 'Metric values differ')) : null) : h('p', { class: 'muted' }, 'Identical to the current version.'),
          btn('Copy this version into the editor', { size: 'sm', ic: 'refresh', onClick: async () => {
            if (!(await confirmDialog({ title: 'Load this version?', message: 'The editor will be filled with this earlier version. Nothing is saved until you press Save — and the current version stays in history.', confirmLabel: 'Load version' }))) return;
            const v = {}; for (const f of allFields) v[f.k] = snap[f.k] ?? null;
            sessionStorage.setItem(`hcsl-restore-${rec.id}`, JSON.stringify({ vals: v, metrics: snap.metrics }));
            sessionStorage.setItem('hcsl-apply', `hcsl-restore-${rec.id}`);
            app.guard = null;
            document.querySelector('.overlay')?.remove(); document.body.classList.remove('modal-open');
            go(location.hash);
          } }))));
    }
    modal({ title: 'Version history', size: 'lg', body, actions: [{ label: 'Close' }] });
  }

  // ------------------------------------------------------------- progress --
  function updateProgress() {
    clear(navEl);
    for (const sec of EXPERIMENT_SECTIONS) {
      let [f, t] = sectionFilled(sec);
      let extra = '';
      if (sec.gallery && rec) { const n = s.attachments('experiments', rec.id, sec.gallery.section).length; if (n) extra = ` · ${n} file${n > 1 ? 's' : ''}`; }
      if (sec.metrics) { const n = mstate.metrics.rows.length; t = Math.max(t, 1); if (n) f = Math.max(f, 1); extra = n ? ` · ${n} metrics` : ''; }
      if (sec.changelog && rec) { const n = s.all('change_log').filter((c) => c.experiment_id === rec.id).length; if (n) extra = ` · ${n} logged`; }
      const pct = t ? f / t : 0;
      const txt = t ? `${f}/${t}${extra}` : extra.replace(/^ · /, '') || '—';
      if (sectionEls[sec.id]) sectionEls[sec.id].progress.textContent = txt;
      navEl.append(h('a', { href: `#sec-${sec.id}`, class: pct >= 1 ? 'full' : pct > 0 ? 'some' : '', onClick: (e) => {
        e.preventDefault();
        const el = document.getElementById(`sec-${sec.id}`);
        if (el?.tagName === 'DETAILS') el.open = true;
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } }, h('span', { class: 'nav-letter' }, sec.id), h('span', { class: 'nav-label' }, sec.title.replace(/ — .*/, '')), h('span', { class: 'nav-count' }, txt)));
    }
    const miss = missingInfo({ ...(rec || {}), ...vals, metrics: mstate.metrics });
    navEl.append(h('div', { class: 'nav-missing' }, miss.length ? [h('strong', null, 'Still missing'), h('ul', null, miss.map((m) => h('li', null, m)))] : h('span', null, icon('check', 14), ' Key information complete')));
  }

  function refreshAfterFirstSave() {
    // galleries now have an owner; rebuild sections that need the record id
    const main = document.querySelector('.editor-main');
    if (!main) return;
    for (const id2 of ['G', 'H', 'K', 'L']) {
      const old = sectionEls[id2]?.el;
      const sec = EXPERIMENT_SECTIONS.find((x) => x.id === id2);
      if (old && sec) {
        const keepOpen = old.tagName === 'DETAILS' ? old.open : true;
        const fresh = buildSection(sec);
        if (fresh.tagName === 'DETAILS') fresh.open = keepOpen;
        old.replaceWith(fresh);
      }
    }
    pubHost.replaceChildren(publishingCard(rec.id, { onSetPrivate: () => setVisibility('private') }));
    galleries.forEach((g) => (g.setOwner ? g.setOwner({ table: 'experiments', id: rec.id }) : g.refresh()));
    updateProgress();
  }

  // -------------------------------------------------------------- layout --
  const pubHost = h('div', { class: 'pub-host' }, rec ? publishingCard(rec.id, { onSetPrivate: () => setVisibility('private') }) : null);
  const main = h('div', { class: 'editor-main' },
    draftOffer ? h('div', { class: 'callout callout-warn', role: 'alert' }, icon('history', 18),
      h('span', null, `Unsaved edits from ${fmtDateTime(draftOffer.at)} were found in this browser.`),
      btn('Restore them', { size: 'sm', kind: 'primary', onClick: () => { sessionStorage.setItem('hcsl-apply', draftKey); app.guard = null; go(location.hash); } }),
      btn('Discard', { size: 'sm', onClick: (e) => { localStorage.removeItem(draftKey); e.target.closest('.callout').remove(); } })) : null,
    recovered ? h('div', { class: 'callout callout-info', role: 'status' }, icon('info', 18),
      h('span', null, recovered === 'draft' ? 'Recovered unsaved edits are loaded. Review them, then Save.' : 'An earlier version is loaded into the editor. Save to make it current, or leave without saving to keep the current version.')) : null,
    pubHost,
    EXPERIMENT_SECTIONS.map(buildSection));

  const page = h('div', { class: 'page editor', onKeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } } },
    bar, h('div', { class: 'editor-body' }, h('aside', { class: 'editor-aside' }, navEl), main));
  updateProgress();
  if (recovered) { setState('Unsaved changes', 'warn'); }
  else setState(rec ? `Last saved ${fmtDateTime(rec.updated_at)}` : 'Not saved yet');
  return page;
}
