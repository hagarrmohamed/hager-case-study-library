import { app } from '../app/context.js';
import { h, clear, emptyState, pageHeader, linkBtn, tabs, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { INSIGHT_FIELDS, CONCLUSIONS } from '../core/schema.js';
import { matches } from '../core/search.js';
import { relTime, debounce } from '../core/util.js';
import { entityFormPage, linkPicker, conclusionBadge } from './common.js';
import { versionStatus } from './publishing.js';

export function renderList({ query }) {
  const s = app.store;
  const tab = query.tab === 'experiments' ? 'experiments' : 'insights';
  const f = { q: '', industry: query.industry || '', conclusion: '' };
  const host = h('div');
  const draw = () => {
    clear(host);
    if (tab === 'insights') {
      const list = s.all('insights').filter((i) => (!f.industry || i.industry_id === f.industry) && matches(i, f.q)).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      if (!s.all('insights').length) {
        host.append(emptyState({ ic: 'insight', title: 'No insights yet', text: 'Turn patterns across experiments into reusable principles — with the evidence and the limits.', action: linkBtn('New insight', '#/insights/new', { kind: 'primary', ic: 'plus' }) }));
        return;
      }
      if (!list.length) { host.append(emptyState({ ic: 'search', title: 'No insights match' })); return; }
      host.append(h('div', { class: 'learn-list' }, list.map((i) => h('article', { class: 'card learn' },
        h('div', { class: 'learn-head' }, h('a', { class: 'row-title', href: `#/insights/${i.id}` }, i.title), i.strength ? badge(`${i.strength} evidence`, 'neutral') : null,
          h('span', { class: 'muted small' }, [s.title('industries', i.industry_id), `${s.linked('insights', i.id, 'experiments').length} experiment(s)`, relTime(i.updated_at)].filter(Boolean).join(' · '))),
        i.statement ? h('div', { class: 'prose clamp-4' }, i.statement) : null))));
    } else {
      const list = s.all('experiments').filter((e) => (e.a_learned || e.conclusion) && (!f.industry || e.industry_id === f.industry) && (!f.conclusion || e.conclusion === f.conclusion)
        && matches(e, f.q, ['title', 'a_learned', 'a_worked', 'a_not_worked', 'a_next_test', 'a_apply'])).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      if (!list.length) { host.append(emptyState({ ic: 'experiment', title: 'No experiment learnings yet', text: 'Fill in Section J (Analysis and learning) on your experiments.' })); return; }
      host.append(h('div', { class: 'learn-list' }, list.map((e) => h('article', { class: 'card learn' },
        h('div', { class: 'learn-head' }, h('a', { class: 'row-title', href: `#/experiments/${e.id}` }, e.title), conclusionBadge(e.conclusion), e.a_strength ? badge(`${e.a_strength} evidence`, 'neutral') : null,
          h('span', { class: 'muted small' }, s.title('industries', e.industry_id))),
        e.a_learned ? h('div', { class: 'prose' }, e.a_learned) : h('p', { class: 'muted small' }, 'No learning written yet.'),
        e.a_next_test ? h('p', { class: 'small' }, h('strong', null, 'Next test: '), e.a_next_test) : null))));
    }
  };
  draw();
  return h('div', { class: 'page' },
    pageHeader('Learnings & Insights', { sub: 'What your experiments taught you, and the principles you have distilled.', actions: [linkBtn('New insight', '#/insights/new', { kind: 'primary', ic: 'plus' })] }),
    tabs([{ id: 'insights', label: 'My insights', count: s.all('insights').length, href: '#/insights' },
      { id: 'experiments', label: 'Learnings from experiments', count: s.all('experiments').filter((e) => e.a_learned || e.conclusion).length, href: '#/insights?tab=experiments' }], tab),
    h('div', { class: 'filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search learnings…', 'aria-label': 'Search learnings', onInput: debounce((e) => { f.q = e.target.value; draw(); }, 200) })),
      h('select', { class: 'input input-sm', 'aria-label': 'Industry', onChange: (e) => { f.industry = e.target.value; draw(); } }, h('option', { value: '' }, 'All industries'), s.all('industries').map((i) => h('option', { value: i.id, selected: f.industry === i.id }, i.name))),
      tab === 'experiments' ? h('select', { class: 'input input-sm', 'aria-label': 'Conclusion', onChange: (e) => { f.conclusion = e.target.value; draw(); } }, h('option', { value: '' }, 'Any conclusion'), CONCLUSIONS.map(([v, l]) => h('option', { value: v }, l))) : null),
    host);
}

export function renderEdit({ id, query }) {
  const s = app.store;
  return entityFormPage({
    table: 'insights', id, groups: INSIGHT_FIELDS,
    defaults: { industry_id: query.industry || null },
    back: ['Learnings & Insights', '#/insights'],
    actions: (rec) => {
      const v = s.all('case_study_versions').find((x) => x.insight_id === rec.id && x.audience === 'public');
      return [v ? h('span', { class: 'inline-flex' }, versionStatus(v), linkBtn('Public version', `#/publish/${v.id}`, { size: 'sm', ic: 'globe' }))
        : linkBtn('Prepare public version', `#/publish/new?insight=${rec.id}&audience=public`, { ic: 'globe' })];
    },
    after: (rec) => h('div', { class: 'card' }, linkPicker({ table: 'insights', id: rec.id, other: 'experiments', title: 'Supporting experiments', emptyText: 'Link the experiments this insight is based on.' })),
  });
}
