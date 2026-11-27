// Full-text search over records already loaded for the signed-in user.
// Because the data was fetched under the user's own permissions, results can
// never include anything the backend did not allow them to read.
import { textOf } from './util.js';

export function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

export function tokens(q) {
  return normalize(q).split(/\s+/).filter(Boolean);
}

/** every token must appear somewhere in the record */
export function matches(record, q, fields) {
  const t = tokens(q);
  if (!t.length) return true;
  const hay = normalize(fields ? fields.map((k) => textOf(record[k])).join(' ') : recordText(record));
  return t.every((x) => hay.includes(x));
}

export function recordText(rec) {
  const parts = [];
  for (const [k, v] of Object.entries(rec || {})) {
    if (k === 'id' || k.endsWith('_id') || k === 'created_at' || k === 'updated_at' || k.startsWith('_')) continue;
    if (k === 'metrics' && v && Array.isArray(v.rows)) { parts.push(v.rows.map((r) => r.label).join(' ')); continue; }
    parts.push(textOf(v));
  }
  return parts.join(' \n ');
}

/** a short excerpt around the first matching token */
export function snippet(text, q, len = 160) {
  const t = tokens(q);
  const src = String(text || '').replace(/\s+/g, ' ').trim();
  if (!src) return '';
  const lower = normalize(src);
  let at = -1;
  for (const x of t) { const i = lower.indexOf(x); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return src.slice(0, len) + (src.length > len ? '…' : '');
  const start = Math.max(0, at - Math.floor(len / 3));
  return (start > 0 ? '…' : '') + src.slice(start, start + len) + (start + len < src.length ? '…' : '');
}

/** which field matched first — shown in results so you know why it matched */
export function matchedField(rec, q, fieldLabels) {
  const t = tokens(q);
  for (const [k, label] of fieldLabels) {
    const v = normalize(textOf(rec[k]));
    if (v && t.some((x) => v.includes(x))) return { key: k, label, text: textOf(rec[k]) };
  }
  return null;
}
