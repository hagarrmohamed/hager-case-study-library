import { app, go } from '../app/context.js';
import { h, emptyState, pageHeader } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { EXPERIMENT_SECTIONS, INDUSTRY_FIELDS, INDUSTRY_TABS, PROJECT_FIELDS, CREATIVE_FIELDS, RESEARCH_FIELDS, INSIGHT_FIELDS, CHANGE_FIELDS } from '../core/schema.js';
import { matches, snippet, matchedField, recordText } from '../core/search.js';
import { relTime } from '../core/util.js';
import { statusBadge } from './common.js';

const labels = (groups) => groups.flatMap((g) => g.fields || []).map((f) => [f.k, f.label.replace(/^\d+\.\s*/, '')]);

export function render({ query }) {
  const s = app.store;
  const q = (query.q || '').trim();
  const input = h('input', { name: 'q', type: 'search', class: 'input', value: q, placeholder: 'Search everything…', 'aria-label': 'Search everything' });
  const form = h('form', { class: 'dash-search', role: 'search', onSubmit: (e) => { e.preventDefault(); go(`#/search?q=${encodeURIComponent(input.value.trim())}`); } },
    icon('search', 18), input, h('button', { class: 'btn btn-secondary', type: 'submit' }, 'Search'));
  setTimeout(() => input.focus(), 0);
  if (!q) return h('div', { class: 'page' }, pageHeader('Search'), form, h('p', { class: 'muted' }, 'Searches titles, long-form notes, problems, changes, results, learnings, industries, projects, creative hooks, tags and competitors.'));

  const expLabels = [['title', 'Title'], ...EXPERIMENT_SECTIONS.flatMap((sec) => sec.fields.map((f) => [f.k, `${sec.id} · ${f.label.replace(/^\d+\.\s*/, '')}`])), ['tags', 'Tags']];
  const groups = [
    ['Experiments', 'experiments', expLabels, (r) => `#/experiments/${r.id}`, (r) => r.title, (r) => [s.title('industries', r.industry_id), statusBadge(r.status)]],
    ['Change log entries', 'change_log', labels([{ fields: CHANGE_FIELDS }]), (r) => `#/experiments/${r.experiment_id}`, (r) => `Change in “${s.title('experiments', r.experiment_id)}”`, () => []],
    ['Industries', 'industries', [...labels(INDUSTRY_FIELDS), ...INDUSTRY_TABS.flatMap((t) => t.fields || []).map((f) => [f.k, f.label])], (r) => `#/industries/${r.id}`, (r) => r.name, () => []],
    ['Projects', 'projects', labels(PROJECT_FIELDS), (r) => `#/projects/${r.id}`, (r) => r.name, (r) => [s.title('industries', r.industry_id)]],
    ['Creatives', 'creatives', labels(CREATIVE_FIELDS), (r) => `#/creatives/${r.id}`, (r) => r.name, (r) => [r.format, r.platform].filter(Boolean)],
    ['Market research', 'research', labels(RESEARCH_FIELDS), (r) => `#/research/${r.id}`, (r) => r.competitor_name, (r) => [s.title('industries', r.industry_id)]],
    ['Insights', 'insights', labels(INSIGHT_FIELDS), (r) => `#/insights/${r.id}`, (r) => r.title, () => []],
    ['Files & screenshots', 'attachments', [['caption', 'Caption'], ['notes', 'Notes'], ['metric', 'Metric'], ['file_name', 'File name'], ['title', 'Title'], ['url', 'URL']],
      (r) => (r.experiment_id ? `#/experiments/${r.experiment_id}` : r.industry_id ? `#/industries/${r.industry_id}` : r.project_id ? `#/projects/${r.project_id}` : r.creative_id ? `#/creatives/${r.creative_id}` : r.research_id ? `#/research/${r.research_id}` : '#/'),
      (r) => r.caption || r.title || r.file_name, (r) => [r.experiment_id ? s.title('experiments', r.experiment_id) : '']],
  ];

  let total = 0;
  const sections = groups.map(([title, table, fl, href, name, meta]) => {
    const hits = s.all(table).filter((r) => matches(r, q)).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    total += hits.length;
    if (!hits.length) return null;
    return h('section', { class: 'card search-group' }, h('h2', null, title, h('span', { class: 'tab-count' }, String(hits.length))),
      h('ul', { class: 'search-results' }, hits.slice(0, 50).map((r) => {
        const m = matchedField(r, q, fl);
        return h('li', null,
          h('a', { class: 'row-title', href: href(r) }, name(r) || 'Untitled'),
          h('div', { class: 'mini-meta' }, ...meta(r).filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x])), ` · updated ${relTime(r.updated_at)}`),
          h('p', { class: 'snippet' }, m ? h('span', { class: 'snippet-field' }, `${m.label}: `) : null, highlight(snippet(m ? m.text : recordText(r), q), q)));
      })));
  }).filter(Boolean);

  return h('div', { class: 'page' }, pageHeader('Search', { sub: `${total} result${total === 1 ? '' : 's'} for “${q}”` }), form,
    sections.length ? sections : emptyState({ ic: 'search', title: 'No results', text: 'Try fewer or different words. Every word must appear in the record.' }));
}

function highlight(text, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return text;
  const re = new RegExp(`(${words.join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? h('mark', null, part) : part));
}
