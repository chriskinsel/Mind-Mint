// The biggest daily and monthly movers inside the S&P 500.
//
// Why this is built the way it is. Ranking the top five movers "in SPY or QQQ"
// means knowing today's and this month's change for all five hundred members,
// and the obvious shortcuts do not work:
//
//   - A market-wide gainers feed is free but useless here. Alpha Vantage's top
//     gainers on a normal day are sub-dollar warrants up 650%; intersect that
//     with the S&P 500 and you get an empty list most mornings.
//   - Asking a provider for a month of history for five hundred symbols is
//     five hundred requests every morning, which no free tier allows.
//
// One round of current prices for the whole index is still five hundred odd
// credits, which the free tier allows per day but meters at eight a minute, so
// the round takes about an hour. That is why it is paced rather than batched
// large, and why the build runs well before anyone is awake.
//
// So the build keeps its own price history. Each morning it fetches one round
// of current prices, appends them, and computes the monthly change from what it
// already has. The daily change comes from the provider, which knows the real
// previous close including splits; the monthly change comes from the history
// file, and reads null until enough mornings have accumulated. A null is
// honest. A figure computed from four days of history and labelled "this
// month" would not be.

export const HISTORY_DAYS = 40;      // a little over a trading month, with slack
export const MONTH_BACK = 21;        // trading days in a month
// Symbols per request. Capped by the free tier's burst, not by the endpoint:
// each symbol costs a credit and only eight are available at once, so a batch
// of a hundred could never be paid for.
export const BATCH = 8;

// Twelve Data takes a comma-separated list and answers with an object keyed by
// symbol; a single symbol comes back bare, which is the usual shape trap.
export function readBatch(body, symbols) {
  const out = {};
  const one = (v, fallback) => {
    if (!v || typeof v !== 'object') return;
    const symbol = (v.symbol || fallback || '').toUpperCase();
    const close = Number(v.close ?? v.price);
    const prev = Number(v.previous_close);
    if (!symbol || !Number.isFinite(close)) return;
    out[symbol] = {
      close,
      // percent_change is given, but deriving it from the two closes agrees
      // with it and survives the field being absent.
      changePct: Number.isFinite(prev) && prev !== 0
        ? Number((((close - prev) / prev) * 100).toFixed(2))
        : null
    };
  };
  // Decide the shape from the answer, not from how many symbols were asked
  // for. Keying off the request count dropped the quote whenever a provider
  // returned a map for a single symbol, and would drop all of them if one ever
  // returned a bare object for many.
  const bare = body && typeof body === 'object'
    && (body.close !== undefined || body.price !== undefined);
  if (bare) one(body, symbols[0]);
  else for (const [k, v] of Object.entries(body ?? {})) one(v, k);
  return out;
}

export function chunk(list, size = BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// A batch that fails costs its symbols, not the ranking: five hundred names
// are being fetched over an hour and one bad minute in the middle should not
// throw the other four hundred away. Whatever came back is ranked, and
// buildMovers only ever ranks what it has.
// A refusal that will still be a refusal in an hour, as distinct from one that
// clears on the next minute boundary.
export class DailyLimit extends Error {
  constructor(message) { super(message); this.name = 'DailyLimit'; }
}

const firstSentence = (text = '') => {
  const m = String(text).replace(/\s+/g, ' ').match(/"message"\s*:\s*"([^"]+)"/);
  return (m ? m[1] : String(text)).slice(0, 140).trim();
};

export async function fetchPrices(symbols, {
  key, fetchImpl = fetch, batch = BATCH, pace, onProgress,
  retryAfterMs = 60000, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
} = {}) {
  if (!key) throw new Error('no API key for movers');
  const prices = {};
  const groups = chunk(symbols, batch);
  let failed = 0;
  for (const [i, group] of groups.entries()) {
    if (pace) await pace.spend(group.length);
    const url = `https://api.twelvedata.com/quote?symbol=${group.join(',')}&apikey=${encodeURIComponent(key)}`;
    try {
      let res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
      // 429 means the provider's own minute counter disagrees with the pacer —
      // a clock drift, a retry earlier in the run, or another process on the
      // same account. One wait and one retry costs a minute of an hour-long
      // round and saves the batch. The credits are not spent again: the pacer
      // has already accounted for them.
      if (res.status === 429) {
        // Two different refusals arrive as 429 and only one is worth waiting
        // out. A minute limit clears in a minute. A spent daily allowance does
        // not clear until tomorrow, and with roughly sixty batches to go the
        // old code would have waited a minute and retried on every one of
        // them — half an hour of sleeping to reach a fallback it could have
        // taken immediately. The provider says which in the body.
        const said = typeof res.text === 'function'
          ? await res.text().catch(() => '')
          : '';
        if (/\bdaily\b|per day|current day|run out of API credits for the (?:current )?day/i.test(said)) {
          throw new DailyLimit(firstSentence(said) || 'daily API credit limit reached');
        }
        console.warn(`  movers: rate limited on batch ${i + 1}, waiting ${Math.round(retryAfterMs / 1000)}s`);
        await sleep(retryAfterMs);
        res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      // A quota message arrives as HTTP 200 with a code field, the same trap
      // Alpha Vantage sets. Without this the brief fills with nothing.
      if (body?.code && body.code !== 200) throw new Error(String(body.message).slice(0, 120));
      Object.assign(prices, readBatch(body, group));
    } catch (err) {
      // Nothing is gained by asking the remaining batches: the allowance is
      // gone until tomorrow. Out immediately, so the build falls back to
      // sample prices now rather than in half an hour.
      if (err instanceof DailyLimit) throw new Error(`quote batch: ${err.message}`);
      failed += 1;
      // Half the batches failing is a spent quota or a dead provider, not a
      // bad minute, and a ranking drawn from the remainder would be a lie.
      if (failed > groups.length / 2) throw new Error(`quote batch: ${err.message}`);
      console.warn(`  movers: batch ${i + 1}/${groups.length} failed — ${err.message}`);
    }
    onProgress?.(i + 1, groups.length);
  }
  if (!Object.keys(prices).length) throw new Error('no prices returned');
  return prices;
}

// History is { symbol: [{ date, close }, ...] }, oldest first, trimmed.
export function appendHistory(history = {}, prices = {}, date) {
  const out = {};
  for (const [symbol, p] of Object.entries(prices)) {
    const past = (history[symbol] ?? []).filter((e) => e.date !== date);
    out[symbol] = [...past, { date, close: p.close }].slice(-HISTORY_DAYS);
  }
  return out;
}

export function monthlyChange(entries = []) {
  if (entries.length < MONTH_BACK + 1) return null;   // not enough mornings yet
  const last = entries[entries.length - 1].close;
  const prior = entries[entries.length - 1 - MONTH_BACK].close;
  if (!prior) return null;
  return Number((((last - prior) / prior) * 100).toFixed(2));
}

const byAbs = (a, b) => Math.abs(b.changePct) - Math.abs(a.changePct);

// Biggest movers in either direction, not just gainers: a holding down nine
// percent is the one worth knowing about.
export function rankMovers(rows, count = 5) {
  return rows.filter((r) => Number.isFinite(r.changePct)).sort(byAbs).slice(0, count);
}

export function buildMovers(universe, prices, history, { count = 5 } = {}) {
  const named = new Map(universe.map((u) => [u.symbol, u]));
  const daily = [];
  const monthly = [];
  for (const [symbol, p] of Object.entries(prices)) {
    const meta = named.get(symbol);
    if (!meta) continue;                       // outside the index, so not eligible
    const base = { symbol, name: meta.name, sector: meta.sector, last: p.close };
    if (Number.isFinite(p.changePct)) daily.push({ ...base, changePct: p.changePct });
    const month = monthlyChange(history[symbol]);
    if (Number.isFinite(month)) monthly.push({ ...base, changePct: month });
  }
  return {
    daily: rankMovers(daily, count),
    monthly: rankMovers(monthly, count),
    // Says plainly why a list is empty, rather than leaving a blank section.
    monthlyReady: monthly.length > 0,
    universeSize: named.size,
    priced: Object.keys(prices).length
  };
}

export async function fetchMovers(universe, history, opts = {}) {
  const symbols = universe.map((u) => u.symbol);
  const prices = await fetchPrices(symbols, opts);
  return { ...buildMovers(universe, prices, history, opts), prices };
}
