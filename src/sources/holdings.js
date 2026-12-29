// Does today's news touch the things you own?
//
// The brief already had both halves and never put them together: a watchlist
// of seven names on one side, and the day's headlines on the other. Reading
// "NVDA −3%" and "Democrats Turn Up Heat on AI's Top Executives" as two
// unrelated facts is the work a mission control is supposed to do for you.
//
// Matching is on company names, never on tickers. Headlines say "Nvidia", not
// "NVDA", and three-letter tickers are a false-positive machine — ANT is a
// word, SPY is a word, and one all-caps headline would light up the lot. A
// name that reads as a word in ordinary prose, like Apple, is still possible
// to get wrong, which is why a match always carries the headline that caused
// it: a wrong one is visible rather than silent.

const WORD_SAFE = /^[\w\s&.'-]+$/;

// A regex that matches the name as whole words, not inside a longer one.
// Escaped, because names contain characters a regex would otherwise read:
// "S&P 500", "Berkshire Hathaway B.1".
export function namePattern(name = '') {
  const clean = String(name).trim();
  if (!clean || !WORD_SAFE.test(clean)) return null;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w])${escaped}(?![\\w])`, 'i');
}

// Everything this holding might be called in a headline.
export function namesFor(entry = {}) {
  const out = [entry.name, ...(entry.aka ?? [])]
    .map((n) => String(n ?? '').trim())
    .filter(Boolean);
  // A name shorter than three characters matches too much to be useful.
  return [...new Set(out)].filter((n) => n.length >= 3);
}

// Headlines from everywhere the brief already keeps them, deduplicated by URL
// so a story that both led the digest and ranked in the pool is counted once.
export function headlinePool({ digest = [], stories = [] } = {}) {
  const seen = new Set();
  const out = [];
  const add = (headline, source, url) => {
    const key = url || headline;
    if (!headline || seen.has(key)) return;
    seen.add(key);
    out.push({ headline, source: source ?? '', url: url ?? '' });
  };
  for (const event of digest) {
    for (const s of event.sources ?? []) add(s.headline, s.source, s.url);
  }
  for (const s of stories) add(s.headline, s.source, s.url);
  return out;
}

export function mentionsOf(entry, pool = [], limit = 3) {
  const patterns = namesFor(entry).map((n) => [n, namePattern(n)]).filter(([, p]) => p);
  if (!patterns.length) return [];

  const out = [];
  for (const item of pool) {
    const hit = patterns.find(([, p]) => p.test(item.headline));
    if (!hit) continue;
    out.push({ ...item, matched: hit[0] });
    if (out.length >= limit) break;
  }
  return out;
}

// Returns the watchlist with each entry annotated. Deliberately returns a new
// list and never drops an entry: a holding with no news is the normal case and
// still has to show its price.
export function linkNews(watchlist = [], brief = {}) {
  const pool = headlinePool(brief);
  return watchlist.map((entry) => {
    const inTheNews = mentionsOf(entry, pool);
    return inTheNews.length ? { ...entry, inTheNews } : { ...entry, inTheNews: [] };
  });
}
