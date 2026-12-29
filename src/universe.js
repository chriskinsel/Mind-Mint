// Refreshes the cached S&P 500 membership list. Run with: npm run universe
//
// Membership changes a handful of times a year, so this is deliberately a
// manual script rather than part of the morning build: a company joining the
// index is not news the brief needs within hours, and a build that depends on
// one more remote file is a build with one more way to fail.

import { writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv';

// A CSV field can be quoted and contain commas ("Saint Paul, Minnesota"), so
// splitting on commas alone corrupts every row after the first quoted one.
export function parseRow(line) {
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(field); field = ''; }
    else field += ch;
  }
  out.push(field);
  return out;
}

export function parseConstituents(text = '') {
  const lines = String(text).trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('constituents list looks empty');
  const head = parseRow(lines[0]).map((h) => h.trim());
  const col = (name) => head.indexOf(name);
  const iSym = col('Symbol');
  const iName = col('Security');
  const iSector = col('GICS Sector');
  if (iSym < 0) throw new Error('no Symbol column');

  const out = [];
  for (const line of lines.slice(1)) {
    const cells = parseRow(line);
    const symbol = (cells[iSym] ?? '').trim();
    if (!symbol) continue;
    out.push({
      symbol,
      name: (cells[iName] ?? '').trim() || symbol,
      sector: (cells[iSector] ?? '').trim() || null
    });
  }
  // A list that came back far short is a broken fetch, not a shrunken index.
  if (out.length < 400) throw new Error(`only ${out.length} constituents; refusing to overwrite`);
  return out;
}

async function main() {
  const res = await fetch(SOURCE, { headers: { 'User-Agent': 'MindMint/1.0 (+https://chriskinsel.github.io/Mind-Mint/)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const symbols = parseConstituents(await res.text());
  const payload = {
    _note: 'S&P 500 membership, cached so the morning build does not depend on fetching it. Refresh with npm run universe.',
    source: 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies',
    fetchedAt: new Date().toISOString().slice(0, 10),
    symbols
  };
  await writeFile(resolve(root, 'config/universe.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${symbols.length} constituents.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
