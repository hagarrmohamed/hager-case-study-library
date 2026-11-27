import { app, go } from '../app/context.js';
import { h, btn, clear, toast, emptyState, pageHeader, linkBtn, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { CREATIVE_FIELDS, FORMATS, PLATFORMS, VISIBILITY, label } from '../core/schema.js';
import { matches } from '../core/search.js';
import { fmtDate, debounce, isImage } from '../core/util.js';
import { entityFormPage, linkPicker } from './common.js';
import { evidenceGallery, openImages, referencesPanel } from '../ui/gallery.js';

const coverOf = (id) => app.store.attachments('creatives', id, 'creative').find((a) => isImage(a.mime_type, a.file_name));

export function renderList({ query }) {
  const s = app.store;
  const f = { q: query.q || '', industry: query.industry || '', platform: '', format: '', angle: '' };
  const picked = new Set();
  const grid = h('div', { class: 'creative-grid' });
  const compareBtn = btn('Compare selected', { ic: 'columns', disabled: true, onClick: () => go(`#/creatives/compare?ids=${[...picked].join(',')}`) });
  const angles = [...new Set(s.all('creatives').map((c) => c.angle).filter(Boolean))].sort();

  const draw = async () => {
    clear(grid);
    const all = s.all('creatives');
    if (!all.length) {
      grid.append(emptyState({ ic: 'creative', title: 'No creatives yet', text: 'Save ads you ran or researched: hook, angle, offer, CTA, the file and how it performed.', action: linkBtn('Add creative', '#/creatives/new', { kind: 'primary', ic: 'plus' }) }));
      return;
    }
    const list = all.filter((c) => (!f.industry || c.industry_id === f.industry) && (!f.platform || c.platform === f.platform) && (!f.format || c.format === f.format)
      && (!f.angle || c.angle === f.angle) && matches(c, f.q)).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    if (!list.length) { grid.append(emptyState({ ic: 'search', title: 'No creatives match' })); return; }
    const covers = list.map((c) => coverOf(c.id)).filter(Boolean);
    const urls = await s.fileUrls(covers).catch(() => ({}));
    for (const c of list) {
      const cover = coverOf(c.id);
      grid.append(h('article', { class: ['creative-card', picked.has(c.id) && 'picked'] },
        h('a', { class: 'creative-thumb', href: `#/creatives/${c.id}`, 'aria-label': c.name }, cover && urls[cover.id] ? h('img', { src: urls[cover.id], alt: '', loading: 'lazy' }) : icon('creative', 28)),
        h('div', { class: 'creative-body' },
          h('div', { class: 'creative-top' }, h('a', { href: `#/creatives/${c.id}`, class: 'row-title' }, c.name),
            h('label', { class: 'pick' }, h('input', { type: 'checkbox', checked: picked.has(c.id), 'aria-label': `Select ${c.name} for comparison`, onChange: (e) => {
              if (e.target.checked) { if (picked.size >= 4) { e.target.checked = false; return toast('Compare up to 4 creatives', 'info'); } picked.add(c.id); } else picked.delete(c.id);
              e.target.closest('.creative-card').classList.toggle('picked', e.target.checked);
              compareBtn.disabled = picked.size < 2;
            } }))),
          c.hook ? h('p', { class: 'hook clamp-3' }, `“${c.hook}”`) : null,
          h('div', { class: 'chips' }, [c.format, c.platform, c.angle].filter(Boolean).map((t) => h('span', { class: 'chip chip-static' }, t))),
          h('div', { class: 'muted small' }, [s.title('industries', c.industry_id), `${s.linked('creatives', c.id, 'experiments').length} linked experiment(s)`].filter(Boolean).join(' · ')))));
    }
  };
  const sel = (k, l, opts) => h('select', { class: 'input input-sm', 'aria-label': l, onChange: (e) => { f[k] = e.target.value; draw(); } }, h('option', { value: '' }, l), opts.map(([v, t]) => h('option', { value: v, selected: f[k] === v }, t)));
  draw();
  return h('div', { class: 'page' },
    pageHeader('Creative Library', { sub: 'Hooks, angles and assets you have tested or researched.', actions: [compareBtn, linkBtn('Add creative', '#/creatives/new', { kind: 'primary', ic: 'plus' })] }),
    h('div', { class: 'filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', placeholder: 'Search hooks, messages, offers…', value: f.q, 'aria-label': 'Search creatives', onInput: debounce((e) => { f.q = e.target.value; draw(); }, 200) })),
      sel('industry', 'All industries', s.all('industries').map((i) => [i.id, i.name])),
      sel('platform', 'All platforms', [...new Set([...PLATFORMS, ...s.all('creatives').map((c) => c.platform).filter(Boolean)])].map((x) => [x, x])),
      sel('format', 'All formats', FORMATS.map((x) => [x, x])),
      sel('angle', 'All angles', angles.map((x) => [x, x]))),
    grid);
}

export async function renderCompare({ query }) {
  const s = app.store;
  const list = (query.ids || '').split(',').map((id) => s.get('creatives', id)).filter(Boolean);
  if (list.length < 2) return emptyState({ ic: 'columns', title: 'Pick at least two creatives to compare', action: linkBtn('Creative Library', '#/creatives') });
  const covers = list.map((c) => coverOf(c.id));
  const urls = await s.fileUrls(covers.filter(Boolean)).catch(() => ({}));
  const rows = CREATIVE_FIELDS[0].fields.filter((f) => !['name', 'tags'].includes(f.k));
  const val = (c, f) => {
    const v = c[f.k];
    if (!v) return h('span', { class: 'muted' }, '—');
    if (f.type === 'industry') return s.title('industries', v);
    if (f.type === 'project') return s.title('projects', v);
    if (f.k === 'visibility') return label(VISIBILITY, v);
    if (f.type === 'date') return fmtDate(v);
    return h('div', { class: 'prose' }, v);
  };
  return h('div', { class: 'page' },
    pageHeader('Compare creatives', { back: ['Creative Library', '#/creatives'] }),
    h('div', { class: 'card table-wrap' }, h('table', { class: 'table compare-table' },
      h('thead', null, h('tr', null, h('th', null, ''), list.map((c, i) => h('th', null,
        covers[i] && urls[covers[i].id] ? h('button', { type: 'button', class: 'compare-cover', onClick: () => openImages(s, covers.filter(Boolean), covers[i].id) }, h('img', { src: urls[covers[i].id], alt: c.name })) : null,
        h('a', { href: `#/creatives/${c.id}` }, c.name))))),
      h('tbody', null, rows.map((f) => h('tr', null, h('th', { scope: 'row' }, f.label), list.map((c) => h('td', null, val(c, f))))),
        h('tr', null, h('th', { scope: 'row' }, 'Linked experiments'), list.map((c) => h('td', null, s.linked('creatives', c.id, 'experiments').map((e) => h('div', null, h('a', { href: `#/experiments/${e.id}` }, e.title))))))))));
}

export function renderEdit({ id, query }) {
  return entityFormPage({
    table: 'creatives', id, groups: CREATIVE_FIELDS,
    defaults: { industry_id: query.industry || null, visibility: 'private' },
    back: ['Creative Library', '#/creatives'],
    after: (rec) => h('div', { class: 'stack' },
      h('div', { class: 'card' }, evidenceGallery({ store: app.store, owner: { table: 'creatives', id: rec.id }, section: 'creative', title: 'Creative files', text: 'The ad itself: image, video thumbnail, carousel frames, screenshots of the ad.', accept: 'image/*,video/*,application/pdf' })),
      h('div', { class: 'card' }, linkPicker({ table: 'creatives', id: rec.id, other: 'experiments', title: 'Experiments using this creative', emptyText: 'Link the experiments where this creative was tested.' })),
      h('div', { class: 'card' }, h('h3', null, 'References'), referencesPanel({ store: app.store, owner: { table: 'creatives', id: rec.id } }))),
  });
}
