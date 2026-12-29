// How long the brief takes to read at a glance.
//
// The page is for someone who gives it ninety seconds before work. That is a
// real constraint, and a constraint nobody measures is a constraint nobody
// keeps: sections get added, each one defensible on its own, and a year later
// the thing takes nine minutes and goes unread.
//
// So the build counts it. Only what the Glance view actually shows is counted —
// every disclosure row's detail is excluded, because a reader who does not tap
// never pays for it. The field list below therefore has to track what
// `public/assets/js/brief.js` puts inside a row's `trigger`. If a field moves
// from the trigger to the detail or back, it moves here too.

const WORDS_PER_MINUTE = 220;   // unhurried reading of short, factual lines

// Nine panel headings, the four module eyebrows, the watchlist key row, the
// masthead's date and weather: fixed chrome that does not vary by edition.
const PANEL_HEADINGS = 46;

// Each entry: the brief's key, and the fields of each item that a glance shows.
const GLANCE = [
  ['digest',     ['line']],
  ['happenings', ['label']],
  ['trends',     ['title', 'plainly']],
  ['voices',     ['takeaway', 'title']],     // one or the other, never both
  ['bigIdeas',   ['title', 'claim']],
  ['watchlist',  ['symbol', 'name']],
  ['movers',     ['symbol']]
];

const words = (text) =>
  String(text ?? '').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;

export function countGlanceWords(brief = {}) {
  let n = 0;

  for (const [key, fields] of GLANCE) {
    const items = brief[key];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (key === 'voices') {
        // The row shows the written idea when there is one, the episode title
        // when there is not.
        n += words(item.takeaway || item.title);
        continue;
      }
      for (const f of fields) n += words(item[f]);
    }
  }

  // Movers are grouped rather than a flat list.
  if (brief.movers && !Array.isArray(brief.movers)) {
    for (const group of ['daily', 'monthly']) {
      for (const m of brief.movers[group] ?? []) n += words(m.symbol);
    }
  }

  // Furniture the eye still crosses. Counting only the prose put the estimate
  // at 72 seconds against 120 measured in a real browser, and a number printed
  // on the page has to be true or it is worse than no number at all.
  for (const t of brief.trends ?? []) {
    n += words(t.reading?.value) + words(t.reading?.change) + words(t.reading?.over);
    n += words(t.series?.label);
  }
  for (const v of brief.voices ?? []) n += words(v.author);
  for (const w of brief.watchlist ?? []) {
    n += words(w.last) + words(w.changePct) + words(w.monthPct);
  }
  // One heading per panel, plus the date line and the weather in the masthead.
  n += PANEL_HEADINGS;

  // The challenge is one object of modules, not a list.
  const c = brief.challenge;
  if (c) {
    n += words(c.number?.value) + words(c.number?.label) + words(c.number?.context);
    n += words(c.steelman?.claim);
    n += words(c.twoTakes?.subject) + words(c.twoTakes?.sideA?.label) + words(c.twoTakes?.sideB?.label);
    n += words(c.learn?.term) + words(c.learn?.definition);
  }

  return n;
}

export function readSeconds(brief = {}) {
  return Math.round(countGlanceWords(brief) / WORDS_PER_MINUTE * 60);
}

// "About 90 seconds" reads better than "1.5 minutes" at the length this page
// is trying to be, and rounding to the nearest ten stops it jittering by a
// word between editions.
export function readingTime(brief = {}) {
  const s = readSeconds(brief);
  if (s < 100) return `About ${Math.max(20, Math.round(s / 10) * 10)} seconds`;
  const mins = s / 60;
  return `About ${mins < 1.75 ? 'a minute and a half' : `${Math.round(mins)} minutes`}`;
}
