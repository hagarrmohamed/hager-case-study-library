// Public library. Reads ONLY the published_case_studies table, filtered to
// audience = 'public'. Database policies return nothing else to visitors, and
// media comes from short-lived signed URLs that the storage policy only grants
// for published public case studies.
import { createAdapter, SITE_NAME } from './core/env.js';
import { h, clear, emptyState, spinner, errorText, btn } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { renderCaseStudy, caseCard } from './ui/case-render.js';
import { matches } from './core/search.js';
import { debounce } from './core/util.js';

const root = document.getElementById('app');
let adapter;
let items = [];
const f = { q: '', industry: '', platform: '', category: '' };

function frame(...content) {
  return [
    h('header', { class: 'site-head' },
      h('a', { class: 'brand', href: '#/' }, h('img', { src: 'assets/images/logo.svg', alt: '', width: 28, height: 28 }), h('span', null, SITE_NAME)),
      h('a', { class: 'btn btn-ghost btn-sm', href: 'login.html' }, icon('lock', 15), h('span', null, 'Sign in'))),
    h('main', { class: 'site-main', id: 'main' }, ...content),
    h('footer', { class: 'site-foot' }, `© ${new Date().getFullYear()} ${SITE_NAME}. Case studies are published with identifying details removed.`),
  ];
}

async function load() {
  const rows = await adapter.selectAll('published_case_studies', { eq: { audience: 'public' }, order: 'published_at', ascending: false });
  items = rows.filter((r) => r.audience === 'public');
}

function listView() {
  const grid = h('div', { class: 'card-grid' });
  const uniq = (k) => [...new Set(items.map((i) => i[k]).filter(Boolean))].sort();
  const draw = () => {
    clear(grid);
    const list = items.filter((i) => (!f.industry || i.industry_label === f.industry) && (!f.platform || i.platform === f.platform) && (!f.category || i.category === f.category)
      && matches({ ...i, _c: JSON.stringify(i.content?.sections || []) + (i.content?.takeaways || '') }, f.q));
    if (!items.length) grid.append(emptyState({ ic: 'globe', title: 'No case studies published yet', text: 'Check back soon.' }));
    else if (!list.length) grid.append(emptyState({ ic: 'search', title: 'No case studies match', text: 'Try a different search or filter.' }));
    list.forEach((cs) => grid.append(caseCard(cs, `#/c/${encodeURIComponent(cs.slug)}`)));
  };
  const sel = (k, label, opts) => h('select', { class: 'input input-sm', 'aria-label': label, onChange: (e) => { f[k] = e.target.value; draw(); } },
    h('option', { value: '' }, label), opts.map((o) => h('option', { value: o, selected: f[k] === o }, o)));
  draw();
  return frame(
    h('section', { class: 'site-hero' }, h('h1', null, 'Media buying case studies'),
      h('p', null, 'Real experiments from paid social and search campaigns — the problem, the hypothesis, what was changed, the evidence and what was learned, including the limitations.')),
    h('div', { class: 'filters site-filters' },
      h('div', { class: 'filter filter-search' }, icon('search', 16), h('input', { type: 'search', class: 'input input-sm', value: f.q, placeholder: 'Search case studies…', 'aria-label': 'Search case studies', onInput: debounce((e) => { f.q = e.target.value; draw(); }, 150) })),
      sel('industry', 'All industries', uniq('industry_label')), sel('platform', 'All platforms', uniq('platform')), sel('category', 'All experiment types', uniq('category'))),
    grid);
}

async function detailView(slug) {
  const cs = items.find((i) => i.slug === slug);
  if (!cs) return frame(emptyState({ ic: 'alert', title: 'Case study not found', text: 'It may have been unpublished.', action: h('a', { class: 'btn', href: '#/' }, 'All case studies') }));
  const paths = (cs.media || []).map((m) => m.path).filter(Boolean);
  let urls = {};
  try { urls = paths.length ? await adapter.signedUrls('published-media', paths) : {}; } catch (e) { console.warn(e); }
  document.title = `${cs.title} · ${SITE_NAME}`;
  return frame(
    h('div', { class: 'page-actions' }, h('a', { class: 'back-link', href: '#/' }, icon('arrowLeft', 15), 'All case studies'),
      btn('Print / PDF', { size: 'sm', kind: 'ghost', ic: 'print', onClick: () => window.print() })),
    renderCaseStudy(cs, urls));
}

async function route() {
  const m = location.hash.match(/^#\/c\/(.+)$/);
  clear(root).append(...frame(spinner()));
  const view = m ? await detailView(decodeURIComponent(m[1])) : listView();
  if (!m) document.title = `Case Studies · ${SITE_NAME}`;
  clear(root).append(...view);
  window.scrollTo(0, 0);
}

(async () => {
  try {
    adapter = await createAdapter();
    await load();
    window.addEventListener('hashchange', route);
    route();
  } catch (e) {
    console.error(e);
    clear(root).append(...frame(emptyState({ ic: 'alert', title: 'The library could not be loaded', text: errorText(e) })));
  }
})();
