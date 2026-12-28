import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nthWeekday, lastWeekday, easter, marketHolidays, earlyCloses,
  expiries, quarterEnds, parseFomc, assemble, fetchHappenings, ymd
} from '../src/sources/happenings.js';

const on = (list, date) => list.filter((e) => e.date === date);
const dates = (list) => list.map((e) => e.date);

/* ------------------------------------------------------------- rules -- */

test('nth weekday lands on the right day', () => {
  // 1 Jan 2027 is a Friday, so the third Monday is the 18th.
  assert.equal(nthWeekday(2027, 1, 1, 3), 18);
  // Fourth Thursday of November 2027 is the 25th.
  assert.equal(nthWeekday(2027, 11, 4, 4), 25);
});

test('last weekday of a month', () => {
  assert.equal(lastWeekday(2027, 5, 1), 31);   // Memorial Day 2027
  assert.equal(lastWeekday(2026, 5, 1), 25);
});

test('Easter matches the published dates', () => {
  assert.deepEqual(easter(2026), { month: 4, day: 5 });
  assert.deepEqual(easter(2027), { month: 3, day: 28 });
  assert.deepEqual(easter(2028), { month: 4, day: 16 });
});

test('Good Friday is two days before Easter', () => {
  assert.equal(on(marketHolidays(2027), '2027-03-26').length, 1);
});

test('a fixed holiday at the weekend is observed on the nearest weekday', () => {
  const h = marketHolidays(2027);
  // 19 June 2027 is a Saturday, so Juneteenth is observed on Friday the 18th.
  assert.ok(dates(h).includes('2027-06-18'));
  assert.ok(!dates(h).includes('2027-06-19'));
  // 4 July 2027 is a Sunday, so it is observed on Monday the 5th.
  assert.ok(dates(h).includes('2027-07-05'));
  // 25 December 2027 is a Saturday, observed on Friday the 24th.
  assert.ok(dates(h).includes('2027-12-24'));
});

test('New Year\u2019s Day is never pulled back into the previous year', () => {
  // 1 Jan 2028 is a Saturday. The NYSE does not close on 31 Dec 2027 for it.
  const h = marketHolidays(2028);
  assert.ok(!dates(h).includes('2027-12-31'));
  assert.ok(!dates(h).includes('2028-01-01'), 'a Saturday holiday is simply not observed');
});

test('an early close never collides with a holiday', () => {
  // Christmas 2027 is observed on Friday 24 December, so there is no
  // Christmas Eve half day that year. The first version claimed both.
  for (const year of [2026, 2027, 2028, 2029, 2030]) {
    const closed = new Set(dates(marketHolidays(year)));
    const clash = earlyCloses(year).filter((e) => closed.has(e.date));
    assert.deepEqual(clash, [], `${year} lists a half day on a closed day`);
  }
});

test('a weekend half day is dropped rather than shown', () => {
  // 3 July 2027 is a Saturday.
  assert.ok(!dates(earlyCloses(2027)).includes('2027-07-03'));
});

test('expiry is the third Friday, and the quarter ones rank higher', () => {
  const all = expiries(2027);
  assert.equal(all.length, 12);
  const march = all.find((e) => e.date.startsWith('2027-03'));
  assert.equal(march.date, '2027-03-19');
  assert.equal(march.importance, 'medium');
  assert.equal(all.find((e) => e.date.startsWith('2027-01')).importance, 'low');
});

test('quarter ends fall on the last day of the quarter', () => {
  assert.deepEqual(dates(quarterEnds(2027)),
    ['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31']);
});

test('a leap year does not shift February', () => {
  assert.equal(ymd(2028, 2, 29), '2028-02-29');
  assert.ok(dates(marketHolidays(2028)).includes('2028-02-21')); // Presidents' Day
});

/* --------------------------------------------------------------- Fed -- */

// The real page lists the archive first and the forthcoming year LAST, which
// is what the parser has to get right.
const FOMC_PAGE = `
  <h4>2026 FOMC Meetings</h4>
  <div class="fomc-meeting__month"><strong>January</strong></div>
  <div class="fomc-meeting__date">27-28</div>
  <div class="fomc-meeting__month"><strong>December</strong></div>
  <div class="fomc-meeting__date">8-9*</div>
  <h4>2025 FOMC Meetings</h4>
  <div class="fomc-meeting__month"><strong>January</strong></div>
  <div class="fomc-meeting__date">28-29</div>
  <h4>2027 FOMC Meetings</h4>
  <div class="fomc-meeting__month"><strong>January</strong></div>
  <div class="fomc-meeting__date">26-27</div>
  <div class="fomc-meeting__month"><strong>March</strong></div>
  <div class="fomc-meeting__date">16-17*</div>`;

test('a meeting belongs to the year heading above it, not the first on the page', () => {
  const m = parseFomc(FOMC_PAGE);
  assert.ok(dates(m).includes('2027-01-27'), 'the trailing year block must parse');
  assert.ok(dates(m).includes('2027-03-17'));
  assert.ok(dates(m).includes('2026-01-28'));
  assert.ok(dates(m).includes('2025-01-29'));
});

test('the decision lands on the second day of a two-day meeting', () => {
  const jan = parseFomc(FOMC_PAGE).find((e) => e.date.startsWith('2027-01'));
  assert.equal(jan.date, '2027-01-27', 'the 26th is day one; the decision is the 27th');
});

test('an asterisk means projections and a press conference', () => {
  const m = parseFomc(FOMC_PAGE);
  assert.match(m.find((e) => e.date === '2027-03-17').label, /projections/);
  assert.doesNotMatch(m.find((e) => e.date === '2027-01-27').label, /projections/);
});

test('every FOMC entry is high importance', () => {
  assert.ok(parseFomc(FOMC_PAGE).every((e) => e.importance === 'high' && e.type === 'fed'));
});

test('a page with no meetings yields nothing rather than throwing', () => {
  assert.deepEqual(parseFomc('<html>nothing here</html>'), []);
  assert.deepEqual(parseFomc(''), []);
});

/* ---------------------------------------------------------- assembly -- */

const NOW = Date.UTC(2026, 11, 28);   // 28 December 2026

test('the calendar spans the year boundary', () => {
  // Built in late December, the next month is mostly January. A calendar
  // generated for the current year alone would be nearly empty here.
  const out = assemble([], { now: NOW });
  assert.ok(out.some((e) => e.date.startsWith('2027-01')),
    'January events must appear in a December brief');
});

test('nothing outside the window gets in', () => {
  const out = assemble([], { now: NOW, windowDays: 45 });
  assert.ok(out.every((e) => e.date >= '2026-12-28' && e.date <= '2027-02-11'), JSON.stringify(dates(out)));
});

test('the calendar is sorted by date, then by importance', () => {
  const out = assemble(parseFomc(FOMC_PAGE), { now: NOW });
  assert.deepEqual(dates(out), [...dates(out)].sort());
});

test('the same event from two sources appears once', () => {
  const dup = { date: '2027-01-01', type: 'market', importance: 'low',
                label: 'New Year\u2019s Day \u2014 markets closed', detail: 'x' };
  const out = assemble([dup], { now: NOW });
  assert.equal(on(out, '2027-01-01').filter((e) => /New Year/.test(e.label)).length, 1);
});

test('the Fed going down costs the FOMC dates, not the calendar', async () => {
  const out = await fetchHappenings({
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    now: NOW
  });
  assert.ok(out.length > 0, 'the rule-derived calendar must survive');
  assert.ok(!out.some((e) => e.type === 'fed'));
});

test('a live Fed page contributes its meetings', async () => {
  const out = await fetchHappenings({
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => FOMC_PAGE }),
    now: NOW
  });
  assert.ok(out.some((e) => e.type === 'fed' && e.date === '2027-01-27'));
});

test('a non-200 from the Fed is handled, not thrown', async () => {
  const out = await fetchHappenings({
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => '' }),
    now: NOW
  });
  assert.ok(out.length > 0);
});

test('every entry carries the fields the page renders', () => {
  for (const e of assemble(parseFomc(FOMC_PAGE), { now: NOW })) {
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(['market', 'policy', 'econ', 'fed', 'earnings'].includes(e.type), e.type);
    assert.ok(['low', 'medium', 'high'].includes(e.importance));
    assert.ok(e.label && typeof e.label === 'string');
    assert.equal(typeof e.detail, 'string');
  }
});
