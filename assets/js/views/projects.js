import { app, go } from '../app/context.js';
import { h, clear, emptyState, pageHeader, linkBtn, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { PROJECT_FIELDS } from '../core/schema.js';
import { matches } from '../core/search.js';
import { relTime, debounce } from '../core/util.js';
import { experimentTable, entityFormPage, deleteMenu, detailGrid, recordLink, linkPicker } from './common.js';
import { referencesPanel } from '../ui/gallery.js';

export function renderList({ query }) {
  const s = app.store;
  const f = { q: query.q || '', industry: query.industry || '', archived: false };
  const host = h('div');
  const draw = () => {
    clear(host);
    if (!s.all('projects').length) {
      host.append(emptyState({ ic: 'project', title: 'No projects yet', text: 'A project can be a client, a brand or a campaign initiative. You can use an alias instead of a real client name.',
        action: s.all('industries').length ? linkBtn('New project', '#/projects/new', { kind: 'primary', ic: 'plus' }) : linkBtn('Create an industry first', '#/industries/new', { kind: 'primary', ic: 'plus' }) }));
      return;
    }
    const list = s.all('projects').filter((p) => (f.archived || !p.archived) && (!f.industry || p.industry_id === f.industry) && matches(p, f.q));
    if (!list.length) { host.append(emptyState({ ic: 'search', title: 'No projects match' })); return; }
    const byInd = new Map();
    for (const p of list) { if (!byInd.has(p.industry_id)) byInd.set(p.industry_id, []); byInd.get(p.industry_id).push(p); }
    for (const [ind, ps] of [...byInd.entries()].sort((a, b) => s.title('industries', a[0]).localeCompare(s.title('industries', b[0])))) {
      host.append(h('section', { class: 'group' }, h('h2', { class: 'group-title' }, h('a', { href: `#/industries/${ind}` }, s.title('industries', ind))),
        h('div', { class: 'card-grid' }, ps.sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
          const n = s.all('experiments').filter((e) => e.project_id === p.id).length;
          return h('a', { class: 'entity-card', href: `#/projects/${p.id}` },
            h('div', { class: 'entity-card-head' }, h('h3', null, p.name), p.archived ? badge('Archived', 'neutral', 'archive') : null),
            p.description ? h('p', { class: 'clamp-3' }, p.description) : null,
            h('div', { class: 'entity-stats' }, h('span', null, h('strong', null, String(n)), ' experiments'), p.country ? h('span', null, p.country) : null, h('span', { class: 'muted' }, `Updated ${relTime(p.updated_at)}`)));
        }))));
    }
  };
  draw();
  return h('div', { class: 'page' },
    pageHeader('My Projects', { sub: 'Clients, brands and initiatives, grouped by industry.', actions: [linkBtn('New project', '#/projects/new', { kind: 'primary', ic: 'plus' })] }),
    h('div', { class: 'filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search projects…', value: f.q, 'aria-label': 'Search projects', onInput: debounce((e) => { f.q = e.target.value; draw(); }, 150) })),
      h('select', { class: 'input input-sm', 'aria-label': 'Industry', onChange: (e) => { f.industry = e.target.value; draw(); } },
        h('option', { value: '' }, 'All industries'), s.all('industries').map((i) => h('option', { value: i.id, selected: f.industry === i.id }, i.name))),
      h('label', { class: 'filter filter-check' }, h('input', { type: 'checkbox', onChange: (e) => { f.archived = e.target.checked; draw(); } }), 'Show archived')),
    host);
}

export function renderEdit({ id, query }) {
  return entityFormPage({
    table: 'projects', id, groups: PROJECT_FIELDS, defaults: { industry_id: query.industry || null },
    back: id ? ['Back to project', `#/projects/${id}`] : query.industry ? ['Back to industry', `#/industries/${query.industry}?tab=projects`] : ['Projects', '#/projects'],
    heading: id ? `Edit ${app.store.title('projects', id)}` : 'New project',
    onSaved: (rec) => go(`#/projects/${rec.id}`),
  });
}

export function renderPage({ id }) {
  const s = app.store;
  const p = s.get('projects', id);
  if (!p) return emptyState({ ic: 'alert', title: 'Project not found', action: linkBtn('All projects', '#/projects') });
  const creatives = s.all('creatives').filter((c) => c.project_id === id);
  const research = s.all('research').filter((r) => r.project_id === id);
  return h('div', { class: 'page' },
    pageHeader(p.name, {
      back: [s.title('industries', p.industry_id), `#/industries/${p.industry_id}?tab=projects`],
      sub: [p.business_model, p.country].filter(Boolean).join(' · ') || null,
      actions: [p.archived ? badge('Archived', 'neutral', 'archive') : null, linkBtn('Edit', `#/projects/${id}/edit`, { ic: 'edit' }),
        linkBtn('New experiment', `#/experiments/new?industry=${p.industry_id}&project=${id}`, { kind: 'primary', ic: 'plus' }), deleteMenu('projects', p, '#/projects')].filter(Boolean),
    }),
    h('div', { class: 'card' }, h('h2', null, 'Experiments'), experimentTable({ fixed: { project_id: id } })),
    h('div', { class: 'two-col' },
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Project details'), linkBtn('Edit', `#/projects/${id}/edit`, { size: 'sm', ic: 'edit' })),
        detailGrid(p, PROJECT_FIELDS[0].fields.filter((f) => f.k !== 'name'))),
      h('div', { class: 'stack' },
        h('div', { class: 'card' }, h('h2', null, 'Related records'),
          h('h3', { class: 'subhead' }, 'Creatives'), creatives.length ? h('ul', { class: 'mini-list' }, creatives.map((c) => h('li', null, recordLink('creatives', c.id)))) : h('p', { class: 'muted small' }, 'None'),
          h('h3', { class: 'subhead' }, 'Market research'), research.length ? h('ul', { class: 'mini-list' }, research.map((r) => h('li', null, recordLink('research', r.id)))) : h('p', { class: 'muted small' }, 'None'),
          linkPicker({ table: 'projects', id, other: 'research', title: 'Linked research (other industries)' })),
        h('div', { class: 'card' }, h('h2', null, 'Files & links'), referencesPanel({ store: s, owner: { table: 'projects', id } })))));
}
