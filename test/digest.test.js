import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stem, terms, properNouns, similarity, featurise, cluster, SAME_EVENT, statesAFact, dedupeGroup, publishersIn, extractLine, rankEvents, corroborated, usable, buildDigest, statedEvents, dedupeStated } from '../src/sources/digest.js';

const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const at = (hoursAgo) => new Date(NOW - hoursAgo * 3600000).toISOString();
const story = (headline, source, extra = {}) =>
  ({ headline, source, publisher: extra.publisher ?? source, url: `https://x/${Math.random()}`, publishedAt: at(2), ...extra });

test('stem collapses the plural and participle forms a headline varies', () => {
  // The collision this exists for: one outlet writes "strike", another "strikes".
  assert.equal(stem('strikes'), stem('strike'));
  assert.equal(stem('bombed'), 'bomb');
  assert.equal(stem('bombing'), 'bomb');
});

test('stem handles the plural forms that are not a bare s', () => {
  assert.equal(stem('boxes'), 'box');
  assert.equal(stem('studies'), 'study');
  assert.equal(stem('churches'), 'church');
});

test('stem leaves words that merely end in s alone', () => {
  // Stripping these produces nonsense that collides with unrelated words.
  assert.equal(stem('crisis'), 'crisis');
  assert.equal(stem('census'), 'census');
  assert.equal(stem('press'), 'press');
});

test('terms drops stopwords and short words', () => {
  const t = terms('The US has been in a strike on Cuba');
  assert.ok(t.has('strike'));
  assert.ok(t.has('cuba'));
  assert.ok(!t.has('the'));
  assert.ok(!t.has('been'));
});

test('properNouns picks names, not the first word of a sentence', () => {
  const n = properNouns('Trump chose a limited strike on Cuba');
  assert.ok(n.has('cuba'));
  assert.ok(!n.has('chose'));
  // "Trump" leads the sentence, so capitalisation alone does not prove a name.
  assert.ok(!n.has('trump'));
});

test('properNouns keeps an all-caps acronym even when it leads', () => {
  assert.ok(properNouns('NATO expands its eastern presence').has('nato'));
});

test('similarity groups coverage that shares a distinctive name', () => {
  // These are the same event and each names things the other never mentions.
  // Jaccard punished them for that; containment is what makes them match.
  const a = featurise(story('Dollar Strengthens After U.S. Attack on Cuba', 'WSJ'));
  const b = featurise(story('Do the US strikes on Cuba violate international law?', 'BBC'));
  assert.ok(similarity(a, b) >= SAME_EVENT, `scored ${similarity(a, b)}`);
});

test('similarity keeps genuinely different stories apart', () => {
  const a = featurise(story('Nvidia unveils a new datacenter chip', 'WSJ'));
  const b = featurise(story('Storm warnings issued across the Gulf Coast', 'NPR'));
  assert.ok(similarity(a, b) < SAME_EVENT);
});

test('cluster chains coverage of one event and leaves others alone', () => {
  const groups = cluster([
    story('US strikes military sites in Cuba', 'BBC'),
    story('What questions remain after the US strike on Cuba?', 'Fox News'),
    story('Asian stocks rise amid hopes the Cuba attack is contained', 'WSJ'),
    story('Apple ships a new iPhone in March', 'Ars Technica')
  ]);
  const big = groups.sort((a, b) => b.length - a.length)[0];
  assert.equal(big.length, 3);
  assert.equal(groups.length, 2);
});

test('statesAFact rejects questions and reaction pieces', () => {
  assert.ok(statesAFact('US strikes military sites in Cuba'));
  assert.ok(!statesAFact('Do the US strikes on Cuba violate international law?'));
  assert.ok(!statesAFact('How Americans feel about the Cuba strikes'));
  assert.ok(!statesAFact("What's next after US strikes on Cuba"));
  assert.ok(!statesAFact('Castro\u2019s daughter reacts to the strikes'));
});

test('dedupeGroup collapses one article syndicated across two feeds', () => {
  const out = dedupeGroup([
    story('The Misguided Government Rule Creating AI Blind Spots', 'WSJ Markets'),
    story('The Misguided Government Rule Creating AI Blind Spots', 'WSJ Tech')
  ]);
  assert.equal(out.length, 1);
});

test('publishersIn counts newsrooms, not feeds', () => {
  const group = [
    story('A', 'WSJ Markets', { publisher: 'WSJ' }),
    story('B', 'WSJ Tech', { publisher: 'WSJ' }),
    story('C', 'BBC')
  ];
  assert.deepEqual(publishersIn(group).sort(), ['BBC', 'WSJ']);
});

test('extractLine prefers a plain statement over a question', () => {
  const line = extractLine([
    story('Do the US strikes on Cuba violate international law?', 'BBC'),
    story('US strikes military sites in Cuba', 'NPR')
  ]);
  assert.equal(line, 'US strikes military sites in Cuba');
});

test('extractLine falls back to the cluster when nothing states a fact', () => {
  // A whole cluster of follow-ups is exactly the case a written line solves.
  const line = extractLine([story("What's next after US strikes on Cuba?", 'BBC')]);
  assert.equal(line, "What's next after US strikes on Cuba?");
});

test('rankEvents puts breadth of coverage above volume from one newsroom', () => {
  const broad = [story('x', 'BBC'), story('y', 'NPR'), story('z', 'WSJ')];
  const deep = [story('a', 'Fox News'), story('b', 'Fox News'), story('c', 'Fox News'), story('d', 'Fox News')];
  const ranked = rankEvents([deep, broad], { now: NOW });
  assert.equal(ranked[0].publishers.length, 3, 'three newsrooms outrank four pieces from one');
});

test('corroborated rejects a lone feature', () => {
  assert.ok(!corroborated({ publishers: ['WSJ'], group: [story('Cheap Swiss watches are having a moment', 'WSJ')] }));
  assert.ok(corroborated({ publishers: ['WSJ'], group: [story('a', 'WSJ'), story('b', 'WSJ')] }));
  assert.ok(corroborated({ publishers: ['WSJ', 'BBC'], group: [story('a', 'WSJ')] }));
});

test('usable drops stale items, junk and anything without a headline', () => {
  const pool = [
    story('Fresh enough', 'BBC', { publishedAt: at(4) }),
    story('Far too old', 'BBC', { publishedAt: at(200) }),
    story('Junk', 'BBC'),
    { source: 'BBC', publishedAt: at(1) }
  ];
  const out = usable(pool, { now: NOW, isJunk: (s) => s.headline === 'Junk' });
  assert.deepEqual(out.map((s) => s.headline), ['Fresh enough']);
});

test('buildDigest returns ranked events with their sources attached', () => {
  const pool = [
    story('US strikes military sites in Cuba', 'BBC'),
    story('What remains unanswered after the US strike on Cuba?', 'Fox News'),
    story('A lone unrelated feature', 'WSJ')
  ];
  const out = buildDigest(pool, { now: NOW, isJunk: () => false });
  assert.equal(out.length, 1, 'the lone feature is not an event');
  assert.equal(out[0].pieces, 2);
  assert.deepEqual(out[0].publishers.sort(), ['BBC', 'Fox News']);
  assert.equal(out[0].written, false);
  assert.ok(out[0].sources.every((s) => s.url && s.headline));
});

test('buildDigest honours its limit', () => {
  const pool = [];
  for (let i = 0; i < 12; i += 1) {
    pool.push(story(`Topic${i} alpha event happened`, 'BBC'), story(`Topic${i} alpha event continues`, 'NPR'));
  }
  assert.ok(buildDigest(pool, { now: NOW, isJunk: () => false, limit: 4 }).length <= 4);
});

/* ------------------------------------------------- corroboration, kept -- */

const piece = (headline, source, hoursAgo = 1) => ({
  headline, source, url: `https://x/${encodeURIComponent(headline)}`,
  summary: headline, topic: 'tech',
  publishedAt: new Date(Date.now() - hoursAgo * 3600000).toISOString()
});

test('a single-outlet story is dropped however interesting its subject', () => {
  // This was briefly exempted for watchlist names, on the theory that scoops
  // are single-outlet. In practice the exemption admitted features — "SpaceX
  // made Future Ventures' investors a lot of money", "Nvidia's biggest
  // startup bets since 2023" — and no scoops, so it is gone.
  assert.equal(buildDigest([piece('Cheap Swiss Watches Are Having a Moment', 'WSJ')]).length, 0);
  assert.equal(buildDigest([piece('Nvidia says it will build a plant in Arizona', 'WSJ')]).length, 0);
});

test('two newsrooms on one event is enough', () => {
  const out = buildDigest([
    piece('A major earthquake struck the capital on Monday', 'NPR'),
    piece('A major earthquake struck the capital on Monday night', 'BBC')
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].publishers.length, 2);
});

/* ------------------------------------------------ only events that are stated -- */

test('a cluster the writer could not state is dropped', () => {
  // The exact shape of 2026-12-29: two written, two left as raw headlines, one
  // of them a follow-up feature about the event summarised above it.
  const events = [
    { written: true,  line: 'The United States carried out strikes on Cuba.' },
    { written: false, line: 'Life goes on in Havana the day after' },
    { written: false, line: 'Coinbase Loses Estimated $86 Million in Christmas Day Hack' },
    { written: true,  line: 'U.S. stocks fell as Treasury yields rose.' }
  ];
  const out = statedEvents(events);
  assert.equal(out.length, 2);
  assert.ok(out.every((e) => e.written));
  assert.match(out[0].line, /strikes on Cuba/);
});

test('with nothing written the headlines come back rather than the section emptying', () => {
  // No credential is not the same as no news.
  const events = [{ written: false, line: 'A' }, { written: false, line: 'B' }];
  assert.deepEqual(statedEvents(events), events);
});

test('all written passes everything through untouched', () => {
  const events = [{ written: true, line: 'A' }, { written: true, line: 'B' }];
  assert.deepEqual(statedEvents(events), events);
});

test('an empty digest stays empty', () => {
  assert.deepEqual(statedEvents([]), []);
  assert.deepEqual(statedEvents(), []);
});

/* ---------------------------------------------- one event, stated once -- */

test('two clusters describing one event collapse to the better-backed line', () => {
  // Clustering compares headlines, which are written to differ: "U.S. strikes
  // on Cuba send ripples abroad" and "Life goes on in Havana the day after"
  // score 0.20 against a 0.32 threshold and stay apart. Once both are stated
  // plainly the page said the same thing twice.
  const out = dedupeStated([
    { line: 'The United States carried out strikes on Cuba.', publishers: ['NPR','BBC','Fox','WSJ'], pieces: 16, written: true },
    { line: 'The United States attacked Havana.', publishers: ['NPR','BBC','Fox'], pieces: 3, written: true },
    { line: 'U.S. stocks slipped as Treasury yields rose.', publishers: ['WSJ'], pieces: 2, written: true }
  ]);
  assert.equal(out.length, 2);
  assert.match(out[0].line, /strikes on Cuba/, 'the four-outlet line survives, not the three');
  assert.match(out[1].line, /stocks slipped/);
});

test('distinct events are never merged', () => {
  const events = [
    { line: 'The United States carried out strikes on Cuba.', publishers: ['NPR'], pieces: 2 },
    { line: 'U.S. stocks slipped as Treasury yields rose.', publishers: ['WSJ'], pieces: 2 },
    { line: 'The Federal Reserve held interest rates steady.', publishers: ['BBC'], pieces: 2 },
    { line: 'Nvidia reported record quarterly revenue.', publishers: ['CNBC'], pieces: 2 }
  ];
  assert.equal(dedupeStated(events).length, 4);
});

test('the better-backed line wins whichever order they arrive in', () => {
  const weak = { line: 'The United States attacked Havana.', publishers: ['NPR'], pieces: 1 };
  const strong = { line: 'The United States carried out strikes on Cuba.', publishers: ['NPR','BBC','Fox'], pieces: 9 };
  for (const pair of [[weak, strong], [strong, weak]]) {
    const out = dedupeStated(pair);
    assert.equal(out.length, 1);
    assert.match(out[0].line, /strikes on Cuba/);
  }
});

test('an empty or single digest is returned untouched', () => {
  assert.deepEqual(dedupeStated([]), []);
  assert.deepEqual(dedupeStated(), []);
  const one = [{ line: 'A thing happened.', publishers: ['NPR'], pieces: 1 }];
  assert.deepEqual(dedupeStated(one), one);
});
