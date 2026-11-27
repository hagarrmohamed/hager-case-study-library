// Metric presets and before/after comparison math.
// Rules: never invent a value, never compute a % change against a zero or
// missing baseline, and flag totals compared across periods of different length.
import { parseNum, daysBetween } from './util.js';

// unit: currency | count | pct | x | number      kind: volume (a total) | ratio
// dir: higher (higher is better) | lower | neutral (no judgement)
export const METRIC_PRESETS = [
  { key: 'spend', label: 'Spend', unit: 'currency', kind: 'volume', dir: 'neutral' },
  { key: 'impressions', label: 'Impressions', unit: 'count', kind: 'volume', dir: 'neutral' },
  { key: 'reach', label: 'Reach', unit: 'count', kind: 'volume', dir: 'neutral' },
  { key: 'frequency', label: 'Frequency', unit: 'number', kind: 'ratio', dir: 'neutral' },
  { key: 'cpm', label: 'CPM', unit: 'currency', kind: 'ratio', dir: 'lower' },
  { key: 'link_clicks', label: 'Link clicks', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'unique_link_clicks', label: 'Unique link clicks', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'ctr', label: 'CTR', unit: 'pct', kind: 'ratio', dir: 'higher' },
  { key: 'cpc', label: 'CPC', unit: 'currency', kind: 'ratio', dir: 'lower' },
  { key: 'lpv', label: 'Landing page views', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'cost_lpv', label: 'Cost per landing page view', unit: 'currency', kind: 'ratio', dir: 'lower' },
  { key: 'leads', label: 'Leads / conversations', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'cpl', label: 'Cost per lead / conversation', unit: 'currency', kind: 'ratio', dir: 'lower' },
  { key: 'qualified_leads', label: 'Qualified leads', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'purchases', label: 'Purchases', unit: 'count', kind: 'volume', dir: 'higher' },
  { key: 'cvr', label: 'Conversion rate', unit: 'pct', kind: 'ratio', dir: 'higher' },
  { key: 'cpa', label: 'CPA', unit: 'currency', kind: 'ratio', dir: 'lower' },
  { key: 'revenue', label: 'Revenue', unit: 'currency', kind: 'volume', dir: 'higher' },
  { key: 'aov', label: 'Average order value', unit: 'currency', kind: 'ratio', dir: 'higher' },
  { key: 'roas', label: 'ROAS', unit: 'x', kind: 'ratio', dir: 'higher' },
];

export const UNITS = [['currency', 'Currency'], ['count', 'Count'], ['pct', '%'], ['x', 'Multiple (x)'], ['number', 'Number']];
export const DIRS = [['higher', 'Higher is better'], ['lower', 'Lower is better'], ['neutral', 'No direction']];

export function emptyMetrics() {
  return { before: { start: '', end: '', label: '' }, after: { start: '', end: '', label: '' }, rows: [] };
}

export function normalizeMetrics(m) {
  const e = emptyMetrics();
  if (!m || typeof m !== 'object') return e;
  return {
    before: { ...e.before, ...(m.before || {}) },
    after: { ...e.after, ...(m.after || {}) },
    rows: Array.isArray(m.rows) ? m.rows.filter((r) => r && r.label) : [],
  };
}

export function presetRow(key) {
  const p = METRIC_PRESETS.find((x) => x.key === key);
  return p ? { id: key, key, label: p.label, unit: p.unit, kind: p.kind, dir: p.dir, before: '', after: '', definition: '', custom: false } : null;
}

export function fmtMetric(n, unit, currency = '') {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const digits = unit === 'count' ? 0 : abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 2 : 3;
  const s = n.toLocaleString(undefined, { maximumFractionDigits: digits });
  if (unit === 'pct') return `${s}%`;
  if (unit === 'x') return `${s}x`;
  if (unit === 'currency') return currency ? `${s} ${currency}` : s;
  return s;
}

/**
 * Compare one metric row.
 * returns { b, a, abs, absLabel, pct, verdict, note, comparable, perDay }
 * verdict: improved | worse | same | changed (no direction) | null (not comparable)
 */
export function compareRow(row, periods = {}) {
  const b = parseNum(row.before);
  const a = parseNum(row.after);
  const out = { b, a, abs: null, pct: null, verdict: null, note: '', comparable: false, perDay: null };
  if (b === null && a === null) { out.note = 'No values entered'; return out; }
  if (b === null) { out.note = 'No baseline value — cannot compare'; return out; }
  if (a === null) { out.note = 'No after value yet'; return out; }
  out.comparable = true;
  out.abs = a - b;
  if (b === 0) out.note = 'Baseline is 0 — % change is undefined';
  else out.pct = ((a - b) / Math.abs(b)) * 100;

  if (out.abs === 0) out.verdict = 'same';
  else if (row.dir === 'higher') out.verdict = out.abs > 0 ? 'improved' : 'worse';
  else if (row.dir === 'lower') out.verdict = out.abs < 0 ? 'improved' : 'worse';
  else out.verdict = 'changed';

  // totals over periods of different length are not directly comparable
  const bd = daysBetween(periods.before?.start, periods.before?.end);
  const ad = daysBetween(periods.after?.start, periods.after?.end);
  if (row.kind === 'volume' && bd && ad && bd !== ad) {
    const bp = b / bd, ap = a / ad;
    out.perDay = { b: bp, a: ap, pct: bp === 0 ? null : ((ap - bp) / Math.abs(bp)) * 100, bd, ad };
    out.note = `Periods differ (${bd} vs ${ad} days) — compare the per-day figures`;
  }
  return out;
}

export function compareAll(metrics) {
  const m = normalizeMetrics(metrics);
  return m.rows.map((row) => ({ row, ...compareRow(row, m) }));
}

export function hasBefore(m) { return normalizeMetrics(m).rows.some((r) => parseNum(r.before) !== null); }
export function hasAfter(m) { return normalizeMetrics(m).rows.some((r) => parseNum(r.after) !== null); }

export function absLabel(c) {
  if (c.abs === null) return '—';
  const sign = c.abs > 0 ? '+' : c.abs < 0 ? '−' : '±';
  const v = Math.abs(c.abs);
  if (c.row.unit === 'pct') return `${sign}${fmtMetric(v, 'number')} pp`;
  return `${sign}${fmtMetric(v, c.row.unit === 'pct' ? 'number' : c.row.unit)}`;
}

export function pctLabel(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  const sign = p > 0 ? '+' : p < 0 ? '−' : '±';
  return `${sign}${Math.abs(p).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
}
