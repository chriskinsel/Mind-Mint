// Turns a morning's worth of articles into a short list of events.
//
// The brief is not meant to be a reading list. Four separate Cuba pieces from
// four outlets is one thing that happened, and the reader wants the one thing,
// not four accounts of it with four different framings. So the morning's
// articles are clustered by what they are about, and each cluster yields a
// single line stating the event.
//
// How many distinct outlets cover a cluster is the most useful importance
// signal available here. Any one outlet publishes constantly and weights its
// own front page; five unrelated newsrooms all leading on the same thing is
// evidence that the thing is big, and it is evidence no single feed can fake.

const STOP = new Set(`a an and are as at be been but by for from had has have he her his how in is it its of on or
that the their they this to was were what when where which who will with would you your says said after before
over under new more most been also amid against into out up down about than then them these those we us our i
first last next week year day today yesterday tomorrow report reports say live updates video photos analysis
opinion here what's whats could should may might can`.split(/\s+/));

// Keeps the shape of a word so "strikes" and "strike" collide. Deliberately
// crude: a real stemmer buys little for headline matching and costs a lot.
export function stem(word) {
  let w = word;
  if (w.length <= 4) return w;

  // Order matters, and getting it wrong defeats the whole purpose. Stripping
  // "es" before "s" turned "strikes" into "strik" while "strike" stayed whole,
  // so the two never collided — which is the one collision this exists for.
  // "es" is only a plural after a sibilant ("boxes", "churches"); elsewhere the
  // plural is a bare "s" on a word that already ends in "e".
  if (/ies$/.test(w)) return `${w.slice(0, -3)}y`;          // studies -> study
  if (/(ss|us|is)$/.test(w)) return w;                       // press, census, crisis
  if (/(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);     // boxes -> box
  if (/s$/.test(w)) return w.slice(0, -1);                   // strikes -> strike
  if (/edly$/.test(w)) return w.slice(0, -4);
  if (/ing$/.test(w)) return w.slice(0, -3);
  if (/ed$/.test(w)) return w.slice(0, -2);
  return w;
}

export function terms(text = '') {
  const words = String(text)
    .replace(/[\u2018\u2019']/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const out = new Set();
  for (const raw of words) {
    const lower = raw.toLowerCase();
    if (lower.length < 3 || STOP.has(lower)) continue;
    out.add(stem(lower));
  }
  return out;
}

// Proper nouns carry most of the signal about which event a headline is about:
// two pieces sharing "Cuba" are far likelier to be the same story than two
// sharing "strike". Capitalised words that are not sentence-initial.
export function properNouns(text = '') {
  const out = new Set();
  const words = String(text).split(/\s+/);
  words.forEach((raw, i) => {
    const clean = raw.replace(/[^A-Za-z0-9'-]/g, '');
    if (clean.length < 3) return;
    const isCap = /^[A-Z][a-z]/.test(clean) || /^[A-Z]{2,}$/.test(clean);
    if (!isCap) return;
    if (i === 0 && !/^[A-Z]{2,}$/.test(clean)) return;   // could just be the first word
    if (STOP.has(clean.toLowerCase())) return;
    out.add(stem(clean.toLowerCase()));
  });
  return out;
}

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared += 1;
  return shared / (a.size + b.size - shared);
};

// Tuned against a real evening's feeds. At this setting the Cuba coverage
// gathered into one cluster of thirteen pieces across three newsrooms —
// including the market reactions, which name the event only in passing — while
// everything unrelated stayed separate. Raising it to 0.44 began splitting that
// cluster; lowering it to 0.26 merged one further piece and risked more.
export const SAME_EVENT = 0.32;

// How much of the smaller name-set the larger one contains. Jaccard punishes a
// pair for the names they do not share, which is wrong for news: "Dollar
// Strengthens After U.S. Attack on Cuba" and "Democrats push war powers measure
// after Trump's strike" are the same event, and each carries names the other
// has no reason to mention. What matters is that the overlap they do have is a
// large share of the shorter headline.
const containment = (a, b) => {
  const small = a.size <= b.size ? a : b;
  const large = small === a ? b : a;
  if (!small.size) return 0;
  let shared = 0;
  for (const t of small) if (large.has(t)) shared += 1;
  return shared / small.size;
};

export function similarity(a, b) {
  const nameOverlap = Math.max(jaccard(a.names, b.names), containment(a.names, b.names) * 0.8);
  const wordOverlap = Math.max(jaccard(a.terms, b.terms), containment(a.terms, b.terms) * 0.6);
  return nameOverlap * 0.65 + wordOverlap * 0.35;
}

export function featurise(item) {
  const text = `${item.headline ?? ''} ${item.summary ?? ''}`;
  return {
    item,
    terms: terms(text),
    // Names come from the headline only: a summary mentions everyone quoted.
    names: properNouns(item.headline ?? '')
  };
}

// Single-link clustering: an article joins a group if it resembles any member.
// Chaining is the right behaviour for news, where coverage of one event shades
// from "the strike" through "the reaction" to "the markets".
export function cluster(items, threshold = SAME_EVENT) {
  const feats = items.map(featurise);
  const groups = [];
  for (const f of feats) {
    const hit = groups.find((g) => g.some((m) => similarity(m, f) >= threshold));
    if (hit) hit.push(f);
    else groups.push([f]);
  }
  return groups.map((g) => g.map((f) => f.item));
}

export const outletsIn = (group) => [...new Set(group.map((s) => s.source).filter(Boolean))];

// --------------------------------------------------------------- the line --

// Headlines that state what happened, rather than asking about it or reacting
// to it. A cluster's coverage drifts this way within a day: the plain report
// appears first and is quickly buried under "what's next" and "how people feel".
const ASKS = /^(do|does|did|is|are|was|were|will|can|could|should|how|why|what|who|when|where)\b|\?\s*$/i;
const REACTS = /\b(reacts?|reaction|feel|feels|celebrate|mourn|slams?|blasts?|hails?|condemns?|what's next|unanswered|explained|analysis|opinion|here's)\b/i;

export function statesAFact(headline = '') {
  const h = String(headline).trim();
  if (!h) return false;
  return !ASKS.test(h) && !REACTS.test(h);
}

// Identical articles syndicated across two feeds of one newsroom, which would
// otherwise read as two outlets independently covering the same thing.
export function dedupeGroup(group) {
  const seen = new Set();
  return group.filter((s) => {
    const key = (s.headline || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const publishersIn = (group) =>
  [...new Set(group.map((s) => s.publisher || s.source).filter(Boolean))];

// Without a model to write the line, the best available is the most plainly
// declarative headline in the cluster, preferring a higher-tier outlet. This is
// honestly weaker than a written summary: it is still one outlet's words, and
// when every piece in a cluster is a follow-up there may be no plain statement
// to find.
export function extractLine(group) {
  const factual = group.filter((s) => statesAFact(s.headline));
  const pool = factual.length ? factual : group;
  const best = [...pool].sort((a, b) =>
    (a.tier ?? 3) - (b.tier ?? 3) ||
    (a.headline?.length ?? 999) - (b.headline?.length ?? 999))[0];
  return best?.headline ?? null;
}

export function rankEvents(groups, { now = Date.now() } = {}) {
  return groups
    .map((raw) => {
      const group = dedupeGroup(raw);
      const publishers = publishersIn(group);
      const newest = Math.max(...group.map((s) => Date.parse(s.publishedAt) || 0));
      const hours = Math.max(0, (now - newest) / 3600000);
      return {
        group,
        publishers,
        // Breadth of coverage first, then recency. One newsroom publishing six
        // pieces says less than three newsrooms publishing one each.
        score: publishers.length * 2 + group.length * 0.3 + 1 / (1 + hours / 12),
        newest
      };
    })
    .sort((a, b) => b.score - a.score);
}

// Fresh enough to be "what happened", and not already filtered out elsewhere.
export const DIGEST_HOURS = 30;

export function usable(pool, { now = Date.now(), isJunk = () => false, hours = DIGEST_HOURS } = {}) {
  return pool.filter((s) => {
    if (!s.headline || isJunk(s)) return false;
    const at = Date.parse(s.publishedAt);
    return Number.isFinite(at) && now - at <= hours * 3600000;
  });
}

// Assembles the section. The written line is attached later if a key exists;
// what this produces is the clustering, the ranking and the fallback line, so
// the section is coherent with or without a model.
// An event needs corroboration: either more than one newsroom carrying it, or
// more than one piece about it. A lone article is usually a feature rather than
// something that happened — "Cheap Swiss Watches Are Having a Moment" is true,
// well reported, and not news of an event.
export const corroborated = (e) => e.publishers.length > 1 || e.group.length > 1;

// Earlier today this was loosened for the names on the watchlist, on the
// theory that a scoop is single-outlet by definition and so the corroboration
// rule must be wrong about them. Two builds of evidence says otherwise: it
// admitted exactly two clusters, "SpaceX made Future Ventures' investors a
// lot of money" and "Nvidia's biggest startup bets since 2023", and both are
// features. Neither was a scoop.
//
// While the writer was quietly failing they came out as raw headlines and
// were dropped. Once it could state them, they appeared as events — "SpaceX
// returned large profits to Future Ventures' investors" reads as news and is
// a profile piece. A feature presented as an event is a false impression
// every morning; a missed scoop is a gap corroboration closes within hours.
// The exemption is gone. The watchlist still gets its holdings marked when
// the day's news names them, which was the good half of the idea and invents
// no events.


export function buildDigest(pool, { now = Date.now(), isJunk, limit = 7 } = {}) {
  const events = rankEvents(cluster(usable(pool, { now, isJunk })), { now })
    .filter(corroborated);
  return events.slice(0, limit).map((e) => ({
    line: extractLine(e.group),
    written: false,
    publishers: e.publishers,
    pieces: e.group.length,
    newest: new Date(e.newest).toISOString(),
    // Kept so a reader who wants the underlying coverage can reach it.
    sources: e.group.slice(0, 6).map((s) => ({
      headline: s.headline, url: s.url, source: s.source
    }))
  }));
}

// Which of the written events the page should actually show.
//
// The panel promises "Events, not articles. One line each, no opinion." An
// event the writer could not state keeps a raw headline, and a raw headline is
// the thing the section exists to replace: on 2026-12-29 it put up "Life goes
// on in Havana the day after", a follow-up feature about the strike already
// summarised two rows above it.
//
// An empty summary is also the model's own judgement that the cluster states
// no event, so these are dropped — unless nothing could be written at all,
// which means there was no credential rather than no news. A section that
// falls back is better than one that vanishes when a key expires.
export function statedEvents(events = []) {
  return events.some((e) => e.written) ? events.filter((e) => e.written) : events;
}

// Two clusters can describe one event. Clustering compares headlines, which
// are written to differ — "U.S. strikes on Cuba send ripples abroad" and "Life
// goes on in Havana the day after" share almost no words and score 0.20
// against a 0.32 threshold, so they stay apart. Once both are stated plainly
// the overlap is obvious and the page says the same thing twice:
//
//   The United States carried out strikes on Cuba.
//   The United States attacked Havana.
//
// So the duplicate check runs on the written lines, which are deliberately
// uniform in register, rather than on the headlines, which are deliberately
// not. The better-corroborated line stays; ties go to the one written first,
// which ranked higher.
// Measured on 2026-12-29's five events: the duplicate pair scored 0.45 and
// every other pair scored 0.00. The lines are written to one register — past
// tense, plain words, under fifteen — so two about different events share
// only stopwords, and two about one event share its subject. 0.40 sits close
// to the duplicate and a long way from everything else, which errs toward
// leaving two events alone rather than merging news away.
export const SAME_STATEMENT = 0.4;

export function dedupeStated(events = [], { threshold = SAME_STATEMENT } = {}) {
  const kept = [];
  for (const event of events) {
    const line = event.line ?? '';
    const asStory = { headline: line, summary: line };
    const twin = kept.find((k) => {
      const kLine = k.line ?? '';
      return similarity(featurise(asStory), featurise({ headline: kLine, summary: kLine })) >= threshold;
    });
    if (!twin) { kept.push(event); continue; }
    // Keep whichever the newsrooms backed harder.
    const weight = (e) => [e.publishers?.length ?? 0, e.pieces ?? 0];
    const [tp, tc] = weight(twin);
    const [ep, ec] = weight(event);
    if (ep > tp || (ep === tp && ec > tc)) kept[kept.indexOf(twin)] = event;
  }
  return kept;
}
