import { app, go } from '../app/context.js';
import { h, clear, emptyState, pageHeader, linkBtn, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { RESEARCH_FIELDS, CONFIDENCE } from '../core/schema.js';
import { matches } from '../core/search.js';
import { fmtDate, debounce } from '../core/util.js';
import { entityFormPage, linkPicker } from './common.js';
import { referencesPanel } from '../ui/gallery.js';

export function renderList({ query }) {
  const s = app.store;
  const f = { q: query.q || '', industry: query.industry || '', confidence: '' };
  const host = h('div', { class: 'card' });
  const draw = () => {
    clear(host);
    if (!s.all('research').length) {
      host.append(emptyState({ ic: 'research', title: 'No market research yet', text: 'Record competitors, pricing, offers, messaging angles, reviews and objections — keeping observations separate from interpretations.',
        action: linkBtn('Add research', '#/research/new', { kind: 'primary', ic: 'plus' }) }));
      return;
    }
    const list = s.all('research').filter((r) => (!f.industry || r.industry_id === f.industry) && (!f.confidence || r.confidence === f.confidence) && matches(r, f.q))
      .sort((a, b) => String(b.research_date || b.updated_at).localeCompare(String(a.research_date || a.updated_at)));
    if (!list.length) { host.append(emptyState({ ic: 'search', title: 'No research matches' })); return; }
    host.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-rows' },
      h('thead', null, h('tr', null, ['Competitor / topic', 'Industry', 'Messaging angles', 'Confidence', 'Researched'].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((r) => h('tr', { class: 'row-link', onClick: (e) => { if (!e.target.closest('a')) go(`#/research/${r.id}`); } },
        h('td', { 'data-label': 'Competitor' }, h('a', { class: 'row-title', href: `#/research/${r.id}` }, r.competitor_name), r.website ? h('div', { class: 'muted small' }, r.website) : null),
        h('td', { 'data-label': 'Industry' }, s.title('industries', r.industry_id) || '—'),
        h('td', { 'data-label': 'Angles', class: 'clamp-2' }, r.angles || '—'),
        h('td', { 'data-label': 'Confidence' }, r.confidence ? badge(r.confidence, r.confidence === 'High' ? 'good' : r.confidence === 'Low' ? 'warn' : 'neutral') : '—'),
        h('td', { 'data-label': 'Researched', class: 'nowrap' }, fmtDate(r.research_date) || '—')))))));
  };
  draw();
  return h('div', { class: 'page' },
    pageHeader('Market Research', { sub: 'Competitor and industry intelligence, linked to industries, projects and experiments.', actions: [linkBtn('Add research', '#/research/new', { kind: 'primary', ic: 'plus' })] }),
    h('div', { class: 'filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search competitors, offers, objections…', value: f.q, 'aria-label': 'Search research', onInput: debounce((e) => { f.q = e.target.value; draw(); }, 200) })),
      h('select', { class: 'input input-sm', 'aria-label': 'Industry', onChange: (e) => { f.industry = e.target.value; draw(); } }, h('option', { value: '' }, 'All industries'), s.all('industries').map((i) => h('option', { value: i.id, selected: f.industry === i.id }, i.name))),
      h('select', { class: 'input input-sm', 'aria-label': 'Confidence', onChange: (e) => { f.confidence = e.target.value; draw(); } }, h('option', { value: '' }, 'Any confidence'), CONFIDENCE.map((c) => h('option', { value: c }, c)))),
    host);
}

export function renderEdit({ id, query }) {
  return entityFormPage({
    table: 'research', id, groups: RESEARCH_FIELDS,
    defaults: { industry_id: query.industry || null, research_date: new Date().toISOString().slice(0, 10) },
    back: ['Market Research', '#/research'],
    after: (rec) => h('div', { class: 'stack' },
      h('div', { class: 'card related-grid' },
        linkPicker({ table: 'research', id: rec.id, other: 'experiments', title: 'Related experiments' }),
        linkPicker({ table: 'research', id: rec.id, other: 'projects', title: 'Related projects' })),
      h('div', { class: 'card' }, h('h3', null, 'Screenshots, ads & documents'), referencesPanel({ store: app.store, owner: { table: 'research', id: rec.id } }))),
  });
}
