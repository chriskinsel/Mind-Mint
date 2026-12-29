import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page has a light palette and a dark one, and nothing in the build looked
// at the dark one until a label went missing from a screenshot. --signal was
// #0E2238 on a #081B30 page: 1.08:1, invisible, and used by the watchlist's
// "Why it's here", the Big Idea eyebrow and the voice kind. A colour that
// disappears in one theme is not something a unit test of the data can see, so
// the palettes are checked here instead.

const css = readFileSync(new URL('../public/assets/css/brief.css', import.meta.url), 'utf8');

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)];
  const [hi, lo] = x > y ? [x, y] : [y, x];
  return (hi + 0.05) / (lo + 0.05);
};

// Each palette block that defines a --paper to read against.
function palettes() {
  const found = [];
  const re = /(:root(?::not\(\[data-theme="light"\]\))?|\[data-theme="dark"\])\s*\{([^}]*)\}/g;
  for (const block of css.matchAll(re)) {
    const vars = {};
    for (const m of block[2].matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)) vars[m[1]] = m[2];
    if (vars.paper) found.push({ name: block[1], vars });
  }
  return found;
}

// Colours the page paints text with, against the page they sit on.
const TEXT_COLOURS = ['ink', 'ink-soft', 'ink-faint', 'accent', 'signal-ink', 'up', 'down'];
const AA_NORMAL = 4.5;

test('both palettes are found and define the colours the page paints text with', () => {
  const list = palettes();
  assert.ok(list.length >= 2, `expected a light and a dark palette, found ${list.length}`);
  for (const { name, vars } of list) {
    for (const key of TEXT_COLOURS) {
      assert.ok(vars[key], `${name} does not define --${key}`);
    }
  }
});

test('every text colour reaches AA against its own page', () => {
  for (const { name, vars } of palettes()) {
    for (const key of TEXT_COLOURS) {
      const ratio = contrast(vars[key], vars.paper);
      assert.ok(ratio >= AA_NORMAL,
        `--${key} (${vars[key]}) on --paper (${vars.paper}) in ${name} is ${ratio.toFixed(2)}:1, under ${AA_NORMAL}:1`);
    }
  }
});

test('text on the navy panels reaches AA against the panel, not the page', () => {
  // .big-number and .last-word paint --on-navy on a --signal block, so the
  // page behind them is irrelevant.
  for (const { name, vars } of palettes()) {
    for (const key of ['on-navy', 'on-navy-soft']) {
      if (!vars[key] || !vars.signal) continue;
      const ratio = contrast(vars[key], vars.signal);
      assert.ok(ratio >= AA_NORMAL,
        `--${key} on --signal in ${name} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('the dark palettes agree with each other', () => {
  // One is chosen by the system setting, the other by the theme button. They
  // drifting apart would mean the button changes more than the theme.
  const dark = palettes().filter((p) => p.name !== ':root');
  assert.equal(dark.length, 2, 'expected a media-query dark palette and a data-theme one');
  const [a, b] = dark;
  for (const key of [...TEXT_COLOURS, 'paper', 'signal', 'on-navy']) {
    assert.equal(a.vars[key], b.vars[key], `--${key} differs between the two dark palettes`);
  }
});

test('the contrast maths matches known values', () => {
  assert.equal(contrast('#FFFFFF', '#000000').toFixed(0), '21');
  assert.equal(contrast('#777777', '#FFFFFF').toFixed(1), '4.5');
  assert.equal(contrast('#081B30', '#081B30').toFixed(0), '1');
});
