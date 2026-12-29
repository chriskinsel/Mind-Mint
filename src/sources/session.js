// Is the US stock market open right now?
//
// This line sits at the top of the page, above everything else, and it was a
// string constant in the sample data: "US equities closed. Next session
// Monday." It said that on every day of the week, because the live path for
// `markets` throws "not implemented" and the fallback is all there has ever
// been. On a Tuesday afternoon with the market open it was wrong twice over,
// and it was wrong confidently, in the most prominent position on the page.
//
// Nothing here needs the network. The session is a function of the clock, the
// calendar and the holiday rules that happenings.js already works out, so it
// is computed at build time and is correct whether or not a price provider
// ever answers.

import { marketHolidays, earlyCloses } from './happenings.js';

const OPEN_MINUTE = 9 * 60 + 30;        // 9:30am ET
const CLOSE_MINUTE = 16 * 60;           // 4:00pm ET
const EARLY_CLOSE_MINUTE = 13 * 60;     // 1:00pm ET on a half day

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Eastern time, with daylight saving handled by the runtime rather than by
// arithmetic here. hourCycle h23 because h12/hour12:false reports midnight as
// 24 in some ICU builds, which would read as the next day.
const ET = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function easternParts(at = Date.now()) {
  const p = Object.fromEntries(ET.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute)
  };
}

const weekdayOf = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

// Cached per year: the holiday rules are pure and the brief asks repeatedly.
const byYear = new Map();
function calendar(year) {
  if (!byYear.has(year)) {
    byYear.set(year, {
      closed: new Set(marketHolidays(year).map((h) => h.date)),
      half: new Set(earlyCloses(year).map((h) => h.date)),
      names: new Map(marketHolidays(year).map((h) => [h.date, h.label.split(' \u2014 ')[0]]))
    });
  }
  return byYear.get(year);
}

const yearOf = (date) => Number(date.slice(0, 4));

export const isWeekend = (date) => [0, 6].includes(weekdayOf(date));
export const isHoliday = (date) => calendar(yearOf(date)).closed.has(date);
export const isHalfDay = (date) => calendar(yearOf(date)).half.has(date);
export const isTradingDay = (date) => !isWeekend(date) && !isHoliday(date);
export const holidayName = (date) => calendar(yearOf(date)).names.get(date) ?? null;

export const closeMinuteOn = (date) => (isHalfDay(date) ? EARLY_CLOSE_MINUTE : CLOSE_MINUTE);

const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
};

export function nextTradingDay(date) {
  // Ten is enough for any run of weekend and holidays the calendar can make.
  for (let i = 1; i <= 10; i += 1) {
    const candidate = addDays(date, i);
    if (isTradingDay(candidate)) return candidate;
  }
  return null;
}

// "Wednesday" when it is near enough to be unambiguous, otherwise the date,
// because "next session Monday" is useless if the Monday is three weeks away.
function nameNextSession(from, to) {
  if (!to) return null;
  const gap = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  const day = DAY_NAMES[weekdayOf(to)];
  if (gap <= 6) return day;
  const [, m, d] = to.split('-');
  return `${day}, ${Number(m)}/${Number(d)}`;
}

const clock = (minute) => {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, '0')}${suffix}` : `${h12}${suffix}`;
};

const atEastern = (date, minute) => {
  // Build the instant by asking what the offset is on that date, so the
  // answer survives the two days a year when it changes.
  const guess = Date.parse(`${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00Z`);
  const seen = easternParts(guess);
  const drift = (Number(seen.minutes) - minute) + (seen.date === date ? 0 : (seen.date < date ? 1440 : -1440));
  return new Date(guess - drift * 60000).toISOString();
};

/**
 * The session as of `at`.
 *
 * @returns {{status: 'open'|'pre'|'closed', statusNote: string,
 *            nextEvent: {label: string, at: string}|null}}
 */
export function marketSession(at = Date.now()) {
  const { date, minutes } = easternParts(at);
  const trading = isTradingDay(date);
  const closesAt = closeMinuteOn(date);

  if (trading && minutes < OPEN_MINUTE) {
    return {
      status: 'pre',
      statusNote: `US equities open at ${clock(OPEN_MINUTE)} ET.`,
      nextEvent: { label: 'Opening bell', at: atEastern(date, OPEN_MINUTE) }
    };
  }

  if (trading && minutes < closesAt) {
    const early = isHalfDay(date);
    return {
      status: 'open',
      statusNote: early
        ? `US equities open until ${clock(closesAt)} ET \u2014 early close.`
        : `US equities open until ${clock(closesAt)} ET.`,
      nextEvent: { label: early ? 'Early close' : 'Closing bell', at: atEastern(date, closesAt) }
    };
  }

  // Shut: after the bell, at the weekend, or on a holiday.
  const next = nextTradingDay(date);
  const named = nameNextSession(date, next);
  const why = !trading && isHoliday(date) ? ` for ${holidayName(date)}` : '';
  return {
    status: 'closed',
    statusNote: named
      ? `US equities closed${why}. Next session ${named}.`
      : `US equities closed${why}.`,
    nextEvent: next ? { label: 'Opening bell', at: atEastern(next, OPEN_MINUTE) } : null
  };
}
