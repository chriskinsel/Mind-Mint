// Builds public/data/brief.json — the single file the webpage reads.
//
// Run it with: npm run build
//
// The page never calls an API. This script does, then writes one JSON file.
// That means: API keys stay out of the browser, the page loads instantly, and
// the whole brief is a plain file you can read, diff, and keep forever.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as sample from './sources/sample.js';
import { quoteOfTheDay, bigIdeas, challengeOfTheDay } from './sources/library.js';
import { fetchWeather } from './sources/weather.js';
import { fetchNews, USER_AGENT, looksLikeJunk } from './sources/news.js';
import { fetchHappenings } from './sources/happenings.js';
import { fetchVoices } from './sources/voices.js';
import { fetchEcon } from './sources/fred.js';
import { fetchMovers, appendHistory } from './sources/movers.js';
import { buildDigest, statedEvents } from './sources/digest.js';
import { writeLines, writeTakes } from './sources/writer.js';
import { resolveAuth, canFederate, federationConfig } from './sources/auth.js';
import { freeTierPace } from './sources/pace.js';
import { linkNews, namesFor, namePattern } from './sources/holdings.js';
import { marketSession } from './sources/session.js';
import { readSeconds, readingTime } from './readtime.js';
import { fetchQuotes } from './sources/quotes.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = resolve(root, 'config/profile.json');
const LIBRARY = resolve(root, 'config/library.json');
const OUT = resolve(root, 'public/data/brief.json');
const UNIVERSE = resolve(root, 'config/universe.json');
// Kept out of public/ deliberately: it is working data for the build, not
// something the page fetches, and it is large enough to matter on a phone.
const HISTORY = resolve(root, 'data/prices.json');

// Which sources are real yet. Flip these to true as each one lands.
// Quote providers need a key, and the key lives in GitHub's Actions secrets
// rather than anywhere in this repository. Whichever is present decides the
// provider, so adding the secret is the only step: no code change, no commit.
// Twelve Data first: it is the only one of the three that also serves the
// movers ranking, so configuring it lights up both sections instead of one.
const QUOTE_KEY = process.env.TWELVEDATA_KEY
               || process.env.FINNHUB_KEY
               || process.env.ALPHAVANTAGE_KEY
               || '';
const QUOTE_PROVIDER = process.env.TWELVEDATA_KEY ? 'twelvedata'
                     : process.env.FINNHUB_KEY    ? 'finnhub'
                     : 'alphavantage';

// The watchlist and the movers ranking bill the same Twelve Data account, so
// they share one credit budget. Paced separately they would overrun the free
// tier's eight-a-minute rate and whichever ran second would start failing.
const pace = QUOTE_PROVIDER === 'twelvedata' ? freeTierPace() : undefined;

// Movers needs batched quotes for five hundred symbols, which is a different
// shape of request from the watchlist's per-symbol history, so it has its own
// key rather than overloading one that may be on a provider without batching.
const MOVERS_KEY = process.env.TWELVEDATA_KEY || '';

// The digest's one-line summaries are written by a model at build time. The
// clustering and ranking work without it; only the wording needs a credential.
//
// Whether one is obtainable is known before the run starts — a key in the
// environment, or the federation variables a GitHub run carries — so the
// banner can be honest without first making a network call that may fail for
// unrelated reasons.
const CAN_WRITE = Boolean(process.env.ANTHROPIC_API_KEY) || canFederate(federationConfig());

// Essays and podcasts are one section on the page, so they are one list here,
// each entry carrying the kind it is. Voices stays unwired while the list is
// empty: a section with nothing in it should fall back and say so, not publish
// a deliberate blank.
const voiceFeeds = (profile) => [
  ...(profile.feeds.essays ?? []).map((f) => ({ kind: 'essay', ...f })),
  ...(profile.feeds.podcasts ?? []).map((f) => ({ kind: 'podcast', ...f }))
];

const WIRED = {
  quotes: Boolean(QUOTE_KEY),
  news: true,
  happenings: true,
  voices: false,   // set from the config below, once there is a list
  // These two called sample data directly and sat outside WIRED, so the
  // banner reported three sample sections when there were five. A banner
  // that under-reports is worse than no banner.
  movers: Boolean(MOVERS_KEY),
  digest: CAN_WRITE,
  trends: true,
  // challenge is curated, not fetched — see challengeOfTheDay. It has no
  // live/sample distinction to report, so it is deliberately absent here.
  weather: true
};

// Sections that came back live this run. A source being down must not take
// the whole brief down with it, so each one falls back to sample data and
// records what actually happened — the banner then tells the reader the
// truth rather than what we intended.
const liveNow = new Set();

async function source(name, fetchLive, fallback) {
  if (!WIRED[name]) return fallback();
  try {
    const value = await fetchLive();
    liveNow.add(name);
    return value;
  } catch (err) {
    console.warn(`  ${name}: live fetch failed — ${err.message}. Falling back to sample.`);
    return fallback();
  }
}

function editionLabel(date, timezone) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    timeZone: timezone
  }).format(date);
}

async function build() {
  const profile = JSON.parse(await readFile(CONFIG, 'utf8'));
  const library = JSON.parse(await readFile(LIBRARY, 'utf8'));
  const now = new Date();
  const tz = profile.brand.timezone || 'America/New_York';

  const editionYmd = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);

  // Fetch first, then build meta — sampleSections has to reflect what the
  // sources actually returned, not what WIRED hoped for.
  // The config decides this one, not a constant.
  WIRED.voices = voiceFeeds(profile).length > 0;

  const weather    = await source('weather',    () => fetchWeather(profile.brand),
                                                () => sample.weather(profile.brand.location));
  const markets    = await source('quotes',     () => { throw new Error('not implemented'); },
                                                () => sample.markets());

  // The tape's prices are the only part of `markets` a provider supplies, and
  // without one they are sample. Whether the market is open is not a price —
  // it is the clock, the calendar and the holiday rules — so it is computed
  // here and is right whether or not a provider ever answers. It used to be a
  // constant in the sample data reading "US equities closed. Next session
  // Monday." on every day of the week, which on a Tuesday afternoon with the
  // market open was wrong twice over.
  Object.assign(markets, marketSession(now));
  console.log(`Session: ${markets.statusNote}`);
  const watchlist  = await source('quotes',     () => fetchQuotes(profile.watchlist,
                                                    { provider: QUOTE_PROVIDER, key: QUOTE_KEY, pace }),
                                                () => sample.watchlist(profile.watchlist));
  // Movers rank within the S&P 500, so they need the whole index priced. The
  // daily change comes from the provider; the monthly change is computed from
  // a price history this build maintains itself, because asking for a month of
  // data for five hundred symbols every morning exceeds any free quota.
  // Five hundred symbols at eight credits a minute is about an hour, so the
  // log says where it is rather than going silent.
  const onProgress = (done, total) => {
    if (done === 1 || done === total || done % 10 === 0) console.log(`  movers: batch ${done}/${total}`);
  };
  const universe = JSON.parse(await readFile(UNIVERSE, 'utf8')).symbols ?? [];
  const priceHistory = await readFile(HISTORY, 'utf8').then(JSON.parse).catch(() => ({}));
  const moversResult = await source('movers', () => fetchMovers(universe, priceHistory,
                                                    { key: MOVERS_KEY, pace, onProgress }),
                                              () => null);
  const movers     = moversResult
    ? { daily: moversResult.daily, monthly: moversResult.monthly,
        monthlyReady: moversResult.monthlyReady, universeSize: moversResult.universeSize,
        priced: moversResult.priced }
    // Same rule as the watchlist: no invented moves. An empty list that
    // explains itself beats five fabricated tickers that look like a ranking.
    : { daily: [], monthly: [], monthlyReady: false, awaitingPrices: true };
  const happenings = await source('happenings', () => fetchHappenings({ userAgent: USER_AGENT }),
                                                () => sample.happenings());
  const newsResult = await source('news',       () => fetchNews(profile.feeds.news, profile.topics),
                                                () => ({ stories: sample.stories(), pool: [] }));
  const stories    = newsResult.stories;

  // What happened, as events rather than articles: the morning's coverage
  // clustered so that six pieces about one strike read as one line. Clustering
  // needs no key; the wording of each line does, and falls back to the
  // plainest headline in the cluster, marked as not written.
  // The names on the watchlist, so a single-outlet story about one of them is
  // not filtered out for lack of a second newsroom. A scoop about something
  // you hold is the case the corroboration rule gets wrong.
  const follows = profile.watchlist
    .flatMap((w) => namesFor(w))
    .map((n) => namePattern(n))
    .filter(Boolean);
  const clustered = buildDigest(newsResult.pool, { isJunk: looksLikeJunk, follows });
  const written = clustered.length
    ? await source('digest', async () => writeLines(clustered, { ...(await resolveAuth()) }),
                             () => clustered)
    : [];

  const digest = statedEvents(written);
  if (digest.length < written.length) {
    console.log(`  digest: dropped ${written.length - digest.length} cluster(s) with no event to state`);
  }
  // Voices are fetched, then read. The fetch is what the section is; the
  // reading is what makes it worth opening — an episode title is written to
  // win a click, so it is the worst available summary of the thought in it.
  // Without a credential the lines are null and the rows show titles, which
  // is what the section was before.
  const voiceList  = await source('voices',     () => fetchVoices(voiceFeeds(profile)),
                                                () => sample.voices());
  //
  // Deliberately not a source(): a take that cannot be written does not make
  // the section sample data. The voices are real either way — only the line
  // above each one is missing, and the row says so by showing the title.
  let written = voiceList;
  if (voiceList.length && CAN_WRITE) {
    try {
      written = await writeTakes(voiceList, { ...(await resolveAuth()) });
    } catch (err) {
      console.warn(`  voices: no takeaways written — ${err.message}`);
    }
  }
  // Same rule the digest uses, and for the same reason: the section is for
  // ideas, and a show whose notes were only sponsors and a guest bio has none
  // to give. Keeping the filter here rather than in the page means brief.json
  // holds what the page shows, so the reading time measures the real thing —
  // it was counting six voices against three rendered.
  const voices = written.some((v) => v.takeaway) ? written.filter((v) => v.takeaway) : written;
  const voicesQuiet = written.length - voices.length;
  if (voicesQuiet) {
    console.log(`  voices: ${voicesQuiet} show(s) posted nothing worth pulling out`);
  }
  // One fetch feeds both: the Trends charts and the Challenge module's number.
  const econ       = await source('trends',     () => fetchEcon(library.trends,
                                                    (library.challenges ?? [])
                                                      .map((c) => c.number?.series)
                                                      .filter(Boolean)),
                                                () => ({ trends: sample.trends(), series: {} }));
  const trends     = econ.trends;

  // Written, not fetched, so it never falls back — but its number comes from
  // whatever FRED returned above, and reads null if that failed.
  const challenge  = challengeOfTheDay(library, editionYmd, econ.series) ?? sample.challenge();

  const unwired = Object.keys(WIRED).filter((k) => !liveNow.has(k));

  const brief = {
    meta: {
      generatedAt: now.toISOString(),
      edition: editionLabel(now, tz),
      brand: profile.brand,
      dataMode: unwired.length ? 'sample' : 'live',
      sampleSections: unwired,
      today: editionYmd,
      topics: profile.topics,
      preferences: profile.preferences,
      // Filled in below, once there is a brief to measure.
      readSeconds: 0,
      readingTime: ''
    },

    weather,
    markets,
    watchlist,
    movers,
    happenings,
    trends,
    digest,
    stories,
    voices,
    challenge,

    // Curated, not fetched. Real from day one.
    quote:      quoteOfTheDay(library, editionYmd),
    bigIdeas:   bigIdeas(library, editionYmd, 2)
  };

  // Both halves of this were already in the brief and nothing put them
  // together: seven holdings on one side, the day's headlines on the other.
  // Runs after the brief is assembled because it reads the digest and the
  // story pool, and writes only onto the watchlist.
  brief.watchlist = linkNews(brief.watchlist, brief);
  const touched = brief.watchlist.filter((w) => w.inTheNews.length);
  if (touched.length) {
    console.log(`In the news: ${touched.map((w) => w.symbol).join(', ')}`);
  }

  // The page is for someone who gives it ninety seconds. Measuring that here
  // is what keeps it true: sections get added, each defensible on its own, and
  // without a number in the build log nobody notices the morning brief has
  // quietly become a morning read.
  brief.meta.voicesQuiet = voicesQuiet;
  brief.meta.readSeconds = readSeconds(brief);
  brief.meta.readingTime = readingTime(brief);

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(brief, null, 2) + '\n', 'utf8');

  // Append today's closes so tomorrow's build can measure a month. Written
  // only when prices actually came back: recording a day of nothing would
  // shift the monthly window without adding an observation to it.
  if (moversResult?.prices) {
    const updated = appendHistory(priceHistory, moversResult.prices, editionYmd);
    await mkdir(dirname(HISTORY), { recursive: true });
    await writeFile(HISTORY, JSON.stringify(updated) + '\n', 'utf8');
    const deepest = Math.max(0, ...Object.values(updated).map((v) => v.length));
    console.log(`Price history: ${Object.keys(updated).length} symbols, ${deepest} sessions deep`);
  }

  const kb = (JSON.stringify(brief).length / 1024).toFixed(1);
  console.log(`Wrote public/data/brief.json  (${kb} KB, mode: ${brief.meta.dataMode})`);
  console.log(`At a glance: ${brief.meta.readSeconds}s to read (${brief.meta.readingTime})`);
  if (brief.meta.readSeconds > 120) {
    console.warn(`  ⚠ over the two-minute budget by ${brief.meta.readSeconds - 120}s. ` +
                 `Something needs to come off the glance view, not just be made shorter.`);
  }
  if (unwired.length) console.log(`Still sample: ${unwired.join(', ')}`);
}

build().catch((err) => {
  console.error('Build failed:', err.message);
  process.exit(1);
});
