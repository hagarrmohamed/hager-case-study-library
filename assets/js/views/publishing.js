// Publishing: separate curated versions, review, sensitive-content warnings,
// preview, publish / unpublish, and the Public Library management page.
import { app, go, replaceHash } from '../app/context.js';
import { h, append, btn, clear, toast, errorText, confirmDialog, modal, emptyState, pageHeader, linkBtn, badge, tabs } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { autogrow, tagsInput } from '../ui/fields.js';
import { renderCaseStudy } from '../ui/case-render.js';
import {
  publishableSections, initVersionData, buildSnapshot, snapshotText, protectedNames, candidateMedia, internalText, recommendedKeys,
} from '../core/publish.js';
import { scanSensitive } from '../core/sensitive.js';
import { normalizeMetrics, fmtMetric } from '../core/metrics.js';
import { parseNum, fmtDate, fmtDateTime, relTime, debounce, clone } from '../core/util.js';
import { saveWithConflict } from './common.js';

const AUD = { public: 'Public', client: 'Client-only' };

function sourceOf(v) {
  const s = app.store;
  if (v.kind === 'insight') return { rec: s.get('insights', v.insight_id), table: 'insights' };
  return { rec: s.get('experiments', v.experiment_id), table: 'experiments' };
}

export function versionStatus(v) {
  const pub = app.store.get('published_case_studies', v.id);
  if (pub) return badge(v.audience === 'public' ? 'Published' : 'Shared with clients', 'good', 'check');
  if (v.status === 'unpublished') return badge('Unpublished', 'neutral');
  return badge('Draft', 'warn');
}

/** owner-side preview — images come from the private originals, not yet copied */
export async function previewVersion(v) {
  const { rec } = sourceOf(v);
  if (!rec) return toast('The source record no longer exists', 'error');
  const snap = buildSnapshot(v, rec, app.store);
  const atts = snap.media.map((m) => app.store.get('attachments', m.attachment_id)).filter(Boolean);
  const urls = await app.store.fileUrls(atts);
  const media = snap.media.map((m) => ({ ...m, path: `preview/${m.attachment_id}` }));
  const map = Object.fromEntries(snap.media.map((m) => [`preview/${m.attachment_id}`, urls[m.attachment_id]]));
  modal({ title: `Preview · ${AUD[v.audience]} version`, size: 'xl', actions: [{ label: 'Close' }],
    body: renderCaseStudy({ ...snap.row, media, published_at: app.store.get('published_case_studies', v.id)?.published_at }, map, { preview: true }) });
}

/** the publishing panel shown on every experiment (view + editor) */
export function publishingCard(expId, { onSetPrivate } = {}) {
  const s = app.store;
  const e = s.get('experiments', expId);
  const versions = s.all('case_study_versions').filter((v) => v.experiment_id === expId);
  const pubVer = versions.find((v) => v.audience === 'public');
  const cliVer = versions.find((v) => v.audience === 'client');
  const live = versions.filter((v) => s.get('published_case_studies', v.id));
  const row = (v, aud) => h('div', { class: 'pub-row' },
    h('div', { class: 'pub-row-main' }, icon(aud === 'public' ? 'globe' : 'share', 16), h('strong', null, `${AUD[aud]} version`),
      v ? versionStatus(v) : h('span', { class: 'muted small' }, 'not prepared'), v?.published_at && s.get('published_case_studies', v.id) ? h('span', { class: 'muted small' }, `since ${fmtDate(v.published_at)}`) : null),
    h('div', { class: 'pub-row-actions' },
      v ? [
        btn('Preview', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: () => previewVersion(v) }),
        linkBtn(s.get('published_case_studies', v.id) ? 'Edit & update' : 'Review & publish', `#/publish/${v.id}`, { size: 'sm', ic: 'edit' }),
        s.get('published_case_studies', v.id) ? btn('Unpublish', { size: 'sm', kind: 'ghost-danger', onClick: () => unpublishFlow(v) }) : null,
        aud === 'public' && s.get('published_case_studies', v.id) ? h('a', { class: 'btn btn-ghost btn-sm', href: `public-library.html#/c/${s.get('published_case_studies', v.id).slug}`, target: '_blank', rel: 'noopener' }, icon('external', 16), h('span', null, 'Open')) : null,
      ] : linkBtn(aud === 'public' ? 'Prepare public version' : 'Prepare client version', `#/publish/new?exp=${expId}&audience=${aud}`, { size: 'sm', ic: 'plus' })));
  return h('section', { class: 'card pub-card', 'aria-label': 'Visibility and publishing' },
    h('div', { class: 'card-head' },
      h('div', null, h('h2', null, 'Visibility & publishing'),
        h('p', { class: 'muted small' }, 'The internal record is always private. Public and client versions are separate copies containing only what you approve.')),
      h('div', { class: 'pub-actions' },
        e?.visibility !== 'private' || live.length ? btn('Save as Private', { size: 'sm', ic: 'lock', onClick: async () => {
          if (onSetPrivate) return onSetPrivate();
          if (live.length && !(await confirmDialog({ title: 'Make private?', message: `This unpublishes ${live.length} live version(s) now.`, confirmLabel: 'Unpublish and make private', danger: true }))) return;
          try { for (const v of live) await s.unpublish(v.id); await s.patch('experiments', expId, { visibility: 'private' }); toast('Experiment is private'); go(location.hash); }
          catch (err) { toast(errorText(err), 'error'); }
        } }) : h('span', { class: 'muted small' }, icon('lock', 14), ' Private'),
        cliVer && s.get('published_case_studies', cliVer.id) || pubVer && s.get('published_case_studies', pubVer.id)
          ? linkBtn('Create client share', `#/shares/new?version=${(cliVer && s.get('published_case_studies', cliVer.id) ? cliVer : pubVer).id}`, { size: 'sm', ic: 'share' })
          : btn('Create client share', { size: 'sm', ic: 'share', onClick: () => toast('First prepare and publish a client (or public) version — shares contain approved versions only.', 'info', 5000) }))),
    row(pubVer, 'public'), row(cliVer, 'client'));
}

export async function unpublishFlow(v, after) {
  const ok = await confirmDialog({ title: 'Unpublish?', danger: true, confirmLabel: 'Unpublish now',
    message: v.audience === 'public' ? 'The case study and its published images will be removed from the public library immediately. Your prepared version is kept as a draft so you can publish it again later.'
      : 'Clients will immediately lose access to this version in every share. The prepared version is kept as a draft.' });
  if (!ok) return;
  try { await app.store.unpublish(v.id); toast('Unpublished'); after ? after() : go(location.hash); }
  catch (e) { toast(`Unpublish failed: ${errorText(e)}`, 'error'); }
}

// ---------------------------------------------------------- new version --
export async function renderNew({ query }) {
  const s = app.store;
  const kind = query.insight ? 'insight' : 'experiment';
  const rec = kind === 'insight' ? s.get('insights', query.insight) : s.get('experiments', query.exp);
  const audience = query.audience === 'client' ? 'client' : 'public';
  if (!rec) {
    // pick an experiment first
    const list = s.all('experiments').filter((e) => e.status !== 'archived').sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return h('div', { class: 'page' }, pageHeader(`Prepare a ${audience === 'public' ? 'public' : 'client'} version`, { back: ['Public Library', '#/library'], sub: 'Choose the experiment to publish from.' }),
      list.length ? h('div', { class: 'card' }, h('ul', { class: 'mini-list' }, list.map((e) => h('li', null, h('a', { href: `#/publish/new?exp=${e.id}&audience=${audience}` }, e.title), h('span', { class: 'mini-meta' }, s.title('industries', e.industry_id))))))
        : emptyState({ ic: 'experiment', title: 'No experiments yet', action: linkBtn('New experiment', '#/experiments/new', { kind: 'primary' }) }));
  }
  const existing = s.all('case_study_versions').find((v) => (kind === 'insight' ? v.insight_id === rec.id : v.experiment_id === rec.id) && v.audience === audience);
  if (existing) { replaceHash(`#/publish/${existing.id}`); return renderReview({ id: existing.id }); }
  const v = await s.save('case_study_versions', {
    kind, audience, status: 'draft', title: kind === 'insight' ? rec.title : rec.title,
    experiment_id: kind === 'experiment' ? rec.id : null, insight_id: kind === 'insight' ? rec.id : null,
    ...initVersionData(kind, rec, s),
  });
  replaceHash(`#/publish/${v.id}`);
  return renderReview({ id: v.id });
}

// ------------------------------------------------------------- review ----
export function renderReview({ id }) {
  const s = app.store;
  const version = s.get('case_study_versions', id);
  if (!version) return emptyState({ ic: 'alert', title: 'Version not found', action: linkBtn('Public Library', '#/library') });
  const { rec, table } = sourceOf(version);
  if (!rec) return emptyState({ ic: 'alert', title: 'The source record was deleted', text: 'This version can still be unpublished or deleted from the Public Library page.', action: linkBtn('Public Library', '#/library') });
  const d = clone(version);
  d.fields ||= {}; d.media ||= {}; d.changes ||= {}; d.metrics ||= { on: false, periods: false, rows: {} }; d.metrics.rows ||= {};
  let base = JSON.stringify(d);
  const dirty = () => JSON.stringify(d) !== base;
  app.guard = dirty;
  const live = () => !!s.get('published_case_studies', id);
  const findingsEl = h('div', { class: 'findings' });
  const stateEl = h('span', { class: 'save-state', 'aria-live': 'polite' });
  const changed = () => { stateEl.textContent = dirty() ? 'Unsaved changes' : ''; rescan(); };

  const ta = (val, onInput, rows = 3, aria) => autogrow(h('textarea', { class: 'input', rows, 'aria-label': aria, onInput: (e) => { onInput(e.target.value); changed(); } }, val || ''));
  const inp = (val, onInput, aria, ph) => h('input', { class: 'input', value: val || '', 'aria-label': aria, placeholder: ph || '', onInput: (e) => { onInput(e.target.value); changed(); } });

  // --- wording
  const wording = h('section', { class: 'card' }, h('h2', null, '1 · Public wording'),
    h('p', { class: 'muted small' }, 'Write for a prospective client. Use a generic industry label if the exact niche could identify the client.'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Title'), inp(d.title, (v) => { d.title = v; }, 'Public title')),
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Summary'), ta(d.summary, (v) => { d.summary = v; }, 3, 'Summary')),
      h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Industry label'), inp(d.industry_label, (v) => { d.industry_label = v; }, 'Industry label', 'e.g. Healthcare')),
      h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Platform'), inp(d.platform, (v) => { d.platform = v; }, 'Platform')),
      h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Experiment type'), inp(d.category, (v) => { d.category = v; }, 'Category')),
      h('div', { class: 'field span-1' }, h('span', { class: 'label' }, 'Public tags'), tagsInput(d.tags, (t) => { d.tags = t; changed(); })),
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'URL slug (optional)'), inp(d.slug, (v) => { d.slug = v.toLowerCase().replace(/[^a-z0-9-]+/g, '-'); }, 'Slug', 'generated from the title'))));

  // --- fields
  const fieldsCard = h('section', { class: 'card' });
  const drawFields = () => {
    clear(fieldsCard).append(h('div', { class: 'card-head' }, h('div', null, h('h2', null, '2 · Notes and analysis to include'),
      h('p', { class: 'muted small' }, 'Only ticked items are published. The text below is a separate public copy — edit it freely; the internal record is not changed.')),
    h('div', { class: 'btn-row' },
      btn('Select recommended', { size: 'sm', onClick: () => { for (const k of recommendedKeys()) if (d.fields[k]) d.fields[k].on = true; changed(); drawFields(); } }),
      btn('Clear all', { size: 'sm', kind: 'ghost', onClick: () => { for (const k of Object.keys(d.fields)) d.fields[k].on = false; changed(); drawFields(); } }))));
    let any = false;
    for (const sec of publishableSections(version.kind)) {
      const rows = sec.fields.filter((f) => d.fields[f.k] || internalText(f, rec));
      if (!rows.length) continue;
      any = true;
      append(fieldsCard, [h('h3', { class: 'subhead' }, `${version.kind === 'insight' ? '' : `${sec.id} · `}${sec.title}`),
        rows.map((f) => {
          const cur = internalText(f, rec);
          d.fields[f.k] ||= { on: false, text: cur };
          const sel = d.fields[f.k];
          const textEl = ta(sel.text, (v) => { sel.text = v; }, 2, `Public text for ${f.label}`);
          const differs = cur && cur !== sel.text;
          return h('div', { class: ['pub-field', sel.on && 'on'] },
            h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: sel.on, onChange: (e) => { sel.on = e.target.checked; e.target.closest('.pub-field').classList.toggle('on', sel.on); changed(); } }),
              h('span', null, f.label), f.k.startsWith('biz_') ? badge('Often identifies the client', 'warn') : null),
            textEl,
            differs ? h('div', { class: 'pub-diff muted small' }, icon('info', 14), 'The internal record has different text (edited since this version was prepared).',
              btn('Use current internal text', { size: 'sm', kind: 'ghost', onClick: () => { sel.text = cur; textEl.value = cur; textEl.dispatchEvent(new Event('input')); drawFields(); } })) : null);
        })]);
    }
    if (!any) fieldsCard.append(h('p', { class: 'muted' }, 'The internal record has no written content yet.'));
  };
  drawFields();

  // --- metrics + change log (experiments only)
  let metricsCard = null;
  let changesCard = null;
  if (version.kind === 'experiment') {
    const m = normalizeMetrics(rec.metrics);
    metricsCard = h('section', { class: 'card' }, h('h2', null, '3 · Metrics'),
      m.rows.length ? [
        h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: d.metrics.on, onChange: (e) => { d.metrics.on = e.target.checked; changed(); } }), h('strong', null, 'Include a results table')),
        h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: d.metrics.periods, onChange: (e) => { d.metrics.periods = e.target.checked; changed(); } }), 'Include reporting period dates'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table table-compact' },
          h('thead', null, h('tr', null, h('th', null, 'Include'), h('th', null, 'Metric'), h('th', { class: 'num' }, 'Before'), h('th', { class: 'num' }, 'After'))),
          h('tbody', null, m.rows.map((r) => h('tr', null,
            h('td', null, h('input', { type: 'checkbox', 'aria-label': `Include ${r.label}`, checked: !!d.metrics.rows[r.id], onChange: (e) => { d.metrics.rows[r.id] = e.target.checked; changed(); } })),
            h('td', null, r.label, r.unit === 'currency' ? badge('Financial', 'warn') : null),
            h('td', { class: 'num' }, fmtMetric(parseNum(r.before), r.unit)), h('td', { class: 'num' }, fmtMetric(parseNum(r.after), r.unit))))))),
        h('p', { class: 'muted small' }, 'Consider sharing ratios (CPL, CTR, ROAS) rather than absolute spend or revenue if those are confidential.'),
      ] : h('p', { class: 'muted' }, 'No metrics recorded on the experiment.'));
    const entries = s.all('change_log').filter((c) => c.experiment_id === rec.id).sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)));
    changesCard = h('section', { class: 'card' }, h('h2', null, '4 · Change log steps'),
      entries.length ? [
        h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: !!d.changesDates, onChange: (e) => { d.changesDates = e.target.checked; changed(); } }), 'Include timestamps'),
        entries.map((c) => {
          d.changes[c.id] ||= { on: false, text: [c.description, c.result && `Result: ${c.result}`].filter(Boolean).join('\n') };
          const sel = d.changes[c.id];
          return h('div', { class: ['pub-field', sel.on && 'on'] },
            h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: sel.on, onChange: (e) => { sel.on = e.target.checked; e.target.closest('.pub-field').classList.toggle('on', sel.on); changed(); } }), h('span', null, c.logged_at ? fmtDateTime(c.logged_at) : 'Change')),
            ta(sel.text, (v) => { sel.text = v; }, 2, 'Public text for change'));
        }),
      ] : h('p', { class: 'muted' }, 'No change log entries.'));
  }

  // --- screenshots
  const mediaCard = h('section', { class: 'card' }, h('h2', null, `${version.kind === 'experiment' ? '5' : '3'} · Screenshots`),
    h('div', { class: 'callout callout-warn' }, icon('alert', 16), h('span', null, 'Images cannot be scanned automatically. Check each one for account names and IDs, client names, faces, emails, URLs and revenue figures. Crop or blur before uploading if needed.')));
  const mediaGrid = h('div', { class: 'pub-media' });
  mediaCard.append(mediaGrid);
  const cands = candidateMedia(version.kind, rec, s);
  if (!cands.length) mediaGrid.append(h('p', { class: 'muted' }, 'No screenshots on the record.'));
  s.fileUrls(cands).then((urls) => {
    for (const a of cands) {
      d.media[a.id] ||= { on: false, caption: a.caption || '', note: '' };
      const sel = d.media[a.id];
      mediaGrid.append(h('div', { class: ['pub-shot', sel.on && 'on'] },
        h('label', { class: 'pub-check' }, h('input', { type: 'checkbox', checked: sel.on, onChange: (e) => { sel.on = e.target.checked; e.target.closest('.pub-shot').classList.toggle('on', sel.on); changed(); } }),
          h('span', null, { before: 'Before', before_metrics: 'Baseline report', setup: 'Setup', after: 'After', change: 'Change' }[a.section] || 'Other')),
        h('img', { src: urls[a.id] || '', alt: a.caption || a.file_name, loading: 'lazy' }),
        inp(sel.caption, (v) => { sel.caption = v; }, 'Public caption', 'Public caption'),
        inp(sel.note, (v) => { sel.note = v; }, 'Public note', 'Public note (optional)')));
    }
    base = JSON.stringify(d); // media defaults are not user changes
  });

  // --- conclusions
  const n = version.kind === 'experiment' ? 6 : 4;
  const closing = h('section', { class: 'card' }, h('h2', null, `${n} · Takeaways, limitations and context`),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Key takeaways'), ta(d.takeaways, (v) => { d.takeaways = v; }, 4, 'Key takeaways')),
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Limitations'), ta(d.limitations, (v) => { d.limitations = v; }, 3, 'Limitations')),
      h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Relevant context'), ta(d.context, (v) => { d.context = v; }, 3, 'Context'))));

  // --- sensitive scan
  function rescan() {
    const snap = buildSnapshot(d, rec, s);
    const found = scanSensitive(snapshotText(snap), { names: protectedNames(rec, s) });
    const shots = snap.media.length;
    append(clear(findingsEl), [
      h('h3', null, icon('alert', 16), 'Sensitive content check'),
      found.length ? h('ul', { class: 'finding-list' }, found.slice(0, 40).map((f) => h('li', null, h('strong', null, f.type), h('span', { class: 'muted small' }, ` in ${f.where}: `), h('code', null, f.match.slice(0, 60)))))
        : h('p', { class: 'muted small' }, 'No obvious names, IDs, emails, links or financial figures found in the selected text.'),
      shots ? h('p', { class: 'small warn-text' }, `${shots} screenshot(s) selected — review them manually.`) : null,
      h('p', { class: 'muted small' }, `Included: ${snap.row.content.sections.reduce((k, x) => k + x.items.length, 0)} text item(s), ${snap.row.content.metrics?.rows.length || 0} metric(s), ${snap.row.content.changes.length} change step(s), ${shots} image(s).`)]);
    return { snap, found };
  }
  rescan();

  async function saveDraft({ quiet = false } = {}) {
    try {
      const saved = await saveWithConflict('case_study_versions', { ...s.get('case_study_versions', id), ...d, id, status: live() ? 'published' : d.status === 'unpublished' ? 'unpublished' : 'draft' });
      if (!saved) return false;
      Object.assign(d, clone(saved));
      base = JSON.stringify(d);
      stateEl.textContent = 'Saved';
      if (!quiet) toast(live() ? 'Saved. The live version changes only when you press “Update published version”.' : 'Draft saved');
      return true;
    } catch (e) { toast(errorText(e), 'error'); return false; }
  }

  async function publish() {
    const { snap, found } = rescan();
    if (!snap.row.title.trim()) return toast('Add a public title first', 'error');
    const total = snap.row.content.sections.length + (snap.row.content.metrics ? 1 : 0) + snap.media.length + (snap.row.summary ? 1 : 0) + (snap.row.content.takeaways ? 1 : 0);
    if (!total) return toast('Nothing is selected yet — tick at least one item to publish.', 'error');
    const confirmBox = h('input', { type: 'checkbox', id: 'pub-confirm' });
    const ok = await new Promise((resolve) => {
      let res = false;
      const m = modal({
        title: version.audience === 'public' ? (live() ? 'Update the public version?' : 'Publish publicly?') : (live() ? 'Update the client version?' : 'Approve for client sharing?'),
        size: 'md', onClose: () => resolve(res),
        body: h('div', { class: 'stack' },
          h('p', null, version.audience === 'public' ? 'Anyone on the internet will be able to read this case study and see the selected images.' : 'Clients you add this version to (in Client Shares) will be able to read it after signing in.'),
          h('ul', { class: 'impact-list' },
            h('li', null, `${snap.row.content.sections.reduce((k, x) => k + x.items.length, 0)} text item(s), ${snap.row.content.metrics?.rows.length || 0} metric(s), ${snap.row.content.changes.length} change step(s)`),
            h('li', null, `${snap.media.length} screenshot(s) — copies are made; originals stay private`)),
          found.length ? h('div', { class: 'callout callout-warn' }, icon('alert', 16), h('span', null, `${found.length} possible sensitive item(s) were flagged: ${[...new Set(found.map((f) => f.type))].join(', ')}.`)) : null,
          h('label', { class: 'pub-check', for: 'pub-confirm' }, confirmBox, h('span', null, 'I reviewed the text and every screenshot. It contains no client names, account IDs, confidential financial details or other private information I am not allowed to share.'))),
        actions: [{ label: 'Cancel' }, { label: live() ? 'Update now' : 'Publish', kind: 'primary', disabled: true, onClick: (mm) => { res = true; mm.close(); } }],
      });
      confirmBox.addEventListener('change', () => { m.foot.lastChild.disabled = !confirmBox.checked; });
    });
    if (!ok) return;
    if (!(await saveDraft({ quiet: true }))) return;
    try {
      stateEl.textContent = 'Publishing…';
      await s.publish(id, buildSnapshot(s.get('case_study_versions', id), rec, s));
      if (table === 'experiments' && rec.visibility === 'private') await s.patch('experiments', rec.id, { visibility: version.audience });
      base = JSON.stringify(d);
      app.guard = null;
      toast(version.audience === 'public' ? 'Published to the public library' : 'Approved for client sharing');
      go(location.hash);
    } catch (e) { stateEl.textContent = 'Not published'; toast(`Publishing failed: ${errorText(e)}`, 'error'); }
  }

  const pub = s.get('published_case_studies', id);
  return h('div', { class: 'page publish' },
    pageHeader(`${AUD[version.audience]} version`, {
      back: [s.title(table, rec.id), `#/${table === 'insights' ? 'insights' : 'experiments'}/${rec.id}`],
      sub: pub ? `Live since ${fmtDateTime(pub.published_at)}. Edits here do not change the live version until you press “Update published version”.` : 'Choose exactly what to include. Nothing is public until you publish.',
      actions: [versionStatus(s.get('case_study_versions', id)),
        btn('Preview', { ic: 'eye', onClick: () => previewVersion({ ...version, ...d, id, kind: version.kind, audience: version.audience }) }),
        live() ? btn('Unpublish', { kind: 'ghost-danger', onClick: () => unpublishFlow(version) }) : null].filter(Boolean),
    }),
    h('div', { class: 'publish-layout' },
      h('div', { class: 'stack' }, wording, fieldsCard, metricsCard, changesCard, mediaCard, closing),
      h('aside', { class: 'publish-aside' },
        h('div', { class: 'card sticky' }, findingsEl,
          h('div', { class: 'publish-buttons' }, stateEl,
            btn('Save draft', { ic: 'save', onClick: () => saveDraft() }),
            btn('Preview', { ic: 'eye', onClick: () => previewVersion({ ...version, ...d, id, kind: version.kind, audience: version.audience }) }),
            btn(live() ? 'Update published version' : version.audience === 'public' ? 'Publish…' : 'Approve for sharing…', { kind: 'primary', ic: version.audience === 'public' ? 'globe' : 'share', onClick: publish }))))));
}

// ------------------------------------------------------- Public Library --
export function renderLibrary({ query }) {
  const s = app.store;
  const tab = query.tab || 'published';
  const all = s.all('case_study_versions').sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const isLive = (v) => !!s.get('published_case_studies', v.id);
  const sets = {
    published: all.filter((v) => v.audience === 'public' && isLive(v)),
    client: all.filter((v) => v.audience === 'client'),
    drafts: all.filter((v) => v.audience === 'public' && !isLive(v)),
  };
  const list = sets[tab] || sets.published;
  const host = h('div', { class: 'card' });
  if (!list.length) {
    host.append(emptyState({ ic: 'globe', title: tab === 'published' ? 'Nothing published yet' : tab === 'client' ? 'No client versions yet' : 'No drafts',
      text: 'Open an experiment and use “Prepare public version” in its Visibility & publishing panel.' }));
  } else {
    host.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-rows' },
      h('thead', null, h('tr', null, ['Version title', 'Source', 'Audience', 'Status', 'Updated', ''].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((v) => {
        const src = sourceOf(v);
        const pub = s.get('published_case_studies', v.id);
        return h('tr', null,
          h('td', { 'data-label': 'Title' }, h('a', { class: 'row-title', href: `#/publish/${v.id}` }, v.title)),
          h('td', { 'data-label': 'Source' }, src.rec ? h('a', { href: `#/${src.table}/${src.rec.id}` }, s.title(src.table, src.rec.id)) : h('span', { class: 'muted' }, 'deleted')),
          h('td', { 'data-label': 'Audience' }, badge(AUD[v.audience], v.audience === 'public' ? 'accent' : 'info', v.audience === 'public' ? 'globe' : 'share')),
          h('td', { 'data-label': 'Status' }, versionStatus(v)),
          h('td', { 'data-label': 'Updated', class: 'muted nowrap' }, relTime(v.updated_at)),
          h('td', { class: 'row-actions' },
            src.rec ? btn('Preview', { size: 'sm', kind: 'ghost', ic: 'eye', onClick: () => previewVersion(v) }) : null,
            pub && v.audience === 'public' ? h('a', { class: 'btn btn-ghost btn-sm', href: `public-library.html#/c/${pub.slug}`, target: '_blank', rel: 'noopener' }, icon('external', 16), h('span', null, 'Live page')) : null,
            pub ? btn('Unpublish', { size: 'sm', kind: 'ghost-danger', onClick: () => unpublishFlow(v) }) : null,
            btn('', { size: 'sm', kind: 'ghost-danger', ic: 'trash', 'aria-label': 'Delete version', onClick: async () => {
              if (!(await confirmDialog({ title: 'Delete this version?', message: 'The prepared public/client copy is deleted (and unpublished if live). The internal record is not affected.', confirmLabel: 'Delete version', danger: true }))) return;
              try { await s.deleteVersion(v.id); toast('Version deleted'); go(location.hash); } catch (e) { toast(errorText(e), 'error'); }
            } })));
      })))));
  }
  return h('div', { class: 'page' },
    pageHeader('Public Library', {
      sub: 'Curated, approved copies of your work. The internal records behind them stay private.',
      actions: [h('a', { class: 'btn btn-secondary', href: 'public-library.html', target: '_blank', rel: 'noopener' }, icon('external', 18), h('span', null, 'View public site')),
        linkBtn('Prepare public version', '#/publish/new?audience=public', { kind: 'primary', ic: 'plus' })],
    }),
    h('div', { class: 'callout callout-info' }, icon('lock', 16), h('span', null,
      'How publishing works: when you publish, only the items you ticked are copied into a separate published record, and the selected screenshots are copied into a separate storage area. Unpublishing deletes both immediately. The backend refuses every other request from visitors.')),
    tabs([{ id: 'published', label: 'Published', count: sets.published.length, href: '#/library?tab=published' },
      { id: 'drafts', label: 'Drafts & unpublished', count: sets.drafts.length, href: '#/library?tab=drafts' },
      { id: 'client', label: 'Client versions', count: sets.client.length, href: '#/library?tab=client' }], tab),
    host);
}
