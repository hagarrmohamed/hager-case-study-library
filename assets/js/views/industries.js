import { app, go, replaceHash } from '../app/context.js';
import { h, btn, clear, toast, errorText, emptyState, pageHeader, linkBtn, tabs, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { createForm, autogrow } from '../ui/fields.js';
import { INDUSTRY_FIELDS, INDUSTRY_TABS, FORMATS, label, CONCLUSIONS } from '../core/schema.js';
import { matches } from '../core/search.js';
import { relTime, fmtDate, uid, debounce } from '../core/util.js';
import { experimentTable, entityFormPage, deleteMenu, detailGrid, saveWithConflict, conclusionBadge, statusBadge } from './common.js';
import { referencesPanel } from '../ui/gallery.js';

export function renderList({ query }) {
  const s = app.store;
  let q = query.q || '';
  let showArchived = query.archived === '1';
  const grid = h('div', { class: 'card-grid' });
  const draw = () => {
    clear(grid);
    const list = s.all('industries').filter((i) => (showArchived || !i.archived) && matches(i, q)).sort((a, b) => a.name.localeCompare(b.name));
    if (!s.all('industries').length) {
      grid.append(emptyState({ ic: 'industry', title: 'No industries yet', text: 'Industries are the top of your library: Industry → Projects → Experiments → Evidence and learnings.',
        action: linkBtn('Create your first industry', '#/industries/new', { kind: 'primary', ic: 'plus' }) }));
      return;
    }
    if (!list.length) { grid.append(emptyState({ ic: 'search', title: 'No industries match', text: 'Try another search.' })); return; }
    for (const i of list) {
      const exps = s.all('experiments').filter((e) => e.industry_id === i.id && e.status !== 'archived');
      const projs = s.all('projects').filter((p) => p.industry_id === i.id && !p.archived);
      const last = [i.updated_at, ...exps.map((e) => e.updated_at)].sort().pop();
      grid.append(h('a', { class: 'entity-card', href: `#/industries/${i.id}` },
        h('div', { class: 'entity-card-head' }, h('h3', null, i.name), i.archived ? badge('Archived', 'neutral', 'archive') : null),
        i.description ? h('p', { class: 'clamp-3' }, i.description) : h('p', { class: 'muted' }, 'No description yet.'),
        h('div', { class: 'entity-stats' },
          h('span', null, h('strong', null, String(projs.length)), ' projects'),
          h('span', null, h('strong', null, String(exps.length)), ' experiments'),
          h('span', { class: 'muted' }, `Updated ${relTime(last)}`)),
        i.market ? h('div', { class: 'muted small' }, i.market) : null));
    }
  };
  draw();
  return h('div', { class: 'page' },
    pageHeader('My Industries', { sub: 'Each industry is its own workspace for research, projects, experiments and learnings.', actions: [linkBtn('New industry', '#/industries/new', { kind: 'primary', ic: 'plus' })] }),
    h('div', { class: 'filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search industries…', value: q, 'aria-label': 'Search industries', onInput: debounce((e) => { q = e.target.value; draw(); }, 150) })),
      h('label', { class: 'filter filter-check' }, h('input', { type: 'checkbox', checked: showArchived, onChange: (e) => { showArchived = e.target.checked; draw(); } }), 'Show archived')),
    grid);
}

export function renderEdit({ id }) {
  return entityFormPage({
    table: 'industries', id, groups: INDUSTRY_FIELDS,
    back: id ? ['Back to industry', `#/industries/${id}`] : ['Industries', '#/industries'],
    heading: id ? `Edit ${app.store.title('industries', id)}` : 'New industry',
    onSaved: (rec) => go(`#/industries/${rec.id}`),
  });
}

/** editable long-form notes shown inside an industry tab */
function notesPanel(rec, fields) {
  const form = createForm(fields, rec, { store: app.store });
  const bar = h('div', { class: 'inline-save', hidden: true },
    h('span', { class: 'muted small' }, 'Unsaved changes'),
    btn('Discard', { size: 'sm', onClick: () => go(location.hash) }),
    btn('Save', { size: 'sm', kind: 'primary', ic: 'save', onClick: save }));
  form.onChange(() => { bar.hidden = !form.isDirty(); });
  async function save() {
    try {
      const saved = await saveWithConflict('industries', { ...app.store.get('industries', rec.id), ...form.values });
      if (!saved) return;
      Object.assign(rec, saved);
      form.markClean(); bar.hidden = true; toast('Saved');
    } catch (e) { toast(errorText(e), 'error'); }
  }
  const el = h('div', { class: 'notes-panel', onKeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } } }, form.el, bar);
  return { el, isDirty: () => form.isDirty() };
}

function tasksPanel(rec) {
  const s = app.store;
  const tasks = [...(rec.tasks || [])];
  const list = h('ul', { class: 'tasks' });
  const persist = async () => {
    try { const saved = await s.patch('industries', rec.id, { tasks }); Object.assign(rec, saved); } catch (e) { toast(errorText(e), 'error'); }
  };
  const draw = () => {
    clear(list);
    if (!tasks.length) list.append(h('li', { class: 'muted small' }, 'No research tasks yet.'));
    tasks.forEach((t, i) => list.append(h('li', { class: t.done ? 'done' : '' },
      h('label', null, h('input', { type: 'checkbox', checked: t.done, onChange: (e) => { t.done = e.target.checked; draw(); persist(); } }), h('span', null, t.text)),
      btn('', { size: 'sm', kind: 'ghost', ic: 'x', 'aria-label': `Remove task ${t.text}`, onClick: () => { tasks.splice(i, 1); draw(); persist(); } }))));
  };
  const input = h('input', { class: 'input', placeholder: 'Add a research task or question and press Enter', 'aria-label': 'New research task' });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); tasks.push({ id: uid(), text: input.value.trim(), done: false }); input.value = ''; draw(); persist(); }
  });
  draw();
  return h('div', { class: 'card' }, h('h3', null, 'Future research tasks'), input, list);
}

export function renderPage({ id, query }) {
  const s = app.store;
  const rec = s.get('industries', id);
  if (!rec) return emptyState({ ic: 'alert', title: 'Industry not found', action: linkBtn('All industries', '#/industries') });
  const tab = query.tab || 'overview';
  const host = h('div', { class: 'tab-body' });
  const exps = s.all('experiments').filter((e) => e.industry_id === id);
  const projs = s.all('projects').filter((p) => p.industry_id === id);
  const research = s.all('research').filter((r) => r.industry_id === id);
  const creatives = s.all('creatives').filter((c) => c.industry_id === id);
  const insights = s.all('insights').filter((c) => c.industry_id === id);
  let dirtyCheck = () => false;
  app.guard = () => dirtyCheck();

  const counts = { projects: projs.length, experiments: exps.length, competitors: research.length, creative: creatives.length, learnings: insights.length };
  const tabItems = INDUSTRY_TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id], href: `#/industries/${id}?tab=${t.id}` }));

  const researchList = () => h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', null, 'Research records'), linkBtn('Add research', `#/research/new?industry=${id}`, { size: 'sm', ic: 'plus' })),
    research.length ? h('ul', { class: 'mini-list' }, research.map((r) => h('li', null, h('a', { href: `#/research/${r.id}` }, r.competitor_name),
      h('span', { class: 'mini-meta' }, [r.research_date && fmtDate(r.research_date), r.confidence && `${r.confidence} confidence`].filter(Boolean).join(' · ')))))
      : h('p', { class: 'muted small' }, 'No competitor or market records yet.'));

  const t = INDUSTRY_TABS.find((x) => x.id === tab) || INDUSTRY_TABS[0];
  if (t.fields) {
    const p = notesPanel(rec, t.fields);
    dirtyCheck = p.isDirty;
    host.append(h('div', { class: 'card' }, p.el));
  }
  switch (t.id) {
    case 'overview': {
      const done = exps.filter((e) => e.conclusion);
      host.append(
        h('div', { class: 'stats stats-sm' },
          h('a', { class: 'stat', href: `#/industries/${id}?tab=projects` }, h('span', { class: 'stat-label' }, 'Projects'), h('span', { class: 'stat-value' }, String(projs.length))),
          h('a', { class: 'stat', href: `#/industries/${id}?tab=experiments` }, h('span', { class: 'stat-label' }, 'Experiments'), h('span', { class: 'stat-value' }, String(exps.length))),
          h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Concluded'), h('span', { class: 'stat-value' }, String(done.length))),
          h('a', { class: 'stat', href: `#/industries/${id}?tab=competitors` }, h('span', { class: 'stat-label' }, 'Research records'), h('span', { class: 'stat-value' }, String(research.length)))),
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', null, 'Industry profile'), linkBtn('Edit profile', `#/industries/${id}/edit`, { size: 'sm', ic: 'edit' })),
          detailGrid(rec, INDUSTRY_FIELDS[0].fields.filter((f) => f.k !== 'name'))),
        h('div', { class: 'card' }, h('h3', null, 'Industry attachments & links'), referencesPanel({ store: s, owner: { table: 'industries', id } })));
      break;
    }
    case 'market': host.append(researchList()); break;
    case 'competitors': host.append(researchList()); break;
    case 'creative':
      host.append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', null, 'Creatives in this industry'), linkBtn('Add creative', `#/creatives/new?industry=${id}`, { size: 'sm', ic: 'plus' })),
        creatives.length ? h('ul', { class: 'mini-list' }, creatives.map((c) => h('li', null, h('a', { href: `#/creatives/${c.id}` }, c.name), h('span', { class: 'mini-meta' }, [c.format, c.platform, c.angle].filter(Boolean).join(' · ')))))
          : h('p', { class: 'muted small' }, 'No creatives yet.')));
      break;
    case 'projects':
      host.append(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', null, 'Projects'), linkBtn('New project', `#/projects/new?industry=${id}`, { size: 'sm', kind: 'primary', ic: 'plus' })),
        projs.length ? h('ul', { class: 'mini-list' }, projs.map((p) => h('li', null, h('a', { href: `#/projects/${p.id}` }, p.name), p.archived ? badge('Archived', 'neutral') : null,
          h('span', { class: 'mini-meta' }, `${exps.filter((e) => e.project_id === p.id).length} experiments`, p.country ? ` · ${p.country}` : ''))))
          : h('p', { class: 'muted small' }, 'No projects yet. A project can be a client, brand or campaign initiative — aliases are fine.')));
      break;
    case 'experiments':
      host.append(h('div', { class: 'card' }, experimentTable({ fixed: { industry_id: id }, query: { sort: query.sort || 'updated' } })));
      break;
    case 'learnings': {
      const learned = exps.filter((e) => e.a_learned);
      host.append(
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', null, 'Insights'), linkBtn('New insight', `#/insights/new?industry=${id}`, { size: 'sm', ic: 'plus' })),
          insights.length ? h('ul', { class: 'mini-list' }, insights.map((i) => h('li', null, h('a', { href: `#/insights/${i.id}` }, i.title), i.strength ? badge(`${i.strength} evidence`, 'neutral') : null)))
            : h('p', { class: 'muted small' }, 'No standalone insights yet.')),
        h('div', { class: 'card' }, h('h3', null, 'What experiments in this industry taught you'),
          learned.length ? h('div', { class: 'learn-list' }, learned.map((e) => h('article', { class: 'learn' },
            h('div', { class: 'learn-head' }, h('a', { href: `#/experiments/${e.id}` }, e.title), conclusionBadge(e.conclusion), e.a_strength ? badge(`${e.a_strength} evidence`, 'neutral') : null),
            h('div', { class: 'prose' }, e.a_learned))))
            : h('p', { class: 'muted small' }, 'Learnings appear here once experiments have Section J filled in.')));
      break;
    }
    case 'questions': host.append(tasksPanel(rec)); break;
    default: break;
  }

  return h('div', { class: 'page' },
    pageHeader(rec.name, {
      back: ['Industries', '#/industries'],
      sub: [rec.market, rec.business_model].filter(Boolean).join(' · ') || null,
      actions: [rec.archived ? badge('Archived', 'neutral', 'archive') : null, linkBtn('Edit', `#/industries/${id}/edit`, { ic: 'edit' }),
        linkBtn('New experiment', `#/experiments/new?industry=${id}`, { kind: 'primary', ic: 'plus' }), deleteMenu('industries', rec, '#/industries')].filter(Boolean),
    }),
    tabs(tabItems, t.id),
    host);
}
