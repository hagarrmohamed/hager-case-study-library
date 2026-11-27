import { app, go } from '../app/context.js';
import { h, btn, clear, toast, errorText, confirmDialog, emptyState, pageHeader, linkBtn, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { SHARE_FIELDS } from '../core/schema.js';
import { fmtDate, relTime } from '../core/util.js';
import { entityFormPage } from './common.js';
import { previewVersion } from './publishing.js';

function shareState(sh) {
  if (sh.revoked) return ['Revoked', 'bad'];
  if (sh.expires_at && new Date(sh.expires_at) < new Date()) return ['Expired', 'warn'];
  return ['Active', 'good'];
}

const portalUrl = () => new URL('client.html', location.href.split('#')[0]).href;

function accessModel() {
  const local = app.adapter.mode === 'local';
  return h('div', { class: ['callout', local ? 'callout-warn' : 'callout-info'] }, icon(local ? 'alert' : 'lock', 16),
    h('div', null,
      h('strong', null, 'How client access works'),
      h('p', null, 'A share is not a secret link. The client signs in at the client portal with their own account (the email below). The database only returns a case study to a signed-in user whose email is on an active share that contains it. Revoking, expiring or unpublishing takes effect on their next request.'),
      h('p', null, 'Before a client can sign in, create their account: Supabase dashboard → Authentication → Users → “Invite user” with the same email. Public sign-up stays disabled.'),
      local ? h('p', null, h('strong', null, 'Local mode: '), 'there is no backend here, so shares are saved but cannot be enforced or used by clients until Supabase is connected.') : null));
}

export function renderList() {
  const s = app.store;
  const shares = s.all('client_shares').sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const host = h('div', { class: 'card' });
  if (!shares.length) {
    host.append(emptyState({ ic: 'share', title: 'No client shares yet', text: 'Bundle approved case studies for a specific client. Only versions you have approved for publishing can be shared.',
      action: linkBtn('New client share', '#/shares/new', { kind: 'primary', ic: 'plus' }) }));
  } else {
    host.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-rows' },
      h('thead', null, h('tr', null, ['Collection', 'Client', 'Case studies', 'Expires', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, shares.map((sh) => {
        const [st, tone] = shareState(sh);
        const n = s.all('client_share_items').filter((i) => i.share_id === sh.id).length;
        return h('tr', null,
          h('td', { 'data-label': 'Collection' }, h('a', { class: 'row-title', href: `#/shares/${sh.id}` }, sh.name), h('div', { class: 'muted small' }, `Updated ${relTime(sh.updated_at)}`)),
          h('td', { 'data-label': 'Client' }, sh.client_email),
          h('td', { 'data-label': 'Case studies' }, String(n)),
          h('td', { 'data-label': 'Expires' }, sh.expires_at ? fmtDate(sh.expires_at) : 'Never'),
          h('td', { 'data-label': 'Status' }, badge(st, tone)),
          h('td', { class: 'row-actions' },
            btn(sh.revoked ? 'Restore access' : 'Revoke', { size: 'sm', kind: sh.revoked ? 'secondary' : 'ghost-danger', onClick: async () => {
              if (!sh.revoked && !(await confirmDialog({ title: 'Revoke access?', message: `${sh.client_email} will immediately lose access to every case study in “${sh.name}”.`, confirmLabel: 'Revoke', danger: true }))) return;
              try { await s.patch('client_shares', sh.id, { revoked: !sh.revoked }); toast(sh.revoked ? 'Access restored' : 'Access revoked'); go(location.hash); } catch (e) { toast(errorText(e), 'error'); }
            } })));
      })))));
  }
  return h('div', { class: 'page' },
    pageHeader('Client Shares', { sub: 'Collections of approved case studies for specific clients.', actions: [linkBtn('New client share', '#/shares/new', { kind: 'primary', ic: 'plus' })] }),
    accessModel(), host);
}

export function renderEdit({ id, query }) {
  const s = app.store;
  const sh = id ? s.get('client_shares', id) : null;
  const selected = new Set(sh ? s.all('client_share_items').filter((i) => i.share_id === id).map((i) => i.version_id) : query.version ? [query.version] : []);
  const initialSel = JSON.stringify([...selected].sort());
  const versions = s.all('case_study_versions');
  const picker = h('div', { class: 'card' });
  const drawPicker = () => {
    clear(picker).append(h('h2', null, 'Case studies in this collection'),
      h('p', { class: 'muted small' }, 'Only published public versions and approved client versions can be shared. Edit a version in the Public Library to change what the client sees.'));
    if (!versions.length) { picker.append(h('p', { class: 'muted' }, 'You have not prepared any public or client versions yet.')); return; }
    picker.append(h('div', { class: 'pick-list' }, versions.map((v) => {
      const live = !!s.get('published_case_studies', v.id);
      return h('label', { class: ['pick-row', !live && 'disabled'] },
        h('input', { type: 'checkbox', checked: selected.has(v.id), disabled: !live && !selected.has(v.id), onChange: (e) => { if (e.target.checked) selected.add(v.id); else selected.delete(v.id); } }),
        h('span', null, v.title), badge(v.audience === 'public' ? 'Public' : 'Client-only', v.audience === 'public' ? 'accent' : 'info'),
        live ? null : badge('Not published — client cannot see it', 'warn'),
        btn('Preview', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: (e) => { e.preventDefault(); previewVersion(v); } }));
    })));
  };
  drawPicker();

  const toDate = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : null);
  const page = entityFormPage({
    table: 'client_shares', id, groups: SHARE_FIELDS,
    defaults: {},
    back: ['Client Shares', '#/shares'],
    heading: sh ? sh.name : 'New client share',
    beforeSave: (v) => ({
      client_email: String(v.client_email || '').trim().toLowerCase(),
      expires_at: v.expires_at ? (/^\d{4}-\d{2}-\d{2}$/.test(v.expires_at) ? new Date(`${v.expires_at}T23:59:59`).toISOString() : v.expires_at) : null,
      revoked: sh ? sh.revoked : false,
    }),
    onSaved: async (rec) => {
      try {
        const cur = s.all('client_share_items').filter((i) => i.share_id === rec.id);
        for (const i of cur) if (!selected.has(i.version_id)) await s.rawRemove('client_share_items', i.id);
        for (const vid of selected) if (!cur.some((i) => i.version_id === vid)) await s.save('client_share_items', { share_id: rec.id, version_id: vid });
        go(`#/shares/${rec.id}`);
      } catch (e) { toast(`Collection saved, but updating its case studies failed: ${errorText(e)}`, 'error'); }
    },
    after: (rec) => {
      const [st, tone] = shareState(rec);
      return h('div', { class: 'card' }, h('h2', null, 'Access'),
        h('p', null, 'Status: ', badge(st, tone), rec.expires_at ? ` · expires ${fmtDate(rec.expires_at)}` : ' · no expiry'),
        h('p', null, 'Client portal: ', h('code', null, portalUrl()), ' ', btn('Copy', { size: 'sm', kind: 'ghost', ic: 'copy', onClick: async () => { try { await navigator.clipboard.writeText(portalUrl()); toast('Copied'); } catch { toast('Copy failed — select the text instead', 'error'); } } })),
        h('p', { class: 'muted small' }, `${rec.client_email} signs in there with their own account and sees only this collection (and any other active shares for that email).`),
        h('div', { class: 'btn-row' },
          btn(rec.revoked ? 'Restore access' : 'Revoke access', { kind: rec.revoked ? 'secondary' : 'danger', onClick: async () => {
            try { await s.patch('client_shares', rec.id, { revoked: !rec.revoked }); toast(rec.revoked ? 'Access restored' : 'Access revoked'); go(location.hash); } catch (e) { toast(errorText(e), 'error'); }
          } })));
    },
  });
  // show existing expiry as a date in the form + include the picker in the dirty check
  if (sh?.expires_at) {
    const inp = page.querySelector('[data-key="expires_at"] input');
    if (inp) inp.value = toDate(sh.expires_at);
  }
  const formGuard = app.guard;
  app.guard = () => formGuard() || JSON.stringify([...selected].sort()) !== initialSel;
  page.querySelector('.form-card').after(picker);
  page.insertBefore(accessModel(), page.querySelector('.form-card'));
  return page;
}
