import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The test suite imports src/sources/*, so those are parsed by being used.
// build.js is not imported by anything — it is the entry point — so a syntax
// error in it passes every test and fails the deploy. That happened on
// 2026-12-29: two intermediates in one scope were both called `written`, 318
// tests passed, and the build died on "Identifier 'written' has already been
// declared" after the runner had already spent its minutes.
//
// Parsing is all this checks. It is not a substitute for running the build,
// which needs the network and a credential; it is the floor beneath it.

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, '..', 'src');

const everyScript = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory()
    ? everyScript(join(dir, e.name))
    : e.name.endsWith('.js') ? [join(dir, e.name)] : []));

test('every script under src/ parses, build.js included', () => {
  const files = everyScript(srcDir);
  assert.ok(files.length > 5, `expected a handful of scripts, found ${files.length}`);
  assert.ok(files.some((f) => f.endsWith('build.js')), 'build.js must be among them');

  for (const file of files) {
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }),
      `${file.slice(file.indexOf('/src/'))} does not parse`
    );
  }
});

test('the page scripts parse too', () => {
  const pub = join(here, '..', 'public', 'assets', 'js');
  for (const file of everyScript(pub)) {
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }),
      `${file.slice(file.indexOf('/public/'))} does not parse`
    );
  }
});
