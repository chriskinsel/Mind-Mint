import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, changeOver, thin, shapeTrend, fetchSeries, fetchMany, fetchEcon } from '../src/sources/fred.js';

const csv = (rows) => 'observation_date,X\n' + rows.map((r) => r.join(',')).join('\n');
const fakeFetch = (body, ok = true, status = 200) => async () => ({ ok, status, text: async () => body });

test('parseCsv reads dated observations', () => {
  const out = parseCsv(csv([['2026-01-01', '1.5'], ['2026-01-02', '1.7']]));
  assert.deepEqual(out, [{ date: '2026-01-01', value: 1.5 }, { date: '2026-01-02', value: 1.7 }]);
});

test('parseCsv drops missing observations rather than reading them as zero', () => {
  // FRED writes a holiday or an unpublished month as '.'. Treating that as 0
  // would invert the shape of a spread.
  const out = parseCsv(csv([['2026-01-01', '1.5'], ['2026-01-02', '.'], ['2026-01-03', '1.7']]));
  assert.equal(out.length, 2);
  assert.ok(!out.some((p) => p.value === 0));
});

test('parseCsv ignores the header and any non-date line', () => {
  assert.deepEqual(parseCsv('observation_date,X\nnonsense\n2026-01-01,2'), [{ date: '2026-01-01', value: 2 }]);
});

test('parseCsv returns nothing for empty input', () => {
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv(), []);
});

test('changeOver measures against the point n back', () => {
  const pts = [10, 11, 12, 13, 14].map((v, i) => ({ date: `2026-01-0${i + 1}`, value: v }));
  const m = changeOver(pts, 4);
  assert.equal(m.last, 14);
  assert.equal(m.change, 4);
  assert.equal(m.changePct, 40);
  assert.equal(m.at, '2026-01-05');
});

test('changeOver clamps to the start when asked for more history than exists', () => {
  const pts = [{ date: 'a', value: 5 }, { date: 'b', value: 6 }];
  assert.equal(changeOver(pts, 500).change, 1);
});

test('changeOver declines a single point and a zero base', () => {
  assert.equal(changeOver([{ date: 'a', value: 1 }], 5), null);
  assert.equal(changeOver([{ date: 'a', value: 0 }, { date: 'b', value: 3 }], 1), null);
});

test('changeOver reports a negative move', () => {
  const m = changeOver([{ date: 'a', value: 8 }, { date: 'b', value: 6 }], 1);
  assert.equal(m.change, -2);
  assert.equal(m.changePct, -25);
});

test('thin keeps the endpoints and the requested count', () => {
  const pts = Array.from({ length: 1000 }, (_, i) => ({ value: i }));
  const out = thin(pts, 24);
  assert.equal(out.length, 24);
  assert.equal(out[0], 0);
  assert.equal(out.at(-1), 999);
});

test('thin passes a short series through untouched', () => {
  assert.deepEqual(thin([{ value: 1 }, { value: 2 }], 24), [1, 2]);
});

const def = { id: 't', series: 'X', title: 'T', label: 'L', unit: '%', decimals: 2, lookback: 2 };
const series = (n) => Array.from({ length: n }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, value: i }));

test('shapeTrend charts only the window the reading describes', () => {
  // A chart covering sixty years under a sentence about twelve months is a
  // chart that disagrees with its own caption.
  const out = shapeTrend({ ...def, lookback: 3, window: 6 }, series(100));
  assert.ok(out.series.points.length <= 6);
  assert.equal(out.series.points.at(-1), 99);
});

test('shapeTrend reports direction from the data, never from the config', () => {
  const rising = shapeTrend(def, series(10));
  assert.equal(rising.reading.direction, 'up');
  const falling = shapeTrend(def, series(10).map((p, i, a) => ({ ...p, value: a.length - i })));
  assert.equal(falling.reading.direction, 'down');
});

test('shapeTrend calls an unchanged series flat', () => {
  const flat = shapeTrend(def, Array.from({ length: 5 }, (_, i) => ({ date: `d${i}`, value: 7 })));
  assert.equal(flat.reading.direction, 'flat');
});

test('shapeTrend applies scale and suffix to the printed value', () => {
  const out = shapeTrend({ ...def, scale: 1e-6, decimals: 2, suffix: 'M', unit: '' },
    [{ date: 'a', value: 3_000_000 }, { date: 'b', value: 3_490_000 }]);
  assert.equal(out.reading.value, '3.49M');
});

test('shapeTrend carries the written framing through unchanged', () => {
  const out = shapeTrend({ ...def, summary: 'S', whyItMatters: 'W', tags: ['x'] }, series(5));
  assert.equal(out.summary, 'S');
  assert.equal(out.whyItMatters, 'W');
  assert.deepEqual(out.tags, ['x']);
  assert.equal(out.source, 'FRED series X');
});

test('fetchSeries sends a User-Agent, because FRED drops the ones it dislikes', async () => {
  let seen = null;
  const f = async (_u, opts) => { seen = opts; return { ok: true, status: 200, text: async () => csv([['2026-01-01', '1']]) }; };
  await fetchSeries('X', { fetchImpl: f });
  assert.match(seen.headers['User-Agent'], /MindMint/);
  assert.match(seen.headers['User-Agent'], /https?:\/\//);
});

test('fetchSeries throws on an HTTP error and on an empty series', async () => {
  await assert.rejects(() => fetchSeries('X', { fetchImpl: fakeFetch('', false, 503) }), /HTTP 503/);
  await assert.rejects(() => fetchSeries('X', { fetchImpl: fakeFetch('observation_date,X\n') }), /no observations/);
});

test('fetchMany loses only the series that failed', async () => {
  const f = async (url) => url.includes('BAD')
    ? { ok: false, status: 500, text: async () => '' }
    : { ok: true, status: 200, text: async () => csv([['2026-01-01', '2']]) };
  const out = await fetchMany(['GOOD', 'BAD'], { fetchImpl: f });
  assert.ok(out.GOOD);
  assert.ok(!out.BAD);
});

test('fetchMany throws when every series fails, so the section can fall back', async () => {
  await assert.rejects(() => fetchMany(['A', 'B'], { fetchImpl: fakeFetch('', false, 500) }), /every FRED series failed/);
});

test('fetchEcon fetches each series once and returns the raw data too', async () => {
  // Trends and the Challenge number share series; asking twice would be waste.
  const asked = [];
  const f = async (url) => { asked.push(url); return { ok: true, status: 200, text: async () => csv([['2026-01-01', '1'], ['2026-01-02', '2']]) }; };
  const out = await fetchEcon([{ ...def, series: 'A' }, { ...def, series: 'B' }], ['A', 'C'], { fetchImpl: f });
  assert.equal(asked.length, 3, 'A asked for twice');
  assert.equal(out.trends.length, 2);
  assert.ok(out.series.A && out.series.C);
});

test('fetchEcon refuses an empty definition list', async () => {
  await assert.rejects(() => fetchEcon([], [], { fetchImpl: fakeFetch(csv([['2026-01-01', '1']])) }), /no trends defined/);
});

test('a trend carries its plain-English line through to the page', () => {
  const def = {
    id: 'mortgage', series: 'MORTGAGE30US', title: 'The 30-year mortgage rate',
    plainly: 'Each point adds about $200 a month to a $300,000 loan.',
    label: 'l', unit: '%', decimals: 2, lookback: 52, summary: 's', whyItMatters: 'w'
  };
  const obs = Array.from({ length: 120 }, (_, i) => ({ date: `2026-${String((i % 12) + 1).padStart(2, '0')}-01`, value: 6 + i / 100 }));
  const t = shapeTrend(def, obs);
  assert.equal(t.plainly, def.plainly);
});

test('a trend with no plain-English line says null rather than undefined', () => {
  const def = { id: 'x', series: 'X', title: 'T', label: 'l', unit: '%', decimals: 2, lookback: 12, summary: 's', whyItMatters: 'w' };
  const obs = Array.from({ length: 40 }, (_, i) => ({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, value: 1 + i / 50 }));
  const t = shapeTrend(def, obs);
  assert.equal(t.plainly, null);
});
