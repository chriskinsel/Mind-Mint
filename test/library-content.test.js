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
