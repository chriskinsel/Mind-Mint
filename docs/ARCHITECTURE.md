# Architecture

## Why a static site

The obvious design is a server that calls APIs when you load the page. This
project deliberately does not do that, for four reasons:

1. **Keys.** Anything the browser can call, anyone who views the page can call
   with your key. A build step keeps keys on a machine you control.
2. **Rate limits.** A free quote API gives you 25 calls a day. One build a
   morning fits. One call per page load does not.
3. **Speed.** The page loads one 20 KB JSON file from the same origin.
4. **Cost.** Static hosting is free, forever, with no server to patch.

The cost is that the brief is as fresh as the last build. For a morning read,
that is the right trade. If you later want intraday prices, add a single
client-side poll for quotes only and leave the rest of the architecture alone.

## The contract

`public/data/brief.json` is the only thing the page and the pipeline share.

```
meta       edition label, generated time, brand, which sections are still sample
weather    now, today (high/low/summary/sun), days[] for the week ahead
markets    status, tape[], groups[] (indices, rates, commodities, fx)
holdings   tickers you own, with an optional per-ticker return
watchlist  tickers with thesis and trigger
happenings dated events with type and importance, a month out
trends     title, summary, whyItMatters, series{label, unit, points[]}
stories    headline, topic, source, summary, whyItMatters, weight
voices     posts, essays and podcast episodes
challenge  steelman, twoTakes, learn, number
bigIdeas   two a day, rotated out of config/library.json
quote      one a day, rotated out of config/library.json
```

Every quote-shaped object is `{ symbol, name, last, change, changePct, spark[] }`,
so one render function draws them all.

Sightline never computes what your holdings are worth. There are no share
counts in the config and no portfolio total anywhere in the data. You get the
tickers you own and how they moved; what that adds up to is your business, and
keeping it out means the page is safe to leave open on a screen.

## The row

Every section below the masthead renders the same component: a single
scannable line, with detail that opens in place. `row()` in
`public/assets/js/brief.js` builds all of them. Glance mode closes every row;
Expand opens every row the reader hasn't explicitly closed.

## Adding a source

1. Write `src/sources/<name>.js` exporting one function per section it fills.
2. Make it return exactly the shape above. If it can't, the adapter — not the
   page — does the reshaping.
3. Import it in `src/build.js` and flip its flag in `WIRED`.
4. If it fails, let it throw. A brief with a missing section and an honest
   banner beats a brief with stale numbers.

## Where state lives

| What | Where | Survives |
|---|---|---|
| The brief | `public/data/brief.json` | Forever, in git |
| Your config | `config/profile.json` | Forever, in git |
| Read / saved / notes | `localStorage` | This browser only |
| API keys | GitHub Secrets, `.env` locally | Never committed |
