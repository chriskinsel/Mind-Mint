# Mission Control

What Mind Mint is for, decided Dec 2026.

## The decision that shaped it

Chris: *"I don't want any personal data, finances, or personal calendars
connected. I want to be able to send this link to my friends and they can view
it without me worrying."*

That one sentence settled more than it looks like. It means:

- **The page stays public.** No sign-in, no Cloudflare Access, no migration,
  no private repo. The hosting question is closed.
- **No personal bands.** No calendar merge, no revenue tracker, no task list,
  no portfolio. Earlier drafts of this document proposed all four. They're out.
- **The bar goes up.** A private dashboard only has to be useful to one
  person, and personalisation can carry it. A page you hand to a friend has to
  be genuinely good on its own. That is a harder and better target.

## So what does "mission control" mean here?

Not the work you owe — the **context that makes you good at the work**.
Markets, news, trends, the ideas worth arguing with. Your attention, not your
admin.

Which means the page already has the right shape. Mission control is not new
panels. It is making the ones that exist real, and then better than anywhere
else you could read the same thing.

## The actual gap

Every headline on the page says `Placeholder:`. Every price is invented. The
layout, the brand, the interaction and the offline behaviour are all finished
and verified; the content is entirely fictional. That is the whole backlog.

## Build order

1. **Weather.** `src/sources/weather.js` is written against Open-Meteo and has
   never run — it isn't imported by the build and the hosts were only just
   allowed. Smallest possible first real source, and a working template for
   the rest.
2. **Markets.** Real quotes for the tape, the watchlist and movers. One
   free-tier key, fetched once per build. Movers needs a gainers/losers
   endpoint or a universe to rank, which most free tiers do provide.
3. **News.** The biggest single lift, and the one that removes `Placeholder:`
   from the page. RSS, so no key and no per-call limit.
4. **The story format.** The brand book's *What happened / Why it matters /
   What to watch*. This is the thing that would make Mind Mint better than the
   sites it pulls from rather than a prettier reader of them. It needs real
   stories to structure, so it follows news rather than leading it.
5. **Happenings.** A real economic calendar in place of the 28 invented
   events.
6. **Voices.** Essays and podcasts by feed. X/Twitter stays unsolved — there
   is no free API, and that was true before this project started.

## Open questions

- **The content pillars.** The brand book names five (The Brief, Markets,
  Business, World, Ideas). `config/profile.json` names six different ones
  drawn from Chris's own interests. Worth reconciling once real feeds exist
  and it's clear which are actually carrying stories.
- **Other people's copies.** The original brief said *"maybe someday we could
  refine and share with my friends for them to use on their own."* Because
  everything personal already lives in one config file and nothing private is
  allowed in, a second reader is mostly a second `profile.json` and a second
  build. Worth keeping that property intact even when it costs something.
