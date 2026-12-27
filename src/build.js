// Builds public/data/brief.json — the single file the webpage reads.
//
// Run it with: npm run build
//
// The page never calls an API. This script does, then writes one JSON file.
// That means: API keys stay out of the browser, the page loads instantly, and
// the whole brief is a plain file you can read, diff, and keep forever.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as sample from './sources/sample.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = resolve(root, 'config/profile.json');
const OUT = resolve(root, 'public/data/brief.json');

// Which sources are real yet. Flip these to true as each one lands.
const WIRED = {
  quotes: false,
  news: false,
  happenings: false,
  voices: false
};

function editionLabel(date, timezone) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    timeZone: timezone
  }).format(date);
}

async function build() {
  const profile = JSON.parse(await readFile(CONFIG, 'utf8'));
  const now = new Date();
  const tz = profile.brand.timezone || 'America/New_York';

  const unwired = Object.entries(WIRED).filter(([, on]) => !on).map(([k]) => k);

  const brief = {
    meta: {
      generatedAt: now.toISOString(),
      edition: editionLabel(now, tz),
      brand: profile.brand,
      dataMode: unwired.length ? 'sample' : 'live',
      sampleSections: unwired,
      today: new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now),
      topics: profile.topics,
      preferences: profile.preferences
    },

    markets:    WIRED.quotes     ? null : sample.markets(),
    holdings:   WIRED.quotes     ? null : sample.holdings(profile.holdings),
    watchlist:  WIRED.quotes     ? null : sample.watchlist(profile.watchlist),
    happenings: WIRED.happenings ? null : sample.happenings(),
    trends:     sample.trends(),
    stories:    WIRED.news       ? null : sample.stories(),
    voices:     WIRED.voices     ? null : sample.voices(),
    challenge:  sample.challenge()
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(brief, null, 2) + '\n', 'utf8');

  const kb = (JSON.stringify(brief).length / 1024).toFixed(1);
  console.log(`Wrote public/data/brief.json  (${kb} KB, mode: ${brief.meta.dataMode})`);
  if (unwired.length) console.log(`Still sample: ${unwired.join(', ')}`);
}

build().catch((err) => {
  console.error('Build failed:', err.message);
  process.exit(1);
});
