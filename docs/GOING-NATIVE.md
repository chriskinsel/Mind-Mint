# Could Mind Mint be an app?

Yes. And the decision that matters most has already been made correctly.

## The seam is already in the right place

The page never calls an API. It reads one file, `public/data/brief.json`,
which a scheduled job writes. That means the thing that *gets* the data and
the thing that *shows* the data are already separate programs that only agree
on a file format.

Swapping the website for an iOS app changes the second half and leaves the
first half completely untouched. That's not luck — it's the whole reason to
build it this way.

```
config/             the inputs            unchanged in every scenario
src/                the pipeline          unchanged in every scenario
  └─ brief.json     THE CONTRACT          unchanged in every scenario
public/             the website           ← only this gets replaced
```

## GitHub is not the "web option"

It's where code lives, whatever the code becomes. Every app on your phone is
in a repository somewhere. More specifically, for each path below:

| Path | What GitHub does |
|---|---|
| Website | GitHub Pages hosts it at a real URL, free |
| PWA | Same — a PWA *is* a website with a manifest |
| Wrapped app | The wrapper lives in the same repo and bundles `public/` |
| Native app | The Swift project lives in the same repo and fetches `brief.json` |

**The GitHub Action is your backend.** That's the part worth sitting with. A
scheduled job that builds a JSON file and publishes it to a URL is, from an
app's point of view, an API. It costs nothing, has no server to run, and
cannot go down in any way you'd have to fix at 2am.

```
GitHub Action, 5:30am  →  brief.json  →  Pages URL  →  the app fetches it
```

That is a real, working backend. Not a compromise.

## The three routes, cheapest first

### 1. Progressive Web App — **done, waiting on a URL**

The manifest, icons and service worker are built. You get an icon on your home
screen, a fullscreen launch with no browser chrome, and the last brief
readable offline. On iOS 16.4 and later, a home-screen PWA can also receive
push notifications.

No Apple account, no review, no cost, and it works on Android identically.

The one remaining requirement is **a real URL**. Service workers only run on a
proper origin — not from a local file, not in a preview sandbox. GitHub Pages
supplies one free, which is why hosting is the next step rather than a later
one.

What you don't get: an App Store listing, and no way for anyone to find it
except by you sending them a link.

### 2. Wrap it natively — one to two weeks, $99/year

Capacitor puts the existing HTML, CSS and JavaScript inside a native shell
that builds to a real `.ipa`. Same codebase, iOS and Android both. You get a
genuine App Store listing, proper push notifications and a native splash.

**The real risk is Apple's App Review guideline 4.2**, on minimum
functionality. Apple routinely rejects apps that are a website in a wrapper.
To pass you need things only a native app can do — push notifications, a Home
Screen widget, offline storage, biometric lock. Plan for those from the start
rather than discovering the rejection.

### 3. Native rewrite in SwiftUI — months

The best possible experience: real Home Screen widgets, Live Activities,
proper scrolling, instant launch. Also a completely different skill set from
the one you're building here, and iOS only unless you do it twice.

Only worth it if the app *is* the product rather than a way to read it.

## The hard part is not the app

Shipping Mind Mint for yourself is a weekend. Shipping it for other people is
a different project, and the obstacles aren't technical:

**Market data licensing.** Free quote APIs permit personal use and forbid
redistribution. The moment you have users, you need a commercial data
agreement, and those start in the hundreds of dollars a month. This is the
single biggest wall between "my brief" and "our brief", and it has nothing to
do with code.

**News rights.** Headlines, links and short attributed excerpts are generally
fine. Full text and generated summaries of someone else's reporting are not.

**Per-user everything.** Today one job builds one file. Fifty friends with
their own tickers and cities means fifty builds, accounts to hold their
settings, and auth. A GitHub Action can honestly carry this to a few hundred
users by building one file each. Past that you need a real backend.

**The paperwork.** Privacy policy, terms, App Store review, a support email,
and a plan for the week a friend emails you at 6am because the brief didn't
arrive.

## What to do about it now

Nothing. That's the point of having the seam in the right place — you don't
have to decide today, and nothing you build in the next six weeks gets thrown
away either way.

Two rules keep the option open at zero cost:

1. **Keep logic out of the page.** Anything that decides *what goes in the
   brief* belongs in `src/`. The page should only decide how it looks. If an
   iOS app would need to reimplement a rule, that rule is in the wrong place.
2. **Treat `brief.json` as a public API.** Add fields, don't repurpose them.
   An app shipped in March still has to understand the file you write in June.

Then build it for yourself, read it every morning for a month, and see what
you actually reach for. By then you'll know whether what people want is *your
brief* or *their own brief* — and those are completely different products.
