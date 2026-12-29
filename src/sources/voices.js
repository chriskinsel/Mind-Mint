// Voices: essays and podcasts from people worth following.
//
// Substacks, blogs and podcasts all publish RSS, so this reuses the reader in
// news.js rather than growing a second one. What differs is the shaping: a
// voice is attributed to a person, not an outlet, and a podcast carries a
// duration that decides whether it fits a commute.
//
// X is absent. There is no free API, the RSS bridges that used to work have
// been shut off one after another, and scraping it from a datacenter is both
// blocked and against its terms. A curated list the user keeps by hand is a
// better answer than a pipeline that breaks every few months.
//
// `takeaway` stays null for the same reason `whyItMatters` does on a story:
// it is a judgment about the piece, and the page omits the line rather than
// have a machine affect one.

import { parseFeed, toText, USER_AGENT } from './news.js';

const EXCERPT_WORDS = 42;

// What the reader sees is the excerpt. What the writer reads is this: the same
// notes, cut far less, because podcast notes open with the sponsor — two of
// six feeds checked began with a discount link — and the idea the episode is
// actually about is several sentences behind it.
const NOTE_WORDS = 150;

// Links are pure cost in notes the model reads: a tracking URL is a third of a
// sentence of tokens and cannot contain an idea. Stripping them is also the
// difference between the window closing on the advert and reaching the thought.
export function stripLinks(text = '') {
  return String(text)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b(?:www\.|[a-z0-9-]+\.(?:com|co|io|net|org|ly))\/\S*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Substack sends the entire post in content:encoded, so an untrimmed excerpt
// would be the whole essay inside a disclosure row.
export function excerpt(text = '', words = EXCERPT_WORDS) {
  const clean = toText(text);
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length <= words) return clean;
  return `${parts.slice(0, words).join(' ')}\u2026`;
}

// itunes:duration is "3600", "60:00" or "1:08:00" depending on who published
// it. Anything else is better dropped than shown wrongly.
export function durationMinutes(raw = '') {
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Math.max(1, Math.round(Number(s) / 60));
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2]
                : parts.length === 2 ? parts[0] * 60 + parts[1]
                : null;
  return seconds === null ? null : Math.max(1, Math.round(seconds / 60));
}

const durationFrom = (block) =>
  /<itunes:duration[^>]*>([^<]*)<\/itunes:duration>/i.exec(block)?.[1] ?? '';

// Feeds are per-person here, so the author comes from config rather than from
// whatever the feed puts in dc:creator — which is often the publication.
export function shapeVoice(item, feed, raw = '') {
  const minutes = feed.kind === 'podcast' ? durationMinutes(durationFrom(raw)) : null;
  return {
    kind: feed.kind ?? 'essay',
    author: feed.author ?? feed.source ?? '',
    handle: feed.handle ?? '',
    outlet: feed.outlet ?? feed.source ?? '',
    publishedAt: item.publishedAt,
    url: item.url,
    title: item.headline,
    excerpt: excerpt(item.summary),
    // Raw material for the one-line idea, not for display.
    notes: excerpt(stripLinks(item.summary), NOTE_WORDS),
    ...(minutes ? { durationMinutes: minutes } : {}),
    // The idea the piece is about, rather than the fact that it exists. Filled
    // by the writer at build time when a credential is configured; null is the
    // honest answer when it is not, and the row falls back to the title.
    takeaway: null
  };
}

const MAX_AGE_DAYS = 21;    // an essay keeps longer than a news story

// One each, then at most two. Unlike the news brief, this section does not
// relax all the way to fill: six pieces from one prolific blogger is not a
// spread of thinkers, it is a blog. A short Voices section is the honest
// report that only two of the people you follow published this fortnight.
const AUTHOR_PASSES = [1, 2];

export function selectVoices(entries, limit = 6, { now = Date.now() } = {}) {
  const cutoff = now - MAX_AGE_DAYS * 86400000;

  const fresh = entries
    .filter((v) => !v.publishedAt || Date.parse(v.publishedAt) >= cutoff)
    .sort((a, b) => (Date.parse(b.publishedAt ?? 0) || 0) - (Date.parse(a.publishedAt ?? 0) || 0));

  const picked = [];
  const seen = new Set();
  // The tally must outlive the passes. Resetting it per pass let one author
  // take one in the first pass and two more in the second — three from a cap
  // of two.
  const count = {};
  for (const perAuthor of AUTHOR_PASSES) {
    for (const v of fresh) {
      if (picked.length >= limit) break;
      if (seen.has(v.url)) continue;
      if ((count[v.author] ?? 0) >= perAuthor) continue;
      count[v.author] = (count[v.author] ?? 0) + 1;
      seen.add(v.url);
      picked.push(v);
    }
  }

  return picked.slice(0, limit).map((v, i) => ({ id: `v${i + 1}`, ...v }));
}

export async function fetchVoices(feeds = [], { fetchImpl = fetch, limit = 6, now = Date.now() } = {}) {
  const collected = [];
  const failures = [];

  for (const feed of feeds) {
    const url = typeof feed === 'string' ? feed : feed.url;
    const cfg = typeof feed === 'string' ? { url } : feed;
    try {
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8'
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const items = parseFeed(xml, cfg.outlet ?? cfg.source ?? '');
      // Pair each item with its own block so a podcast duration is read from
      // the right episode rather than the first in the feed.
      const blocks = [...xml.matchAll(/<(?:item|entry)[\s>][\s\S]*?<\/(?:item|entry)>/gi)].map((m) => m[0]);
      items.forEach((it, i) => collected.push(shapeVoice(it, cfg, blocks[i] ?? '')));
    } catch (err) {
      failures.push(`${cfg.author ?? cfg.outlet ?? url}: ${err.message}`);
    }
  }

  if (!collected.length) {
    throw new Error(`no voice feed returned anything${failures.length ? ` (${failures.join('; ')})` : ''}`);
  }
  if (failures.length) console.warn(`  voices: ${failures.length} feed(s) failed — ${failures.join('; ')}`);

  return selectVoices(collected, limit, { now });
}
