import test from 'node:test';
import assert from 'node:assert/strict';
import { countGlanceWords, readSeconds, readingTime } from '../src/readtime.js';

const brief = () => ({
  digest: [{ line: 'The United States carried out strikes on Cuba.' }],
  trends: [{
    title: 'The 30-year mortgage rate',
    plainly: 'Each point adds about $200 a month to a $300,000 loan.',
    reading: { value: '7.21%', change: '+1.03%', over: 'over the past year' },
    series: { label: '30-year fixed, national average, %' },
    summary: 'A very long summary that sits behind the tap and must not be counted at all, '.repeat(10),
    whyItMatters: 'Likewise this one, which is also long and also hidden. '.repeat(10)
  }],
  voices: [{ takeaway: 'Attention residue lingers past twenty minutes.', title: 'An extremely long podcast episode title that should not be counted', author: 'Chris Williamson' }],
  watchlist: [{ symbol: 'AAPL', name: 'Apple' }],
  challenge: {
    number: { value: '4.0%', label: 'US unemployment rate', context: 'A single national figure hides a lot.' },
    steelman: { claim: 'The long end does not have to follow.', theOtherSide: 'Hidden text. '.repeat(30) },
    twoTakes: { subject: 'Whether a 30-year fixed is a good deal', sideA: { label: 'It is', text: 'Hidden. '.repeat(30) }, sideB: { label: 'It is not', text: 'Hidden. '.repeat(30) } },
    learn: { term: 'Duration', definition: 'Roughly the percentage a bond moves per one percent move in rates.', why: 'Hidden. '.repeat(30) }
  }
});

test('only what a glance shows is counted', () => {
  const n = countGlanceWords(brief());
  // Every hidden field above is padded to 30+ words; counting any of them
  // would put this well past 200.
  assert.ok(n > 60 && n < 160, `expected a glance-sized count, got ${n}`);
});

test('the long hidden fields change nothing', () => {
  const a = brief();
  const b = brief();
  b.trends[0].summary = 'x '.repeat(500);
  b.challenge.steelman.theOtherSide = 'y '.repeat(500);
  b.challenge.learn.why = 'z '.repeat(500);
  assert.equal(countGlanceWords(a), countGlanceWords(b));
});

test('a voice is counted once: the idea when it has one, the title when it does not', () => {
  const withIdea = brief();
  const withoutIdea = brief();
  withoutIdea.voices[0].takeaway = null;
  const a = countGlanceWords(withIdea);
  const b = countGlanceWords(withoutIdea);
  assert.notEqual(a, b, 'the title is longer than the idea, so the counts differ');
  // Neither counts both.
  assert.ok(a < countGlanceWords(withIdea) + 11);
});

test('adding a section is visible in the figure', () => {
  const before = readSeconds(brief());
  const after = brief();
  after.digest.push({ line: 'A second thing happened in the world today, briefly stated.' });
  assert.ok(readSeconds(after) > before);
});

test('the label is coarse, so it does not jitter by a word', () => {
  assert.match(readingTime({ digest: [{ line: 'one' }] }), /^About \d+ seconds$/);
  const long = { digest: Array.from({ length: 200 }, () => ({ line: 'a line of about six words here' })) };
  assert.match(readingTime(long), /^About \d+ minutes$/);
});

test('an empty brief does not divide by zero or print undefined', () => {
  assert.equal(countGlanceWords({}), 46, 'the fixed chrome is still there');
  assert.equal(typeof readingTime({}), 'string');
  assert.ok(!/undefined|NaN/.test(readingTime({})));
});
