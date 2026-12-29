# Mind Mint

A personal morning brief that lives on one webpage: markets, news, and ideas,
rebuilt every morning before you wake up.

**The name lives in one place.** Change `brand.name` in `config/profile.json`
and the masthead, the browser tab and the page title all follow.

---

## Run it

```bash
npm start
```

Then open <http://localhost:4321>. No dependencies to install — the build
script and the dev server are plain Node.

Opening `public/index.html` directly from the file system will not work: the
page fetches `data/brief.json`, and browsers block that over `file://`.

## How it fits together

```
config/profile.json   ← YOU edit this. Holdings, watchlist, feeds, topics, city.
config/library.json   ← YOU edit this. Quotes and Big Ideas you want to keep.
        │
        ▼
src/build.js          ← Runs on a schedule. Calls the sources, writes one file.
   src/sources/*.js       Each source is one module with one job.
        │
        ▼
public/data/brief.json ← The whole brief as one plain JSON file.
        │
        ▼
public/index.html     ← Reads that file and renders it. No API calls, no keys.
```

Four rules keep this simple enough to stay in your head:

1. **The page never calls an API.** It reads one JSON file. That is why it
   loads instantly, why your API keys never reach a browser, and why you can
   read any past edition by opening an old `brief.json`.
2. **Nothing private ever goes in.** No calendar, no accounts, no finances, no
   share counts, no cost basis. The published page is world-readable by
   design, and Mind Mint is meant to be a link you can hand to anyone without
   thinking about it. If a feature needs private data, it doesn't belong here.
3. **What's in it lives in `config/profile.json`.** To change the brief, edit
   JSON. You should almost never edit code to change content.
4. **Everything you mark, save or note stays in your browser.** Those never
   reach the server or the repo, so your notes stay yours even though the page
   is public.

## What's real and what isn't

`src/build.js` has a `WIRED` map at the top:

```js
const WIRED = { quotes: false, news: false, happenings: false, voices: false };
```

Anything still `false` is filled from `src/sources/sample.js` with invented
data, and the page shows a loud banner saying so. Flip one to `true` when its
real source lands.

**Two sections are already real:** the closing quote and the Big Ideas. They
come from `config/library.json`, a list you curate rather than an API you
call, so there is nothing to wire. The build rotates through them by date —
the same one all day, a different one tomorrow. Add your own and delete mine.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | Rebuilds `public/data/brief.json` |
| `npm test` | Runs the tests |
| `npm run serve` | Serves `public/` without rebuilding |
| `npm start` | Both |

## Turning on the written summaries

The "What happened" section clusters the morning's coverage into events — six
Cuba pieces from three newsrooms become one event — and then states what
happened in a single sentence.

The clustering needs no key. The sentence does, because it cannot be extracted:
by mid-morning the coverage of an event is almost entirely follow-up, and every
headline assumes you already know what occurred. Tested against a real morning,
the best line available by extraction was *"Trump chose a limited strike on Cuba
— but what comes next is unclear"*, which carries the fact buried in the
analysis the section exists to remove.

So a model writes it, once per build. Add `ANTHROPIC_API_KEY` under
Settings → Secrets and variables → Actions. It runs on the smallest model, at
most seven events a morning, roughly a hundred tokens each — fractions of a
cent a day.

Without the key the section still works: it clusters, ranks and shows the
plainest headline in each cluster, and says on the row that the line was taken
from the coverage rather than written.

## Turning on live prices

Two sections need a key: the watchlist and the movers. Neither key ever reaches
the browser or this repository — the build reads it from GitHub's encrypted
secrets, and the page only ever sees the numbers it produced.

| Section | Secret name | Provider | Free tier |
| --- | --- | --- | --- |
| Watchlist | `ALPHAVANTAGE_KEY` or `FINNHUB_KEY` | alphavantage.co / finnhub.io | 25/day or 60/min |
| Movers | `TWELVEDATA_KEY` | twelvedata.com | 800 credits/day |

Movers needs a different provider because it ranks all 503 S&P 500 members, and
that only works with batched quotes — Alpha Vantage's free tier answers one
symbol per request, while Twelve Data takes up to a hundred.

The monthly ranking is computed from `data/prices.json`, a price history the
build appends to each morning and commits. That avoids asking for a month of
data for five hundred symbols every day, which no free tier allows. It also
means the monthly list is empty for the first month and says so, rather than
showing a figure derived from four days and calling it a month.

To refresh S&P 500 membership after an index change, run `npm run universe`.

## Original notes on prices



The Watchlist and Movers panels show sample numbers until a quote provider has
a key. The key never goes in this repository and Claude never needs to see it:

1. Get a free key from [finnhub.io](https://finnhub.io) or
   [alphavantage.co](https://www.alphavantage.co/support/#api-key).
2. In this repo: **Settings → Secrets and variables → Actions → New secret**.
3. Name it `FINNHUB_KEY` or `ALPHAVANTAGE_KEY` and paste the value.

The next build picks it up. Whichever secret exists decides the provider, so
there is no code change and no commit. With neither set, the panels fall back
to sample data and the banner says so.

Two things to know before you choose. Alpha Vantage's free tier is end-of-day,
not live — tested on a trading afternoon, its quote endpoint returned the
previous session's close — and allows 25 calls a day, which is enough for one
build each morning and not enough for anything more frequent. Finnhub's free
tier allows far more calls, but whether it serves live US quotes and historical
candles without paying is not something their public pages would confirm; the
only way to find out is to try a key.

Movers stays on sample data either way. It needs a market-wide gainers and
losers endpoint, which is a separate thing from quoting a list of symbols.

## Putting it on your phone

Mind Mint is an installable app, live at
<https://chriskinsel.github.io/Mind-Mint/>. You get an icon on your home
screen, a fullscreen
launch with no browser bars, and the last brief readable with no signal.

- **iPhone / iPad** — open the URL in Safari, tap Share, then *Add to Home
  Screen*. It must be Safari; Chrome on iOS can't install it.
- **Android** — Chrome offers *Install app* in its menu, or Add to Home Screen.
- **Mac / Windows** — Chrome and Edge show an install icon in the address bar.

Offline, the service worker serves the last brief it saved and the page says
so at the top, so yesterday's numbers can never pass for today's.

This needs real hosting. It won't work from a local file, and it won't work in
a preview sandbox — service workers require a proper origin.

## Reading it

| Key | Action |
|---|---|
| `j` / `k` | Move through stories |
| `x` | Mark read |
| `s` | Save to the tray |

The page is built to be glanced at. Every item is one line; click any line to
open its detail in place. **Glance** closes everything, **Expand** opens
everything, and clicking an individual row overrides either.

**What's Happening** switches between today, the next week and the next five
weeks, with the exact date range always shown under the tabs.

Click the weather in the masthead to drop down the week ahead.
