// Renders a published case study snapshot. It only ever receives the curated
// snapshot (never the internal record), so there is nothing private to leak.
import { h, lightbox, badge } from './dom.js';
import { comparisonView } from './metrics-ui.js';
import { fmtDate, fmtDateTime } from '../core/util.js';

/**
 * @param {object} cs  published row: {title, summary, industry_label, platform, category, tags, content, media, published_at}
 * @param {Record<string,string>} urls  media path -> displayable URL
 */
export function renderCaseStudy(cs, urls = {}, { preview = false } = {}) {
  const c = cs.content || {};
  const media = (cs.media || []).filter((m) => urls[m.path]);
  const open = (m) => {
    const items = media.map((x) => ({ src: urls[x.path], caption: x.caption || (x.side === 'before' ? 'Before' : x.side === 'after' ? 'After' : 'Evidence'), sub: x.note }));
    lightbox(items, media.indexOf(m));
  };
  const fig = (m) => h('figure', { class: 'cs-fig' },
    h('button', { type: 'button', class: 'cs-fig-btn', onClick: () => open(m), 'aria-label': `Enlarge: ${m.caption || 'screenshot'}` }, h('img', { src: urls[m.path], alt: m.caption || 'Screenshot', loading: 'lazy' })),
    m.caption || m.note ? h('figcaption', null, m.caption ? h('strong', null, m.caption) : null, m.note ? h('span', null, m.note) : null) : null);
  const before = media.filter((m) => m.side === 'before');
  const after = media.filter((m) => m.side === 'after');
  const other = media.filter((m) => m.side === 'other');
  const kicker = [cs.industry_label, cs.platform, cs.category].filter(Boolean);

  return h('article', { class: 'case' },
    preview ? h('div', { class: 'preview-banner' }, 'Preview — this is exactly what visitors will see. Nothing else from the internal record is included.') : null,
    h('header', { class: 'case-head' },
      kicker.length ? h('p', { class: 'case-kicker' }, kicker.join(' · ')) : null,
      h('h1', null, cs.title),
      cs.summary ? h('p', { class: 'case-lead' }, cs.summary) : null,
      h('div', { class: 'case-meta' },
        cs.published_at ? h('span', null, `Published ${fmtDate(cs.published_at)}`) : h('span', null, 'Not yet published'),
        c.conclusion ? badge(c.conclusion, /reject/i.test(c.conclusion) ? 'bad' : /^validated/i.test(c.conclusion) ? 'good' : 'neutral') : null,
        (cs.tags || []).map((t) => h('span', { class: 'chip chip-static' }, t)))),
    c.metrics ? h('section', { class: 'case-block' }, h('h2', null, 'Results'), comparisonView(c.metrics, { showPeriods: !!(c.metrics.before || c.metrics.after) })) : null,
    before.length || after.length ? h('section', { class: 'case-block' }, h('h2', null, 'Before and after'),
      h('div', { class: 'cs-ba' },
        h('div', null, h('h3', { class: 'cs-side' }, 'Before'), before.length ? before.map(fig) : h('p', { class: 'muted' }, 'No before screenshots shared.')),
        h('div', null, h('h3', { class: 'cs-side' }, 'After'), after.length ? after.map(fig) : h('p', { class: 'muted' }, 'No after screenshots shared.')))) : null,
    (c.sections || []).map((s) => h('section', { class: 'case-block' }, h('h2', null, s.title),
      s.items.map((i) => h('div', { class: 'case-item' }, h('h3', null, i.label), h('div', { class: 'prose' }, i.text))))),
    c.changes?.length ? h('section', { class: 'case-block' }, h('h2', null, 'What was changed, step by step'),
      h('ol', { class: 'case-changes' }, c.changes.map((x) => h('li', null, x.when ? h('span', { class: 'muted small' }, fmtDateTime(x.when)) : null, h('div', { class: 'prose' }, x.text))))) : null,
    other.length ? h('section', { class: 'case-block' }, h('h2', null, 'Supporting evidence'), h('div', { class: 'cs-grid' }, other.map(fig))) : null,
    c.takeaways ? h('section', { class: 'case-block case-takeaways' }, h('h2', null, 'Key takeaways'), h('div', { class: 'prose' }, c.takeaways)) : null,
    c.limitations || c.context ? h('section', { class: 'case-block' }, h('h2', null, 'Limitations and context'),
      c.context ? h('div', { class: 'prose' }, c.context) : null, c.limitations ? h('div', { class: 'prose' }, c.limitations) : null) : null,
    h('footer', { class: 'case-foot muted small' }, 'Results are specific to this account, period and market. Figures are reported as observed; a before/after change does not by itself prove the change caused it.'));
}

export function caseCard(cs, href) {
  const c = cs.content || {};
  const kicker = [cs.industry_label, cs.platform].filter(Boolean).join(' · ');
  return h('a', { class: 'case-card', href },
    kicker ? h('span', { class: 'case-kicker' }, kicker) : null,
    h('h3', null, cs.title),
    cs.summary ? h('p', null, cs.summary.length > 180 ? `${cs.summary.slice(0, 178)}…` : cs.summary) : null,
    h('div', { class: 'case-card-foot' },
      cs.category ? h('span', { class: 'chip chip-static' }, cs.category) : null,
      c.metrics ? h('span', { class: 'muted small' }, `${c.metrics.rows.length} metric${c.metrics.rows.length === 1 ? '' : 's'}`) : null,
      cs.published_at ? h('span', { class: 'muted small' }, fmtDate(cs.published_at)) : null));
}
