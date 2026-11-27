import { app } from '../app/context.js';
import { h, append, btn, clear, toast, errorText, confirmDialog, modal, pageHeader, badge } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { tagsInput } from '../ui/fields.js';
import { CATEGORIES } from '../core/schema.js';
import { exportJson, exportZip, readBackupFile, validateBackup, importBackup, experimentsCsv } from '../core/backup.js';
import { downloadBlob, todayStr } from '../core/util.js';

export function render() {
  const s = app.store;
  const local = app.adapter.mode === 'local';
  const stamp = todayStr();

  const currency = h('input', { class: 'input', value: s.setting('currency', ''), placeholder: 'e.g. USD, EGP, SAR', maxlength: 8, 'aria-label': 'Currency code' });
  let cats = s.setting('custom_categories', []);
  const prefs = h('section', { class: 'card' }, h('h2', null, 'Preferences'),
    h('div', { class: 'form-grid' },
      h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Currency shown next to money metrics'), currency),
      h('div', { class: 'field span-2' }, h('span', { class: 'label' }, 'Custom experiment categories'),
        tagsInput(cats, (t) => { cats = t; }, { placeholder: 'Add a category and press Enter' }),
        h('p', { class: 'hint' }, `Added to the built-in list: ${CATEGORIES.slice(0, 6).join(', ')}…`))),
    h('div', { class: 'form-actions' }, btn('Save preferences', { kind: 'primary', ic: 'save', onClick: async () => {
      try { await s.setSetting('currency', currency.value.trim().toUpperCase()); await s.setSetting('custom_categories', cats); toast('Preferences saved'); }
      catch (e) { toast(errorText(e), 'error'); }
    } })));

  const progress = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const exportCard = h('section', { class: 'card' }, h('h2', null, 'Export & backup'),
    h('div', { class: 'export-grid' },
      h('div', { class: 'export-item' }, h('h3', null, 'Full backup (.zip)'), h('p', { class: 'muted small' }, 'Every record plus every uploaded screenshot and file. Use this for real backups.'),
        btn('Download full backup', { kind: 'primary', ic: 'download', onClick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try {
            const r = await exportZip(s, (i, n) => { progress.textContent = `Packing files ${i} / ${n}…`; });
            downloadBlob(r.blob, `hager-library-backup-${stamp}.zip`);
            progress.textContent = `Backup created: ${r.fileCount} file(s)${r.missing.length ? `, ${r.missing.length} could not be read` : ''}.`;
          } catch (err) { toast(errorText(err), 'error'); progress.textContent = ''; } finally { b.disabled = false; }
        } })),
      h('div', { class: 'export-item' }, h('h3', null, 'Records only (.json)'), h('p', { class: 'muted small' }, 'All records and attachment metadata (file names, captions, storage paths) — without the files themselves.'),
        btn('Download JSON', { ic: 'download', onClick: async () => { try { downloadBlob(await exportJson(s), `hager-library-records-${stamp}.json`); } catch (e) { toast(errorText(e), 'error'); } } })),
      h('div', { class: 'export-item' }, h('h3', null, 'Experiments (.csv)'), h('p', { class: 'muted small' }, 'One row per experiment with key fields and metrics, for spreadsheets.'),
        btn('Download CSV', { ic: 'download', onClick: () => downloadBlob(experimentsCsv(s, s.all('experiments')), `experiments-${stamp}.csv`) }))),
    progress,
    h('details', { class: 'guide' }, h('summary', null, 'Backup and restore guidance'),
      h('ul', null,
        h('li', null, 'Download a full backup (.zip) regularly — weekly, and before big changes. Keep copies in two places (e.g. your computer and a cloud drive).'),
        h('li', null, 'The ZIP contains backup.json (all records) and a files/ folder with every uploaded image, PDF and CSV, at the same paths used in storage.'),
        h('li', null, 'Published copies of images are not included: they are regenerated when you publish again. Imported case studies always arrive as drafts.'),
        h('li', null, local ? 'Local mode stores everything in this browser. Clearing site data, using private browsing, or switching browser/computer loses it — back up now.'
          : 'Supabase also keeps its own daily database backups on paid plans; uploaded files are not included in those, which is another reason to keep ZIP backups.'),
        h('li', null, 'To restore: Import below. Records whose ID already exists are skipped, never overwritten.'))));

  const importHost = h('div');
  const fileInput = h('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', 'aria-label': 'Backup file to import' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    clear(importHost).append(h('p', { class: 'muted' }, 'Reading and validating…'));
    let parsed;
    try { parsed = await readBackupFile(file); } catch (e) { clear(importHost).append(h('div', { class: 'callout callout-warn' }, icon('alert', 16), h('span', null, `Cannot read this file: ${errorText(e)}`))); return; }
    const v = validateBackup(parsed.backup, s);
    clear(importHost);
    if (v.errors.length) { importHost.append(h('div', { class: 'callout callout-warn' }, icon('alert', 16), h('div', null, v.errors.map((x) => h('p', null, x))))); return; }
    const adds = Object.entries(v.plan).filter(([, p]) => p.add || p.skip);
    const totalAdd = adds.reduce((n, [, p]) => n + p.add, 0);
    append(importHost, [
      h('h3', null, 'Import plan'),
      h('p', { class: 'muted small' }, `Backup from ${parsed.backup.exported_at ? new Date(parsed.backup.exported_at).toLocaleString() : 'unknown date'} · ${parsed.files ? `${[...parsed.files.keys()].filter((k) => k.startsWith('files/')).length} file(s) included` : 'records only — files are not included'}`),
      h('table', { class: 'table table-compact' }, h('thead', null, h('tr', null, h('th', null, 'Table'), h('th', { class: 'num' }, 'New'), h('th', { class: 'num' }, 'Already present (skipped)'))),
        h('tbody', null, adds.map(([t, p]) => h('tr', null, h('td', null, t), h('td', { class: 'num' }, String(p.add)), h('td', { class: 'num' }, String(p.skip)))))),
      v.warnings.length ? h('div', { class: 'callout callout-warn' }, icon('info', 16), h('ul', null, v.warnings.slice(0, 15).map((w) => h('li', null, w)))) : null,
      totalAdd ? btn(`Import ${totalAdd} new record(s)`, { kind: 'primary', ic: 'upload', onClick: async (e) => {
        if (!(await confirmDialog({ title: 'Import this backup?', message: `${totalAdd} new record(s) will be added. Existing records are never changed or deleted.`, confirmLabel: 'Import' }))) return;
        e.target.closest('button').disabled = true;
        const prog = h('p', { class: 'muted small' }, 'Importing…');
        importHost.append(prog);
        try {
          const r = await importBackup(parsed.backup, parsed.files, s, (i, n) => { prog.textContent = `Importing ${i} / ${n}…`; });
          const added = Object.values(r.added).reduce((a, b) => a + b, 0);
          const skipped = Object.values(r.skipped).reduce((a, b) => a + b, 0);
          clear(importHost).append(h('div', { class: ['callout', r.failed.length ? 'callout-warn' : 'callout-info'] }, icon(r.failed.length ? 'alert' : 'check', 16),
            h('div', null, h('p', null, `Imported ${added} record(s), skipped ${skipped} existing. Files restored: ${r.filesRestored}${r.filesMissing ? `, ${r.filesMissing} not in this backup` : ''}.`),
              r.failed.length ? h('ul', null, r.failed.slice(0, 20).map((f) => h('li', null, f))) : null)));
          toast('Import finished');
        } catch (err) { prog.textContent = ''; toast(`Import failed: ${errorText(err)}`, 'error'); }
      } }) : h('p', null, 'Nothing new to import — every record in this backup already exists.')]);
  });
  const importCard = h('section', { class: 'card' }, h('h2', null, 'Import'),
    h('p', { class: 'muted small' }, 'Accepts a full backup (.zip) or records-only (.json) made by this app. The file is validated first and you see exactly what will be added.'),
    fileInput, importHost);

  const backendCard = h('section', { class: 'card' }, h('h2', null, 'Account & backend'),
    h('dl', { class: 'meta-grid' },
      h('div', null, h('dt', null, 'Storage'), h('dd', null, local ? badge('Local (this browser only)', 'warn', 'database') : badge('Supabase (cloud database + private storage)', 'good', 'lock'))),
      h('div', null, h('dt', null, 'Signed in as'), h('dd', null, app.user.email)),
      h('div', null, h('dt', null, 'Records'), h('dd', null, `${s.all('industries').length} industries · ${s.all('projects').length} projects · ${s.all('experiments').length} experiments · ${s.all('attachments').length} attachments`))),
    local ? h('div', { class: 'callout callout-warn' }, icon('alert', 16), h('span', null, 'No backend is configured. Follow “Connect Supabase” in README.md to get login, cross-device sync, private file storage and enforced privacy. Then import a backup from here to move your local records over.')) : null,
    !local ? btn('Sign out', { ic: 'logout', onClick: async () => { await app.adapter.signOut(); location.href = 'login.html'; } }) : null);

  const danger = local ? h('section', { class: 'card danger-zone' }, h('h2', null, 'Danger zone'),
    h('p', { class: 'muted small' }, 'Erase every local record and file from this browser.'),
    btn('Erase local data…', { kind: 'danger', ic: 'trash', onClick: async () => {
      if (!(await confirmDialog({ title: 'Erase all local data?', message: 'Every industry, project, experiment and file stored in this browser will be deleted. Download a full backup first.', confirmLabel: 'Erase everything', danger: true, requireText: 'ERASE' }))) return;
      await app.adapter.wipe(); location.reload();
    } })) : null;

  return h('div', { class: 'page' }, pageHeader('Settings & Backup'), backendCard, exportCard, importCard, prefs, danger);
}
