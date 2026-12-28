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
