// Owner workspace entry point: auth gate, shell, router.
import { createAdapter, SITE_NAME } from './core/env.js';
import { Store } from './core/store.js';
import { app, go } from './app/context.js';
import { h, clear, btn, toast, errorText, confirmDialog, spinner } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { parseQuery } from './core/util.js';

import * as dashboard from './views/dashboard.js';
import * as industries from './views/industries.js';
import * as projects from './views/projects.js';
import * as experiments from './views/experiments.js';
import * as editor from './views/experiment-editor.js';
import * as expView from './views/experiment-view.js';
import * as creatives from './views/creatives.js';
import * as research from './views/research.js';
import * as insights from './views/insights.js';
import * as publishing from './views/publishing.js';
import * as shares from './views/shares.js';
import * as settings from './views/settings.js';
import * as search from './views/search.js';

const NAV = [
  { group: 'Private workspace', items: [
    ['dashboard', 'Dashboard', 'dashboard'], ['industries', 'My Industries', 'industry'], ['projects', 'My Projects', 'project'],
    ['experiments', 'All Experiments', 'experiment'], ['creatives', 'Creative Library', 'creative'], ['research', 'Market Research', 'research'],
    ['insights', 'Learnings & Insights', 'insight'],
  ] },
  { group: 'Published & shared', items: [['library', 'Public Library', 'globe'], ['shares', 'Client Shares', 'share']] },
  { group: '', items: [['settings', 'Settings & Backup', 'settings']] },
];

const ROUTES = [
  [/^$/, dashboard.render], [/^dashboard$/, dashboard.render],
  [/^industries$/, industries.renderList], [/^industries\/new$/, industries.renderEdit], [/^industries\/([\w-]+)\/edit$/, industries.renderEdit],
  [/^industries\/([\w-]+)$/, industries.renderPage],
  [/^projects$/, projects.renderList], [/^projects\/new$/, projects.renderEdit], [/^projects\/([\w-]+)\/edit$/, projects.renderEdit],
  [/^projects\/([\w-]+)$/, projects.renderPage],
  [/^experiments$/, experiments.renderList], [/^experiments\/new$/, editor.render], [/^experiments\/([\w-]+)\/edit$/, editor.render],
  [/^experiments\/([\w-]+)$/, expView.render],
  [/^creatives$/, creatives.renderList], [/^creatives\/compare$/, creatives.renderCompare], [/^creatives\/new$/, creatives.renderEdit], [/^creatives\/([\w-]+)$/, creatives.renderEdit],
  [/^research$/, research.renderList], [/^research\/new$/, research.renderEdit], [/^research\/([\w-]+)$/, research.renderEdit],
  [/^insights$/, insights.renderList], [/^insights\/new$/, insights.renderEdit], [/^insights\/([\w-]+)$/, insights.renderEdit],
  [/^library$/, publishing.renderLibrary], [/^publish\/new$/, publishing.renderNew], [/^publish\/([\w-]+)$/, publishing.renderReview],
  [/^shares$/, shares.renderList], [/^shares\/new$/, shares.renderEdit], [/^shares\/([\w-]+)$/, shares.renderEdit],
  [/^settings$/, settings.render],
  [/^search$/, search.render],
];

let viewEl, navEl, lastHash = null, ignoreNext = false, renderSeq = 0;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  return { path: path.replace(/\/$/, ''), query: parseQuery(qs) };
}

async function route() {
  if (ignoreNext) { ignoreNext = false; return; }
  if (app.guard && app.guard() && lastHash !== null && location.hash !== lastHash) {
    const target = location.hash;
    ignoreNext = true;
    history.replaceState(null, '', lastHash);
    ignoreNext = false;
    const ok = await confirmDialog({ title: 'Leave without saving?', message: 'You have unsaved changes on this page. If you leave now they will be lost.', confirmLabel: 'Discard changes', danger: true });
    if (!ok) return;
    app.guard = null;
    location.hash = target;
    return;
  }
  lastHash = location.hash;
  app.guard = null;
  const { path, query } = parseHash();
  const top = path.split('/')[0] || 'dashboard';
  navEl.querySelectorAll('a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.route === (top === 'publish' ? 'library' : top)));
  document.body.classList.remove('nav-open');
  const seq = ++renderSeq;
  const match = ROUTES.find(([re]) => re.test(path));
  clear(viewEl).append(spinner());
  try {
    let out;
    if (!match) out = h('div', { class: 'empty' }, h('h3', null, 'Page not found'), h('a', { href: '#/' }, 'Back to dashboard'));
    else out = await match[1]({ id: path.match(match[0])[1] || null, query });
    if (seq !== renderSeq) return;
    clear(viewEl).append(out);
    const t = viewEl.querySelector('h1')?.textContent;
    document.title = t ? `${t} · ${SITE_NAME}` : SITE_NAME;
    window.scrollTo(0, 0);
    viewEl.focus({ preventScroll: true });
  } catch (e) {
    console.error(e);
    if (seq !== renderSeq) return;
    clear(viewEl).append(h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon('alert', 22)), h('h3', null, 'This page could not be loaded'), h('p', null, errorText(e)),
      btn('Try again', { onClick: () => route() })));
  }
}

function shell(mode, user) {
  navEl = h('nav', { class: 'nav', 'aria-label': 'Main' }, NAV.map((g) => h('div', { class: 'nav-group' },
    g.group ? h('div', { class: 'nav-group-title' }, g.group) : null,
    g.items.map(([r, label, ic]) => h('a', { href: `#/${r}`, dataset: { route: r } }, icon(ic, 18), h('span', null, label))))));
  const search = h('form', { class: 'global-search', role: 'search', onSubmit: (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    if (q) go(`#/search?q=${encodeURIComponent(q)}`);
  } }, icon('search', 17), h('input', { name: 'q', type: 'search', placeholder: 'Search experiments, notes, industries, hooks, competitors…', 'aria-label': 'Search everything' }));
  viewEl = h('main', { id: 'view', class: 'view', tabindex: '-1' });
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar' },
    h('a', { class: 'brand', href: '#/' }, h('img', { src: 'assets/images/logo.svg', alt: '', width: 28, height: 28 }), h('span', null, SITE_NAME)),
    navEl,
    h('div', { class: 'sidebar-foot' },
      mode === 'local'
        ? h('a', { class: 'mode mode-local', href: '#/settings' }, icon('database', 15), h('span', null, 'Local mode — this browser only'))
        : h('div', { class: 'mode mode-cloud' }, icon('lock', 15), h('span', null, 'Private · signed in')),
      h('div', { class: 'user-line' }, h('span', { class: 'user-email', title: user.email }, user.email),
        mode === 'supabase' ? btn('', { kind: 'ghost', size: 'sm', ic: 'logout', 'aria-label': 'Sign out', onClick: async () => { await app.adapter.signOut(); location.href = 'login.html'; } }) : null),
      h('a', { class: 'public-link', href: 'public-library.html', target: '_blank', rel: 'noopener' }, icon('external', 14), 'Open public library')));
  const topbar = h('header', { class: 'topbar' },
    btn('', { kind: 'ghost', ic: 'menu', class: 'menu-btn', 'aria-label': 'Open navigation', 'aria-controls': 'sidebar', onClick: () => document.body.classList.toggle('nav-open') }),
    search,
    h('a', { class: 'btn btn-primary', href: '#/experiments/new' }, icon('plus', 18), h('span', { class: 'hide-sm' }, 'New experiment')));
  return h('div', { class: 'shell' },
    h('a', { class: 'skip', href: '#view', onClick: (e) => { e.preventDefault(); viewEl.focus(); } }, 'Skip to content'),
    sidebar, h('div', { class: 'scrim', onClick: () => document.body.classList.remove('nav-open') }),
    h('div', { class: 'main-col' },
      topbar,
      mode === 'local' ? h('div', { class: 'local-banner', role: 'note' }, icon('info', 16),
        h('span', null, 'Local mode: no backend is configured, so records are stored only in this browser and are not access-controlled. Export backups regularly, or connect Supabase (see README).')) : null,
      viewEl));
}

async function boot() {
  const root = document.getElementById('app');
  try {
    app.adapter = await createAdapter();
    const session = await app.adapter.session();
    if (!session) { location.replace('login.html'); return; }
    const role = await app.adapter.role();
    if (role === 'client') { location.replace('client.html'); return; }
    if (role !== 'owner') { location.replace('login.html'); return; }
    app.user = session.user;
    app.store = new Store(app.adapter);
    clear(root).append(spinner('Loading your library…'));
    await app.store.loadAll();
    clear(root).append(shell(app.adapter.mode, session.user));
    window.addEventListener('hashchange', route);
    window.addEventListener('beforeunload', (e) => { if (app.guard && app.guard()) { e.preventDefault(); e.returnValue = ''; } });
    app.adapter.onAuthChange((evt) => { if (evt === 'SIGNED_OUT') location.replace('login.html'); });
    route();
  } catch (e) {
    console.error(e);
    clear(root).append(h('div', { class: 'empty boot-error' }, h('div', { class: 'empty-icon' }, icon('alert', 22)), h('h3', null, 'The library could not start'), h('p', null, errorText(e)),
      h('p', { class: 'muted' }, 'If you just configured Supabase, check that the migration in database/migrations has been run and that your account is the workspace owner.'),
      btn('Reload', { onClick: () => location.reload() })));
  }
}

window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast(errorText(e.reason), 'error'); });
boot();
