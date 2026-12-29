import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeQuote, alphaVantageDaily, finnhubDaily, fetchQuotes, twelveDataDaily } from '../src/sources/quotes.js';

// Closes are newest-first everywhere in this module. 40 sessions walking
// steadily up from 100, so every derived figure is checkable by hand.
const rising = Array.from({ length: 40 }, (_, i) => 140 - i);   // [140,139,...,101]

test('the day move compares the last two closes', () => {
  const q = shapeQuote('TEST', 'Test Co', rising);
  assert.equal(q.last, 140);
  assert.equal(q.change, 1);
  assert.equal(q.changePct, 0.72);           // 1/139
});

test('the month move looks about a month of sessions back, not a month of days', () => {
  const q = shapeQuote('TEST', 'Test Co', rising);
  // 21 sessions back from 140 is 119.
  assert.equal(q.monthPct, Number((((140 - 119) / 119) * 100).toFixed(2)));
});

test('the sparkline runs oldest to newest and ends on the current price', () => {
  const q = shapeQuote('TEST', 'Test Co', rising);
  assert.ok(q.spark.length <= 20, `expected at most 20 points, got ${q.spark.length}`);
  assert.equal(q.spark[q.spark.length - 1], 140, 'must end on the last close');
  assert.ok(q.spark[0] < q.spark[q.spark.length - 1], 'must run oldest-first');
});

test('a short history degrades instead of producing NaN', () => {
  const q = shapeQuote('NEW', 'Newly listed', [50, 48, 47]);
  assert.equal(q.last, 50);
  assert.ok(Number.isFinite(q.monthPct), 'monthPct must be a number');
  assert.ok(Number.isFinite(q.changePct));
  assert.ok(q.spark.length >= 1);
});

test('a single close does not divide by a missing previous one', () => {
  const q = shapeQuote('IPO', 'First day', [25]);
  assert.equal(q.changePct, 0);
  assert.equal(q.monthPct, 0);
});

test('no price history is an error, not a silent empty row', () => {
  assert.throws(() => shapeQuote('GONE', 'Delisted', []), /no price history/);
});

test('falls back to the symbol when no name is configured', () => {
  assert.equal(shapeQuote('ZZZ', undefined, [10, 9]).name, 'ZZZ');
});

/* The failure that matters -------------------------------------------- *
 * Alpha Vantage answers HTTP 200 with a note when it refuses a call — out
 * of quota, bad key, demo key. Checking res.ok alone would write a brief
 * full of nothing and call it a success.                                 */

const reply = (body) => async () => ({ ok: true, status: 200, json: async () => body });

test('a 200 carrying a quota note is treated as a failure', async () => {
  await assert.rejects(
    () => alphaVantageDaily('IBM', 'k', reply({ Note: 'Thank you for using Alpha Vantage! Our standard API call frequency is 25 requests per day.' })),
    /25 requests per day/
  );
});

test('a 200 carrying an API-key complaint is treated as a failure', async () => {
  await assert.rejects(
    () => alphaVantageDaily('IBM', 'demo', reply({ Information: 'The **demo** API key is for demo purposes only.' })),
    /demo/
  );
});

test('a 200 with no series at all is a failure', async () => {
  await assert.rejects(() => alphaVantageDaily('IBM', 'k', reply({})), /no daily series/);
});

test('Alpha Vantage closes come back newest-first', async () => {
  const body = { 'Time Series (Daily)': {
    '2026-12-22': { '4. close': '100.00' },
    '2026-12-24': { '4. close': '102.00' },
    '2026-12-23': { '4. close': '101.00' }
  }};
  const closes = await alphaVantageDaily('IBM', 'k', reply(body));
  assert.deepEqual(closes, [102, 101, 100]);
});

test('Finnhub candles are reversed into newest-first', async () => {
  const closes = await finnhubDaily('AAPL', 'k', reply({ s: 'ok', c: [100, 101, 102] }));
  assert.deepEqual(closes, [102, 101, 100]);
});

test('a Finnhub no_data reply is an error', async () => {
  await assert.rejects(() => finnhubDaily('AAPL', 'k', reply({ s: 'no_data', c: [] })), /no_data/);
});

test('an unknown provider fails loudly before any network call', async () => {
  await assert.rejects(
    () => fetchQuotes([{ symbol: 'X' }], { provider: 'nope', key: 'k' }),
    /unknown quote provider/
  );
});

test('a missing key fails before any network call', async () => {
  await assert.rejects(
    () => fetchQuotes([{ symbol: 'X' }], { provider: 'finnhub' }),
    /no API key/
  );
});

test('config notes and triggers survive the fetch', async () => {
  const rows = await fetchQuotes(
    [{ symbol: 'AAPL', name: 'Apple', note: 'Services margin.', trigger: 'Under 30x' }],
    { provider: 'finnhub', key: 'k', fetchImpl: reply({ s: 'ok', c: [98, 99, 100] }) }
  );
  assert.equal(rows[0].note, 'Services margin.');
  assert.equal(rows[0].trigger, 'Under 30x');
  assert.equal(rows[0].name, 'Apple');
});

/* ------------------------------------------------------ twelve data -- */

const tdOk = (closes) => async () => ({
  ok: true,
  status: 200,
  json: async () => ({
    meta: { symbol: 'AAPL' },
    status: 'ok',
    values: closes.map((c, i) => ({ datetime: `2026-12-${28 - i}`, close: String(c) }))
  })
});

test('twelveDataDaily returns closes newest-first and asks for them that way', async () => {
  let seen;
  const closes = await twelveDataDaily('AAPL', 'k', async (url) => {
    seen = url;
    return (await tdOk([231.4, 230.1, 228.9])());
  });
  assert.deepEqual(closes, [231.4, 230.1, 228.9]);
  assert.match(seen, /order=desc/);
  assert.match(seen, /interval=1day/);
  assert.match(seen, /symbol=AAPL/);
  assert.match(seen, /apikey=k/);
});

test('twelveDataDaily throws on a spent quota, which arrives as HTTP 200', async () => {
  const quota = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ code: 429, message: 'You have run out of API credits', status: 'error' })
  });
  await assert.rejects(() => twelveDataDaily('AAPL', 'k', quota), /run out of API credits/);
});

test('twelveDataDaily throws on an empty or unusable series', async () => {
  const empty = async () => ({ ok: true, status: 200, json: async () => ({ status: 'ok', values: [] }) });
  await assert.rejects(() => twelveDataDaily('AAPL', 'k', empty), /no daily series/);

  const junk = async () => ({
    ok: true, status: 200,
    json: async () => ({ status: 'ok', values: [{ close: 'n/a' }, { close: null }] })
  });
  await assert.rejects(() => twelveDataDaily('AAPL', 'k', junk), /no usable closes/);
});

test('twelveDataDaily surfaces a transport failure', async () => {
  const dead = async () => ({ ok: false, status: 500 });
  await assert.rejects(() => twelveDataDaily('AAPL', 'k', dead), /HTTP 500/);
});

test('fetchQuotes drives the twelvedata adapter end to end', async () => {
  const rows = await fetchQuotes([{ symbol: 'AAPL', note: 'Apple.' }], {
    provider: 'twelvedata',
    key: 'k',
    fetchImpl: tdOk(Array.from({ length: 30 }, (_, i) => 200 - i))
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].symbol, 'AAPL');
  assert.equal(rows[0].last, 200);
  assert.equal(rows[0].note, 'Apple.');
  assert.ok(rows[0].spark.length > 1);
  assert.ok(rows[0].monthPct > 0, 'a rising series must read as a gain');
});
