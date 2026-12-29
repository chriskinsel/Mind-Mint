// Quotes.
//
// The provider is an adapter, not the architecture. Everything below the
// adapter line turns one provider's reply into the shape brief.json already
// uses, so changing provider touches one function and nothing else. That
// matters more than usual here: the first provider considered for this file
// (Stooq) turned out to be four days from shutting down.
//
// One daily series per symbol is enough for every figure the page shows —
// last close, the day's move, the month's move, and the sparkline — so the
// call budget is one request per symbol per build, not four.

const MONTH_TRADING_DAYS = 21;   // roughly a calendar month of sessions
const SPARK_POINTS = 20;

/* ---------------------------------------------------------------- shape -- */

// `closes` is newest-first: [today, yesterday, ...].
export function shapeQuote(symbol, name, closes) {
  if (!closes?.length) throw new Error(`${symbol}: no price history`);

  const last = closes[0];
  const prev = closes[1] ?? last;
  const monthAgo = closes[Math.min(MONTH_TRADING_DAYS, closes.length - 1)] ?? last;

  const pct = (from, to) => (from ? Number((((to - from) / from) * 100).toFixed(2)) : 0);

  // Oldest-first, evenly sampled across the month so the line matches the
  // month figure printed beside it.
  const window = closes.slice(0, MONTH_TRADING_DAYS + 1).reverse();
  const step = Math.max(1, Math.floor(window.length / SPARK_POINTS));
  const spark = window.filter((_, i) => i % step === 0).slice(-SPARK_POINTS);
  if (spark[spark.length - 1] !== last) spark.push(last);

  return {
    symbol,
    name: name || symbol,
    last: Number(last.toFixed(2)),
    change: Number((last - prev).toFixed(2)),
    changePct: pct(prev, last),
    monthPct: pct(monthAgo, last),
    spark: spark.map((n) => Number(n.toFixed(2)))
  };
}

/* ------------------------------------------------------------- adapters -- */

const ALPHA = 'https://www.alphavantage.co/query';

// Alpha Vantage returns a note instead of an HTTP error when you run out of
// calls, so a bare res.ok check would silently write a brief full of nothing.
function alphaGuard(body, symbol) {
  const complaint = body?.Note || body?.Information || body?.['Error Message'];
  if (complaint) throw new Error(`${symbol}: ${String(complaint).slice(0, 120)}`);
}

export async function alphaVantageDaily(symbol, key, fetchImpl = fetch) {
  const url = `${ALPHA}?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}`
            + `&outputsize=compact&apikey=${encodeURIComponent(key)}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`);

  const body = await res.json();
  alphaGuard(body, symbol);

  const series = body['Time Series (Daily)'];
  if (!series) throw new Error(`${symbol}: no daily series in reply`);

  // Keys are YYYY-MM-DD, so a plain string sort is a date sort.
  return Object.keys(series)
    .sort((a, b) => (a < b ? 1 : -1))
    .map((d) => Number(series[d]['4. close']));
}

export async function finnhubDaily(symbol, key, fetchImpl = fetch) {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 60 * 60 * 24 * 70;          // ~70 days, to clear 21 sessions
  const url = `https://finnhub.io/api/v1/stock/candle?symbol=${encodeURIComponent(symbol)}`
            + `&resolution=D&from=${from}&to=${to}`;
  // The token goes in a header rather than the query string: it keeps the key
  // out of request logs, and it lets a proxy inject it so the key need never
  // appear in this repo at all.
  const res = await fetchImpl(url, { headers: { 'X-Finnhub-Token': key } });
  if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`);

  const body = await res.json();
  if (body.s !== 'ok' || !body.c?.length) {
    throw new Error(`${symbol}: ${body.error || body.s || 'no candles returned'}`);
  }
  return [...body.c].reverse();                  // Finnhub returns oldest-first
}

// Twelve Data is the one provider here that also serves the movers ranking,
// so a reader who configures a single key gets both sections rather than one.
// `order=desc` is sent explicitly: the endpoint defaults to newest-first, and
// shapeQuote silently inverts every figure on the page if that ever changes.
const TWELVE = 'https://api.twelvedata.com/time_series';
const TWELVE_DAYS = 40;   // clears 21 sessions with room for holidays

export async function twelveDataDaily(symbol, key, fetchImpl = fetch, pace) {
  // One symbol, one credit — from the same bucket the movers ranking spends.
  if (pace) await pace.spend(1);
  const url = `${TWELVE}?symbol=${encodeURIComponent(symbol)}&interval=1day`
            + `&outputsize=${TWELVE_DAYS}&order=desc&apikey=${encodeURIComponent(key)}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${symbol}: HTTP ${res.status}`);

  const body = await res.json();
  // A spent quota or an unknown symbol arrives as HTTP 200 with the real
  // status in the body, the same trap alphaGuard exists for.
  if (body?.status === 'error' || (body?.code && body.code !== 200)) {
    throw new Error(`${symbol}: ${String(body.message ?? body.code).slice(0, 120)}`);
  }

  const values = body?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`${symbol}: no daily series in reply`);
  }
  // `> 0` is doing real work, not belt and braces: Number(null) is 0, which is
  // finite, so a null close would otherwise reach the page as a price of 0.00.
  const closes = values.map((v) => Number(v?.close)).filter((n) => Number.isFinite(n) && n > 0);
  if (closes.length === 0) throw new Error(`${symbol}: no usable closes`);
  return closes;
}

const ADAPTERS = {
  alphavantage: alphaVantageDaily,
  finnhub: finnhubDaily,
  twelvedata: twelveDataDaily
};

/* -------------------------------------------------------------- fetching -- */

// Names are not worth a second API call each. The config can carry one, and
// the symbol is a fine fallback.
export async function fetchQuotes(entries, { provider, key, fetchImpl = fetch, pace } = {}) {
  const adapter = ADAPTERS[provider];
  if (!adapter) throw new Error(`unknown quote provider "${provider}"`);
  if (!key) throw new Error(`no API key for ${provider}`);

  const out = [];
  for (const entry of entries) {
    const symbol = typeof entry === 'string' ? entry : entry.symbol;
    const closes = await adapter(symbol, key, fetchImpl, pace);
    out.push({
      ...shapeQuote(symbol, entry.name, closes),
      note: entry.note ?? null,
      trigger: entry.trigger ?? null
    });
  }
  return out;
}
