// Picks today's quote and today's big ideas from config/library.json.
//
// This is the one part of the brief that is real from day one: it needs no
// API, only a list you keep. The rotation is by date, so you get the same
// one all day and a different one tomorrow.

function dayNumber(ymd) {
  // Days since the epoch. Stable for a given date, moves by one each day.
  return Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
}

export function quoteOfTheDay(library, ymd) {
  const list = library.quotes || [];
  if (!list.length) return null;
  return list[dayNumber(ymd) % list.length];
}

export function bigIdeas(library, ymd, count = 2) {
  const list = library.bigIdeas || [];
  if (!list.length) return [];

  // Walk the list by a stride that shares no factor with its length where
  // possible, so consecutive days don't show overlapping pairs.
  const start = (dayNumber(ymd) * count) % list.length;
  return Array.from({ length: Math.min(count, list.length) },
    (_, i) => list[(start + i) % list.length]);
}

// The Challenge module rotates like the quotes, but one of its four fields is
// a live number. The curated text names a FRED series; the build hands in the
// values it already fetched for Trends, so no extra request is made.
export function challengeOfTheDay(library, ymd, series = {}) {
  const list = library.challenges || [];
  if (!list.length) return null;
  const pick = list[dayNumber(ymd) % list.length];
  const spec = pick.number;
  if (!spec?.series) return pick;

  const points = series[spec.series];
  const latest = points?.[points.length - 1];
  return {
    ...pick,
    number: {
      // Falls back to the curated label alone rather than printing a stale or
      // invented figure: a number with no reading behind it is worse than none.
      value: latest
        ? `${(latest.value * (spec.scale ?? 1)).toFixed(spec.decimals ?? 0)}${spec.suffix ?? ''}`
        : null,
      asOf: latest?.date ?? null,
      label: spec.label,
      context: spec.context,
      source: `FRED series ${spec.series}`
    }
  };
}
