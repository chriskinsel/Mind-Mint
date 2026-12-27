# Roadmap

One thing at a time. Each week ends with something that works, not something
half-wired.

## Week 1 — The shell (done)

- [x] Project structure, build pipeline, dev server
- [x] Full page design: tape, holdings, watchlist, markets, happenings, trends,
      stories, voices, challenge
- [x] Glance/Expand, topic filters, mark-read, saved tray, notes, keyboard nav,
      light and dark
- [x] Every section as a scannable row with detail that opens in place
- [x] What's Happening across today / week / month
- [x] Weather in the masthead, with the week on click
- [x] Big Ideas and a closing quote, both real from config/library.json
- [x] Sample edition so the layout is visible before any source is real
- [x] Pick the name
- [x] Installable as a home-screen app: manifest, icons, offline service worker
- [ ] Put it on GitHub and deploy to GitHub Pages — the install needs a real URL

## Week 2 — Real market data

Replace `sample.markets()`, `sample.holdings()` and `sample.watchlist()`.

- [ ] `src/sources/quotes.js` — quotes and daily history for every symbol in
      `config/profile.json`
- [ ] Decide the provider. Candidates, roughly in order of how little they ask
      of you: **Stooq** (free, no key, CSV, delayed), **Alpha Vantage**
      (free key, 25 calls/day — enough for a once-a-morning build),
      **Finnhub** (free key, 60/min), **Polygon** (paid, best).
- [ ] `src/sources/rates.js` — FRED for yields and mortgage rates. Free key,
      no rate limit worth worrying about.
- [ ] `src/sources/weather.js` — **Open-Meteo**. Free, no key, no sign-up, no
      attribution required. Takes a latitude and longitude, returns current
      conditions and a daily forecast. This is the easiest real source in the
      whole project; do it first to prove the pipeline end to end.
- [ ] Cache responses in `.cache/` so a rebuild during development doesn't
      burn the daily quota.
- [ ] Flip `WIRED.quotes = true`.

## Week 3 — News

Replace `sample.stories()`.

- [ ] `src/sources/rss.js` — fetch and parse the feeds in
      `config/profile.json`. Atom and RSS 2.0 both.
- [ ] De-duplicate: the same story from four outlets is one story.
- [ ] Classify into your topics. Start with keyword rules; they get you
      surprisingly far.
- [ ] Rank. Recency, topic weight, and how many outlets carried it.
- [ ] **The "why it matters" line.** This is the part that makes Sightline
      different from a feed reader, and the part a scraper cannot do. Generate
      it at build time from the story text, then keep a human veto.
- [ ] Flip `WIRED.news = true`.

## Week 4 — Happenings and the challenge

- [ ] `src/sources/happenings.js` — earnings dates for your symbols, the econ
      release schedule, FOMC dates, market holidays
- [ ] Generate The Challenge from the day's stories and your positions rather
      than hand-writing it
- [ ] Term-of-the-day rotation that doesn't repeat for a year

## Week 5 — Voices

- [ ] `src/sources/feeds.js` — Substack and podcast RSS. Both are plain RSS
      and genuinely easy.
- [ ] **X/Twitter is the hard one.** The API is expensive and the scrapers
      break weekly. Options, worst to best: pay for the API; use X's own
      Lists in an embed; or keep a curated `config/profile.json` list of
      accounts and link out. Decide this one deliberately rather than
      fighting it.

## Week 6 — Automate and share

- [ ] GitHub Action builds at 5:30am and commits `brief.json`
- [ ] GitHub Pages deploy
- [ ] Archive: keep each morning's `brief.json` under `public/data/archive/`
      so you can read back
- [ ] A friend's copy: fork, edit `config/profile.json`, done

## Later, if it earns it

See `docs/GOING-NATIVE.md` for the app-store question in full.

- Push notification when a watchlist trigger fires
- Email edition built from the same `brief.json`
- A "how did I do" page scoring last month's Challenge questions
- Multi-user, which is the point at which this stops being a static site
