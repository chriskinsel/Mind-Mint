// What's happening: dated things worth knowing, from today out through the
// next month.
//
// Two kinds of truth here, and the difference matters.
//
// Rules. Market holidays, early closes, expiries and quarter ends follow
// published rules that do not change from year to year. These are computed,
// not fetched, so they are right for any year and need no network.
//
// Announcements. FOMC meeting dates are decided by people and published by
// the Fed, so they are read from federalreserve.gov rather than guessed.
//
// What is deliberately absent: CPI and the jobs report. Their release dates
// are set by the BLS, which blocks automated clients, and the folk rules
// ("jobs is the first Friday") have enough exceptions that a brief built on
// them would eventually state a date that is simply wrong. An empty slot is
// better than a confident error.

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// Day of week for a civil date, 0 = Sunday. UTC throughout: these are calendar
// dates, not moments, and local time would drift them by a day.
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The nth given weekday of a month, e.g. nth(2027, 1, 1, 3) = third Monday.
export function nthWeekday(year, month, weekday, n) {
  const first = dow(year, month, 1);
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

export function lastWeekday(year, month, weekday) {
  const last = daysIn(year, month);
  return last - ((dow(year, month, last) - weekday + 7) % 7);
}

// Anonymous Gregorian computus. Good Friday is the only moveable market
// holiday, and it is the only reason this is here.
export function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

const shift = (y, m, d, days) => {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};

// A fixed-date holiday falling at the weekend is observed on the nearest
// weekday — except New Year's Day, which the NYSE does not pull back into the
// previous year.
function observed(y, m, d, { pullBack = true } = {}) {
  const w = dow(y, m, d);
  if (w === 6) return pullBack ? shift(y, m, d, -1) : null;
  if (w === 0) return shift(y, m, d, 1);
  return ymd(y, m, d);
}

/* -------------------------------------------------------- the calendar -- */

export function marketHolidays(year) {
  const e = easter(year);
  const out = [
    ['New Year\u2019s Day', observed(year, 1, 1, { pullBack: false })],
    ['Martin Luther King Jr. Day', ymd(year, 1, nthWeekday(year, 1, 1, 3))],
    ['Presidents\u2019 Day', ymd(year, 2, nthWeekday(year, 2, 1, 3))],
    ['Good Friday', shift(year, e.month, e.day, -2)],
    ['Memorial Day', ymd(year, 5, lastWeekday(year, 5, 1))],
    ['Juneteenth', observed(year, 6, 19)],
    ['Independence Day', observed(year, 7, 4)],
    ['Labor Day', ymd(year, 9, nthWeekday(year, 9, 1, 1))],
    ['Thanksgiving', ymd(year, 11, nthWeekday(year, 11, 4, 4))],
    ['Christmas Day', observed(year, 12, 25)]
  ];
  return out
    .filter(([, date]) => date)
    .map(([name, date]) => ({
      date, type: 'market', importance: 'low',
      label: `${name} \u2014 markets closed`,
      detail: 'US equity and bond markets are shut. Futures keep their own hours.'
    }));
}

// The half days. Each is a 1pm ET equity close, and each has caught someone
// out who placed an order at 2pm.
//
// A half day can collide with a holiday: when Christmas falls on a Saturday
// it is observed on Friday the 24th, so there is no Christmas Eve early close
// that year — the market is shut. The first run of this produced a calendar
// saying both of Dec 24 2027, which is the kind of contradiction a brief
// cannot afford.
export function earlyCloses(year) {
  const closed = new Set(marketHolidays(year).map((h) => h.date));
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const candidates = [
    [shift(year, 11, thanksgiving, 1), 'the day after Thanksgiving'],
    [ymd(year, 12, 24), 'Christmas Eve'],
    [ymd(year, 7, 3), 'the day before Independence Day']
  ];
  return candidates
    .filter(([date]) => {
      const [y, m, d] = date.split('-').map(Number);
      const w = dow(y, m, d);
      if (w === 0 || w === 6) return false;   // a weekend half-day is just closed
      return !closed.has(date);               // and a holiday outranks a half day
    })
    .map(([date, what]) => ({
      date, type: 'market', importance: 'low',
      label: `Early close \u2014 ${what}`,
      detail: 'Equities close at 1pm ET, bonds at 2pm. Liquidity thins well before that.'
    }));
}

// Third Friday: monthly options expiry, and on the quarter months the one
// that moves index volume.
export function expiries(year) {
  const out = [];
  for (let m = 1; m <= 12; m += 1) {
    const d = nthWeekday(year, m, 5, 3);
    const quarterly = [3, 6, 9, 12].includes(m);
    out.push({
      date: ymd(year, m, d), type: 'market',
      importance: quarterly ? 'medium' : 'low',
      label: quarterly ? 'Quarterly options and futures expiry' : 'Monthly options expiry',
      detail: quarterly
        ? 'Index futures, index options and single-stock options all settle. Volume spikes and the close can be unrepresentative.'
        : 'Single-stock and index options settle at the open.'
    });
  }
  return out;
}

export function quarterEnds(year) {
  return [3, 6, 9, 12].map((m) => ({
    date: ymd(year, m, daysIn(year, m)), type: 'market', importance: 'medium',
    label: `Q${m / 3} ends`,
    detail: 'Index rebalancing and window dressing distort the last sessions of a quarter.'
  }));
}

/* -------------------------------------------------------------- the Fed -- */

const FOMC_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
                'july', 'august', 'september', 'october', 'november', 'december'];

// The page lists each year as its own block, and the forthcoming year sits
// LAST rather than first, after the archive. So a month is attributed to the
// most recent year heading above it, not to the first one on the page.
export function parseFomc(htmlText = '') {
  const years = [...htmlText.matchAll(/(20\d{2})\s+FOMC\s+Meetings?/gi)]
    .map((m) => ({ at: m.index, year: Number(m[1]) }));
  if (!years.length) return [];

  const months = [...htmlText.matchAll(/fomc-meeting__month[^>]*>\s*(?:<strong>)?\s*([A-Za-z]+)/gi)];
  const days = [...htmlText.matchAll(/fomc-meeting__date[^>]*>\s*(?:<strong>)?\s*(\d[\d\-\u2013*\/\s]*)/gi)];
  const yearAt = (pos) => years.filter((y) => y.at <= pos).pop()?.year ?? null;

  const out = [];
  for (let i = 0; i < Math.min(months.length, days.length); i += 1) {
    const year = yearAt(months[i].index);
    const month = MONTHS.indexOf(months[i][1].toLowerCase()) + 1;
    const raw = days[i][1].trim();
    if (!year || month < 1) continue;

    // "26-27" or "16-17*" — the decision lands on the second day, which is the
    // one that matters. The asterisk marks projections and a press conference.
    const projections = raw.includes('*');
    const parts = raw.replace(/[*\s]/g, '').split(/[-\u2013\/]/).filter(Boolean).map(Number);
    const decisionDay = parts[parts.length - 1];
    if (!Number.isInteger(decisionDay) || decisionDay < 1 || decisionDay > 31) continue;

    out.push({
      date: ymd(year, month, decisionDay), type: 'fed', importance: 'high',
      label: projections
        ? 'FOMC decision, projections and press conference'
        : 'FOMC decision',
      detail: projections
        ? 'Rate decision at 2pm ET, the dot plot with it, and Powell at 2:30. The projections usually move more than the decision.'
        : 'Rate decision at 2pm ET. No projections and no press conference, so the statement wording is the whole story.'
    });
  }
  return out;
}

export async function fetchFomc({ fetchImpl = fetch, userAgent } = {}) {
  const res = await fetchImpl(FOMC_URL, {
    headers: userAgent ? { 'User-Agent': userAgent } : undefined
  });
  if (!res.ok) throw new Error(`FOMC calendar: HTTP ${res.status}`);
  const found = parseFomc(await res.text());
  if (!found.length) throw new Error('FOMC calendar: no meetings parsed');
  return found;
}

/* ------------------------------------------------------------ assembly -- */

const WINDOW_DAYS = 45;   // the page shows today, this week, and this month

export function assemble(extra = [], { now = Date.now(), windowDays = WINDOW_DAYS } = {}) {
  const start = new Date(now);
  const y = start.getUTCFullYear();
  const from = ymd(y, start.getUTCMonth() + 1, start.getUTCDate());
  const end = new Date(now + windowDays * 86400000);
  const to = ymd(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate());

  // Spanning the year boundary matters: in late December the next month is
  // mostly January, and a calendar built for this year alone would be empty.
  const computed = [y, y + 1].flatMap((year) => [
    ...marketHolidays(year), ...earlyCloses(year),
    ...expiries(year), ...quarterEnds(year)
  ]);

  const seen = new Set();
  return [...computed, ...extra]
    .filter((e) => e.date >= from && e.date <= to)
    .filter((e) => {
      const key = `${e.date}|${e.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1
      : RANK[b.importance] - RANK[a.importance]));
}

const RANK = { high: 3, medium: 2, low: 1 };

export async function fetchHappenings({ fetchImpl = fetch, userAgent, now = Date.now() } = {}) {
  let fed = [];
  try {
    fed = await fetchFomc({ fetchImpl, userAgent });
  } catch (err) {
    // The rule-derived calendar is still worth having without the Fed.
    console.warn(`  happenings: ${err.message}. Calendar built without FOMC dates.`);
  }
  return assemble(fed, { now });
}
