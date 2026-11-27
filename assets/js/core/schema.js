// Tables, columns and every form field in the app. Forms, search, exports and
// the publishing review are all generated from these definitions.

export const TABLES = {
  industries: { cols: ['name', 'archived', 'tags'], title: 'name', label: 'Industry', plural: 'Industries', route: 'industries' },
  projects: { cols: ['industry_id', 'name', 'archived', 'tags'], title: 'name', label: 'Project', plural: 'Projects', route: 'projects' },
  experiments: {
    cols: ['industry_id', 'project_id', 'title', 'status', 'visibility', 'platform', 'category', 'objective',
      'experiment_start', 'experiment_end', 'follow_up_date', 'conclusion', 'tags'],
    title: 'title', label: 'Experiment', plural: 'Experiments', route: 'experiments',
  },
  change_log: { cols: ['experiment_id', 'logged_at'], title: 'description', label: 'Change log entry', plural: 'Change log' },
  creatives: { cols: ['industry_id', 'project_id', 'name', 'platform', 'format', 'visibility', 'tags'], title: 'name', label: 'Creative', plural: 'Creatives', route: 'creatives' },
  research: { cols: ['industry_id', 'project_id', 'competitor_name', 'tags'], title: 'competitor_name', label: 'Research record', plural: 'Market research', route: 'research' },
  insights: { cols: ['industry_id', 'title', 'tags'], title: 'title', label: 'Insight', plural: 'Learnings & insights', route: 'insights' },
  attachments: {
    cols: ['industry_id', 'project_id', 'experiment_id', 'change_log_id', 'creative_id', 'research_id', 'insight_id',
      'section', 'kind', 'storage_path', 'file_name', 'mime_type', 'size_bytes', 'url'],
    title: 'file_name', label: 'Attachment', plural: 'Attachments',
  },
  record_links: { cols: ['a_type', 'a_id', 'b_type', 'b_id'], noData: true },
  settings: { cols: ['value'], noData: true },
  case_study_versions: { cols: ['experiment_id', 'insight_id', 'kind', 'audience', 'status', 'title', 'published_at'], title: 'title', label: 'Case study version' },
  published_case_studies: { cols: ['audience', 'slug', 'title', 'summary', 'industry_label', 'platform', 'category', 'tags', 'content', 'media', 'published_at'], noData: true },
  client_shares: { cols: ['name', 'client_email', 'expires_at', 'revoked'], title: 'name', label: 'Client share' },
  client_share_items: { cols: ['share_id', 'version_id'], noData: true },
};

/** Order matters for import (parents first). */
export const TABLE_ORDER = ['industries', 'projects', 'experiments', 'change_log', 'creatives', 'research', 'insights',
  'attachments', 'record_links', 'settings', 'case_study_versions', 'published_case_studies', 'client_shares', 'client_share_items'];

const META = ['id', 'created_at', 'updated_at'];
const DATE_COLS = new Set(['experiment_start', 'experiment_end', 'follow_up_date', 'logged_at', 'expires_at', 'published_at']);

/** DB row -> flat record used by the UI. */
export function flatten(table, row) {
  if (!row) return row;
  if (TABLES[table]?.noData) return { ...row };
  const { data, ...rest } = row;
  return { ...(data || {}), ...rest };
}

/** Flat record -> DB row ({cols..., data}). */
export function unflatten(table, rec) {
  const def = TABLES[table];
  const row = {};
  const data = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith('_')) continue;
    if (META.includes(k)) { if (k === 'id' && v) row.id = v; continue; }
    if (def.cols.includes(k)) row[k] = DATE_COLS.has(k) && v === '' ? null : v;
    else if (!def.noData) data[k] = v;
  }
  if (!def.noData) row.data = data;
  for (const k of ['industry_id', 'project_id', 'experiment_id', 'change_log_id', 'creative_id', 'research_id', 'insight_id']) {
    if (row[k] === '') row[k] = null;
  }
  if ('tags' in row && !Array.isArray(row.tags)) row.tags = [];
  return row;
}

// ------------------------------------------------------------------ options --
export const STATUSES = [
  ['draft', 'Draft'], ['planned', 'Planned'], ['running', 'Running'], ['completed', 'Completed'],
  ['inconclusive', 'Inconclusive'], ['archived', 'Archived'],
];
export const VISIBILITY = [['private', 'Private'], ['client', 'Client-only'], ['public', 'Public']];
export const PLATFORMS = ['Meta Ads', 'TikTok Ads', 'Google Ads', 'Snapchat Ads', 'LinkedIn Ads', 'YouTube Ads'];
export const CATEGORIES = ['Audience Testing', 'Creative Testing', 'Hook Testing', 'Offer Testing', 'Pricing Testing',
  'Landing Page Optimization', 'Funnel Optimization', 'Budget Optimization', 'Bidding Strategy', 'Campaign Structure',
  'Tracking & Attribution', 'Conversion Rate Optimization', 'Scaling', 'Retargeting', 'Lead Quality', 'Product Testing', 'Other'];
export const OBJECTIVES = ['Sales', 'Leads', 'Engagement', 'Traffic', 'Awareness', 'App promotion', 'Messages', 'Video views'];
export const FUNNEL = ['Awareness (TOF)', 'Consideration (MOF)', 'Conversion (BOF)', 'Retention', 'Full funnel'];
export const DESTINATIONS = ['Website', 'WhatsApp', 'Instant Forms', 'Calls', 'Other'];
export const CONFIDENCE = ['Low', 'Medium', 'High'];
export const CONCLUSIONS = [['validated', 'Validated'], ['partially', 'Partially Validated'], ['rejected', 'Rejected'],
  ['inconclusive', 'Inconclusive'], ['more_data', 'Requires More Data']];
export const STRENGTH = ['Weak', 'Moderate', 'Strong'];
export const NEXT_ACTIONS = ['Retest', 'Iterate', 'Stop', 'Scale', 'Monitor'];
export const FORMATS = ['Image', 'Video', 'Carousel', 'UGC', 'Other'];
export const YES_NO = ['Yes', 'Partially', 'No', 'Unclear', 'Not measured'];

export const label = (pairs, v) => (pairs.find((p) => p[0] === v) || [null, v || ''])[1];

// ------------------------------------------------------------------- fields --
// type: text | textarea | select | date | datetime | tags | url | email | number
//       industry | project | combo (select with free text) | check
// size: 'sm' (half width) for short inputs; textareas are full width.
// tone: 'fact' | 'assumption' marks confirmed findings vs untested assumptions.
const f = (k, label, type = 'textarea', extra = {}) => ({ k, label, type, ...extra });

export const INDUSTRY_FIELDS = [
  { title: 'Basics', fields: [
    f('name', 'Industry name', 'text', { required: true, size: 'sm', ph: 'e.g. Dental & Healthcare' }),
    f('market', 'Country or target market', 'text', { size: 'sm' }),
    f('description', 'Industry description'),
    f('audience', 'Target audience'),
    f('business_model', 'Business model', 'text', { size: 'sm' }),
    f('price_range', 'Typical price range', 'text', { size: 'sm' }),
    f('channels', 'Main acquisition channels', 'textarea', { rows: 3 }),
    f('conversion_events', 'Common conversion events', 'textarea', { rows: 3 }),
    f('customer_journey', 'Typical customer journey'),
    f('objections', 'Common customer objections'),
    f('seasonality', 'Seasonality', 'textarea', { rows: 3 }),
    f('challenges', 'Industry-specific challenges'),
    f('competitor_research', 'Competitor research'),
    f('notes', 'Industry notes'),
    f('sources', 'Research sources and links', 'textarea', { hint: 'One link or source per line.' }),
    f('last_research_update', 'Last research update', 'date', { size: 'sm' }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
];

// long-form areas edited directly on the industry page tabs
export const INDUSTRY_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'market', label: 'Market research', fields: [f('market_research', 'Market research notes', 'textarea', { rows: 8 }), f('sources', 'Research sources and links')] },
  { id: 'customers', label: 'Customer insights', fields: [f('customer_insights', 'Customer insights', 'textarea', { rows: 8 }), f('objections', 'Common customer objections'), f('customer_journey', 'Typical customer journey')] },
  { id: 'competitors', label: 'Competitor library', fields: [f('competitor_research', 'Competitor research summary', 'textarea', { rows: 6 })] },
  { id: 'offers', label: 'Offers & pricing', fields: [f('offers_research', 'Offers and pricing research', 'textarea', { rows: 8 }), f('price_range', 'Typical price range', 'text')] },
  { id: 'creative', label: 'Creative insights', fields: [f('creative_insights', 'Creative insights', 'textarea', { rows: 8 })] },
  { id: 'projects', label: 'Projects' },
  { id: 'experiments', label: 'Experiments' },
  { id: 'learnings', label: 'Learnings', fields: [f('industry_learnings', 'Industry-specific learnings', 'textarea', { rows: 8 })] },
  { id: 'questions', label: 'Open questions', fields: [f('open_questions', 'Unanswered questions', 'textarea', { rows: 6 })] },
];

export const PROJECT_FIELDS = [
  { title: 'Project', fields: [
    f('name', 'Project name or alias', 'text', { required: true, size: 'sm', hint: 'An alias or anonymous code is fine (e.g. "Clinic A").' }),
    f('industry_id', 'Industry', 'industry', { required: true, size: 'sm' }),
    f('description', 'Business description'),
    f('country', 'Country', 'text', { size: 'sm' }),
    f('website', 'Website', 'url', { size: 'sm' }),
    f('social_links', 'Social media links', 'textarea', { rows: 3, hint: 'One link per line.' }),
    f('business_model', 'Business model', 'text', { size: 'sm' }),
    f('primary_objective', 'Primary objective', 'text', { size: 'sm' }),
    f('products', 'Products or services'),
    f('pricing', 'Pricing', 'textarea', { rows: 3 }),
    f('sales_process', 'Sales process'),
    f('platforms', 'Campaign platforms', 'tags', { size: 'sm', suggestions: PLATFORMS }),
    f('start_date', 'Project start', 'date', { size: 'sm' }),
    f('end_date', 'Project end', 'date', { size: 'sm' }),
    f('internal_notes', 'Internal notes', 'textarea', { rows: 6 }),
    f('confidentiality', 'Visibility and confidentiality notes', 'textarea', { rows: 3, hint: 'What must never be shared (names, numbers, screenshots)?' }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
];

export const EXPERIMENT_SECTIONS = [
  { id: 'A', title: 'Basic information', fields: [
    f('title', 'Experiment title', 'text', { ph: 'e.g. UGC hook vs. doctor-led hook for implant leads' }),
    f('industry_id', 'Industry', 'industry', { required: true, size: 'sm' }),
    f('project_id', 'Project or client', 'project', { size: 'sm' }),
    f('experiment_start', 'Experiment start', 'date', { size: 'sm' }),
    f('experiment_end', 'Experiment end', 'date', { size: 'sm' }),
    f('platform', 'Platform', 'combo', { size: 'sm', options: PLATFORMS }),
    f('objective', 'Campaign objective', 'combo', { size: 'sm', options: OBJECTIVES }),
    f('conversion_objective', 'Conversion objective', 'text', { size: 'sm', ph: 'e.g. Lead, Purchase, Conversation' }),
    f('funnel_stage', 'Funnel stage', 'select', { size: 'sm', options: FUNNEL }),
    f('category', 'Experiment category', 'combo', { size: 'sm', options: CATEGORIES, customKey: 'categories' }),
    f('status', 'Status', 'select', { size: 'sm', options: STATUSES }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
  { id: 'B', title: 'Business context', collapsible: true, fields: [
    f('biz_sells', 'What the business sells'),
    f('biz_product', 'Product or service details'),
    f('biz_price', 'Product price or average order value', 'text', { size: 'sm' }),
    f('biz_margin', 'Gross margin or unit economics', 'text', { size: 'sm' }),
    f('biz_market', 'Target market and geography', 'textarea', { rows: 3 }),
    f('biz_model', 'Business model', 'textarea', { rows: 3 }),
    f('biz_sales_process', 'Sales process'),
    f('biz_destination', 'Conversion destination', 'select', { size: 'sm', options: DESTINATIONS }),
    f('biz_destination_other', 'Destination details', 'text', { size: 'sm' }),
    f('biz_constraints', 'Current business constraints'),
    f('biz_offer', 'Offer details'),
    f('biz_competitors', 'Competitor context'),
    f('biz_history', 'Relevant historical performance'),
    f('biz_other', 'Any additional context'),
    f('biz_notes', 'Open notes', 'textarea', { rows: 5 }),
  ] },
  { id: 'C', title: 'Problem definition', gallery: { section: 'before', title: 'Evidence Before the Change',
    text: 'Screenshots of the problem as you found it: Ads Manager, analytics, CRM, landing page.' }, fields: [
    f('p_what', '1. What exactly happened?', 'textarea', { rows: 6 }),
    f('p_problem', '2. What problem did I notice?', 'textarea', { rows: 5 }),
    f('p_when', '3. When did the problem begin?', 'textarea', { rows: 2 }),
    f('p_evidence', '4. What evidence indicates this is a real problem?', 'textarea', { rows: 5, tone: 'fact' }),
    f('p_metrics', '5. Which metrics revealed the problem?', 'textarea', { rows: 4 }),
    f('p_reports', '6. Which screenshots or reports support my observation?', 'textarea', { rows: 3 }),
    f('p_before', '7. What was happening before I intervened?', 'textarea', { rows: 4 }),
    f('p_impact', '8. What impact was the problem having on the business?', 'textarea', { rows: 4 }),
    f('p_certain', '9. What do I know for certain?', 'textarea', { rows: 4, tone: 'fact' }),
    f('p_assume', '10. What am I only assuming?', 'textarea', { rows: 4, tone: 'assumption' }),
    f('p_alternatives', '11. What alternative explanations could account for the problem?', 'textarea', { rows: 4, tone: 'assumption' }),
  ] },
  { id: 'D', title: 'Diagnosis and hypothesis', fields: [
    f('d_initial', 'My initial diagnosis', 'textarea', { rows: 5 }),
    f('d_root', 'Root cause or suspected root cause', 'textarea', { rows: 4, tone: 'assumption' }),
    f('d_data', 'Data supporting the diagnosis', 'textarea', { rows: 4, tone: 'fact' }),
    f('d_research', 'Additional research performed', 'textarea', { rows: 3, tone: 'fact' }),
    f('d_hypothesis', 'Hypothesis being tested', 'textarea', { rows: 4, tone: 'assumption', hint: 'If I change X, then Y will happen, because Z.' }),
    f('d_why', 'Why I believe this change could work', 'textarea', { rows: 4, tone: 'assumption' }),
    f('d_alt', 'Alternative hypotheses', 'textarea', { rows: 3, tone: 'assumption' }),
    f('d_expected', 'Expected outcome', 'textarea', { rows: 3 }),
    f('d_primary_metric', 'Primary success metric', 'text', { size: 'sm' }),
    f('d_secondary', 'Secondary metrics', 'text', { size: 'sm' }),
    f('d_guardrail', 'Guardrail metrics', 'text', { size: 'sm' }),
    f('d_min_period', 'Minimum data / observation period before evaluating', 'text', { size: 'sm' }),
    f('d_confidence', 'Confidence in my hypothesis', 'select', { size: 'sm', options: CONFIDENCE }),
    f('d_falsify', 'What would prove my hypothesis wrong?', 'textarea', { rows: 3 }),
  ] },
  { id: 'E', title: 'Campaign setup before the change', collapsible: true, gallery: { section: 'setup', title: 'Setup screenshots & attachments', text: 'Campaign structure, ad set settings, tracking setup.' }, fields: [
    f('s_objective', 'Campaign objective', 'text', { size: 'sm' }),
    f('s_optimization', 'Optimization goal and event', 'text', { size: 'sm' }),
    f('s_structure', 'Campaign structure', 'textarea', { rows: 4 }),
    f('s_campaign_budget', 'Campaign budget', 'text', { size: 'sm' }),
    f('s_adset_budget', 'Ad set budget', 'text', { size: 'sm' }),
    f('s_audience', 'Audience and targeting'),
    f('s_placements', 'Placements', 'text', { size: 'sm' }),
    f('s_bidding', 'Bidding strategy', 'text', { size: 'sm' }),
    f('s_attribution', 'Attribution settings', 'text', { size: 'sm' }),
    f('s_delivery', 'Campaign delivery status', 'text', { size: 'sm' }),
    f('s_creatives', 'Ad creatives'),
    f('s_copy', 'Copy and messaging angle'),
    f('s_offer', 'Offer', 'textarea', { rows: 3 }),
    f('s_landing', 'Landing page or destination', 'textarea', { rows: 3 }),
    f('s_tracking', 'Pixel and conversion tracking', 'textarea', { rows: 3 }),
    f('s_events', 'Relevant custom events', 'textarea', { rows: 3 }),
    f('s_other', 'Other active variables', 'textarea', { rows: 3 }),
    f('s_notes', 'Setup notes', 'textarea', { rows: 5 }),
  ] },
  { id: 'F', title: 'Before metrics', metrics: 'before', gallery: { section: 'before_metrics', title: 'Baseline reports', text: 'Original Ads Manager reports, analytics dashboards, CRM exports.' }, fields: [] },
  { id: 'G', title: 'Changes made', emphasis: true, fields: [
    f('g_what', '1. What I changed', 'textarea', { rows: 8, big: true }),
    f('g_why', '2. Why I made this change', 'textarea', { rows: 6, big: true }),
    f('g_data', '3. Data or observations that motivated it', 'textarea', { rows: 4, tone: 'fact' }),
    f('g_steps', '4. Exact implementation steps', 'textarea', { rows: 6 }),
    f('g_when', '5. Date and time of the change', 'datetime', { size: 'sm' }),
    f('g_affected', '6. Campaign / ad set / ad / page / offer / tracking element affected', 'text', { size: 'sm' }),
    f('g_prev', '7. Previous configuration', 'textarea', { rows: 4 }),
    f('g_new', '8. New configuration', 'textarea', { rows: 4 }),
    f('g_constant', '9. Variables intentionally kept constant', 'textarea', { rows: 3 }),
    f('g_simultaneous', '10. Variables that changed at the same time', 'textarea', { rows: 3, hint: 'Anything else that changed makes the result harder to attribute.' }),
    f('g_expected', '11. Expected impact', 'textarea', { rows: 3 }),
    f('g_risks', '12. Risks or potential side effects', 'textarea', { rows: 3 }),
    f('g_notes', '13. Additional implementation notes', 'textarea', { rows: 4 }),
  ], changelog: true },
  { id: 'H', title: 'After the Change — Results & Evidence', emphasis: true, gallery: { section: 'after', title: 'Evidence after the change', extra: true,
    text: 'Updated campaign, reports, creatives, analytics. Link each image to the change it shows.' }, compare: true, fields: [] },
  { id: 'I', title: 'Results and comparison', metrics: 'after', fields: [
    f('r_cost', 'Cost reduction or increase', 'textarea', { rows: 3 }),
    f('r_conversion', 'Conversion improvement or decline', 'textarea', { rows: 3 }),
    f('r_revenue', 'Revenue and profitability impact', 'textarea', { rows: 3 }),
    f('r_quality', 'Lead quality or customer quality', 'textarea', { rows: 3 }),
    f('r_business', 'Business outcomes', 'textarea', { rows: 3 }),
    f('r_unexpected', 'Unexpected results', 'textarea', { rows: 3 }),
    f('r_negative', 'Negative side effects', 'textarea', { rows: 3 }),
    f('r_primary_improved', 'Did the primary success metric improve?', 'select', { size: 'sm', options: YES_NO }),
    f('r_criteria_met', 'Did the experiment meet its success criteria?', 'select', { size: 'sm', options: YES_NO }),
    f('r_context', 'Context for these results', 'textarea', { rows: 5, hint: 'Seasonality, spend changes, tracking issues, anything else that could explain the numbers. A before/after difference is not proof that the change caused it.' }),
  ] },
  { id: 'J', title: 'Analysis and learning', fields: [
    f('a_happened', 'What happened?', 'textarea', { rows: 5 }),
    f('a_worked', 'What worked?', 'textarea', { rows: 4 }),
    f('a_not_worked', 'What did not work?', 'textarea', { rows: 4 }),
    f('a_why', 'Why do I think the result occurred?', 'textarea', { rows: 4, tone: 'assumption' }),
    f('a_evidence', 'What evidence supports this explanation?', 'textarea', { rows: 4, tone: 'fact' }),
    f('a_other_factors', 'What other factors might have affected the result?', 'textarea', { rows: 3 }),
    f('a_hypothesis_result', 'Did the experiment confirm or reject my hypothesis?', 'textarea', { rows: 3 }),
    f('a_learned', 'What did I learn?', 'textarea', { rows: 6, big: true }),
    f('a_differently', 'What would I do differently next time?', 'textarea', { rows: 3 }),
    f('a_repeat', 'What should I repeat?', 'textarea', { rows: 3 }),
    f('a_stop', 'What should I stop doing?', 'textarea', { rows: 3 }),
    f('a_next_test', 'What should I test next?', 'textarea', { rows: 3 }),
    f('a_apply', 'Can this insight apply to other projects?', 'textarea', { rows: 3 }),
    f('a_limitations', 'Limitations of this experiment', 'textarea', { rows: 4 }),
    f('conclusion', 'Conclusion status', 'select', { size: 'sm', options: CONCLUSIONS }),
    f('a_strength', 'Evidence strength', 'select', { size: 'sm', options: STRENGTH }),
    f('a_strength_why', 'Why this evidence strength?', 'textarea', { rows: 3 }),
  ] },
  { id: 'K', title: 'Next steps and follow-up', fields: [
    f('next_action', 'Next action', 'select', { size: 'sm', options: NEXT_ACTIONS }),
    f('follow_up_date', 'Follow-up date', 'date', { size: 'sm' }),
    f('k_notes', 'Follow-up notes', 'textarea', { rows: 4 }),
    f('k_tests', 'Additional tests required', 'textarea', { rows: 3 }),
    f('k_missing', 'Missing data', 'textarea', { rows: 3 }),
    f('k_final', 'Final conclusions after the follow-up', 'textarea', { rows: 4 }),
  ], related: true },
  { id: 'L', title: 'References and attachments', collapsible: true, references: true, fields: [
    f('l_notes', 'Additional notes', 'textarea', { rows: 4 }),
  ] },
];

export const EXPERIMENT_FIELDS = EXPERIMENT_SECTIONS.flatMap((s) => s.fields);

export const CHANGE_FIELDS = [
  f('logged_at', 'Timestamp', 'datetime', { size: 'sm' }),
  f('description', 'Change description', 'textarea', { rows: 3 }),
  f('reason', 'Reason', 'textarea', { rows: 3 }),
  f('previous', 'Previous value', 'textarea', { rows: 2 }),
  f('new_value', 'New value', 'textarea', { rows: 2 }),
  f('evidence', 'Supporting evidence', 'textarea', { rows: 2 }),
  f('result', 'Result observed afterward', 'textarea', { rows: 3 }),
];

export const CREATIVE_FIELDS = [
  { title: 'Creative', fields: [
    f('name', 'Creative name', 'text', { required: true, size: 'sm' }),
    f('format', 'Format', 'select', { size: 'sm', options: FORMATS }),
    f('industry_id', 'Industry', 'industry', { size: 'sm' }),
    f('project_id', 'Related project', 'project', { size: 'sm' }),
    f('platform', 'Platform', 'combo', { size: 'sm', options: PLATFORMS }),
    f('visibility', 'Visibility', 'select', { size: 'sm', options: VISIBILITY }),
    f('hook', 'Hook', 'textarea', { rows: 2 }),
    f('angle', 'Creative angle', 'text', { size: 'sm' }),
    f('cta', 'CTA', 'text', { size: 'sm' }),
    f('message', 'Main message', 'textarea', { rows: 3 }),
    f('offer', 'Offer', 'textarea', { rows: 2 }),
    f('audience', 'Target audience', 'textarea', { rows: 2 }),
    f('hypothesis', 'Creative hypothesis', 'textarea', { rows: 3, tone: 'assumption' }),
    f('test_start', 'Testing start', 'date', { size: 'sm' }),
    f('test_end', 'Testing end', 'date', { size: 'sm' }),
    f('performance', 'Performance metrics', 'textarea', { rows: 4, hint: 'e.g. "Hook rate 31% · CTR 1.8% · CPL $9.40 (Mar 1–14)". Note the date range.' }),
    f('notes', 'Notes', 'textarea', { rows: 4 }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
];

export const RESEARCH_FIELDS = [
  { title: 'Competitor / market record', fields: [
    f('competitor_name', 'Competitor or topic', 'text', { required: true, size: 'sm' }),
    f('research_date', 'Research date', 'date', { size: 'sm' }),
    f('industry_id', 'Industry', 'industry', { size: 'sm' }),
    f('project_id', 'Project', 'project', { size: 'sm' }),
    f('website', 'Website', 'url', { size: 'sm' }),
    f('confidence', 'Confidence in the finding', 'select', { size: 'sm', options: CONFIDENCE }),
    f('social', 'Social profiles', 'textarea', { rows: 2, hint: 'One link per line.' }),
    f('ad_library', 'Ad Library links', 'textarea', { rows: 2, hint: 'One link per line.' }),
    f('products', 'Products or services', 'textarea', { rows: 3 }),
    f('pricing', 'Pricing', 'textarea', { rows: 3 }),
    f('offers', 'Offers', 'textarea', { rows: 3 }),
    f('angles', 'Messaging angles', 'textarea', { rows: 3 }),
    f('formats', 'Creative formats', 'textarea', { rows: 2 }),
    f('reviews', 'Customer reviews and recurring objections', 'textarea', { rows: 4 }),
    f('differentiation', 'Differentiation', 'textarea', { rows: 3 }),
    f('opportunities', 'Market opportunities', 'textarea', { rows: 3 }),
  ] },
  { title: 'Findings — keep facts and interpretations apart', fields: [
    f('observations', 'Direct observations (what I actually saw)', 'textarea', { rows: 5, tone: 'fact' }),
    f('interpretations', 'Interpretations (what I think it means)', 'textarea', { rows: 4, tone: 'assumption' }),
    f('assumptions', 'Assumptions not yet verified', 'textarea', { rows: 3, tone: 'assumption' }),
    f('notes', 'Research notes', 'textarea', { rows: 4 }),
    f('sources', 'Source URLs', 'textarea', { rows: 3, hint: 'One link per line.' }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
];

export const INSIGHT_FIELDS = [
  { title: 'Insight', fields: [
    f('title', 'Insight', 'text', { required: true, ph: 'e.g. Price-anchored hooks lower CPL for high-ticket dental' }),
    f('industry_id', 'Industry', 'industry', { size: 'sm' }),
    f('strength', 'Evidence strength', 'select', { size: 'sm', options: STRENGTH }),
    f('statement', 'The insight, in detail', 'textarea', { rows: 6, big: true }),
    f('evidence', 'Evidence behind it', 'textarea', { rows: 4, tone: 'fact' }),
    f('applies_to', 'Where it applies (and where it might not)', 'textarea', { rows: 3 }),
    f('caveats', 'Limitations and caveats', 'textarea', { rows: 3 }),
    f('tags', 'Tags', 'tags', { size: 'sm' }),
  ] },
];

export const SHARE_FIELDS = [
  { title: 'Client share', fields: [
    f('name', 'Collection name', 'text', { required: true, size: 'sm', ph: 'e.g. Dental case studies for Clinic B' }),
    f('client_email', 'Client email (their sign-in address)', 'email', { required: true, size: 'sm' }),
    f('expires_at', 'Access expires', 'date', { size: 'sm', hint: 'Leave empty for no expiry. You can revoke at any time.' }),
    f('note', 'Message shown to the client', 'textarea', { rows: 3 }),
  ] },
];

// fields that the "missing information" check looks at
export const COMPLETENESS = [
  ['p_what', 'Problem description'],
  ['d_hypothesis', 'Hypothesis'],
  ['g_what', 'What changed'],
  ['metrics_before', 'Before metrics'],
  ['metrics_after', 'After metrics', (e) => ['completed', 'inconclusive'].includes(e.status)],
  ['a_learned', 'Learning', (e) => ['completed', 'inconclusive'].includes(e.status)],
  ['conclusion', 'Conclusion status', (e) => ['completed', 'inconclusive'].includes(e.status)],
];
