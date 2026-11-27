// Builds the separate, curated public/client version of an experiment or
// insight. Nothing is included unless it was explicitly ticked in the review,
// and the published text is a copy — later edits to the internal record never
// leak into it.
import { EXPERIMENT_SECTIONS, INSIGHT_FIELDS, CONCLUSIONS, label } from './schema.js';
import { normalizeMetrics } from './metrics.js';
import { slugify, textOf, isImage } from './util.js';
import { namesFromProject } from './sensitive.js';

const SKIP = new Set(['title', 'industry_id', 'project_id', 'status', 'tags', 'visibility', 'platform', 'category']);
const RECOMMENDED = new Set(['p_problem', 'd_hypothesis', 'g_what', 'g_why', 'a_happened', 'a_worked', 'a_learned', 'a_limitations', 'conclusion']);

/** sections of fields that may be included in a public version */
export function publishableSections(kind) {
  if (kind === 'insight') {
    return [{ id: 'insight', title: 'Insight', fields: INSIGHT_FIELDS[0].fields.filter((f) => ['statement', 'evidence', 'applies_to', 'caveats', 'strength'].includes(f.k)) }];
  }
  return EXPERIMENT_SECTIONS
    .map((s) => ({ id: s.id, title: s.title, fields: s.fields.filter((f) => !SKIP.has(f.k)) }))
    .filter((s) => s.fields.length);
}

function displayValue(f, v) {
  if (f.k === 'conclusion') return label(CONCLUSIONS, v);
  if (Array.isArray(v)) return v.join(', ');
  return textOf(v);
}

export function internalText(f, rec) {
  return displayValue(f, rec[f.k]).trim();
}

/** a fresh review state: everything off, public wording copied from the internal record */
export function initVersionData(kind, rec, store) {
  const fields = {};
  for (const s of publishableSections(kind)) {
    for (const f of s.fields) {
      const t = internalText(f, rec);
      if (t) fields[f.k] = { on: false, text: t };
    }
  }
  const ind = store.get('industries', rec.industry_id);
  const metrics = normalizeMetrics(rec.metrics);
  return {
    summary: kind === 'insight' ? (rec.statement || '').slice(0, 400) : '',
    takeaways: rec.a_learned || '',
    limitations: rec.a_limitations || rec.caveats || '',
    context: '',
    industry_label: ind ? ind.name : '',
    platform: rec.platform || '',
    category: rec.category || '',
    tags: [],
    slug: '',
    fields,
    metrics: { on: false, periods: false, rows: Object.fromEntries(metrics.rows.map((r) => [r.id, false])) },
    media: {},
    changes: {},
    source_updated_at: rec.updated_at,
  };
}

export function recommendedKeys() { return RECOMMENDED; }

function mediaSide(section) {
  if (['before', 'before_metrics', 'setup'].includes(section)) return 'before';
  if (section === 'after') return 'after';
  return 'other';
}

/** everything the owner may choose to include, grouped for the review UI */
export function candidateMedia(kind, rec, store) {
  const table = kind === 'insight' ? 'insights' : 'experiments';
  return store.attachments(table, rec.id).filter((a) => a.kind === 'file' && isImage(a.mime_type, a.file_name));
}

/** the snapshot written to published_case_studies (+ media plan) */
export function buildSnapshot(version, rec, store) {
  const d = version.data || version;
  const kind = version.kind || 'experiment';
  const sections = [];
  for (const s of publishableSections(kind)) {
    const items = [];
    for (const f of s.fields) {
      const sel = d.fields?.[f.k];
      if (sel?.on && String(sel.text || '').trim()) items.push({ label: f.label.replace(/^\d+\.\s*/, ''), text: String(sel.text).trim() });
    }
    if (items.length) sections.push({ title: s.title, items });
  }

  let metrics = null;
  if (kind === 'experiment' && d.metrics?.on) {
    const m = normalizeMetrics(rec.metrics);
    const rows = m.rows.filter((r) => d.metrics.rows?.[r.id])
      .map((r) => ({ label: r.label, unit: r.unit, kind: r.kind, dir: r.dir, before: r.before ?? '', after: r.after ?? '', definition: r.definition || '' }));
    if (rows.length) metrics = { rows, before: d.metrics.periods ? m.before : null, after: d.metrics.periods ? m.after : null };
  }

  const changes = [];
  if (kind === 'experiment') {
    for (const c of store.all('change_log').filter((x) => x.experiment_id === rec.id)) {
      const sel = d.changes?.[c.id];
      if (sel?.on && String(sel.text || '').trim()) changes.push({ when: d.changesDates ? c.logged_at : null, text: String(sel.text).trim() });
    }
  }

  const media = [];
  for (const a of candidateMedia(kind, rec, store)) {
    const sel = d.media?.[a.id];
    if (sel?.on) media.push({ attachment_id: a.id, side: mediaSide(a.section), caption: sel.caption || '', note: sel.note || '' });
  }

  const title = (version.title || rec.title || 'Case study').trim();
  return {
    row: {
      audience: version.audience,
      slug: d.slug || `${slugify(title)}-${version.id.slice(0, 6)}`,
      title,
      summary: d.summary || '',
      industry_label: d.industry_label || '',
      platform: d.platform || '',
      category: d.category || '',
      tags: d.tags || [],
      content: {
        kind,
        sections,
        metrics,
        changes,
        takeaways: d.takeaways || '',
        limitations: d.limitations || '',
        context: d.context || '',
        conclusion: d.fields?.conclusion?.on ? d.fields.conclusion.text : '',
      },
    },
    media,
  };
}

/** text pieces of a snapshot, labelled, for the sensitive-content scan */
export function snapshotText(snap) {
  const r = snap.row;
  const items = [
    { where: 'Title', text: r.title }, { where: 'Summary', text: r.summary },
    { where: 'Industry label', text: r.industry_label }, { where: 'Key takeaways', text: r.content.takeaways },
    { where: 'Limitations', text: r.content.limitations }, { where: 'Context', text: r.content.context },
  ];
  for (const s of r.content.sections) for (const i of s.items) items.push({ where: `${s.title} › ${i.label}`, text: i.text });
  for (const c of r.content.changes) items.push({ where: 'Change log', text: c.text });
  if (r.content.metrics) for (const m of r.content.metrics.rows) items.push({ where: `Metric › ${m.label}`, text: `${m.before} ${m.after} ${m.definition}` });
  for (const m of snap.media) items.push({ where: 'Image caption', text: `${m.caption} ${m.note}` });
  return items;
}

/** names that should not appear publicly for this record */
export function protectedNames(rec, store) {
  const p = store.get('projects', rec.project_id);
  const names = namesFromProject(p);
  for (const s of store.all('client_shares')) names.push(s.client_email, s.client_email.split('@')[1]);
  return names;
}
