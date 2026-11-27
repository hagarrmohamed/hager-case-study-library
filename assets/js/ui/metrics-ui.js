// Metrics editor (Section F: before, Section I: after) and the read-only
// comparison table + chart used in the record view and published case studies.
import { h, btn, clear, modal, badge } from './dom.js';
import { icon } from './icons.js';
import {
  METRIC_PRESETS, UNITS, DIRS, presetRow, normalizeMetrics, compareAll, fmtMetric, absLabel, pctLabel,
} from '../core/metrics.js';
import { parseNum, uid, daysBetween, fmtDate } from '../core/util.js';

const VERDICT = {
  improved: ['Improved', 'good', 'up'], worse: ['Worse', 'bad', 'down'], same: ['No change', 'neutral', 'dot'],
  changed: ['Changed', 'neutral', 'dot'],
};

export function verdictBadge(v) {
  if (!v) return h('span', { class: 'muted small' }, 'Not comparable');
  const [l, tone, ic] = VERDICT[v];
  return badge(l, tone, ic);
}

function periodText(p) {
  if (!p) return '';
  const d = daysBetween(p.start, p.end);
  return [p.label, p.start && p.end ? `${fmtDate(p.start)} – ${fmtDate(p.end)}` : p.start ? `from ${fmtDate(p.start)}` : '', d ? `${d} days` : '']
    .filter(Boolean).join(' · ');
}

/**
 * Shared, mutable metrics editor. `state.metrics` is edited in place;
 * onChange fires after every edit; both sections re-render each other via refresh().
 */
export function metricsEditor({ state, mode, onChange, currency = '' }) {
  const root = h('div', { class: `metrics metrics-${mode}` });
  const changed = () => { onChange(); root.dispatchEvent(new CustomEvent('metrics-change', { bubbles: true })); };

  function addMetric() {
    const m = state.metrics;
    const used = new Set(m.rows.map((r) => r.key));
    const checks = METRIC_PRESETS.map((p) => h('label', { class: 'check-pill' },
      h('input', { type: 'checkbox', value: p.key, disabled: used.has(p.key), checked: used.has(p.key) }), p.label));
    const name = h('input', { class: 'input', placeholder: 'e.g. Booked appointments', 'aria-label': 'Custom metric name' });
    const unit = h('select', { class: 'input', 'aria-label': 'Unit' }, UNITS.map(([v, l]) => h('option', { value: v }, l)));
    const dir = h('select', { class: 'input', 'aria-label': 'Direction' }, DIRS.map(([v, l]) => h('option', { value: v }, l)));
    const kind = h('select', { class: 'input', 'aria-label': 'Type' }, h('option', { value: 'ratio' }, 'Rate / average'), h('option', { value: 'volume' }, 'Total over the period'));
    const def = h('input', { class: 'input', placeholder: 'How is it measured?', 'aria-label': 'Definition' });
    modal({
      title: 'Choose metrics', size: 'lg',
      body: h('div', null,
        h('p', { class: 'muted' }, 'Pick only the metrics that matter for this experiment.'),
        h('div', { class: 'check-grid' }, checks),
        h('h3', { class: 'subhead' }, 'Custom metric'),
        h('div', { class: 'form-grid' },
          h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Name'), name),
          h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Unit'), unit),
          h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Direction'), dir),
          h('label', { class: 'field span-1' }, h('span', { class: 'label' }, 'Type'), kind),
          h('label', { class: 'field span-2' }, h('span', { class: 'label' }, 'Definition'), def))),
      actions: [{ label: 'Cancel' }, { label: 'Add selected', kind: 'primary', onClick: (mm) => {
        for (const c of checks) {
          const inp = c.querySelector('input');
          if (inp.checked && !inp.disabled) m.rows.push(presetRow(inp.value));
        }
        if (name.value.trim()) {
          m.rows.push({ id: uid(), key: 'custom', label: name.value.trim(), unit: unit.value, dir: dir.value, kind: kind.value, definition: def.value.trim(), before: '', after: '', custom: true });
        }
        mm.close(); changed(); render();
      } }],
    });
  }

  function periodInputs(which) {
    const p = state.metrics[which];
    const set = (k) => (e) => { p[k] = e.target.value; changed(); daysEl.textContent = dayText(); };
    const dayText = () => { const d = daysBetween(p.start, p.end); return d ? `${d} day${d > 1 ? 's' : ''}` : ''; };
    const daysEl = h('span', { class: 'muted small period-days' }, dayText());
    return h('div', { class: 'period' },
      h('span', { class: 'period-title' }, which === 'before' ? 'Baseline reporting period' : 'Reporting period after the change'),
      h('label', { class: 'mini-field' }, h('span', null, 'From'), h('input', { type: 'date', class: 'input input-sm', value: p.start, onInput: set('start') })),
      h('label', { class: 'mini-field' }, h('span', null, 'To'), h('input', { type: 'date', class: 'input input-sm', value: p.end, onInput: set('end') })),
      h('label', { class: 'mini-field grow' }, h('span', null, 'Label'), h('input', { class: 'input input-sm', value: p.label, placeholder: 'e.g. 14 days before launch', onInput: set('label') })),
      daysEl);
  }

  function render() {
    clear(root);
    const m = state.metrics;
    root.append(periodInputs(mode));
    if (mode === 'after') root.append(h('p', { class: 'muted small' }, 'Baseline: ', periodText(m.before) || 'no baseline period set (Section F)'));
    if (!m.rows.length) {
      root.append(h('div', { class: 'metrics-empty' }, h('p', null, mode === 'before' ? 'No metrics chosen yet. Add only the ones relevant to this experiment.' : 'Choose metrics in Section F (or here) to compare results.'),
        btn('Choose metrics', { ic: 'plus', onClick: addMetric })));
      return;
    }
    const live = h('div', { class: 'metrics-live' });
    const cells = [];
    const updateComputed = () => {
      if (mode !== 'after') return;
      const cmp = compareAll(m);
      cmp.forEach((c, i) => {
        const cl = cells[i];
        if (!cl) return;
        cl.abs.textContent = c.comparable ? absLabel(c) : '—';
        cl.pct.textContent = c.pct !== null ? pctLabel(c.pct) : '—';
        clear(cl.res).append(verdictBadge(c.verdict), c.note ? h('div', { class: 'muted small' }, c.note) : '');
      });
      clear(live).append(comparisonChart(cmp));
    };
    const table = h('table', { class: 'table metrics-table' },
      h('thead', null, h('tr', null,
        h('th', null, 'Metric'), h('th', { class: 'num' }, 'Before'),
        mode === 'after' ? [h('th', { class: 'num' }, 'After'), h('th', { class: 'num' }, 'Change'), h('th', { class: 'num' }, '% change'), h('th', null, 'Result')] : h('th', null, 'Definition / notes'),
        h('th', { class: 'col-actions' }, h('span', { class: 'sr-only' }, 'Actions')))),
      h('tbody', null, m.rows.map((r, i) => {
        const valInput = (k) => {
          const inp = h('input', { class: 'input input-sm num-input', inputmode: 'decimal', value: r[k] ?? '', 'aria-label': `${r.label} ${k}`,
            onInput: (e) => { r[k] = e.target.value; inp.classList.toggle('invalid', e.target.value.trim() !== '' && parseNum(e.target.value) === null); changed(); updateComputed(); } });
          inp.classList.toggle('invalid', String(r[k] ?? '').trim() !== '' && parseNum(r[k]) === null);
          return inp;
        };
        const cl = { abs: h('td', { class: 'num' }), pct: h('td', { class: 'num' }), res: h('td') };
        cells[i] = cl;
        return h('tr', null,
          h('td', null, h('div', { class: 'metric-name' }, r.label, h('span', { class: 'muted small' }, ` ${UNITS.find((u) => u[0] === r.unit)?.[1] || ''}${r.dir !== 'neutral' ? ` · ${r.dir === 'lower' ? 'lower is better' : 'higher is better'}` : ''}`))),
          h('td', { class: 'num' }, mode === 'before' ? valInput('before') : h('span', null, fmtMetric(parseNum(r.before), r.unit, currency))),
          mode === 'after'
            ? [h('td', { class: 'num' }, valInput('after')), cl.abs, cl.pct, cl.res]
            : h('td', null, h('input', { class: 'input input-sm', value: r.definition || '', placeholder: 'Definition, source, attribution window…', 'aria-label': `${r.label} definition`, onInput: (e) => { r.definition = e.target.value; changed(); } })),
          h('td', { class: 'col-actions' }, btn('', { kind: 'ghost', size: 'sm', ic: 'x', 'aria-label': `Remove ${r.label}`, onClick: () => { m.rows.splice(i, 1); changed(); render(); } })));
      })));
    root.append(h('div', { class: 'table-wrap' }, table), h('div', { class: 'metrics-foot' }, btn('Add metrics', { ic: 'plus', size: 'sm', onClick: addMetric }),
      h('span', { class: 'muted small' }, 'Values are never estimated. Leave a cell empty when the data does not exist.')));
    if (mode === 'after') root.append(live);
    updateComputed();
  }
  render();
  root.refresh = render;
  return root;
}

/** read-only before/after table + chart */
export function comparisonView(metrics, { currency = '', showPeriods = true } = {}) {
  const m = normalizeMetrics(metrics);
  if (!m.rows.length) return h('p', { class: 'muted' }, 'No metrics recorded.');
  const rows = compareAll(m);
  const periods = showPeriods && (periodText(m.before) || periodText(m.after))
    ? h('div', { class: 'period-cards' },
      h('div', { class: 'period-card' }, h('span', { class: 'muted small' }, 'Before'), h('strong', null, periodText(m.before) || 'Period not recorded')),
      h('div', { class: 'period-card' }, h('span', { class: 'muted small' }, 'After'), h('strong', null, periodText(m.after) || 'Period not recorded')))
    : null;
  return h('div', { class: 'comparison' },
    periods,
    h('div', { class: 'table-wrap' }, h('table', { class: 'table metrics-table' },
      h('thead', null, h('tr', null, h('th', null, 'Metric'), h('th', { class: 'num' }, 'Before'), h('th', { class: 'num' }, 'After'), h('th', { class: 'num' }, 'Change'), h('th', { class: 'num' }, '% change'), h('th', null, 'Result'))),
      h('tbody', null, rows.map((c) => h('tr', null,
        h('td', null, h('div', { class: 'metric-name' }, c.row.label), c.row.definition ? h('div', { class: 'muted small' }, c.row.definition) : null),
        h('td', { class: 'num' }, fmtMetric(c.b, c.row.unit, currency)),
        h('td', { class: 'num' }, fmtMetric(c.a, c.row.unit, currency)),
        h('td', { class: 'num' }, c.comparable ? absLabel(c) : '—'),
        h('td', { class: 'num' }, c.pct !== null ? pctLabel(c.pct) : '—', c.perDay ? h('div', { class: 'muted small' }, `per day: ${pctLabel(c.perDay.pct)}`) : null),
        h('td', null, verdictBadge(c.verdict), c.note ? h('div', { class: 'muted small' }, c.note) : null)))))),
    comparisonChart(rows),
    h('p', { class: 'muted small caveat' }, icon('info', 14), 'A before/after difference shows what changed, not why. Other factors (seasonality, budget, tracking, auction) may have contributed.'));
}

/**
 * Horizontal diverging bars of % change (one shared axis; no mixed units).
 * Status colour + icon + text label, never colour alone.
 */
export function comparisonChart(rows) {
  const data = rows.filter((c) => c.pct !== null && Number.isFinite(c.pct));
  const skipped = rows.filter((c) => !(c.pct !== null && Number.isFinite(c.pct)));
  if (!data.length) return h('p', { class: 'muted small' }, 'Chart appears once at least one metric has a non-zero baseline and an after value.');
  const max = Math.max(10, ...data.map((c) => Math.abs(c.pct)));
  const lim = Math.min(max, 500);
  const W = 640, labelW = 180, valueW = 120, rowH = 34, top = 24;
  const plotW = W - labelW - valueW;
  const zero = labelW + plotW / 2;
  const H = top + data.length * rowH + 8;
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `Percentage change per metric: ${data.map((c) => `${c.row.label} ${pctLabel(c.pct)}`).join(', ')}` });
  svg.append(s('text', { x: labelW, y: 14, class: 'chart-axis' }, `−${Math.round(lim)}%`), s('text', { x: zero, y: 14, class: 'chart-axis', 'text-anchor': 'middle' }, '0'),
    s('text', { x: labelW + plotW, y: 14, class: 'chart-axis', 'text-anchor': 'end' }, `+${Math.round(lim)}%`));
  for (const gx of [labelW, labelW + plotW / 4, labelW + (3 * plotW) / 4, labelW + plotW]) svg.append(s('line', { x1: gx, x2: gx, y1: top - 4, y2: H - 4, class: 'chart-grid' }));
  data.forEach((c, i) => {
    const y = top + i * rowH;
    const p = Math.max(-lim, Math.min(lim, c.pct));
    const w = Math.max(2, (Math.abs(p) / lim) * (plotW / 2));
    const x = p >= 0 ? zero : zero - w;
    const tone = c.verdict === 'improved' ? 'good' : c.verdict === 'worse' ? 'bad' : 'neutral';
    const g = s('g', { class: 'chart-row', tabindex: '0' });
    const title = s('title', {}, `${c.row.label}: ${fmtMetric(c.b, c.row.unit)} → ${fmtMetric(c.a, c.row.unit)} (${pctLabel(c.pct)}${Math.abs(c.pct) > lim ? ', bar clipped' : ''})`);
    g.append(title,
      s('rect', { x: 0, y, width: W, height: rowH, class: 'chart-hit' }),
      s('text', { x: labelW - 10, y: y + rowH / 2 + 4, 'text-anchor': 'end', class: 'chart-label' }, c.row.label.length > 24 ? `${c.row.label.slice(0, 23)}…` : c.row.label),
      s('rect', { x, y: y + 9, width: w, height: rowH - 18, rx: 4, class: `chart-bar chart-${tone}` }),
      s('text', { x: labelW + plotW + 10, y: y + rowH / 2 + 4, class: 'chart-value' }, `${pctLabel(c.pct)} ${tone === 'good' ? '▲ better' : tone === 'bad' ? '▼ worse' : ''}`));
    svg.append(g);
  });
  svg.append(s('line', { x1: zero, x2: zero, y1: top - 4, y2: H - 4, class: 'chart-zero' }));
  return h('figure', { class: 'chart-wrap' }, svg,
    h('figcaption', { class: 'muted small' }, '% change vs. baseline. Green ▲ = moved in the better direction, red ▼ = worse, grey = no better/worse direction defined.',
      skipped.length ? ` Not charted: ${skipped.map((c) => c.row.label).join(', ')} (missing or zero baseline).` : ''));
}
