import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBatch, chunk, fetchPrices, appendHistory, monthlyChange, rankMovers, buildMovers, HISTORY_DAYS, MONTH_BACK, BATCH } from '../src/sources/movers.js';

const universe = [
  { symbol: 'AAA', name: 'Alpha', sector: 'Tech' },
  { symbol: 'BBB', name: 'Beta', sector: 'Health' },
  { symbol: 'CCC', name: 'Gamma', sector: 'Energy' }
];

test('readBatch keys a multi-symbol answer by symbol', () => {
  const out = readBatch({
    AAA: { symbol: 'AAA', close: '110', previous_close: '100' },
    BBB: { symbol: 'BBB', close: '90', previous_close: '100' }
  }, ['AAA', 'BBB']);
  assert.equal(out.AAA.close, 110);
  assert.equal(out.AAA.changePct, 10);
  assert.equal(out.BBB.changePct, -10);
});

test('readBatch handles the bare object a single symbol returns', () => {
  // The usual shape trap: one symbol is not wrapped in a map.
  const out = readBatch({ symbol: 'AAA', close: '50', previous_close: '40' }, ['AAA']);
  assert.equal(out.AAA.close, 50);
  assert.equal(out.AAA.changePct, 25);
});

test('readBatch skips entries with no usable close', () => {
  const out = readBatch({ AAA: { symbol: 'AAA', close: 'n/a' }, BBB: { symbol: 'BBB', close: '10' } }, ['AAA', 'BBB']);
  assert.ok(!out.AAA);
  assert.ok(out.BBB);
});

test('readBatch leaves changePct null when there is no previous close', () => {
  const out = readBatch({ AAA: { symbol: 'AAA', close: '10' } }, ['AAA']);
  assert.equal(out.AAA.changePct, null);
});

test('chunk splits the universe into request-sized groups', () => {
  const groups = chunk(Array.from({ length: 503 }, (_, i) => `S${i}`), 100);
  assert.equal(groups.length, 6);
  assert.equal(groups[0].length, 100);
  assert.equal(groups.at(-1).length, 3);
});

test('fetchPrices refuses without a key and surfaces an HTTP error', async () => {
  await assert.rejects(() => fetchPrices(['AAA'], { key: '' }), /no API key/);
  await assert.rejects(
    // sleep is stubbed because a 429 is now waited out and retried once; the
    // assertion is about what happens when the retry fails too.
    () => fetchPrices(['AAA'], {
      key: 'k',
      sleep: async () => {},
      fetchImpl: async () => ({ ok: false, status: 429 })
    }),
    /HTTP 429/
  );
  await assert.rejects(
    () => fetchPrices(['AAA'], {
      key: 'k',
      sleep: async () => {},
      fetchImpl: async () => ({ ok: false, status: 500 })
    }),
    /HTTP 500/
  );
});

test('fetchPrices throws on a quota message delivered as HTTP 200', async () => {
  // The trap that would otherwise write a brief full of nothing.
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ code: 429, message: 'You have run out of API credits' }) });
  await assert.rejects(() => fetchPrices(['AAA'], { key: 'k', fetchImpl }), /run out of API credits/);
});

test('fetchPrices batches and merges every group', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    const syms = new URL(url).searchParams.get('symbol').split(',');
    asked.push(syms.length);
    return { ok: true, status: 200, json: async () => Object.fromEntries(syms.map((s) => [s, { symbol: s, close: '10', previous_close: '10' }])) };
  };
  const out = await fetchPrices(['A', 'B', 'C', 'D', 'E'], { key: 'k', fetchImpl, batch: 2 });
  assert.deepEqual(asked, [2, 2, 1]);
  assert.equal(Object.keys(out).length, 5);
});

test('appendHistory adds today and trims to the window', () => {
  const long = Array.from({ length: HISTORY_DAYS + 10 }, (_, i) => ({ date: `d${i}`, close: i }));
  const out = appendHistory({ AAA: long }, { AAA: { close: 999 } }, 'today');
  assert.equal(out.AAA.length, HISTORY_DAYS);
  assert.equal(out.AAA.at(-1).close, 999);
});

test('appendHistory replaces rather than duplicates a rerun of the same day', () => {
  // The workflow can be dispatched twice in a morning; that must not shift the
  // monthly window by a day.
  const h = { AAA: [{ date: 'mon', close: 1 }, { date: 'tue', close: 2 }] };
  const out = appendHistory(h, { AAA: { close: 99 } }, 'tue');
  assert.equal(out.AAA.length, 2);
  assert.equal(out.AAA.at(-1).close, 99);
});

test('appendHistory starts a history for a symbol it has not seen', () => {
  const out = appendHistory({}, { NEW: { close: 5 } }, 'd1');
  assert.deepEqual(out.NEW, [{ date: 'd1', close: 5 }]);
});

const history = (closes) => closes.map((c, i) => ({ date: `d${i}`, close: c }));

test('monthlyChange stays null until a month of mornings exists', () => {
  assert.equal(monthlyChange(history([100, 101, 102])), null);
  assert.equal(monthlyChange([]), null);
  assert.equal(monthlyChange(), null);
});

test('monthlyChange measures across the trading month once it can', () => {
  const closes = Array.from({ length: MONTH_BACK + 1 }, (_, i) => (i === 0 ? 100 : 110));
  assert.equal(monthlyChange(history(closes)), 10);
});

test('rankMovers ranks by size of move in either direction', () => {
  // A name down nine percent matters as much as one up nine percent.
  const out = rankMovers([
    { symbol: 'A', changePct: 2 }, { symbol: 'B', changePct: -9 },
    { symbol: 'C', changePct: 5 }, { symbol: 'D', changePct: null }
  ], 2);
  assert.deepEqual(out.map((r) => r.symbol), ['B', 'C']);
});

test('buildMovers ranks only index members', () => {
  const prices = {
    AAA: { close: 10, changePct: 1 },
    BBB: { close: 20, changePct: 8 },
    ZZZ: { close: 1, changePct: 650 }   // a penny warrant, outside the index
  };
  const out = buildMovers(universe, prices, {});
  assert.deepEqual(out.daily.map((r) => r.symbol), ['BBB', 'AAA']);
  assert.ok(!out.daily.some((r) => r.symbol === 'ZZZ'));
  assert.equal(out.universeSize, 3);
});

test('buildMovers names each mover and reports monthly as not ready early on', () => {
  const out = buildMovers(universe, { AAA: { close: 10, changePct: 3 } }, {});
  assert.equal(out.daily[0].name, 'Alpha');
  assert.equal(out.daily[0].sector, 'Tech');
  assert.deepEqual(out.monthly, []);
  assert.equal(out.monthlyReady, false);
});

test('buildMovers produces monthly once the history is deep enough', () => {
  const closes = Array.from({ length: MONTH_BACK + 1 }, (_, i) => (i === 0 ? 100 : 120));
  const out = buildMovers(universe, { AAA: { close: 120, changePct: 1 } }, { AAA: history(closes) });
  assert.equal(out.monthlyReady, true);
  assert.equal(out.monthly[0].changePct, 20);
});

/* ------------------------------------------- paced, partial-failure fetch -- */

const quoteBody = (syms) => Object.fromEntries(
  syms.map((s, i) => [s, { symbol: s, close: 100 + i, previous_close: 99 + i }])
);
const okRes = (syms) => ({ ok: true, status: 200, json: async () => quoteBody(syms) });

test('fetchPrices batches at the free tier burst, not at a hundred', () => {
  assert.equal(BATCH, 8, 'a batch bigger than the burst could never be paid for');
});

test('fetchPrices spends one credit per symbol from the shared pace', async () => {
  const spent = [];
  const pace = { spend: async (n) => { spent.push(n); } };
  const symbols = Array.from({ length: 20 }, (_, i) => `S${i}`);
  await fetchPrices(symbols, {
    key: 'k', pace,
    fetchImpl: async (url) => okRes(new URL(url).searchParams.get('symbol').split(','))
  });
  assert.deepEqual(spent, [8, 8, 4]);
  assert.equal(spent.reduce((a, b) => a + b, 0), symbols.length);
});

test('one bad batch costs its symbols, not the ranking', async () => {
  let n = 0;
  const symbols = Array.from({ length: 24 }, (_, i) => `S${i}`);
  const prices = await fetchPrices(symbols, {
    key: 'k',
    fetchImpl: async (url) => {
      n += 1;
      if (n === 2) throw new Error('socket hang up');
      return okRes(new URL(url).searchParams.get('symbol').split(','));
    }
  });
  assert.equal(Object.keys(prices).length, 16, 'the other two batches survive');
  assert.equal(prices.S0.close, 100);
});

test('most batches failing is a dead provider, and must not produce a ranking', async () => {
  const symbols = Array.from({ length: 40 }, (_, i) => `S${i}`);
  await assert.rejects(
    () => fetchPrices(symbols, { key: 'k', fetchImpl: async () => { throw new Error('nope'); } }),
    /quote batch: nope/
  );
});

test('a spent quota arriving as HTTP 200 still stops the run', async () => {
  const symbols = Array.from({ length: 16 }, (_, i) => `S${i}`);
  await assert.rejects(
    () => fetchPrices(symbols, {
      key: 'k',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ code: 429, message: 'out of credits' }) })
    }),
    /out of credits/
  );
});

test('fetchPrices reports progress so an hour-long round is not silent', async () => {
  const seen = [];
  const symbols = Array.from({ length: 24 }, (_, i) => `S${i}`);
  await fetchPrices(symbols, {
    key: 'k',
    onProgress: (done, total) => seen.push(`${done}/${total}`),
    fetchImpl: async (url) => okRes(new URL(url).searchParams.get('symbol').split(','))
  });
  assert.deepEqual(seen, ['1/3', '2/3', '3/3']);
});

test('a 429 is waited out and retried once, not counted as a lost batch', async () => {
  let calls = 0;
  const slept = [];
  const prices = await fetchPrices(['A', 'B'], {
    key: 'k',
    retryAfterMs: 60000,
    sleep: async (ms) => { slept.push(ms); },
    fetchImpl: async (url) => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 429 };
      return okRes(new URL(url).searchParams.get('symbol').split(','));
    }
  });
  assert.equal(calls, 2, 'retried once');
  assert.deepEqual(slept, [60000]);
  assert.equal(Object.keys(prices).length, 2, 'the batch survives the rate limit');
});

test('a 429 that persists through the retry fails that batch and no more', async () => {
  const symbols = Array.from({ length: 24 }, (_, i) => `S${i}`);
  let n = 0;
  const prices = await fetchPrices(symbols, {
    key: 'k',
    sleep: async () => {},
    fetchImpl: async (url) => {
      n += 1;
      // The first batch is limited on both its attempts; the rest are fine.
      if (n <= 2) return { ok: false, status: 429 };
      return okRes(new URL(url).searchParams.get('symbol').split(','));
    }
  });
  assert.equal(Object.keys(prices).length, 16, 'two of three batches survive');
});

/* ------------------------------------------------- daily vs minute limits -- */

const DAILY_BODY = JSON.stringify({
  code: 429,
  message: 'You have run out of API credits for the current day. 810 API credits were used with the current plan.',
  status: 'error'
});
const MINUTE_BODY = JSON.stringify({
  code: 429,
  message: 'You have run out of API credits for the current minute. 9 API credits were used.',
  status: 'error'
});
const okBody = (syms) => Object.fromEntries(syms.map((s) => [s, { close: '100', previous_close: '99' }]));

test('a spent daily allowance stops the run instead of waiting out every batch', async () => {
  let calls = 0;
  let slept = 0;
  const symbols = Array.from({ length: 80 }, (_, i) => `S${i}`);
  await assert.rejects(
    () => fetchPrices(symbols, {
      key: 'k',
      sleep: async (ms) => { slept += ms; },
      fetchImpl: async () => {
        calls += 1;
        return { ok: false, status: 429, text: async () => DAILY_BODY };
      }
    }),
    /current day/
  );
  assert.equal(calls, 1, 'it should not ask a second time once the day is spent');
  assert.equal(slept, 0, 'and it should not sleep at all');
});

test('a minute limit is still waited out and retried once', async () => {
  let calls = 0;
  let slept = 0;
  const symbols = ['A', 'B'];
  const prices = await fetchPrices(symbols, {
    key: 'k',
    sleep: async (ms) => { slept += ms; },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 429, text: async () => MINUTE_BODY };
      return { ok: true, status: 200, json: async () => okBody(symbols) };
    }
  });
  assert.equal(calls, 2, 'one refusal, one retry');
  assert.equal(slept, 60000, 'it waited the minute out');
  assert.deepEqual(Object.keys(prices).sort(), ['A', 'B']);
});

test('the daily-limit message reaches the build log in the provider\'s own words', async () => {
  await assert.rejects(
    () => fetchPrices(['A'], {
      key: 'k',
      sleep: async () => {},
      fetchImpl: async () => ({ ok: false, status: 429, text: async () => DAILY_BODY })
    }),
    (err) => {
      assert.match(err.message, /quote batch/);
      assert.match(err.message, /run out of API credits for the current day/);
      assert.ok(!/\{|"code"/.test(err.message), 'the raw JSON should not be dumped into the log');
      return true;
    }
  );
});
