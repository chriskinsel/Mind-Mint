// Economic series from the St. Louis Fed.
//
// FRED has a keyed JSON API, but it also serves every series as CSV from the
// address its own charts use, with no key at all. That is the endpoint here:
// no secret to store, no quota to run out of, and the same numbers.
//
// One quirk worth writing down, because it cost an hour to find. FRED rejects
// some User-Agent strings by dropping the connection after the TLS handshake,
// which looks exactly like a network fault rather than a refusal. It accepts a
// string carrying a contact URL. Hence the agent below, which differs from the
// one the news reader sends: news goes to a dozen commercial outlets that have
// no business learning whose brief this is, while FRED is a single government
// statistical service and asking politely is the convention there.

export const FRED_AGENT = 'MindMint/1.0 (+https://chriskinsel.github.io/Mind-Mint/)';

const CSV = 'https://fred.stlouisfed.org/graph/fredgraph.csv';

// FRED writes a missing observation as a bare '.', and holidays and
// not-yet-published months both arrive that way. Dropping them keeps a gap
// from being read as a zero, which on a spread would invert the whole shape.
export function parseCsv(text = '') {
  const out = [];
  for (const line of String(text).split(/\r?\n/).slice(1)) {
    const [date, raw] = line.split(',');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) continue;
    const value = Number(raw);
    if (!raw || raw === '.' || !Number.isFinite(value)) continue;
    out.push({ date, value });
  }
  return out;
}

export function changeOver(points, back) {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const prior = points[Math.max(0, points.length - 1 - back)];
  if (!prior || prior.value === 0) return null;
  return {
    last: last.value,
    at: last.date,
    change: Number((last.value - prior.value).toFixed(2)),
    changePct: Number((((last.value - prior.value) / Math.abs(prior.value)) * 100).toFixed(1))
  };
}

// A sparkline wants a readable handful of points, not ten thousand. Taking
// every nth reading keeps the shape and the endpoints.
export function thin(points, count = 24) {
  if (points.length <= count) return points.map((p) => p.value);
  const step = (points.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => points[Math.round(i * step)].value);
}

export async function fetchSeries(id, { fetchImpl = fetch, userAgent = FRED_AGENT } = {}) {
  const res = await fetchImpl(`${CSV}?id=${encodeURIComponent(id)}`, {
    headers: { 'User-Agent': userAgent, Accept: 'text/csv,*/*' }
  });
  if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`);
  const points = parseCsv(await res.text());
  if (!points.length) throw new Error(`${id}: no observations`);
  return points;
}

// One failed series costs that series, not the section.
export async function fetchMany(ids, opts = {}) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try { out[id] = await fetchSeries(id, opts); }
    catch (err) { console.warn(`  fred ${id}: ${err.message}`); }
  }));
  if (!Object.keys(out).length) throw new Error('every FRED series failed');
  return out;
}

// Pairs each written trend with its series and works out, from the data
// itself, which way the number has gone. The config says nothing about
// direction; this does, so the text can never contradict the chart.
const DIRECTION = (chg) => (chg > 0 ? 'up' : chg < 0 ? 'down' : 'flat');

export function shapeTrend(def, all) {
  // The chart must cover the same ground the reading describes. Thinning the
  // whole series instead drew sixty years of housing starts under a sentence
  // about the last twelve months, so the line and the number disagreed.
  const lookback = def.lookback ?? 12;
  const points = all.slice(-(def.window ?? lookback * 2));
  const move = changeOver(points, lookback);
  if (!move) return null;
  const scale = def.scale ?? 1;
  const fmt = (n) => {
    const v = n * scale;
    return `${v.toFixed(def.decimals ?? 2)}${def.suffix ?? ''}${def.unit ?? ''}`;
  };
  return {
    id: def.id,
    title: def.title,
    // The one line most readers will ever see of this trend.
    plainly: def.plainly ?? null,
    summary: def.summary,
    whyItMatters: def.whyItMatters,
    tags: def.tags ?? [],
    series: {
      label: def.label,
      unit: def.unit ?? '',
      points: thin(points.map((p) => ({ value: p.value * scale })), 24)
    },
    reading: {
      value: fmt(move.last),
      asOf: move.at,
      direction: DIRECTION(move.change),
      change: `${move.change > 0 ? '+' : ''}${fmt(move.change).replace(def.suffix ?? '', def.suffix ?? '')}`,
      changePct: move.changePct,
      // Said in words so the page does not have to guess the period.
      over: def.lookback >= 200 ? 'over the past year'
        : def.lookback >= 50 ? 'over the past year'
        : `over the past ${def.lookback} months`
    },
    source: `FRED series ${def.series}`
  };
}

// Trends and the Challenge module both want FRED numbers, and the Challenge
// wants one the Trends list may already have asked for. Fetching once and
// handing back the raw series as well keeps it to a single round of requests.
export async function fetchEcon(defs = [], alsoNeeded = [], opts = {}) {
  if (!defs.length) throw new Error('no trends defined');
  const ids = [...new Set([...defs.map((d) => d.series), ...alsoNeeded])];
  const series = await fetchMany(ids, opts);
  const trends = defs
    .map((d) => (series[d.series] ? shapeTrend(d, series[d.series]) : null))
    .filter(Boolean);
  if (!trends.length) throw new Error('no trend had usable data');
  return { trends, series };
}

export async function fetchTrends(defs = [], opts = {}) {
  return (await fetchEcon(defs, [], opts)).trends;
}
