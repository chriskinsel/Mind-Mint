# Sightline

A personal morning brief that lives on one webpage: markets, news, and ideas,
rebuilt every morning before you wake up.

**Working name.** Change `brand.name` in `config/profile.json` and the whole
page renames itself.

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
config/profile.json   ← YOU edit this. Holdings, watchlist, feeds, topics.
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

Three rules keep this simple enough to stay in your head:

1. **The page never calls an API.** It reads one JSON file. That is why it
   loads instantly, why your API keys never reach a browser, and why you can
   read any past edition by opening an old `brief.json`.
2. **Everything personal lives in `config/profile.json`.** To change what's in
   the brief, edit JSON. You should almost never edit code to change content.
3. **Everything you mark, save or note stays in your browser.** No account, no
   database, nothing to leak.

## What's real and what isn't

`src/build.js` has a `WIRED` map at the top:

```js
const WIRED = { quotes: false, news: false, calendar: false, voices: false };
```

Anything still `false` is filled from `src/sources/sample.js` with invented
data, and the page shows a loud banner saying so. Flip one to `true` when its
real source lands.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | Rebuilds `public/data/brief.json` |
| `npm run serve` | Serves `public/` without rebuilding |
| `npm start` | Both |

## Reading it

| Key | Action |
|---|---|
| `j` / `k` | Move through stories |
| `x` | Mark read |
| `s` | Save to the tray |

**Brief** is the five-minute read. **Deep** adds every summary and every
"why it matters".
