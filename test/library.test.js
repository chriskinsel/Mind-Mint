import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeOfTheDay } from '../src/sources/library.js';

const lib = {
  challenges: [
    { id: 'one', number: { series: 'X', decimals: 1, suffix: '%', label: 'L', context: 'C' } },
    { id: 'two', number: { series: 'Y', scale: 1e-6, decimals: 2, suffix: 'M', label: 'L2', context: 'C2' } }
  ]
};

test('challengeOfTheDay rotates by date', () => {
  const a = challengeOfTheDay(lib, '2026-01-01', {});
  const b = challengeOfTheDay(lib, '2026-01-02', {});
  assert.notEqual(a.id, b.id);
});

test('challengeOfTheDay fills the number from the series it names', () => {
  const out = challengeOfTheDay(lib, '2026-01-01',
    { X: [{ date: '2026-12-01', value: 6.9 }, { date: '2026-12-08', value: 7.21 }] });
  assert.equal(out.number.value, '7.2%');
  assert.equal(out.number.asOf, '2026-12-08');
  assert.equal(out.number.source, 'FRED series X');
});

test('challengeOfTheDay applies scale and suffix', () => {
  const out = challengeOfTheDay({ challenges: [lib.challenges[1]] }, '2026-01-01',
    { Y: [{ date: '2026-11-01', value: 3_490_000 }] });
  assert.equal(out.number.value, '3.49M');
});

test('challengeOfTheDay leaves the value null when the series is missing', () => {
  // A label and commentary with no figure is better than an invented or stale
  // one; the page drops the block instead of showing a hole.
  const out = challengeOfTheDay(lib, '2026-01-01', {});
  assert.equal(out.number.value, null);
  assert.equal(out.number.asOf, null);
  assert.equal(out.number.label, 'L');
});

test('challengeOfTheDay keeps the written fields untouched', () => {
  const written = { id: 'w', steelman: { claim: 'c' }, learn: { term: 't' }, number: { series: 'X', label: 'L', context: 'C' } };
  const out = challengeOfTheDay({ challenges: [written] }, '2026-01-01', { X: [{ date: 'd', value: 1 }] });
  assert.equal(out.steelman.claim, 'c');
  assert.equal(out.learn.term, 't');
});

test('challengeOfTheDay returns null with nothing curated, and passes through one with no series', () => {
  assert.equal(challengeOfTheDay({ challenges: [] }, '2026-01-01', {}), null);
  assert.equal(challengeOfTheDay({}, '2026-01-01', {}), null);
  const plain = challengeOfTheDay({ challenges: [{ id: 'p', number: { label: 'L' } }] }, '2026-01-01', {});
  assert.equal(plain.id, 'p');
});
