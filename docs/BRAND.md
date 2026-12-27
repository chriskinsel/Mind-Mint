# Brand

The source of truth is `docs/brand/Mind-Mint-Brand-Book-v01.pdf` (v01, Dec 2026).
This file records how that book maps onto the code, so a change to one is a
change to the other.

## Logo

Masters live in `public/assets/brand/`:

| File | Use |
|---|---|
| `monogram.svg` | mark alone, inherits `currentColor` — the default |
| `monogram-navy.svg` / `monogram-white.svg` | fixed-colour masters |
| `horizontal.svg` / `horizontal-navy.svg` / `horizontal-white.svg` | mark + wordmark, side by side |
| `stacked.svg` / `stacked-navy.svg` / `stacked-white.svg` | mark over wordmark |

The masthead inlines the monogram so it takes the page's text colour in both
themes without a second request.

Rules from the book: keep both Ms separate, preserve the negative-space
channel, never rotate, outline, gradient or stretch it. Minimum 24px for the
monogram and 120px for the full stacked logo; below that use the mark alone.

## Colour

Tokens are declared once at the top of `public/assets/css/brief.css`. The two
brand constants never change between themes; everything else is themed.

| Token | Light | Book name |
|---|---|---|
| `--brand-navy` | `#081B30` | Midnight Navy — identity, app icon, dark surfaces |
| `--brand-blue` | `#2366D8` | Mint Blue — action, focus, selected states, links |
| `--card` | `#FFFFFF` | Cloud white — primary surface |
| `--paper` | `#F7F9FC` | Paper — secondary surface, the page |
| `--accent-wash` | `#E9F2FF` | Ice blue — subtle highlights |
| `--ink` | `#14283F` | text.primary |
| `--ink-soft` | `#53677D` | Slate — text.secondary |
| `--rule` | `#D7E1ED` | border.default |

Aim for roughly 60% paper / 20% white / 13% navy / 7% blue.

Dark mode is midnight navy surfaces, softened rules and pale blue accents —
the same hierarchy, not a second design.

**Gains and losses** use green and red *and* an explicit `+`/`-` sign, never
colour alone. Those two colours mean market direction and nothing else: the
Challenge's two takes use navy and blue precisely so they are not mistaken
for a gain and a loss.

## Type

- **Inter** for everything the reader reads. Bold for headlines, Regular for
  body and interface copy.
- **Montserrat Bold**, tracked caps, for the wordmark only.
- **IBM Plex Mono** for the small tracked labels and metadata the book sets
  that way — dates, category eyebrows, figures.
- Sentence case throughout. Uppercase is reserved for small category labels
  and the wordmark.

Scale, matching the book's iOS points:

| Role | Size / line |
|---|---|
| Hero | 32 / 38 |
| Section | 24 / 30 |
| Headline | 18 / 24 |
| Body | 16 / 24 |
| Metadata | 12 / 16 |

## Shape and space

8pt grid — `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 32,
`--s7` 48. Cards and primary controls take `--radius` (12px); small tags take
`--radius-sm` (8px); chips are pills. Rules are 1px.

## Voice

Smart, calm, curious — the well-informed friend who gets to the point.
Tagline: **Refresh your mind.**

1. Lead with meaning. What happened, then why it matters.
2. Keep the energy measured. No sensationalism.
3. Make complexity useful. Simple language, not simplistic explanations.
4. Be honest about uncertainty. Separate reporting, estimate and reading.

Say "Here's what matters today." Not "You won't believe this!"

## Still to do

- The book's story format — **What happened / Why it matters / What to
  watch** — is not yet in the story detail. It needs real sources first,
  since the sample stories have no such structure to fill.
- The book's content pillars (The Brief, Markets, Business, World, Ideas)
  differ from the topic list in `config/profile.json`, which follows Chris's
  own stated interests. Worth reconciling once real feeds land.
- Trademark clearance: the book flags that this is a creative identity, not a
  cleared mark. Validate the name before any public launch.
