import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify, decodeEntities, dedupe, fetchNews, fingerprint, looksLikeFiller, looksLikeJunk, parseFeed, readMinutes, selectStories, toIso, toText
} from '../src/sources/news.js';

/* Fixtures shaped like what outlets actually send, warts included. */

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Example Wire</title>
  <item>
    <title><![CDATA[Fed holds rates, signals one cut in 2027]]></title>
    <link>https://example.com/fed-holds</link>
    <pubDate>Mon, 28 Dec 2026 14:05:00 GMT</pubDate>
    <description><![CDATA[<p>The committee left the target range unchanged.</p><img src="https://t.example.com/px.gif"/>]]></description>
  </item>
  <item>
    <title>Housing starts fall &amp; permits slip</title>
    <link>https://example.com/housing</link>
    <pubDate>Mon, 28 Dec 2026 12:00:00 GMT</pubDate>
    <description>Mortgage rates near 6&#37; kept buyers home. Builders don&#39;t expect relief.</description>
  </item>
  <item>
    <title>No link here</title>
    <pubDate>Mon, 28 Dec 2026 11:00:00 GMT</pubDate>
  </item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Atom</title>
  <link rel="self" href="https://atom.example.com/feed"/>
  <entry>
    <title>Chip maker lifts data center capex guidance</title>
    <link rel="alternate" href="https://atom.example.com/capex"/>
    <updated>2026-12-28T13:30:00Z</updated>
    <summary>Spending guidance rose again for the fourth straight quarter.</summary>
  </entry>
</feed>`;

/* ------------------------------------------------------------- text -- */

test('named and numeric entities both decode', () => {
  assert.equal(decodeEntities('AT&amp;T &#39;26 &rsquo;s &#x2014; end'), "AT&T '26 \u2019s \u2014 end");
});

test('an out-of-range code point is dropped rather than thrown', () => {
  assert.doesNotThrow(() => decodeEntities('bad &#1114112; point'));
  assert.equal(decodeEntities('bad &#1114112; point'), 'bad  point');
});

test('an unknown entity is left alone rather than mangled', () => {
  assert.equal(decodeEntities('a &notreal; b'), 'a &notreal; b');
});

test('HTML, CDATA and tracking pixels are stripped to text', () => {
  assert.equal(
    toText('<![CDATA[<p>Hello  there</p><img src="x.gif"/>]]>'),
    'Hello there'
  );
});

test('an unparseable date becomes null, not 1970', () => {
  assert.equal(toIso('not a date'), null);
  assert.equal(toIso(''), null);
  assert.equal(toIso('Mon, 28 Dec 2026 14:05:00 GMT'), '2026-12-28T14:05:00.000Z');
});

/* ---------------------------------------------------------- parsing -- */

test('RSS items parse, including CDATA titles and entity-laden summaries', () => {
  const items = parseFeed(RSS, 'Example Wire');
  assert.equal(items.length, 2, 'the item with no link must be dropped');
  assert.equal(items[0].headline, 'Fed holds rates, signals one cut in 2027');
  assert.equal(items[0].url, 'https://example.com/fed-holds');
  assert.equal(items[0].publishedAt, '2026-12-28T14:05:00.000Z');
  assert.ok(!items[0].summary.includes('<'), 'summary must carry no markup');
  assert.equal(items[1].headline, 'Housing starts fall & permits slip');
  assert.ok(items[1].summary.includes("don't"), 'numeric entity should decode');
});

test('Atom entries parse and take the alternate link, not the feed self link', () => {
  const items = parseFeed(ATOM);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://atom.example.com/capex');
  assert.equal(items[0].source, 'Example Atom', 'falls back to the feed title');
});

test('an empty or junk document yields no stories instead of throwing', () => {
  assert.deepEqual(parseFeed(''), []);
  assert.deepEqual(parseFeed('<html><body>not a feed</body></html>'), []);
});

/* ------------------------------------------------------ classifying -- */

test('short keywords respect word boundaries', () => {
  // The reason classify uses boundaries: these must NOT read as tech.
  const said = classify({ headline: 'Governor said retail sales fell', summary: 'He said it again.' });
  assert.notEqual(said, 'tech', '"said" and "retail" must not match the keyword ai');
});

test('ai as a standalone word does classify as tech', () => {
  assert.equal(classify({ headline: 'AI spending reshapes the data center', summary: '' }), 'tech');
});

test('the strongest topic wins', () => {
  const t = classify({ headline: 'Treasury yields jump as the Fed signals a rate cut',
                       summary: 'Bond markets repriced; stocks fell.' });
  assert.equal(t, 'markets');
});

test('a story matching nothing falls back rather than vanishing', () => {
  assert.equal(classify({ headline: 'Local bakery wins a prize', summary: 'Pastry.' }), 'national');
  assert.equal(classify({ headline: 'Nothing here', summary: '' }, 'tech'), 'tech');
});

/* -------------------------------------------------------- deduping -- */

test('the same URL twice is one story', () => {
  const out = dedupe([
    { headline: 'A', url: 'https://x.com/1' },
    { headline: 'B', url: 'https://x.com/1' }
  ]);
  assert.equal(out.length, 1);
});

test('a syndicated near-duplicate headline is one story', () => {
  const out = dedupe([
    { headline: 'Fed holds rates steady, signals one cut in 2027', url: 'https://a.com/1' },
    { headline: 'Fed holds rates steady and signals one cut in 2027', url: 'https://b.com/2' }
  ]);
  assert.equal(out.length, 1, 'two outlets, one story');
});

test('genuinely different stories are kept apart', () => {
  const out = dedupe([
    { headline: 'Fed holds rates steady this December', url: 'https://a.com/1' },
    { headline: 'Housing starts fall sharply across the midwest', url: 'https://b.com/2' }
  ]);
  assert.equal(out.length, 2);
});

test('a headline of only short words still gets through', () => {
  assert.equal(fingerprint('It is on us'), '');
  assert.equal(dedupe([{ headline: 'It is on us', url: 'https://a.com/1' }]).length, 1);
});

/* ------------------------------------------------------- selecting -- */

// Each headline needs genuinely different long words: dedupe fingerprints on
// words over three characters, so "story 1" and "story 2" are the same story
// as far as it is concerned — which is the point of it.
const SUBJECTS = ['refunding', 'breadth', 'guidance', 'payrolls', 'inventories',
                  'spreads', 'issuance', 'revisions', 'buybacks', 'downgrades'];

// The fixtures are dated, and selectStories drops stories over 48 hours old,
// so every test here pins `now` to the fixtures' own morning. Without it this
// suite would quietly start failing two days after it was written.
const NOW = Date.UTC(2026, 11, 28, 18, 0, 0);

const many = (topic, n) => Array.from({ length: n }, (_, i) => ({
  headline: `Quarterly ${SUBJECTS[i % SUBJECTS.length]} surprises analysts`,
  url: `https://x.com/${topic}/${i}`,
  source: 'Wire',
  publishedAt: new Date(Date.UTC(2026, 11, 28, 12, 0, 0) - i * 60000).toISOString(),
  summary: 'Treasury yields and the Fed moved.'
}));

test('one loud topic cannot crowd out the brief', () => {
  const stories = selectStories(many('markets', 10), [{ id: 'markets', weight: 3 }], 8, { now: NOW });
  assert.ok(stories.length > 0);
  // Only one topic exists here, so the cap cannot be tested by topic mix;
  // what matters is that it still fills to the limit rather than stopping at 2.
  assert.equal(stories.length, 8, 'the second pass must fill the brief');
});

test('the first two stories are leads and the rest are not', () => {
  const stories = selectStories(many('markets', 5), [], 5, { now: NOW });
  assert.equal(stories[0].weight, 'lead');
  assert.equal(stories[1].weight, 'lead');
  assert.equal(stories[2].weight, 'standard');
});

test('stories come out newest first with sequential ids', () => {
  const stories = selectStories(many('markets', 4), [], 4, { now: NOW });
  const times = stories.map((s) => Date.parse(s.publishedAt));
  assert.deepEqual([...times].sort((a, b) => b - a), times, 'must be newest first');
  assert.deepEqual(stories.map((s) => s.id), ['s1', 's2', 's3', 's4']);
});

test('whyItMatters is null, never invented', () => {
  for (const s of selectStories(many('markets', 3), [], 3, { now: NOW })) {
    assert.equal(s.whyItMatters, null);
  }
});

test('read time is null rather than a guess dressed as a measurement', () => {
  // A feed gives a summary, not the article. The old estimate returned "2m"
  // for every story on the page, which reads as information and is not.
  assert.equal(readMinutes(), null);
  assert.equal(readMinutes('a summary of some length'), null);
});

/* -------------------------------------------------------- fetching -- */

const ok = (body) => ({ ok: true, status: 200, text: async () => body });

test('one dead feed does not kill the brief', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.includes('dead')) throw new Error('ECONNREFUSED');
    return ok(RSS);
  };
  const { stories } = await fetchNews(
    [{ url: 'https://dead.example.com/feed', source: 'Dead' },
     { url: 'https://live.example.com/feed', source: 'Live' }],
    [], { fetchImpl, now: NOW }
  );
  assert.equal(calls, 2);
  assert.ok(stories.length >= 1, 'the live feed still produced stories');
  assert.equal(stories[0].source, 'Live');
});

test('a non-200 is a failed feed, not a story', async () => {
  await assert.rejects(
    () => fetchNews([{ url: 'https://x/feed', source: 'X' }], [],
                    { fetchImpl: async () => ({ ok: false, status: 503, text: async () => '' }) }),
    /no feed returned a story/
  );
});

test('every feed failing is an error the build can fall back from', async () => {
  await assert.rejects(
    () => fetchNews([{ url: 'https://x/feed' }], [], { fetchImpl: async () => { throw new Error('nope'); } }),
    /no feed returned a story/
  );
});

test('RSS and Atom feeds merge into one ranked brief', async () => {
  const fetchImpl = async (url) => ok(url.includes('atom') ? ATOM : RSS);
  const { stories, pool } = await fetchNews(
    [{ url: 'https://x/rss', source: 'Wire' }, { url: 'https://x/atom', source: 'Atom Co' }],
    [{ id: 'markets', weight: 3 }, { id: 'tech', weight: 2 }], { fetchImpl, now: NOW }
  );
  // The pool is everything collected, which the digest clusters; stories is
  // the ranked selection the page lists.
  assert.ok(pool.length >= stories.length);
  assert.equal(stories.length, 3, 'two RSS items plus one Atom entry');
  assert.ok(stories.some((s) => s.source === 'Atom Co'));
  assert.ok(stories.every((s) => s.url.startsWith('https://')));
});

/* ------------------------------------------- the real-feed regressions -- */
/* Everything below was found by running the parser against live feeds, not
 * by imagining what a feed might do.                                       */

test('a double-encoded entity decodes all the way', () => {
  // Fox sends &amp;apos; where it means an apostrophe. One pass left "&apos;"
  // sitting in the headline on the page.
  assert.equal(decodeEntities('Clancy&amp;apos;s trial'), "Clancy's trial");
  assert.equal(decodeEntities('AT&amp;amp;T'), 'AT&T');
});

test('decoding terminates on a deliberately nested entity', () => {
  const nasty = '&amp;'.repeat(50) + 'apos;';
  assert.doesNotThrow(() => decodeEntities(nasty));
  assert.ok(decodeEntities(nasty).length <= nasty.length);
});

test('sports and betting sections are recognised by URL, not headline', () => {
  // The headline alone said "Military Bowl", which classified as geopolitics.
  assert.ok(looksLikeJunk({ url: 'https://www.foxnews.com/outkick-betting/army-vs-virginia-tech' }));
  assert.ok(looksLikeJunk({ url: 'https://example.com/sports/game-recap' }));
  assert.ok(!looksLikeJunk({ url: 'https://www.federalreserve.gov/newsevents/pressreleases/a.htm' }));
  assert.ok(!looksLikeJunk({ url: '' }), 'a missing URL is not junk by default');
});

test('junk never reaches the brief even when it is the newest thing going', () => {
  const stories = selectStories([
    { headline: 'Army vs Virginia Tech Military Bowl best bets today',
      url: 'https://foxnews.com/outkick-betting/army', source: 'Fox', summary: 'Picks.',
      publishedAt: new Date(NOW - 60000).toISOString() },
    { headline: 'Federal Reserve issues December policy statement',
      url: 'https://federalreserve.gov/press/a.htm', source: 'Fed', summary: 'Rates held.',
      publishedAt: new Date(NOW - 3600000).toISOString() }
  ], [], 8, { now: NOW });
  assert.equal(stories.length, 1);
  assert.equal(stories[0].source, 'Fed');
});

test('one high-volume outlet cannot own the brief', () => {
  // Fox filled four of eight slots on the first real run purely by publishing
  // more often than anyone else.
  const loud = Array.from({ length: 10 }, (_, i) => ({
    headline: `Loud outlet reports ${SUBJECTS[i]} developments overnight`,
    url: `https://loud.com/${i}`, source: 'Loud', summary: 'Something happened.',
    publishedAt: new Date(NOW - i * 60000).toISOString()
  }));
  const quiet = [{
    headline: 'Central bank publishes its quarterly refunding projections',
    url: 'https://quiet.gov/1', source: 'Quiet', summary: 'Treasury yields moved.',
    publishedAt: new Date(NOW - 10 * 3600000).toISOString()
  }];
  const stories = selectStories([...loud, ...quiet], [], 4, { now: NOW });
  assert.ok(stories.some((s) => s.source === 'Quiet'),
    'the quieter outlet must still get in despite being older');
  assert.ok(stories.filter((s) => s.source === 'Loud').length < 4,
    'the loud outlet must not take every slot');
});

test('the source cap relaxes rather than leaving the brief half empty', () => {
  const only = Array.from({ length: 6 }, (_, i) => ({
    headline: `Single outlet covers ${SUBJECTS[i]} across the country`,
    url: `https://only.com/${i}`, source: 'Only', summary: 'Report.',
    publishedAt: new Date(NOW - i * 60000).toISOString()
  }));
  assert.equal(selectStories(only, [], 5, { now: NOW }).length, 5,
    'with one outlet alive, five stories beat two');
});

test('a stale story is left out of a morning brief', () => {
  const stories = selectStories([
    { headline: 'Something that happened last week entirely', url: 'https://x.com/old',
      source: 'X', summary: 'Old.', publishedAt: new Date(NOW - 10 * 24 * 3600000).toISOString() }
  ], [], 8, { now: NOW });
  assert.equal(stories.length, 0);
});

test('an undated story is kept rather than silently losing its outlet', () => {
  const stories = selectStories([
    { headline: 'Outlet that omits dates publishes something useful', url: 'https://x.com/nodate',
      source: 'X', summary: 'No date given.', publishedAt: null }
  ], [], 8, { now: NOW });
  assert.equal(stories.length, 1);
});

/* ------------------------------------------ podcast URL fallbacks -- */
/* Of ten real podcast feeds, four carried no per-episode <link> at all and
 * one carried five in nine hundred episodes. Requiring <link> discarded those
 * shows silently, and the section filled with duplicates from the rest.      */

const episode = (inner) => `<rss><channel><title>Show</title><item>
  <title>An episode</title><pubDate>Mon, 28 Dec 2026 09:00:00 GMT</pubDate>
  <description>Notes.</description>${inner}</item></channel></rss>`;

test('a real link still wins over every fallback', () => {
  const [it] = parseFeed(episode(`
    <link>https://show.example.com/ep/1</link>
    <guid isPermaLink="true">https://guid.example.com/1</guid>
    <enclosure url="https://audio.example.com/1.mp3" type="audio/mpeg"/>`));
  assert.equal(it.url, 'https://show.example.com/ep/1');
});

test('a permalink guid stands in when there is no link', () => {
  const [it] = parseFeed(episode('<guid isPermaLink="true">https://guid.example.com/1</guid>'));
  assert.equal(it.url, 'https://guid.example.com/1');
});

test('a guid marked as not a permalink is not used as one', () => {
  const [it] = parseFeed(episode(`
    <guid isPermaLink="false">https://guid.example.com/1</guid>
    <enclosure url="https://audio.example.com/1.mp3" type="audio/mpeg"/>`));
  assert.equal(it.url, 'https://audio.example.com/1.mp3', 'must skip to the enclosure');
});

test('an opaque guid is not mistaken for a URL', () => {
  const [it] = parseFeed(episode(`
    <guid>e8b1f2a4-0000-4a11-9c3d-abc123</guid>
    <enclosure url="https://audio.example.com/1.mp3" type="audio/mpeg"/>`));
  assert.equal(it.url, 'https://audio.example.com/1.mp3');
});

test('the audio file is the last resort, and better than dropping the episode', () => {
  const [it] = parseFeed(episode('<enclosure url="https://audio.example.com/1.mp3" type="audio/mpeg"/>'));
  assert.equal(it.url, 'https://audio.example.com/1.mp3');
});

test('an episode with no link, guid or enclosure is still dropped', () => {
  // There has to be somewhere to send the reader.
  assert.deepEqual(parseFeed(episode('')), []);
});

test('a guid default is treated as a permalink, per the RSS spec', () => {
  // isPermaLink defaults to true when the attribute is absent.
  const [it] = parseFeed(episode('<guid>https://guid.example.com/1</guid>'));
  assert.equal(it.url, 'https://guid.example.com/1');
});

test('looksLikeFiller catches the wire digests the financial desks publish', () => {
  // These exist to be skimmed by traders through the day. They are a column
  // of one-line notes, and they compete for a slot against actual stories.
  for (const headline of [
    'Basic Materials Roundup: Market Talk',
    'Energy Roundup: Market Talk',
    'Press Release: Acme Corp Announces Results',
    'What to Watch in Markets This Week',
    'Stocks to Watch: Nvidia, Tesla'
  ]) {
    assert.ok(looksLikeFiller({ headline }), headline);
    assert.ok(looksLikeJunk({ headline, url: 'https://wsj.com/articles/x' }), headline);
  }
});

test('looksLikeFiller leaves real stories alone', () => {
  for (const headline of [
    'U.S. Stocks Decline Slightly After Cuba Strike',
    'Nvidia beats expectations as datacenter revenue climbs',
    'Fed holds rates steady, signals two cuts next year',
    'Anthropic files confidentially for an IPO',
    'The market talked itself into a recession that never came'
  ]) {
    assert.ok(!looksLikeFiller({ headline }), headline);
  }
});

test('looksLikeFiller tolerates a missing headline', () => {
  assert.equal(looksLikeFiller({}), false);
  assert.equal(looksLikeFiller({ headline: '' }), false);
});
