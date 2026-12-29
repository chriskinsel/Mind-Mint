// The library is the part of the brief that makes someone smarter, and it is
// the part most likely to rot quietly. With five big ideas and three
// challenges the page repeated itself every two and a half days, which for
// something opened every morning means a reader has seen everything twice by
// the end of the first week and stops looking at those sections for good.
//
// Nothing about that failure is visible in a build log or a screenshot, so it
// is asserted here instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bigIdeas, challengeOfTheDay, quoteOfTheDay } from '../src/sources/library.js';

const library = JSON.parse(readFileSync(new URL('../config/library.json', import.meta.url), 'utf8'));

// A week is the point at which a repeat is noticed; a fortnight is comfortable.
const MIN_DAYS_BEFORE_REPEAT = 10;

test('big ideas last long enough not to repeat inside a working fortnight', () => {
  const days = library.bigIdeas.length / 2;
  assert.ok(days >= MIN_DAYS_BEFORE_REPEAT,
    `${library.bigIdeas.length} big ideas is ${days} days at two a day; want ${MIN_DAYS_BEFORE_REPEAT}+`);
});

test('challenges last long enough not to repeat inside a working fortnight', () => {
  assert.ok(library.challenges.length >= MIN_DAYS_BEFORE_REPEAT,
    `${library.challenges.length} challenges is ${library.challenges.length} days at one a day`);
});

test('every big idea is complete', () => {
  for (const b of library.bigIdeas) {
    for (const f of ['id', 'title', 'claim', 'explain', 'origin', 'soWhat']) {
      assert.ok(b[f], `big idea ${b.id || '(no id)'} is missing ${f}`);
    }
    // The claim is the only part a glance reader sees, so it has to be a
    // sentence that stands alone rather than a heading.
    assert.ok(b.claim.split(/\s+/).length <= 20, `${b.id}: claim is too long for a glance`);
    assert.match(b.claim, /[.?]$/, `${b.id}: claim should read as a sentence`);
  }
});

test('every challenge is complete in all four modules', () => {
  for (const c of library.challenges) {
    assert.ok(c.id, 'a challenge has no id');
    for (const f of ['consensus', 'claim', 'theOtherSide', 'question']) {
      assert.ok(c.steelman?.[f], `${c.id}: steelman.${f} missing`);
    }
    assert.ok(c.twoTakes?.subject, `${c.id}: twoTakes.subject missing`);
    for (const side of ['sideA', 'sideB']) {
      assert.ok(c.twoTakes?.[side]?.label, `${c.id}: twoTakes.${side}.label missing`);
      assert.ok(c.twoTakes?.[side]?.text, `${c.id}: twoTakes.${side}.text missing`);
    }
    for (const f of ['term', 'definition', 'why', 'example']) {
      assert.ok(c.learn?.[f], `${c.id}: learn.${f} missing`);
    }
    // A number is optional by design, but a half-specified one is a bug.
    if (c.number) {
      assert.ok(c.number.label, `${c.id}: number has no label`);
      assert.ok(c.number.context, `${c.id}: number has no context`);
      assert.match(c.number.series, /^[A-Z0-9]+$/, `${c.id}: ${c.number.series} is not a FRED series id`);
    }
  }
});

test('nothing is duplicated', () => {
  const dupes = (xs) => xs.filter((x, i) => xs.indexOf(x) !== i);
  assert.deepEqual(dupes(library.bigIdeas.map((b) => b.id)), [], 'duplicate big-idea ids');
  assert.deepEqual(dupes(library.challenges.map((c) => c.id)), [], 'duplicate challenge ids');
  assert.deepEqual(dupes(library.bigIdeas.map((b) => b.title.toLowerCase())), [], 'duplicate big-idea titles');
  assert.deepEqual(dupes(library.challenges.map((c) => c.learn.term.toLowerCase())), [],
    'two challenges teach the same term');
});

test('every trend states what its number means, briefly', () => {
  for (const t of library.trends) {
    assert.ok(t.plainly, `trend ${t.id} has no plain-English line`);
    const n = t.plainly.split(/\s+/).length;
    assert.ok(n <= 14, `trend ${t.id}: "${t.plainly}" is ${n} words; the budget is 14`);
  }
});

test('a year of editions reaches every item and never shows the same pair twice running', () => {
  const seenIdeas = new Set();
  const seenChallenges = new Set();
  let repeatedPair = 0;
  let previous = '';
  for (let day = 1; day <= 365; day++) {
    const ymd = new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10);
    const pair = bigIdeas(library, ymd, 2);
    pair.forEach((b) => seenIdeas.add(b.id));
    const key = pair.map((b) => b.id).sort().join('+');
    if (key === previous) repeatedPair += 1;
    previous = key;
    seenChallenges.add(challengeOfTheDay(library, ymd)?.id);
    assert.ok(quoteOfTheDay(library, ymd), `no quote for ${ymd}`);
  }
  assert.equal(seenIdeas.size, library.bigIdeas.length, 'some big ideas are never shown');
  assert.equal(seenChallenges.size, library.challenges.length, 'some challenges are never shown');
  assert.equal(repeatedPair, 0, 'the same pair of ideas appeared on consecutive days');
});

/* ------------------------------------------------------------------ quotes -- */

test('every quote has text and an author', () => {
  for (const q of library.quotes) {
    assert.ok(q.text?.trim(), `a quote has no text: ${JSON.stringify(q)}`);
    assert.ok(q.author?.trim(), `no author: "${q.text}"`);
  }
});

test('a source is a real citation or nothing at all', () => {
  // The page prints the author alone when the source is empty. A vague source
  // is worse than none: it looks like a citation and cannot be checked.
  const vague = /^(attributed|unknown|anonymous|various|internet|unsourced|probably)\b/i;
  for (const q of library.quotes) {
    assert.equal(typeof q.source, 'string', `source must be a string: "${q.text}"`);
    if (q.source) {
      assert.doesNotMatch(q.source, vague, `vague source on "${q.text}"`);
      assert.ok(q.source.trim().length > 3, `source too short to be a citation: "${q.text}"`);
    }
  }
});

test('no quote appears twice, by text or by author-and-opening', () => {
  const texts = library.quotes.map((q) => q.text.trim().toLowerCase());
  assert.equal(new Set(texts).size, texts.length, 'a quote is repeated verbatim');
  const openings = library.quotes.map((q) => `${q.author}|${q.text.slice(0, 40).toLowerCase()}`);
  assert.equal(new Set(openings).size, openings.length, 'two quotes open identically');
});

test('the rotation reaches every quote and does not repeat within a fortnight', () => {
  const seen = new Map();
  let tooSoon = 0;
  for (let day = 0; day < 365; day += 1) {
    const i = day % library.quotes.length;
    if (seen.has(i) && day - seen.get(i) < 14) tooSoon += 1;
    seen.set(i, day);
  }
  assert.equal(seen.size, library.quotes.length, 'some quotes are never shown');
  assert.equal(tooSoon, 0, 'a quote came back within a fortnight');
});

/* -------------------------------------------------- trend units and labels -- */

// A trend prints its value with a scale and a suffix, and prints a label under
// the chart. Nothing made the two agree. "Housing starts" was shown as a bare
// 1191 under a label reading "thousands, annual rate"; rescaling the value to
// 1.19M without rewriting that label would have left the page contradicting
// itself in the same glance, with both halves looking deliberate.

const MAGNITUDE = { K: 'thousand', M: 'million', B: 'billion', T: 'trillion' };

test('a trend label never names a magnitude its suffix disagrees with', () => {
  for (const t of library.trends) {
    const named = Object.values(MAGNITUDE).find((word) => new RegExp(word, 'i').test(t.label ?? ''));
    if (!named) continue;
    const expected = MAGNITUDE[t.suffix];
    assert.equal(named, expected,
      `${t.id}: the label says "${named}" but the suffix is ${JSON.stringify(t.suffix)}`);
  }
});

test('a scale and its suffix describe the same step', () => {
  // 0.001 steps thousands to millions; 0.000001 steps units to millions. Both
  // are M. What must not happen is a scale that shifts and a suffix that does
  // not, or the reverse.
  const STEPS = { K: [0.001], M: [0.001, 0.000001], B: [0.000000001, 0.001], T: [0.000000000001, 0.001] };
  for (const t of library.trends) {
    if (!t.suffix) {
      assert.ok((t.scale ?? 1) === 1,
        `${t.id}: scaled by ${t.scale} but prints no suffix, so the number loses its units`);
      continue;
    }
    assert.ok(STEPS[t.suffix], `${t.id}: unknown suffix ${JSON.stringify(t.suffix)}`);
    assert.ok(STEPS[t.suffix].includes(t.scale),
      `${t.id}: suffix ${t.suffix} with scale ${t.scale} does not describe one step`);
  }
});

test('a percentage trend says so once, not twice', () => {
  for (const t of library.trends) {
    if (t.unit !== '%') continue;
    assert.ok(/%/.test(t.label ?? ''), `${t.id}: a percentage whose label never says so`);
    assert.equal(t.suffix ?? '', '', `${t.id}: a percentage must not also carry a magnitude suffix`);
  }
});
