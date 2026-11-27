import { app, go } from '../app/context.js';
import { h, clear, emptyState, pageHeader, linkBtn } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openImages } from '../ui/gallery.js';
import { PLATFORMS, OBJECTIVES, CATEGORIES, VISIBILITY } from '../core/schema.js';
import { isSuccessful, isFailed, needsFollowUp, isOverdue, missingInfo, experimentDate } from '../core/derive.js';
import { fmtDate, relTime, isImage, todayStr } from '../core/util.js';
import { statusBadge, conclusionBadge } from './common.js';

export function render({ query }) {
  const s = app.store;
  const f = { industry: query.industry || '', platform: query.platform || '', objective: query.objective || '', category: query.category || '', visibility: query.visibility || '', from: query.from || '', to: query.to || '' };
  const body = h('div', { class: 'dash-body' });

  function scoped() {
    return s.all('experiments').filter((e) =>
      (!f.industry || e.industry_id === f.industry) && (!f.platform || e.platform === f.platform) && (!f.objective || e.objective === f.objective) &&
      (!f.category || e.category === f.category) && (!f.visibility || e.visibility === f.visibility) &&
      (!f.from || experimentDate(e) >= f.from) && (!f.to || experimentDate(e) <= f.to));
  }
  const qs = (extra) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    for (const [k, v] of Object.entries(extra || {})) p.set(k, v);
    return p.toString() ? `?${p}` : '';
  };

  function draw() {
    clear(body);
    const all = scoped();
    const active = all.filter((e) => e.status !== 'archived');
    const expIds = new Set(all.map((e) => e.id));
    const industries = f.industry ? s.all('industries').filter((i) => i.id === f.industry) : s.all('industries').filter((i) => !i.archived);
    const projects = s.all('projects').filter((p) => !p.archived && (!f.industry || p.industry_id === f.industry));
    const published = s.all('published_case_studies').filter((p) => {
      const v = s.get('case_study_versions', p.id);
      return p.audience === 'public' && (!v?.experiment_id || expIds.has(v.experiment_id) || !Object.values(f).some(Boolean));
    });
    const card = (labelText, value, href, ic, tone) => h('a', { class: ['stat', tone && `stat-${tone}`], href },
      h('span', { class: 'stat-label' }, icon(ic, 16), labelText), h('span', { class: 'stat-value' }, String(value)));

    body.append(h('section', { class: 'stats', 'aria-label': 'Overview' },
      card('Total experiments', active.length, `#/experiments${qs()}`, 'experiment'),
      card('Industries', industries.length, '#/industries', 'industry'),
      card('Projects', projects.length, '#/projects', 'project'),
      card('Awaiting follow-up', active.filter(needsFollowUp).length, `#/experiments${qs({ f: 'followup' })}`, 'calendar', active.some(isOverdue) ? 'warn' : null),
      card('Successful', active.filter(isSuccessful).length, `#/experiments${qs({ f: 'success' })}`, 'check'),
      card('Failed or inconclusive', active.filter(isFailed).length, `#/experiments${qs({ f: 'failed' })}`, 'flag'),
      card('Missing information', active.filter((e) => missingInfo(e).length).length, `#/experiments${qs({ f: 'missing' })}`, 'alert'),
      card('Published case studies', published.length, '#/library', 'globe'),
      card('Private experiments', active.filter((e) => e.visibility === 'private').length, `#/experiments${qs({ f: 'private' })}`, 'lock')));

    if (!s.all('experiments').length) {
      body.append(h('div', { class: 'card onboarding' },
        h('h2', null, 'Start your library'),
        h('ol', { class: 'steps' },
          h('li', { class: s.all('industries').length ? 'done' : '' }, h('a', { href: '#/industries/new' }, 'Create an industry'), ' — e.g. Dental & Healthcare. Everything is organised by industry.'),
          h('li', { class: s.all('projects').length ? 'done' : '' }, h('a', { href: '#/projects/new' }, 'Add a project'), ' — a client, brand or initiative. Aliases are fine.'),
          h('li', null, h('a', { href: '#/experiments/new' }, 'Document an experiment'), ' — the problem, your hypothesis, what you changed, evidence and results.'))));
      return;
    }

    const recent = [...all].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 7);
    const upcoming = active.filter(needsFollowUp).sort((a, b) => a.follow_up_date.localeCompare(b.follow_up_date)).slice(0, 7);
    const missing = active.map((e) => [e, missingInfo(e)]).filter(([, m]) => m.length).sort((a, b) => b[1].length - a[1].length).slice(0, 6);
    const shots = s.all('attachments').filter((a) => a.kind === 'file' && isImage(a.mime_type, a.file_name) && (!a.experiment_id || expIds.has(a.experiment_id)))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 8);

    const list = (items, row, empty) => (items.length ? h('ul', { class: 'mini-list' }, items.map(row)) : h('p', { class: 'muted small' }, empty));
    const shotsGrid = h('div', { class: 'shot-grid' });
    body.append(h('div', { class: 'dash-grid' },
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Recently updated'), h('a', { href: '#/experiments?sort=updated' }, 'All experiments')),
        list(recent, (e) => h('li', null, h('a', { href: `#/experiments/${e.id}` }, e.title || 'Untitled'),
          h('span', { class: 'mini-meta' }, s.title('industries', e.industry_id), ' · ', relTime(e.updated_at)), statusBadge(e.status)), 'Nothing yet.')),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Upcoming reviews'), h('a', { href: `#/experiments${qs({ f: 'followup' })}` }, 'All follow-ups')),
        list(upcoming, (e) => h('li', null, h('a', { href: `#/experiments/${e.id}` }, e.title || 'Untitled'),
          h('span', { class: ['mini-meta', isOverdue(e) && 'overdue'] }, isOverdue(e) ? `Overdue since ${fmtDate(e.follow_up_date)}` : e.follow_up_date === todayStr() ? 'Today' : fmtDate(e.follow_up_date), e.next_action ? ` · ${e.next_action}` : ''),
          conclusionBadge(e.conclusion)), 'No follow-ups scheduled. Set a follow-up date in Section K of an experiment.')),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Missing information'), h('a', { href: `#/experiments${qs({ f: 'missing' })}` }, 'Show all')),
        list(missing, ([e, m]) => h('li', null, h('a', { href: `#/experiments/${e.id}/edit` }, e.title || 'Untitled'), h('span', { class: 'mini-meta' }, `Missing: ${m.join(', ')}`)), 'Every experiment has its key information. ')),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Recently added screenshots')),
        shots.length ? shotsGrid : h('p', { class: 'muted small' }, 'No screenshots yet.'))));

    if (shots.length) {
      s.fileUrls(shots).then((urls) => {
        shots.forEach((a) => shotsGrid.append(h('button', { type: 'button', class: 'shot', title: a.caption || a.file_name, onClick: () => openImages(s, shots, a.id) },
          urls[a.id] ? h('img', { src: urls[a.id], alt: a.caption || a.file_name, loading: 'lazy' }) : icon('file', 20),
          h('span', null, s.title('experiments', a.experiment_id) || a.caption || a.file_name))));
      }).catch(() => {});
    }
  }

  const sel = (k, l, opts) => h('select', { class: 'input input-sm', 'aria-label': l, onChange: (e) => { f[k] = e.target.value; history.replaceState(null, '', `#/dashboard${qs()}`); draw(); } },
    h('option', { value: '' }, l), opts.map(([v, t]) => h('option', { value: v, selected: f[k] === v }, t)));
  const uniq = (k, base) => [...new Set([...base, ...s.all('experiments').map((e) => e[k]).filter(Boolean)])].map((x) => [x, x]);
  const search = h('form', { class: 'dash-search', role: 'search', onSubmit: (e) => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) go(`#/search?q=${encodeURIComponent(q)}`); } },
    icon('search', 18), h('input', { name: 'q', type: 'search', class: 'input', placeholder: 'Search every note, change, result, hook and competitor…', 'aria-label': 'Search the whole library' }),
    h('button', { class: 'btn btn-secondary', type: 'submit' }, 'Search'));

  draw();
  return h('div', { class: 'page' },
    pageHeader('Dashboard', {
      sub: 'Your private media buying research lab.',
      actions: [linkBtn('New industry', '#/industries/new', { ic: 'industry' }), linkBtn('New project', '#/projects/new', { ic: 'project' }), linkBtn('New experiment', '#/experiments/new', { kind: 'primary', ic: 'plus' })],
    }),
    search,
    h('div', { class: 'filters filters-dash', 'aria-label': 'Dashboard filters' },
      sel('industry', 'All industries', s.all('industries').map((i) => [i.id, i.name])),
      sel('platform', 'All platforms', uniq('platform', PLATFORMS)),
      sel('objective', 'All objectives', uniq('objective', OBJECTIVES)),
      sel('category', 'All experiment types', uniq('category', CATEGORIES)),
      sel('visibility', 'Any visibility', VISIBILITY),
      h('label', { class: 'filter filter-date' }, h('span', null, 'From'), h('input', { type: 'date', class: 'input input-sm', value: f.from, onInput: (e) => { f.from = e.target.value; draw(); } })),
      h('label', { class: 'filter filter-date' }, h('span', null, 'To'), h('input', { type: 'date', class: 'input input-sm', value: f.to, onInput: (e) => { f.to = e.target.value; draw(); } }))),
    body);
}
