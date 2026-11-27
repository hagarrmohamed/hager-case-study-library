// Heuristic scan of text that is about to be published. It cannot prove
// content is safe; it points at things worth a second look.

const RULES = [
  { type: 'Email address', re: /[\w.+-]+@[\w-]+\.[\w.-]+/g },
  { type: 'Ad account / business ID', re: /\bact_\d{5,}\b/gi },
  { type: 'Long numeric ID (account, pixel or campaign ID?)', re: /\b\d{10,20}\b/g },
  { type: 'Google Ads customer ID', re: /\b\d{3}-\d{3}-\d{4}\b/g },
  { type: 'Phone number', re: /(?:\+|00)\d[\d\s-]{8,}\d/g },
  { type: 'Financial figure', re: /(?:[$€£]\s?\d[\d,.]*\b|\b\d[\d,.]*\s?(?:usd|eur|gbp|egp|sar|aed|kwd|qar)\b)/gi },
  { type: 'Link (could identify a client)', re: /https?:\/\/[^\s)]+/gi },
  { type: 'Confidential wording', re: /\b(confidential|internal only|do not share|nda|password|api key|token)\b/gi },
];

/**
 * @param {Array<{where:string,text:string}>} items  text that will be published
 * @param {{names?: string[]}} ctx  names that must not appear (project/client names, domains)
 */
export function scanSensitive(items, ctx = {}) {
  const findings = [];
  const seen = new Set();
  const names = (ctx.names || []).map((n) => String(n || '').trim()).filter((n) => n.length >= 3);
  for (const { where, text } of items) {
    if (!text) continue;
    const s = String(text);
    for (const rule of RULES) {
      for (const m of s.matchAll(rule.re)) {
        const key = `${where}|${rule.type}|${m[0].toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ where, type: rule.type, match: m[0] });
      }
    }
    const lower = s.toLowerCase();
    for (const n of names) {
      if (lower.includes(n.toLowerCase())) {
        const key = `${where}|name|${n.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ where, type: 'Client / project name', match: n });
      }
    }
  }
  return findings;
}

/** Names worth protecting, derived from a project record. */
export function namesFromProject(p) {
  if (!p) return [];
  const out = [p.name];
  for (const k of ['website', 'social_links']) {
    for (const line of String(p[k] || '').split(/\s+/)) {
      try { const host = new URL(line).hostname.replace(/^www\./, ''); out.push(host, host.split('.')[0]); } catch { /* not a url */ }
    }
  }
  return out.filter((n) => n && n.length >= 3);
}
