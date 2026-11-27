// Export / import. A full backup is a ZIP containing backup.json (every record,
// including attachment metadata and storage paths) plus every uploaded file.
// Import never overwrites: records whose id already exists are skipped.
import { TABLE_ORDER, TABLES, EXPERIMENT_SECTIONS, STATUSES, CONCLUSIONS, VISIBILITY, label, flatten } from './schema.js';
import { makeZip, readZip } from './zip.js';
import { BUCKET_PRIVATE } from './store.js';
import { normalizeMetrics } from './metrics.js';

export const BACKUP_FORMAT = 'hcsl-backup';
export const BACKUP_VERSION = 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPORT_TABLES = [...TABLE_ORDER.filter((t) => t !== 'published_case_studies'), 'experiment_revisions'];

export async function collectBackup(store) {
  const tables = {};
  for (const t of EXPORT_TABLES) tables[t] = await store.a.selectAll(t);
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exported_at: new Date().toISOString(), source: store.a.mode, tables };
}

/** records only (attachment metadata included, file contents not) */
export async function exportJson(store) {
  const b = await collectBackup(store);
  return new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
}

/** records + every uploaded private file */
export async function exportZip(store, onProgress = () => {}) {
  const b = await collectBackup(store);
  const files = [];
  const missing = [];
  const atts = b.tables.attachments.filter((a) => a.storage_path);
  let i = 0;
  for (const a of atts) {
    onProgress(++i, atts.length);
    try {
      const blob = await store.a.download(BUCKET_PRIVATE, a.storage_path);
      files.push({ name: `files/${BUCKET_PRIVATE}/${a.storage_path}`, data: new Uint8Array(await blob.arrayBuffer()) });
    } catch { missing.push(a.storage_path); }
  }
  b.missing_files = missing;
  return { blob: makeZip([{ name: 'backup.json', data: JSON.stringify(b, null, 2) }, ...files]), fileCount: files.length, missing };
}

/** single experiment (with change log + attachment metadata) as JSON */
export function experimentJson(store, id) {
  const e = store.get('experiments', id);
  return new Blob([JSON.stringify({
    format: 'hcsl-experiment', exported_at: new Date().toISOString(), experiment: e,
    industry: store.get('industries', e.industry_id), project: store.get('projects', e.project_id),
    change_log: store.all('change_log').filter((c) => c.experiment_id === id),
    attachments: store.attachments('experiments', id),
  }, null, 2)], { type: 'application/json' });
}

export async function readBackupFile(file) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 2));
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const entries = readZip(buf);
    const json = entries.get('backup.json');
    if (!json) throw new Error('backup.json is missing from the ZIP');
    return { backup: JSON.parse(new TextDecoder().decode(json)), files: entries };
  }
  return { backup: JSON.parse(new TextDecoder().decode(buf)), files: null };
}

/** check structure + references; returns a plan without changing anything */
export function validateBackup(b, store) {
  const errors = [];
  const warnings = [];
  const plan = {};
  if (!b || typeof b !== 'object') return { errors: ['Not a backup file'], warnings, plan };
  if (b.format !== BACKUP_FORMAT) errors.push('This file is not a Hager Case Study Library backup (format field missing or wrong).');
  if (b.version !== BACKUP_VERSION) errors.push(`Unsupported backup version: ${b.version}`);
  if (!b.tables || typeof b.tables !== 'object') errors.push('Backup has no tables');
  if (errors.length) return { errors, warnings, plan };

  for (const t of Object.keys(b.tables)) if (!EXPORT_TABLES.includes(t)) warnings.push(`Unknown table "${t}" will be ignored.`);
  const known = (t, id) => !!store.get(t, id) || (b.tables[t] || []).some((r) => r.id === id);
  const reqRef = { experiment_revisions: [['experiment_id', 'experiments']], projects: [['industry_id', 'industries']], experiments: [['industry_id', 'industries']], change_log: [['experiment_id', 'experiments']], client_share_items: [['share_id', 'client_shares'], ['version_id', 'case_study_versions']] };

  for (const t of EXPORT_TABLES) {
    const rows = b.tables[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) { errors.push(`Table "${t}" is not a list`); continue; }
    const p = { add: 0, skip: 0, invalid: 0 };
    for (const r of rows) {
      const okId = r && typeof r.id === 'string' && (t === 'settings' ? r.id.length > 0 : UUID.test(r.id));
      if (!okId) { p.invalid++; continue; }
      // revisions are only imported together with an experiment that is new to this workspace
      const exists = t === 'experiment_revisions' ? !!store.get('experiments', r.experiment_id) : !!store.get(t, r.id);
      if (exists) { p.skip++; continue; }
      const missingRef = (reqRef[t] || []).find(([col, rt]) => !r[col] || !known(rt, r[col]));
      if (missingRef) { p.invalid++; warnings.push(`${TABLES[t]?.label || t} ${r.id.slice(0, 8)}… refers to a missing ${missingRef[1]} record and will be skipped.`); continue; }
      p.add++;
    }
    if (p.invalid) warnings.push(`${p.invalid} invalid row(s) in "${t}" will be skipped.`);
    plan[t] = p;
  }
  const published = (b.tables.case_study_versions || []).filter((v) => v.status === 'published').length;
  if (published) warnings.push(`${published} case stud${published === 1 ? 'y was' : 'ies were'} published in the backup. They are imported as drafts — nothing becomes public until you publish it again.`);
  return { errors, warnings, plan };
}

export async function importBackup(b, files, store, onProgress = () => {}) {
  const { errors, plan } = validateBackup(b, store);
  if (errors.length) throw new Error(errors.join('\n'));
  const report = { added: {}, skipped: {}, filesRestored: 0, filesMissing: 0, failed: [] };
  const addedExperiments = new Set();
  const total = Object.values(plan).reduce((n, p) => n + p.add, 0);
  let done = 0;
  for (const t of EXPORT_TABLES) {
    const rows = b.tables[t];
    if (!Array.isArray(rows)) continue;
    report.added[t] = 0; report.skipped[t] = 0;

    for (const r of rows) {
      const okId = r && typeof r.id === 'string';
      if (!okId) continue;
      if (t === 'experiment_revisions' ? !addedExperiments.has(r.experiment_id) : store.get(t, r.id)) { report.skipped[t]++; continue; }
      const row = { ...r };
      if (t === 'case_study_versions' && row.status === 'published') { row.status = 'draft'; row.published_at = null; }
      try {
        const saved = await store.a.insert(t, row);
        if (t !== 'experiment_revisions') store.data[t].set(saved.id, flatten(t, saved));
        report.added[t]++;
        if (t === 'experiments') addedExperiments.add(saved.id);
        if (t === 'attachments' && row.storage_path) {
          const data = files?.get(`files/${BUCKET_PRIVATE}/${row.storage_path}`);
          if (data) {
            try { await store.a.upload(BUCKET_PRIVATE, row.storage_path, new Blob([data], { type: row.mime_type || '' }), row.mime_type); report.filesRestored++; }
            catch (e) { if (/exist/i.test(e.message)) report.filesRestored++; else report.failed.push(`file ${row.file_name}: ${e.message}`); }
          } else report.filesMissing++;
        }
      } catch (e) {
        report.failed.push(`${t} ${String(r.id).slice(0, 8)}: ${e.message}`);
      }
      onProgress(++done, total);
    }
  }
  await store.loadAll();
  return report;
}

// ------------------------------------------------------------------- CSV ---
function csvCell(v) {
  const s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join('; ') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function experimentsCsv(store, list) {
  const cols = [
    ['ID', (e) => e.id], ['Title', (e) => e.title], ['Industry', (e) => store.title('industries', e.industry_id)],
    ['Project', (e) => store.title('projects', e.project_id)], ['Platform', (e) => e.platform], ['Category', (e) => e.category],
    ['Objective', (e) => e.objective], ['Status', (e) => label(STATUSES, e.status)], ['Visibility', (e) => label(VISIBILITY, e.visibility)],
    ['Start', (e) => e.experiment_start], ['End', (e) => e.experiment_end], ['Conclusion', (e) => label(CONCLUSIONS, e.conclusion)],
    ['Evidence strength', (e) => e.a_strength], ['Next action', (e) => e.next_action], ['Follow-up date', (e) => e.follow_up_date],
    ['Primary metric', (e) => e.d_primary_metric], ['Hypothesis', (e) => e.d_hypothesis], ['What changed', (e) => e.g_what],
    ['What I learned', (e) => e.a_learned],
    ['Metrics (before → after)', (e) => normalizeMetrics(e.metrics).rows.map((r) => `${r.label}: ${r.before || '?'} → ${r.after || '?'}`).join(' | ')],
    ['Tags', (e) => e.tags], ['Created', (e) => e.created_at], ['Updated', (e) => e.updated_at],
  ];
  const lines = [cols.map((c) => csvCell(c[0])).join(',')];
  for (const e of list) lines.push(cols.map((c) => csvCell(c[1](e))).join(','));
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

export const SECTION_TITLES = EXPERIMENT_SECTIONS.map((s) => s.title);
