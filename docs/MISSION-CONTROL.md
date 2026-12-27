# Mission Control

Working map for turning Mind Mint from a morning brief into the place Chris
starts the working day. Written Dec 2026. Nothing here is built yet.

## The one design rule

> A dashboard dies the day it needs you to update it.

Every item below has to clear one bar: it either **pulls itself**, or it's
something you'd **touch anyway** for another reason. Anything that needs a
daily hand-entry gets cut, however good it looks in a mockup. This is the
rule that kills most personal dashboards and it should kill features here
before they're built, not after.

## What's missing

The current page answers *what is the world doing* and *what should I think
about*. It does not answer the two questions you actually open a mission
control for:

1. **What needs me today?**
2. **Am I winning?**

## Proposed shape

Read top to bottom, in the order a morning actually goes.

### 0 · Orient  — *built*
Mark, date, greeting, weather, market status.

### 1 · Today  — *to build*
The single highest-value addition, and the best idea in this document:

**Merge your calendar into What's Happening.** That panel already renders a
today / week / month timeline of market and world events. Putting your own
commitments in the same list — your 9am call next to the Fed's 2pm decision —
is something no off-the-shelf tool does, because no off-the-shelf tool has
both. It needs no new panel, no new interaction, and no new layout. It is a
new `source` and a `kind` on the existing happening shape.

Also here:
- **Who's waiting on you.** The highest-cost category of professional
  failure is a dropped reply, not a missed metric.
- **What's due.** Deadlines with dates attached.

### 2 · Standing  — *to build*
Three to five numbers that say whether you're winning, with **distance to
goal and direction**, not today's raw value. These move weekly, so they
should look weekly — a trend line and a gap, not a ticker.

Assumed from this workspace (correct me): Brain Equity is the business, and
there's a $20K/month target attached to it. If so the numbers are revenue
against that target, audience trend, and **pipeline depth** — guests booked
ahead, which is the leading indicator that tells you about trouble two months
before revenue does.

Your holdings stay where they are, in the rail. They're net worth, not
performance, and the brief deliberately shows no portfolio total.

### 3 · The world  — *built*
Markets, The Read, Trends, tickers, watchlist.

### 4 · The edge  — *built*
Big Ideas, The Challenge, Voices, The Last Word.

## Feasibility

| Item | How it gets in | Effort | Blocker |
|---|---|---|---|
| Calendar | Google Calendar private iCal URL, fetched at build | Small | none |
| Weather | Open-Meteo | Small | written, needs wiring |
| Markets / rates | Free tier quote API | Small | key needed |
| News | RSS | Medium | source selection |
| Revenue vs target | Stripe API, or one number in config | Small | where it lives |
| Audience | Podcast host API | Medium | which host |
| Guest pipeline | A file in this repo you edit | Small | none |
| Owed / due | Depends entirely where they live today | Unknown | unknown |

The calendar is the cheapest big win: Google hands out a private `.ics`
address per calendar, the build fetches it like any other feed, and nothing
needs OAuth.

## The blocker: this site is public

**Everything GitHub Pages serves is world-readable.** The repo is public, so
`brief.json` is readable by anyone with the URL, and git keeps every past
edition forever. Today that's fine — it holds invented tickers and
placeholder headlines.

The moment your calendar, revenue or client commitments go in that file, it
stops being fine. Making the repo private does not fix it: Pages access
control is an Enterprise feature, so a private repo on a paid plan still
serves a public site.

Three honest options:

1. **Move hosting to Cloudflare Pages + Cloudflare Access.** Free tier
   covers up to 50 users and puts a real sign-in in front of the whole site.
   The build stays exactly as it is — same repo, same `brief.json`, same
   GitHub Actions. Only the host changes. This is the recommended route.
2. **Split the page.** Public site keeps the world and edge bands; personal
   bands load client-side from a private source. More moving parts, more to
   go wrong, and the interesting half of the product is the half behind the
   wall.
3. **Keep it public and only put non-sensitive things on it.** Viable, and
   it means no calendar, no revenue, no commitments — which is most of
   mission control.

This decision should be made before band 1 or 2 is built, not after, because
anything committed to a public repo has to be treated as published even if
it's deleted later.

## Build order

1. Decide hosting (above).
2. Calendar into What's Happening. Highest value, lowest effort.
3. Weather — the code is written and unwired.
4. Standing band, starting with whichever number you'd actually check.
5. Markets, then news.

Steps 3, 5 are already on the roadmap and don't depend on the rest.
