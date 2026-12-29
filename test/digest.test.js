import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stem, terms, properNouns, similarity, featurise, cluster, SAME_EVENT,
  statesAFact, dedupeGroup, publishersIn, extractLine, rankEvents,
  corroborated, usable, buildDigest
} from '../src/sources/digest.js';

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
