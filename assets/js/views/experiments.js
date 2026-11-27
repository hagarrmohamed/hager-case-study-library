import { h, pageHeader, linkBtn } from '../ui/dom.js';
import { FILTER_PRESETS } from '../core/derive.js';
import { experimentTable } from './common.js';

export function renderList({ query }) {
  const preset = FILTER_PRESETS[query.f]?.[0];
  return h('div', { class: 'page' },
    pageHeader('All Experiments', {
      sub: preset ? `Showing: ${preset}` : 'Every test you have documented, across all industries.',
      actions: [linkBtn('New experiment', '#/experiments/new', { kind: 'primary', ic: 'plus' })],
    }),
    h('div', { class: 'card' }, experimentTable({ query, syncUrl: true })));
}
