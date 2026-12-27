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
markets    status, tape[], groups[] (indices, rates, commodities, fx)
portfolio  totalValue, dayChange, positions[]
watchlist  entries with thesis and trigger
calendar   dated events with importance
trends     title, summary, whyItMatters, series{label, unit, points[]}
stories    headline, topic, source, summary, whyItMatters, weight
voices     posts, essays and podcast episodes
challenge  steelman, twoTakes, learn, number
```

Every quote-shaped object is `{ symbol, name, last, change, changePct, spark[] }`,
so one render function draws them all.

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
