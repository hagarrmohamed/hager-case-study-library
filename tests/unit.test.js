// deno test tests/unit.test.js
import { assert, assertEquals, assertAlmostEquals, assertThrows } from 'jsr:@std/assert@1';
import { compareRow, compareAll, presetRow, absLabel, pctLabel, hasBefore, hasAfter } from '../assets/js/core/metrics.js';
import { scanSensitive, namesFromProject } from '../assets/js/core/sensitive.js';
import { makeZip, readZip, crc32 } from '../assets/js/core/zip.js';
import { matches, snippet } from '../assets/js/core/search.js';
import { flatten, unflatten } from '../assets/js/core/schema.js';
import { parseNum, daysBetween, slugify } from '../assets/js/core/util.js';
import { buildSnapshot, initVersionData, snapshotText } from '../assets/js/core/publish.js';
import { validateBackup } from '../assets/js/core/backup.js';
import { missingInfo, isSuccessful, isFailed, needsFollowUp } from '../assets/js/core/derive.js';

const row = (key, before, after) => ({ ...presetRow(key), before, after });

Deno.test('parseNum accepts formatted input and rejects junk', () => {
  assertEquals(parseNum('1,234.5'), 1234.5);
  assertEquals(parseNum('$12'), 12);
  assertEquals(parseNum('3.4%'), 3.4);
  assertEquals(parseNum('2.1x'), 2.1);
  assertEquals(parseNum(''), null);
  assertEquals(parseNum('n/a'), null);
  assertEquals(parseNum('12abc'), null);
  assertEquals(parseNum(0), 0);
});

Deno.test('cost metric going down is an improvement, with correct % and absolute change', () => {
  const c = compareRow(row('cpl', '20', '15'));
  assertEquals(c.abs, -5);
  assertAlmostEquals(c.pct, -25);
  assertEquals(c.verdict, 'improved');
  assertEquals(pctLabel(c.pct), '−25%');
});

Deno.test('rate metric up is improvement; percentage-point label for % units', () => {
  const c = compareRow(row('ctr', '1.2', '1.8'));
  assertEquals(c.verdict, 'improved');
  assertAlmostEquals(c.pct, 50);
  assertEquals(absLabel({ ...c, row: row('ctr') }), '+0.6 pp');
});

Deno.test('zero baseline: no % change is invented', () => {
  const c = compareRow(row('purchases', '0', '7'));
  assertEquals(c.pct, null);
  assertEquals(c.abs, 7);
  assert(/Baseline is 0/.test(c.note));
});

Deno.test('missing values: never compared, never invented', () => {
  assertEquals(compareRow(row('cpa', '', '10')).comparable, false);
  assertEquals(compareRow(row('cpa', '10', '')).comparable, false);
  assertEquals(compareRow(row('cpa', '10', '')).verdict, null);
  assertEquals(compareRow(row('cpa', 'abc', '10')).comparable, false);
});

Deno.test('neutral metrics are not judged better/worse', () => {
  assertEquals(compareRow(row('spend', '100', '150')).verdict, 'changed');
  assertEquals(compareRow(row('spend', '100', '100')).verdict, 'same');
});

Deno.test('volume metrics over different-length periods get per-day figures', () => {
  const periods = { before: { start: '2026-01-01', end: '2026-01-10' }, after: { start: '2026-01-11', end: '2026-01-15' } };
  const c = compareRow(row('leads', '100', '60'), periods);
  assertEquals(c.perDay.bd, 10);
  assertEquals(c.perDay.ad, 5);
  assertAlmostEquals(c.perDay.pct, 20); // 10/day -> 12/day
  assert(/Periods differ/.test(c.note));
  // ratio metrics are not normalised
  assertEquals(compareRow(row('cpl', '10', '8'), periods).perDay, null);
  assertEquals(daysBetween('2026-01-01', '2026-01-01'), 1);
  assertEquals(daysBetween('2026-01-05', '2026-01-01'), null);
});

Deno.test('compareAll + has* helpers', () => {
  const m = { rows: [row('cpl', '10', ''), row('ctr', '', '')] };
  assertEquals(compareAll(m).length, 2);
  assert(hasBefore(m));
  assert(!hasAfter(m));
});

Deno.test('sensitive scan flags ids, emails, money, links and protected names', () => {
  const found = scanSensitive([
    { where: 'Summary', text: 'Account act_123456789 for Smile Clinic spent $4,200; contact dr@smileclinic.com, see https://smileclinic.com/offer' },
    { where: 'Notes', text: 'Pixel 123456789012345 fired' },
  ], { names: namesFromProject({ name: 'Smile Clinic', website: 'https://www.smileclinic.com' }) });
  const types = new Set(found.map((f) => f.type));
  for (const t of ['Ad account / business ID', 'Email address', 'Financial figure', 'Link (could identify a client)', 'Client / project name', 'Long numeric ID (account, pixel or campaign ID?)']) {
    assert(types.has(t), `missing ${t}`);
  }
  assertEquals(scanSensitive([{ where: 'x', text: 'CPL improved by about a quarter after the hook change.' }]).length, 0);
});

Deno.test('zip round trip with checksum', async () => {
  const bin = new Uint8Array([0, 1, 2, 250, 255]);
  const blob = makeZip([{ name: 'backup.json', data: '{"a":1}' }, { name: 'files/private-files/x/ä.png', data: bin }]);
  const map = readZip(await blob.arrayBuffer());
  assertEquals(new TextDecoder().decode(map.get('backup.json')), '{"a":1}');
  assertEquals([...map.get('files/private-files/x/ä.png')], [...bin]);
  assertEquals(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bad = new Uint8Array(await blob.arrayBuffer());
  bad[30 + 'backup.json'.length + 2] ^= 0xff; // corrupt a byte of the first file's data
  assertThrows(() => readZip(bad.buffer));
});

Deno.test('search requires every token, ignores case and accents', () => {
  const r = { title: 'Hook test', g_what: 'Changed the Créative angle to price-anchored' };
  assert(matches(r, 'creative PRICE'));
  assert(!matches(r, 'creative retargeting'));
  assert(snippet('a '.repeat(200) + 'needle here', 'needle').includes('needle'));
});

Deno.test('schema flatten/unflatten keeps columns and data apart; empty dates become null', () => {
  const rec = { id: 'x', title: 'T', industry_id: 'i', experiment_start: '', p_what: 'long text', metrics: { rows: [] }, _tmp: 1, created_at: 'c' };
  const row = unflatten('experiments', rec);
  assertEquals(row.title, 'T');
  assertEquals(row.experiment_start, null);
  assertEquals(row.data.p_what, 'long text');
  assert(!('_tmp' in row.data) && !('created_at' in row) && !('title' in row.data));
  assertEquals(flatten('experiments', { ...row, created_at: 'c' }).p_what, 'long text');
  assertEquals(slugify('Ünïcode Hook — Test!'), 'unicode-hook-test');
});

// minimal in-memory store for snapshot tests
function fakeStore(data) {
  return {
    get: (t, id) => (data[t] || []).find((r) => r.id === id) || null,
    all: (t) => data[t] || [],
    attachments: (t, id) => (data.attachments || []).filter((a) => a.experiment_id === id),
  };
}

Deno.test('public snapshot contains ONLY ticked items; internal edits never leak', () => {
  const exp = { id: 'e1', title: 'Internal title', industry_id: 'i1', p_what: 'SECRET internal problem', d_hypothesis: 'Price anchoring lowers CPL', a_learned: 'learned', updated_at: 't',
    metrics: { rows: [row('cpl', '20', '15'), row('spend', '1000', '1200')] } };
  const store = fakeStore({ industries: [{ id: 'i1', name: 'Dental' }], change_log: [{ id: 'c1', experiment_id: 'e1', description: 'private change' }],
    attachments: [{ id: 'a1', experiment_id: 'e1', kind: 'file', mime_type: 'image/png', file_name: 'x.png', section: 'before' }, { id: 'a2', experiment_id: 'e1', kind: 'file', mime_type: 'image/png', file_name: 'y.png', section: 'after' }] });
  const d = initVersionData('experiment', exp, store);
  // nothing ticked yet -> nothing included
  let snap = buildSnapshot({ id: 'v1234567', kind: 'experiment', audience: 'public', title: 'Public', ...d }, exp, store);
  assertEquals(snap.row.content.sections.length, 0);
  assertEquals(snap.media.length, 0);
  assertEquals(snap.row.content.metrics, null);
  // tick hypothesis, one metric, one image
  d.fields.d_hypothesis.on = true;
  d.metrics.on = true; d.metrics.rows[exp.metrics.rows[0].id] = true;
  d.media = { a2: { on: true, caption: 'After' } };
  exp.d_hypothesis = 'EDITED internally later';
  snap = buildSnapshot({ id: 'v1234567', kind: 'experiment', audience: 'public', title: 'Public', ...d }, exp, store);
  const text = JSON.stringify(snap);
  assert(!text.includes('SECRET'), 'unticked field leaked');
  assert(!text.includes('EDITED internally'), 'internal edit leaked into public copy');
  assert(!text.includes('private change'));
  assert(text.includes('Price anchoring lowers CPL'));
  assertEquals(snap.row.content.metrics.rows.map((r) => r.label), ['Cost per lead / conversation']);
  assertEquals(snap.media.map((m) => [m.attachment_id, m.side]), [['a2', 'after']]);
  assertEquals(snap.row.title, 'Public');
  assert(snapshotText(snap).some((x) => x.text.includes('Price anchoring')));
});

Deno.test('backup validation rejects foreign files and plans skips without overwriting', () => {
  const store = fakeStore({ industries: [{ id: '11111111-1111-4111-8111-111111111111' }] });
  assert(validateBackup({ hello: 1 }, store).errors.length > 0);
  const v = validateBackup({ format: 'hcsl-backup', version: 1, tables: {
    industries: [{ id: '11111111-1111-4111-8111-111111111111', name: 'A' }, { id: '22222222-2222-4222-8222-222222222222', name: 'B' }, { id: 'nope' }],
    experiments: [{ id: '33333333-3333-4333-8333-333333333333', industry_id: '22222222-2222-4222-8222-222222222222' }, { id: '44444444-4444-4444-8444-444444444444', industry_id: '99999999-9999-4999-8999-999999999999' }],
    case_study_versions: [{ id: '55555555-5555-4555-8555-555555555555', status: 'published' }],
  } }, store);
  assertEquals(v.errors, []);
  assertEquals(v.plan.industries, { add: 1, skip: 1, invalid: 1 });
  assertEquals(v.plan.experiments, { add: 1, skip: 0, invalid: 1 });
  assert(v.warnings.some((w) => /imported as drafts/.test(w)));
});

Deno.test('derived dashboard facts', () => {
  assert(isSuccessful({ conclusion: 'partially' }));
  assert(isFailed({ conclusion: 'more_data' }));
  assert(isFailed({ status: 'inconclusive' }));
  assert(needsFollowUp({ follow_up_date: '2026-01-01', k_final: '' }));
  assert(!needsFollowUp({ follow_up_date: '2026-01-01', k_final: 'done' }));
  assertEquals(missingInfo({ status: 'draft' }), ['Problem description', 'Hypothesis', 'What changed', 'Before metrics']);
  assert(missingInfo({ status: 'completed' }).includes('Conclusion status'));
});
