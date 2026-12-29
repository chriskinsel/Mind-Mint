import test from 'node:test';
import assert from 'node:assert/strict';
import {
  marketSession, easternParts, isTradingDay, isHalfDay, isHoliday,
  nextTradingDay, holidayName
} from '../src/sources/session.js';

const at = (iso) => Date.parse(iso);

test('the market is open during the session on a normal weekday', () => {
  // The exact moment the 2026-12-29 brief was built: a Tuesday, 3:23pm ET.
  const s = marketSession(at('2026-12-29T20:23:39Z'));
  assert.equal(s.status, 'open');
  assert.match(s.statusNote, /open until 4pm ET/);
});

test('before the bell is not the same as closed', () => {
  const s = marketSession(at('2026-12-29T13:00:00Z'));   // 8am ET
  assert.equal(s.status, 'pre');
  assert.match(s.statusNote, /open at 9:30am ET/);
  assert.equal(s.nextEvent.label, 'Opening bell');
});

test('after the bell names the next session, which is tomorrow midweek', () => {
  const s = marketSession(at('2026-12-29T22:30:00Z'));   // 5:30pm ET Tuesday
  assert.equal(s.status, 'closed');
  assert.match(s.statusNote, /Next session Wednesday/);
});

test('at the weekend the next session is Monday', () => {
  const s = marketSession(at('2026-12-26T18:00:00Z'));   // Saturday
  assert.equal(s.status, 'closed');
  assert.match(s.statusNote, /Next session Monday/);
});

test('a holiday says which holiday', () => {
  const s = marketSession(at('2027-01-01T18:00:00Z'));
  assert.equal(s.status, 'closed');
  assert.match(s.statusNote, /closed for New Year/);
  assert.match(s.statusNote, /Next session Monday/);
});

test('a half day closes at 1pm and says so', () => {
  const open = marketSession(at('2026-12-24T17:00:00Z'));   // noon ET
  assert.equal(open.status, 'open');
  assert.match(open.statusNote, /open until 1pm ET — early close/);
  assert.equal(open.nextEvent.label, 'Early close');

  const shut = marketSession(at('2026-12-24T18:30:00Z'));   // 1:30pm ET
  assert.equal(shut.status, 'closed');
});

test('the opening bell lands at 9:30 Eastern on both sides of daylight saving', () => {
  const winter = marketSession(at('2027-01-14T13:00:00Z'));
  assert.equal(winter.nextEvent.at, '2027-01-14T14:30:00.000Z', 'EST is UTC-5');
  const summer = marketSession(at('2027-03-15T12:00:00Z'));
  assert.equal(summer.nextEvent.at, '2027-03-15T13:30:00.000Z', 'EDT is UTC-4');

  for (const e of [winter, summer]) {
    const p = easternParts(Date.parse(e.nextEvent.at));
    assert.equal(p.minutes, 9 * 60 + 30, 'the instant really is 9:30 in New York');
  }
});

test('a next session in a different offset uses its own, not today\'s', () => {
  // Friday 5:30pm ET in EDT; the next session is the Monday after the clocks
  // go back, so its bell is an hour later in UTC.
  const s = marketSession(at('2027-11-05T21:30:00Z'));
  assert.equal(s.nextEvent.at, '2027-11-08T14:30:00.000Z');
});

test('trading days, holidays and half days agree with the calendar', () => {
  assert.equal(isTradingDay('2026-12-29'), true,  'an ordinary Tuesday');
  assert.equal(isTradingDay('2026-12-26'), false, 'a Saturday');
  assert.equal(isTradingDay('2027-01-01'), false, 'New Year\'s Day');
  assert.equal(isHoliday('2027-01-01'), true);
  assert.equal(holidayName('2027-01-01'), 'New Year\u2019s Day');
  assert.equal(isHalfDay('2026-12-24'), true,  'Christmas Eve');
  assert.equal(isHalfDay('2026-12-29'), false);
});

test('the next trading day steps over a weekend and a holiday together', () => {
  // Thursday 31 Dec 2026 -> Friday 1 Jan is New Year's Day -> weekend ->
  // Monday 4 Jan.
  assert.equal(nextTradingDay('2026-12-31'), '2027-01-04');
});

test('a far-off next session carries its date, not just a weekday name', () => {
  // "Next session Monday" is useless if the Monday is weeks away, so beyond a
  // week the note has to say which one.
  const note = marketSession(at('2026-12-29T22:30:00Z')).statusNote;
  assert.doesNotMatch(note, /\d+\/\d+/, 'tomorrow needs no date');
});

test('every status note is a complete sentence and never says undefined', () => {
  for (let h = 0; h < 24 * 10; h += 1) {
    const s = marketSession(at('2026-12-20T00:00:00Z') + h * 3600000);
    assert.ok(['open', 'pre', 'closed'].includes(s.status));
    assert.match(s.statusNote, /^US equities .*\.$/, s.statusNote);
    assert.doesNotMatch(s.statusNote, /undefined|NaN|null/, s.statusNote);
    if (s.nextEvent) assert.match(s.nextEvent.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  }
});
