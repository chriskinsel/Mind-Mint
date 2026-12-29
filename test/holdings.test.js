import test from 'node:test';
import assert from 'node:assert/strict';
import { namePattern, namesFor, headlinePool, mentionsOf, linkNews } from '../src/sources/holdings.js';

const pool = (...headlines) => headlines.map((h, i) => ({ headline: h, source: 'Wire', url: `u${i}` }));

test('a holding in the news is found and carries the headline that found it', () => {
  const hits = mentionsOf({ name: 'Nvidia' }, pool(
    'Nvidia beats expectations as data-centre revenue doubles',
    'Something else entirely'
  ));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].matched, 'Nvidia');
  assert.match(hits[0].headline, /data-centre/);
});

test('matching ignores case, because headlines capitalise however they like', () => {
  assert.equal(mentionsOf({ name: 'Nvidia' }, pool('NVIDIA announces a new chip')).length, 1);
  assert.equal(mentionsOf({ name: 'SpaceX' }, pool('spacex launches again')).length, 1);
});

test('a name inside a longer word is not a match', () => {
  // The whole reason for the word boundaries.
  assert.equal(mentionsOf({ name: 'Anthropic' }, pool('Anthropological study of markets')).length, 0);
  assert.equal(mentionsOf({ name: 'Apple' }, pool('Applecart upset in Brussels')).length, 0);
  assert.equal(mentionsOf({ name: 'Tesla' }, pool('Teslas are not mentioned here')).length, 0);
});

test('punctuation around the name still counts', () => {
  for (const h of ['Tesla, Inc. posts a loss', '"Tesla" is the subject', 'Shares of Tesla fell', 'Up next: Tesla']) {
    assert.equal(mentionsOf({ name: 'Tesla' }, pool(h)).length, 1, h);
  }
});

test('an index is matched by what headlines actually call it', () => {
  assert.equal(mentionsOf({ name: 'S&P 500' }, pool('S&P 500 falls as yields climb')).length, 1,
    'the ampersand must not break the pattern');
  assert.equal(mentionsOf({ name: 'Nasdaq 100', aka: ['Nasdaq'] }, pool('Nasdaq slides 2%')).length, 1);
});

test('tickers are never matched, because they are words', () => {
  // ANT, SPY and QQQ as bare tickers would light up on ordinary prose and on
  // any all-caps headline.
  const hits = mentionsOf({ symbol: 'ANT', name: 'Anthropic' }, pool(
    'ANT COLONY DISCOVERED', 'A SPY THRILLER TOPS THE CHARTS'
  ));
  assert.deepEqual(hits, []);
});

test('a name too short to be meaningful is dropped', () => {
  assert.deepEqual(namesFor({ name: 'X' }), []);
  assert.deepEqual(mentionsOf({ name: 'X' }, pool('X marks the spot')), []);
});

test('a name with characters a regex would read is handled, not thrown on', () => {
  assert.doesNotThrow(() => namePattern('S&P 500'));
  // Anything outside the safe set is refused rather than compiled.
  assert.equal(namePattern('(oops['), null);
  assert.equal(namePattern(''), null);
});

test('the pool draws on the digest and the stories, each story once', () => {
  const out = headlinePool({
    digest: [{ sources: [{ headline: 'A', source: 'NPR', url: 'u1' }, { headline: 'B', source: 'BBC', url: 'u2' }] }],
    stories: [{ headline: 'A again', source: 'NPR', url: 'u1' }, { headline: 'C', source: 'WSJ', url: 'u3' }]
  });
  assert.deepEqual(out.map((x) => x.headline), ['A', 'B', 'C'], 'u1 appeared twice and counted once');
});

test('linkNews keeps every holding, with or without news', () => {
  const wl = [{ symbol: 'NVDA', name: 'Nvidia' }, { symbol: 'AAPL', name: 'Apple' }];
  const out = linkNews(wl, { stories: [{ headline: 'Nvidia doubles revenue', source: 'WSJ', url: 'u' }] });
  assert.equal(out.length, 2, 'a holding with no news still has to show its price');
  assert.equal(out[0].inTheNews.length, 1);
  assert.deepEqual(out[1].inTheNews, []);
  assert.equal(out[1].symbol, 'AAPL');
});

test('linkNews does not mutate the watchlist it was given', () => {
  const wl = [{ symbol: 'NVDA', name: 'Nvidia' }];
  linkNews(wl, { stories: [{ headline: 'Nvidia doubles revenue', url: 'u' }] });
  assert.equal(wl[0].inTheNews, undefined);
});

test('no news at all is a quiet, valid answer', () => {
  const out = linkNews([{ symbol: 'NVDA', name: 'Nvidia' }], {});
  assert.deepEqual(out[0].inTheNews, []);
});

test('a holding is capped at a few headlines, newest first in pool order', () => {
  const out = mentionsOf({ name: 'Tesla' }, pool(
    'Tesla one', 'Tesla two', 'Tesla three', 'Tesla four', 'Tesla five'
  ));
  assert.equal(out.length, 3);
  assert.equal(out[0].headline, 'Tesla one');
});
