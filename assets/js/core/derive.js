// Facts derived from saved records — used by the dashboard, filters and badges.
import { COMPLETENESS } from './schema.js';
import { hasBefore, hasAfter } from './metrics.js';
import { todayStr, isBlank } from './util.js';

export const isSuccessful = (e) => ['validated', 'partially'].includes(e.conclusion);
export const isFailed = (e) => ['rejected', 'inconclusive', 'more_data'].includes(e.conclusion) || (!e.conclusion && e.status === 'inconclusive');
export const needsFollowUp = (e) => !!e.follow_up_date && isBlank(e.k_final) && e.status !== 'archived';
export const isOverdue = (e) => needsFollowUp(e) && e.follow_up_date < todayStr();

export function missingInfo(e) {
  const out = [];
  for (const [k, label, when] of COMPLETENESS) {
    if (when && !when(e)) continue;
    const missing = k === 'metrics_before' ? !hasBefore(e.metrics) : k === 'metrics_after' ? !hasAfter(e.metrics) : isBlank(e[k]);
    if (missing) out.push(label);
  }
  return out;
}

export function versionsFor(store, expId) {
  return store.all('case_study_versions').filter((v) => v.experiment_id === expId);
}

export function publishedState(store, expId) {
  const vs = versionsFor(store, expId).filter((v) => store.get('published_case_studies', v.id));
  return { public: vs.some((v) => v.audience === 'public'), client: vs.some((v) => v.audience === 'client'), any: vs.length > 0 };
}

export function experimentDate(e) {
  return e.experiment_start || e.experiment_end || (e.created_at || '').slice(0, 10);
}

export const FILTER_PRESETS = {
  followup: ['Awaiting follow-up', needsFollowUp],
  success: ['Successful', isSuccessful],
  failed: ['Failed or inconclusive', isFailed],
  missing: ['Missing information', (e) => missingInfo(e).length > 0],
  private: ['Private', (e) => e.visibility === 'private'],
};
