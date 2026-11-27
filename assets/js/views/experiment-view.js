// Read view of an experiment — the full detailed record, also print-friendly.
import { app, go } from '../app/context.js';
import { h, btn, clear, emptyState, linkBtn, menuButton, badge, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { compareView, openImages } from '../ui/gallery.js';
import { comparisonView } from '../ui/metrics-ui.js';
import { EXPERIMENT_SECTIONS, CONCLUSIONS, label } from '../core/schema.js';
import { fmtDate, fmtDateTime, isBlank, isImage, downloadBlob, slugify, fmtBytes } from '../core/util.js';
import { missingInfo } from '../core/derive.js';
import { experimentJson } from '../core/backup.js';
import { statusBadge, conclusionBadge, visibilityBadge, deleteRecordFlow, recordLink } from './common.js';
import { publishingCard } from './publishing.js';

function valueText(f, v) {
  if (f.k === 'conclusion') return label(CONCLUSIONS, v);
  if (f.type === 'date') return fmtDate(v);
  if (f.type === 'datetime') return fmtDateTime(v);
  if (Array.isArray(v)) return v.join(', ');
  if (f.type === 'select') return label((f.options || []).map((o) => (Array.isArray(o) ? o : [o, o])), v);
  return String(v);
}

function thumbs(store, atts) {
  const grid = h('div', { class: 'view-gallery' });
  if (!atts.length) return null;
  store.fileUrls(atts).then((urls) => {
    for (const a of atts) {
      const img = isImage(a.mime_type, a.file_name);
      grid.append(h('figure', { class: 'view-fig' },
        img ? h('button', { type: 'button', class: 'thumb', onClick: () => openImages(store, atts, a.id), 'aria-label': `Enlarge ${a.caption || a.file_name}` },
          urls[a.id] ? h('img', { src: urls[a.id], alt: a.caption || a.file_name, loading: 'lazy' }) : h('span', { class: 'thumb-missing' }, 'Unavailable'))
          : h('a', { class: 'thumb thumb-file', href: urls[a.id] || '#', target: '_blank', rel: 'noopener' }, icon('file', 26), h('span', null, a.file_name)),
        h('figcaption', null, h('strong', null, a.caption || a.file_name),
          [a.taken_on && fmtDate(a.taken_on), a.metric].filter(Boolean).length ? h('span', { class: 'muted small' }, [a.taken_on && fmtDate(a.taken_on), a.metric].filter(Boolean).join(' · ')) : null,
          a.notes ? h('span', { class: 'prose small' }, a.notes) : null)));
    }
  });
  return grid;
}

export function render({ id, query }) {
  const s = app.store;
  const e = s.get('experiments', id);
  if (!e) return emptyState({ ic: 'alert', title: 'Experiment not found', action: linkBtn('All experiments', '#/experiments') });
  const att = (section) => s.attachments('experiments', id, section).filter((a) => a.kind === 'file');
  const missing = missingInfo(e);
  const changes = s.all('change_log').filter((c) => c.experiment_id === id).sort((a, b) => String(a.logged_at || a.created_at).localeCompare(String(b.logged_at || b.created_at)));

  const sectionBody = (sec) => {
    const parts = [];
    const filled = sec.fields.filter((f) => !isBlank(e[f.k]) && !['title', 'industry_id', 'project_id'].includes(f.k));
    if (filled.length) {
      parts.push(h('dl', { class: 'details' }, filled.map((f) => h('div', { class: ['detail', f.type === 'textarea' ? 'detail-wide' : '', f.tone && `tone-${f.tone}`] },
        h('dt', null, f.label, f.tone === 'fact' ? badge('Evidence', 'fact') : f.tone === 'assumption' ? badge('Assumption', 'assumption') : null),
        h('dd', null, f.k === 'conclusion' ? conclusionBadge(e.conclusion) : h('div', { class: 'prose' }, valueText(f, e[f.k])))))));
    }
    if (sec.metrics === 'before' || sec.metrics === 'after') {
      if (sec.metrics === 'after') parts.unshift(comparisonView(e.metrics, { currency: app.currency() }));
    }
    if (sec.gallery) { const g = thumbs(s, att(sec.gallery.section)); if (g) parts.push(h('h3', { class: 'subhead' }, sec.gallery.title), g); }
    if (sec.compare && att('after').length) parts.push(compareView(s, id));
    if (sec.changelog && changes.length) {
      parts.push(h('h3', { class: 'subhead' }, 'Change log'), h('ol', { class: 'timeline' }, changes.map((c) => h('li', { class: 'timeline-item' }, h('div', { class: 'timeline-dot' }),
        h('div', { class: 'timeline-body' },
          h('div', { class: 'timeline-head' }, h('time', null, c.logged_at ? fmtDateTime(c.logged_at) : 'No timestamp'), c.history?.length ? h('span', { class: 'muted small' }, `edited ${c.history.length}×`) : null),
          h('div', { class: 'prose strong' }, c.description || ''),
          h('dl', { class: 'entry-grid' }, [['Reason', c.reason], ['Previous', c.previous], ['New', c.new_value], ['Evidence', c.evidence], ['Result afterward', c.result]]
            .filter(([, v]) => !isBlank(v)).map(([l, v]) => h('div', null, h('dt', null, l), h('dd', { class: 'prose' }, v)))),
          thumbs(s, s.attachments('experiments', id, 'change').filter((a) => a.change_log_id === c.id) .concat(s.attachments('experiments', id, 'after').filter((a) => a.change_log_id === c.id))))))));
    }
    if (sec.related) {
      const groups = [['experiments', 'Related experiments'], ['creatives', 'Creatives'], ['research', 'Market research'], ['insights', 'Insights']]
        .map(([t, l]) => [t, l, s.linked('experiments', id, t)]).filter(([, , l]) => l.length);
      if (groups.length) parts.push(h('div', { class: 'related-grid' }, groups.map(([t, l, list]) => h('div', null, h('h3', { class: 'subhead' }, l), h('ul', { class: 'mini-list' }, list.map((r) => h('li', null, recordLink(t, r.id))))))));
    }
    if (sec.references) {
      const refs = s.attachments('experiments', id, 'reference');
      if (refs.length) {
        parts.unshift(h('ul', { class: 'mini-list' }, refs.map((a) => h('li', null, icon(a.kind === 'link' ? 'link' : 'file', 16),
          a.kind === 'link' ? h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer' }, a.title || a.url)
            : h('button', { type: 'button', class: 'link-like', onClick: async () => { const u = await s.fileUrls([a]); if (u[a.id]) window.open(u[a.id], '_blank', 'noopener'); } }, a.file_name),
          h('span', { class: 'mini-meta' }, [a.link_type, fmtBytes(a.size_bytes), a.notes].filter(Boolean).join(' · '))))));
      }
    }
    return parts;
  };

  const sections = EXPERIMENT_SECTIONS.filter((x) => x.id !== 'A').map((sec) => {
    const body = sectionBody(sec);
    if (!body.length) return null;
    return h('section', { class: 'card view-section', id: `v-${sec.id}` }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-letter' }, sec.id), h('h2', null, sec.title)), body);
  }).filter(Boolean);

  const meta = [
    ['Industry', recordLink('industries', e.industry_id)], ['Project', e.project_id ? recordLink('projects', e.project_id) : '—'],
    ['Platform', e.platform || '—'], ['Objective', e.objective || '—'], ['Conversion objective', e.conversion_objective || '—'], ['Funnel stage', e.funnel_stage || '—'],
    ['Category', e.category || '—'], ['Experiment dates', [e.experiment_start && fmtDate(e.experiment_start), e.experiment_end && fmtDate(e.experiment_end)].filter(Boolean).join(' – ') || '—'],
    ['Created', fmtDateTime(e.created_at)], ['Last updated', fmtDateTime(e.updated_at)],
  ];

  const page = h('div', { class: 'page record' },
    h('header', { class: 'page-head' },
      h('div', { class: 'page-head-text' },
        h('a', { class: 'back-link no-print', href: `#/industries/${e.industry_id}?tab=experiments` }, icon('arrowLeft', 15), s.title('industries', e.industry_id)),
        h('h1', null, e.title || 'Untitled experiment'),
        h('div', { class: 'badges' }, statusBadge(e.status), conclusionBadge(e.conclusion), visibilityBadge(e), e.a_strength ? badge(`${e.a_strength} evidence`, 'neutral') : null,
          (e.tags || []).map((t) => h('span', { class: 'chip chip-static' }, t)))),
      h('div', { class: 'page-actions no-print' },
        linkBtn('Edit', `#/experiments/${id}/edit`, { kind: 'primary', ic: 'edit' }),
        btn('Print / PDF', { ic: 'print', onClick: () => window.print() }),
        menuButton('', [
          { label: 'Duplicate', ic: 'copy', onClick: async () => { const c = await s.duplicate('experiments', id); toast('Duplicated'); go(`#/experiments/${c.id}/edit`); } },
          { label: 'Export as JSON', ic: 'download', onClick: () => downloadBlob(experimentJson(s, id), `${slugify(e.title)}.json`) },
          '-',
          { label: 'Delete…', ic: 'trash', danger: true, onClick: () => deleteRecordFlow('experiments', e, '#/experiments') },
        ]))),
    missing.length ? h('div', { class: 'callout callout-warn no-print' }, icon('alert', 18), h('span', null, `Missing information: ${missing.join(', ')}.`), linkBtn('Complete it', `#/experiments/${id}/edit`, { size: 'sm' })) : null,
    h('div', { class: 'card' }, h('dl', { class: 'meta-grid' }, meta.map(([l, v]) => h('div', null, h('dt', null, l), h('dd', null, v))))),
    h('div', { class: 'no-print' }, publishingCard(id)),
    sections.length ? sections : emptyState({ ic: 'edit', title: 'Nothing documented yet', text: 'Open the editor to describe the problem, your hypothesis, the change and the evidence.', action: linkBtn('Open editor', `#/experiments/${id}/edit`, { kind: 'primary' }) }));
  if (query.print === '1') setTimeout(() => window.print(), 600);
  return page;
}
