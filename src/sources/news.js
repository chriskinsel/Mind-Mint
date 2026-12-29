// News, from RSS and Atom feeds.
//
// No XML dependency. This project has no runtime dependencies and a feed
// parser is not a good reason to acquire the first one, so what follows is a
// deliberately narrow reader: it understands the handful of elements that
// RSS 2.0 and Atom actually use for headlines and ignores everything else.
// It is defensive rather than correct — a malformed feed should cost one
// outlet, not the morning's brief.
//
// What this can honestly produce: headline, source, link, publication time,
// and the outlet's own summary. What it cannot produce is `whyItMatters`,
// which is written rather than scraped. Stories carry null there and the page
// omits the line, instead of a machine pretending to have a view.

/* ---------------------------------------------------------------- text -- */

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '\u201C', rdquo: '\u201D', lsquo: '\u2018', rsquo: '\u2019',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', middot: '\u00B7'
};

export function decodeEntities(s = '') {
  // Feeds double-encode constantly: &amp;apos; is one pass away from &apos;
  // and two from an apostrophe. Repeat until it stops changing, with a hard
  // ceiling so a crafted &amp;amp;amp;... cannot spin here.
  let out = String(s);
  for (let pass = 0; pass < 4; pass += 1) {
    const before = out;
    out = out
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
      .replace(/&([a-z]+);/gi, (m, name) => NAMED[name.toLowerCase()] ?? m);
    if (out === before) break;
  }
  return out;
}

// A feed with a bad code point should not throw inside String.fromCodePoint.
function safeChar(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : '';
}

// Summaries routinely arrive as HTML, sometimes with a tracking pixel and a
// "Read more" anchor welded on. Strip to text and collapse the whitespace.
export function toText(s = '') {
  const noCdata = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const noTags = noCdata.replace(/<[^>]*>/g, ' ');
  return decodeEntities(noTags).replace(/\s+/g, ' ').trim();
}

/* -------------------------------------------------------------- parsing -- */

const tag = (xml, name) => {
  // Non-greedy, and tolerant of attributes on the opening tag.
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? m[1] : '';
};

// Podcast feeds routinely omit a per-episode <link>: of ten real shows, four
// carried none at all and one carried five in nine hundred episodes. Requiring
// <link> silently discarded those shows entirely. An episode without a link
// still identifies itself — by a permalink guid, or by the audio file it
// points at — and either is a better answer than dropping it.
function guidPermalink(block) {
  const m = /<guid([^>]*)>([^<]*)<\/guid>/i.exec(block);
  if (!m) return '';
  const isPermalink = !/ispermalink\s*=\s*["']false["']/i.test(m[1]);
  const value = decodeEntities(m[2]).trim();
  return isPermalink && /^https?:\/\//i.test(value) ? value : '';
}

function enclosureUrl(block) {
  const m = /<enclosure\b[^>]*\burl\s*=\s*["']([^"']+)["']/i.exec(block);
  return m ? decodeEntities(m[1]).trim() : '';
}

// Atom puts the URL in an attribute and may offer several links; the
// alternate one is the article, the self one is the feed.
function atomLink(entry) {
  const links = [...entry.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const href = (attrs) => /href\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '';
  const rel = (attrs) => /rel\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? 'alternate';
  const alternate = links.find((a) => rel(a) === 'alternate' && href(a));
  return href(alternate ?? links.find((a) => href(a)) ?? '');
}

export function parseFeed(xml = '', source = '') {
  if (!xml.trim()) return [];

  const isAtom = /<feed[\s>]/i.test(xml);
  const blocks = isAtom
    ? [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map((m) => m[0])
    : [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);

  const feedTitle = toText(tag(xml.replace(/<(item|entry)[\s>][\s\S]*/i, ''), 'title'));

  return blocks.map((block) => {
    const headline = toText(tag(block, 'title'));
    const url = isAtom
      ? decodeEntities(atomLink(block)).trim()
      : (toText(tag(block, 'link')) || guidPermalink(block) || enclosureUrl(block));
    const when = tag(block, 'pubDate') || tag(block, 'published')
              || tag(block, 'updated')  || tag(block, 'dc:date');
    const summary = toText(tag(block, 'description') || tag(block, 'summary')
                        || tag(block, 'content:encoded') || tag(block, 'content'));

    return {
      headline,
      url,
      source: source || feedTitle,
      publishedAt: toIso(toText(when)),
      summary
    };
  }).filter((it) => it.headline && it.url);
}

// Feeds date things in RFC 822, ISO 8601, and occasionally nonsense. An
// unparseable date must not become 1970, which would sort to the bottom and
// look like a story nobody published.
export function toIso(raw) {
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/* ------------------------------------------------------------ selecting -- */

// Matched against headline and summary. Deliberately plain words: a wrong
// topic label is a small cost, a missed story is a larger one.
export const TOPIC_WORDS = {
  markets:    ['stocks', 'shares', 'equities', 'bond', 'yield', 'treasury', 'earnings',
               's&p', 'nasdaq', 'dow', 'index', 'rally', 'selloff', 'inflation', 'fed',
               'rate cut', 'rate hike', 'ipo', 'dividend', 'oil', 'crude', 'gold',
               // A central bank writes about markets in the language of bank
               // supervision, so its own releases missed every word above and
               // landed in "national".
               'federal reserve', 'fomc', 'monetary policy', 'capital requirement',
               'stress test', 'basel', 'bank supervision', 'discount rate',
               'enforcement action', 'reserve bank', 'liquidity', 'refunding'],
  tech:       ['ai', 'artificial intelligence', 'chip', 'semiconductor', 'software',
               'cloud', 'startup', 'app', 'data center', 'model', 'openai', 'nvidia',
               'apple', 'google', 'microsoft', 'meta', 'amazon'],
  realestate: ['housing', 'mortgage', 'home sales', 'real estate', 'rent', 'office',
               'commercial property', 'reit', 'construction', 'homebuilder', 'zoning'],
  geopolitics:['china', 'russia', 'ukraine', 'israel', 'iran', 'nato', 'tariff',
               'sanction', 'border', 'military', 'strait', 'trade war', 'opec'],
  politics:   ['congress', 'senate', 'house', 'white house', 'president', 'election',
               'campaign', 'supreme court', 'governor', 'legislation', 'bill', 'vote'],
  national:   ['storm', 'wildfire', 'police', 'shooting', 'strike', 'union', 'school',
               'health', 'cdc', 'recall', 'airline', 'hurricane']
};

// Outlets publish their whole newsroom down one "latest" feed, so a brief
// built from it inherits the sports desk, the betting tips and the recipes.
// Matched against the URL path, which is far more reliable than the headline:
// a story filed under /outkick-betting/ is a betting story whatever it is called.
export const JUNK_PATHS = [
  'outkick', '/sports/', '/sport/', '/entertainment/', '/celebrity/',
  '/lifestyle/', '/food-drink/', '/travel/', '/betting', '/horoscope',
  '/recipes/', '/royals/', '/gossip',
  // Affiliate commerce, which arrives down the same pipe as the news and is
  // the only item here written to sell you something.
  '/deals/', '/shopping', '/coupons', '/product-reviews'
];

// Wire filler. The financial desks publish rolling digests that exist to be
// skimmed by traders through the day — "Basic Materials Roundup: Market Talk"
// is a column of one-line notes, not a story, and it competes for a slot
// against things that are. These are recognisable by title, not by path.
export const FILLER_TITLES = [
  // Anchored: WSJ puts it last, as 'Basic Materials Roundup: Market Talk'.
  // Unanchored it also matched 'The market talked itself into a recession'.
  /market talk\s*$/i,
  /\broundup\b.*:/i,
  /^press release/i,
  /\bwhat to watch\b/i,
  /\brecap\b.*:/i,
  /^(stocks|markets) (to watch|on the move)/i,
  // Year-end and best-of features. Real work, but not events.
  /\bour (picks|favou?rites)\b/i,
  /\bbest (films?|shows?|books?|albums?|games?|tv) of\b/i,
  /\b(year|decade) in review\b/i
];

export function looksLikeFiller(item) {
  return FILLER_TITLES.some((re) => re.test(item.headline || ''));
}

// Roundup listicles. "The 18 top logistics and industrial startups from
// Disrupt Battlefield" is a directory entry wearing a headline, and a feed can
// publish a dozen in a morning, each one clustering with the last.
export const LISTICLE = /^(the\s+)?\d{1,3}\s+(top|best|biggest|most|worst)\b/i;

// Individual crimes. These are real and they are tragic, and they are not
// world events: a brief meant to say what happened today should not lead with
// a single assault in a single town. Matched narrowly, on the grammar of crime
// reporting, so that policy and war coverage is untouched.
export const LOCAL_CRIME = [
  /\b(shot dead|stabbed|strangled|doused)\b/i,
  /\b(man|woman|mother|father|teen|boy|girl|student|clinician|officer)\b[^.]{0,60}\b(killed|murdered|arrested|charged with|accused of|found dead)\b/i,
  /\bboyfriend|girlfriend|ex-husband|ex-wife\b[^.]{0,40}\b(set|killed|attacked)\b/i
];

// Opinion and editorial. Outlets mark these plainly — WSJ prefixes "Opinion |"
// — and a brief that asks for events rather than views should drop them at the
// door rather than rank them.
export const OPINION = [
  /^opinion\s*[|:]/i,
  /^(editorial|commentary|review)\s*[|:]/i,
  /^letters?\s+to\s+the\s+editor/i,
  /\|\s*opinion\s*$/i
];

export function looksLikeOpinion(item) {
  const h = item.headline || '';
  return OPINION.some((re) => re.test(h)) || /\/opinion\//i.test(item.url || '');
}

export function looksLikeLocalCrime(item) {
  const h = item.headline || '';
  return LOCAL_CRIME.some((re) => re.test(h));
}

export function looksLikeListicle(item) {
  return LISTICLE.test(item.headline || '');
}

export function looksLikeJunk(item, extra = []) {
  const url = (item.url || '').toLowerCase();
  if (looksLikeFiller(item) || looksLikeListicle(item) || looksLikeLocalCrime(item)
      || looksLikeOpinion(item)) return true;
  return [...JUNK_PATHS, ...extra].some((frag) => url.includes(frag));
}

// Returns the best topic and how strongly it matched. The strength matters:
// a story matching nothing is not merely hard to file, it is usually not for
// this brief at all — "Scientists turned fish cells into lasers" arrived via
// the fallback and sat in a professional morning brief.
export function topicMatch(item, fallback = 'national') {
  const hay = `${item.headline} ${item.summary}`.toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const [topic, words] of Object.entries(TOPIC_WORDS)) {
    // Word-boundary matching, so "ai" does not fire on "said" or "retail".
    const score = words.reduce((n, w) => {
      const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRe(w)}(?:$|[^a-z0-9])`, 'i');
      return n + (pattern.test(hay) ? 1 : 0);
    }, 0);
    if (score > bestScore) { best = topic; bestScore = score; }
  }
  return { topic: bestScore > 0 ? best : fallback, matched: bestScore };
}

export const classify = (item, fallback = 'national') => topicMatch(item, fallback).topic;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Outlets syndicate each other, so the same story arrives two or three times
// under slightly different headlines. Compare on a flattened headline.
export const fingerprint = (headline) =>
  headline.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/)
    .filter((w) => w.length > 3).slice(0, 8).join(' ');

export function dedupe(items) {
  const seenUrl = new Set();
  const seenStory = new Set();
  const out = [];
  for (const it of items) {
    const f = fingerprint(it.headline);
    if (seenUrl.has(it.url) || (f && seenStory.has(f))) continue;
    seenUrl.add(it.url);
    if (f) seenStory.add(f);
    out.push(it);
  }
  return out;
}

// A feed gives a summary, not the article, so there is nothing here to
// measure. An estimate from a two-sentence blurb said "2m" for every story on
// the page, which looks like information and is not. Null, and the page omits
// the badge, until something actually fetches article bodies.
export const readMinutes = () => null;

// Opinion wearing the costume of reporting. Outlets mark a column in the
// headline rather than the URL: Fox prefixes the columnist in capitals
// ("MICHAEL RUIZ: ...") and suffixes others with "| Bobby Burack". A column
// may be worth reading, but it should not lead a brief ahead of a wire report.
const COLUMN_MARKS = [
  /^[A-Z][A-Z.\s'-]{3,30}:/,        // ALLCAPS byline prefix
  /\|\s*[A-Z][a-z]+\s+[A-Z][a-z]+\s*$/ // "| Firstname Lastname" suffix
];

export function looksLikeColumn(item) {
  const h = item.headline ?? '';
  const url = (item.url ?? '').toLowerCase();
  return COLUMN_MARKS.some((re) => re.test(h))
    || ['/opinion/', '/commentary/', '/columns/', '/media/'].some((f) => url.includes(f));
}

// What a source is, not how often it publishes. A central bank describing its
// own decision outranks a feature about fish, however recent the fish.
// Set `tier` per feed in config; unset means tier 3.
const TIER_SCORE = { 1: 1.0, 2: 0.65, 3: 0.35 };

// Freshness decays rather than cliff-edges, so a six-hour-old wire report can
// still outrank a ten-minute-old human-interest piece.
function freshness(publishedAt, now) {
  if (!publishedAt) return 0.3;                 // undated: present but not promoted
  const hours = Math.max(0, (now - Date.parse(publishedAt)) / 3600000);
  if (!Number.isFinite(hours)) return 0.3;
  return 1 / (1 + hours / 8);                   // ~0.5 at 8h, ~0.25 at 24h
}

// The three things that decide a story's place, and their relative say.
// Freshness leads because this is a morning brief, but not by so much that it
// alone decides the lead — which was the whole bug.
const W_FRESH = 1.0;
const W_TIER = 0.9;
const W_TOPIC = 0.5;
const COLUMN_PENALTY = 0.45;
const OFF_TOPIC_PENALTY = 0.6;

export function score(item, { weightOf = {}, now = Date.now(), maxTopicWeight = 3 } = {}) {
  const tier = TIER_SCORE[item.tier] ?? TIER_SCORE[3];
  const topic = (weightOf[item.topic] ?? 1) / (maxTopicWeight || 1);
  const base = freshness(item.publishedAt, now) * W_FRESH + tier * W_TIER + topic * W_TOPIC;
  return base
    - (looksLikeColumn(item) ? COLUMN_PENALTY : 0)
    - (item.matched === 0 ? OFF_TOPIC_PENALTY : 0);
}

// How stale a story can be and still belong in a morning brief. A feed that
// has not updated since last week should not fill the page.
const MAX_AGE_HOURS = 48;

// Some sources are worth reading late. The Fed publishes when it acts, not
// daily, so a 48-hour window excludes it almost permanently — and its last
// action is standing context a market brief should carry. A feed can set
// `maxAgeHours` in config to widen its own window.
const ageLimitFor = (item, fallback) =>
  Number.isFinite(item.maxAgeHours) ? item.maxAgeHours : fallback;

// Diversity passes. The first prefers a spread of outlets and topics; the
// second relaxes both to fill the brief, because on a quiet morning — or when
// four of six feeds are down — a short brief is worse than a lopsided one.
const PASSES = [{ perSource: 2, perTopic: 2 }, { perSource: Infinity, perTopic: Infinity }];

export function selectStories(items, topics = [], limit = 8, { now = Date.now() } = {}) {
  const weightOf = Object.fromEntries(topics.map((t) => [t.id, t.weight ?? 1]));
  const maxTopicWeight = Math.max(1, ...topics.map((t) => t.weight ?? 1));

  const ranked = dedupe(items.filter((it) => !looksLikeJunk(it)))
    .map((it) => ({ ...it, ...topicMatch(it) }))
    // An undated story is kept: some feeds omit the date, and dropping them
    // would silently lose whole outlets.
    .filter((it) => !it.publishedAt
      || Date.parse(it.publishedAt) >= now - ageLimitFor(it, MAX_AGE_HOURS) * 3600 * 1000)
    .map((it) => ({ ...it, _score: score(it, { weightOf, now, maxTopicWeight }) }))
    .sort((a, b) => b._score - a._score
      || (Date.parse(b.publishedAt ?? 0) || 0) - (Date.parse(a.publishedAt ?? 0) || 0));

  const picked = [];
  const taken = new Set();
  const bySource = {};
  const byTopic = {};

  for (const { perSource, perTopic } of PASSES) {
    for (const it of ranked) {
      if (picked.length >= limit) break;
      if (taken.has(it.url)) continue;
      if ((bySource[it.source] ?? 0) >= perSource) continue;
      if ((byTopic[it.topic] ?? 0) >= perTopic) continue;
      bySource[it.source] = (bySource[it.source] ?? 0) + 1;
      byTopic[it.topic] = (byTopic[it.topic] ?? 0) + 1;
      taken.add(it.url);
      picked.push(it);
    }
  }

  return picked.slice(0, limit).map((it, i) => ({
    id: `s${i + 1}`,
    topic: it.topic,
    weight: i < 2 ? 'lead' : 'standard',
    source: it.source,
    url: it.url,
    publishedAt: it.publishedAt,
    readMinutes: readMinutes(),
    headline: it.headline,
    summary: it.summary,
    // Written, not scraped. The page omits the line when it is null.
    whyItMatters: null
  }));
}

/* ------------------------------------------------------------- fetching -- */

export const USER_AGENT = 'MindMint/1.0 (RSS reader)';

export async function fetchNews(feeds = [], topics = [], { fetchImpl = fetch, limit = 8, now = Date.now() } = {}) {
  const collected = [];
  const failures = [];

  for (const feed of feeds) {
    const url = typeof feed === 'string' ? feed : feed.url;
    const name = typeof feed === 'string' ? '' : (feed.source ?? '');
    try {
      // Outlets publish RSS to be read, but many refuse a client that will not
      // say what it is. A plain, honest name and nothing else: no contact
      // address, since this runs for one person and their address is not the
      // internet's business.
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8'
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { maxAgeHours, tier, publisher } = typeof feed === 'string' ? {} : feed;
      collected.push(...parseFeed(await res.text(), name).map((it) => ({
        ...it,
        // Falls back to the feed's own name, so every item has a publisher.
        publisher: publisher || name || '',
        ...(Number.isFinite(maxAgeHours) ? { maxAgeHours } : {}),
        ...(Number.isFinite(tier) ? { tier } : {})
      })));
    } catch (err) {
      // One dead outlet is not a dead brief.
      failures.push(`${name || url}: ${err.message}`);
    }
  }

  if (!collected.length) {
    throw new Error(`no feed returned a story${failures.length ? ` (${failures.join('; ')})` : ''}`);
  }
  if (failures.length) console.warn(`  news: ${failures.length} feed(s) failed — ${failures.join('; ')}`);

  const selected = selectStories(collected, topics, limit, { now });
  // The digest clusters the whole morning, not just the handful that survive
  // selection: an event covered by five outlets loses four of them to the
  // per-source cap before it is ever seen as one event.
  return { stories: selected, pool: collected };
}
