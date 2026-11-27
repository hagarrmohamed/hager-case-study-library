// Client portal. A signed-in client sees only the shares addressed to their
// email that are active, and only the case studies in them — enforced by the
// database policies, not by this page.
import { createAdapter, SITE_NAME } from './core/env.js';
import { h, clear, emptyState, spinner, errorText, btn } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { renderCaseStudy, caseCard } from './ui/case-render.js';
import { fmtDate } from './core/util.js';

const root = document.getElementById('app');
let adapter, user, shares = [], items = [], cases = new Map();

function frame(...content) {
  return [
    h('header', { class: 'site-head' },
      h('a', { class: 'brand', href: '#/' }, h('img', { src: 'assets/images/logo.svg', alt: '', width: 28, height: 28 }), h('span', null, SITE_NAME)),
      user ? h('div', { class: 'inline-flex' }, h('span', { class: 'muted small hide-sm' }, user.email),
        btn('Sign out', { size: 'sm', kind: 'ghost', ic: 'logout', onClick: async () => { await adapter.signOut(); location.href = 'login.html'; } })) : null),
    h('main', { class: 'site-main' }, ...content),
  ];
}

function listView() {
  if (!shares.length) {
    return frame(emptyState({ ic: 'lock', title: 'Nothing is shared with you right now',
      text: 'Access may have expired or been revoked. If you expected to see case studies here, contact the person who invited you.' }));
  }
  return frame(
    h('section', { class: 'site-hero' }, h('h1', null, 'Case studies shared with you'), h('p', null, 'These are private to your account.')),
    shares.map((s) => {
      const list = items.filter((i) => i.share_id === s.id).map((i) => cases.get(i.version_id)).filter(Boolean);
      return h('section', { class: 'group' },
        h('h2', null, s.name), s.data?.note || s.note ? h('p', { class: 'prose muted' }, s.data?.note || s.note) : null,
        s.expires_at ? h('p', { class: 'muted small' }, `Available until ${fmtDate(s.expires_at)}`) : null,
        list.length ? h('div', { class: 'card-grid' }, list.map((cs) => caseCard(cs, `#/c/${cs.id}`))) : h('p', { class: 'muted' }, 'No case studies are currently available in this collection.'));
    }));
}

async function detailView(id) {
  const cs = cases.get(id);
  if (!cs) return frame(emptyState({ ic: 'lock', title: 'Not available', text: 'This case study is not shared with you, or access has ended.', action: h('a', { class: 'btn', href: '#/' }, 'Back') }));
  const paths = (cs.media || []).map((m) => m.path).filter(Boolean);
  let urls = {};
  try { urls = paths.length ? await adapter.signedUrls('published-media', paths) : {}; } catch (e) { console.warn(e); }
  return frame(h('div', { class: 'page-actions' }, h('a', { class: 'back-link', href: '#/' }, icon('arrowLeft', 15), 'All shared case studies'),
    btn('Print / PDF', { size: 'sm', kind: 'ghost', ic: 'print', onClick: () => window.print() })), renderCaseStudy(cs, urls));
}

async function route() {
  const m = location.hash.match(/^#\/c\/([\w-]+)$/);
  clear(root).append(...frame(spinner()));
  clear(root).append(...(m ? await detailView(m[1]) : listView()));
  window.scrollTo(0, 0);
}

(async () => {
  try {
    adapter = await createAdapter();
    if (adapter.mode === 'local') {
      clear(root).append(...frame(emptyState({ ic: 'lock', title: 'Client portal unavailable in local mode', text: 'Client access needs the Supabase backend so that the database can check who is signed in.', action: h('a', { class: 'btn', href: 'index.html' }, 'Open local workspace') })));
      return;
    }
    const s = await adapter.session();
    if (!s) { location.replace('login.html'); return; }
    user = s.user;
    if ((await adapter.role()) === 'owner') {
      clear(root).append(...frame(h('div', { class: 'callout callout-info' }, icon('info', 16), h('span', null, 'You are signed in as the workspace owner. Clients see this page with only their own shares. To check exactly what a client sees, use Preview in the workspace.')),
        h('a', { class: 'btn btn-primary', href: 'index.html' }, 'Go to workspace')));
      return;
    }
    shares = await adapter.selectAll('client_shares', { order: 'created_at' });
    items = await adapter.selectAll('client_share_items');
    const rows = await adapter.selectAll('published_case_studies');
    cases = new Map(rows.map((r) => [r.id, r]));
    window.addEventListener('hashchange', route);
    adapter.onAuthChange((evt) => { if (evt === 'SIGNED_OUT') location.replace('login.html'); });
    route();
  } catch (e) {
    console.error(e);
    clear(root).append(...frame(emptyState({ ic: 'alert', title: 'Could not load your case studies', text: errorText(e) })));
  }
})();
