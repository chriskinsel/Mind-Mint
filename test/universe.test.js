import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRow, parseConstituents } from '../src/universe.js';

test('parseRow keeps a quoted field containing commas intact', () => {
  // "Saint Paul, Minnesota" is a single field. Splitting on commas alone
  // corrupts every row after the first quoted one, shifting the sector column
  // into the headquarters column for most of the index.
  const out = parseRow('MMM,3M,Industrials,Conglomerates,"Saint Paul, Minnesota",1957-03-04');
  assert.equal(out.length, 6);
  assert.equal(out[4], 'Saint Paul, Minnesota');
  assert.equal(out[2], 'Industrials');
});

test('parseRow handles an escaped quote inside a field', () => {
  assert.deepEqual(parseRow('a,"he said ""hi""",b'), ['a', 'he said "hi"', 'b']);
});

test('parseRow handles empty fields and a trailing comma', () => {
  assert.deepEqual(parseRow('a,,c,'), ['a', '', 'c', '']);
});

const header = 'Symbol,Security,GICS Sector,GICS Sub-Industry,Headquarters Location\n';
const many = (n) => Array.from({ length: n }, (_, i) => `S${i},Company ${i},Tech,Sub,"Town, ST"`).join('\n');

test('parseConstituents reads symbol, name and sector', () => {
  const out = parseConstituents(header + many(500));
  assert.equal(out.length, 500);
  assert.equal(out[0].symbol, 'S0');
  assert.equal(out[0].name, 'Company 0');
  assert.equal(out[0].sector, 'Tech');
});

test('parseConstituents refuses a short list rather than overwriting the cache', () => {
  // A truncated download is a broken fetch, not an index that shrank to 12.
  assert.throws(() => parseConstituents(header + many(12)), /refusing to overwrite/);
});

test('parseConstituents rejects an empty or header-only file', () => {
  assert.throws(() => parseConstituents(''), /looks empty/);
  assert.throws(() => parseConstituents(header), /looks empty/);
});

test('parseConstituents needs a Symbol column', () => {
  assert.throws(() => parseConstituents('Name,Sector\nFoo,Bar'), /no Symbol column/);
});

test('parseConstituents skips rows with no symbol', () => {
  const out = parseConstituents(header + many(500) + '\n,Nameless,Tech,Sub,"Town, ST"');
  assert.equal(out.length, 500);
});
