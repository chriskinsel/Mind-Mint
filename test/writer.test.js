import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidy, promptFor, writeLine, writeLines, SYSTEM } from '../src/sources/writer.js';

const group = [
  { headline: 'Trump chose a limited strike on Cuba - but what comes next is unclear' },
  { headline: 'Do the US strikes on Cuba violate international law?' },
  { headline: "'Huge disappointment' or 'very hopeful': How Americans feel about Cuba strikes" }
];

const reply = (text) => async () => ({
  ok: true, status: 200,
  json: async () => ({ content: [{ type: 'text', text }] })
});

test('the instruction forbids consequence, reaction and invention', () => {
  // These are the three ways this feature goes wrong, so they are pinned.
  assert.match(SYSTEM, /No consequences, no reactions/i);
  assert.match(SYSTEM, /Never add a detail they do not contain/i);
  assert.match(SYSTEM, /past tense/i);
});

test('promptFor lists the cluster headlines and asks for the event', () => {
  const p = promptFor(group);
  assert.match(p, /violate international law/);
  assert.match(p, /State what happened/);
});

test('promptFor caps how many headlines it sends', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ headline: `Story ${i}` }));
  assert.equal(promptFor(many).split('\n').filter((l) => l.startsWith('- ')).length, 8);
});

test('tidy strips quotes, preamble and anything past the first sentence', () => {
  assert.equal(tidy('"The US struck Cuba."'), 'The US struck Cuba.');
  assert.equal(tidy("Here's the summary: The US struck Cuba."), 'The US struck Cuba.');
  assert.equal(tidy('Summary: The US struck Cuba.'), 'The US struck Cuba.');
  // A colon that belongs to the sentence must survive.
  assert.equal(tidy('Cuba: US strikes hit three sites.'), 'Cuba: US strikes hit three sites.');
  assert.equal(tidy('The US struck Cuba. Reaction was mixed.'), 'The US struck Cuba.');
});

test('tidy adds the full stop a model sometimes omits', () => {
  assert.equal(tidy('The US struck Cuba'), 'The US struck Cuba.');
});

test('tidy returns empty for nothing usable', () => {
  assert.equal(tidy(''), '');
  assert.equal(tidy('   '), '');
  assert.equal(tidy(), '');
});

test('writeLine sends the key and version headers the API requires', async () => {
  let seen = null;
  const fetchImpl = async (_u, opts) => { seen = opts; return (await reply('The US struck Cuba.')()); };
  const line = await writeLine(group, { key: 'k', fetchImpl });
  assert.equal(line, 'The US struck Cuba.');
  assert.equal(seen.headers['x-api-key'], 'k');
  assert.equal(seen.headers['anthropic-version'], '2023-06-01');
  assert.equal(JSON.parse(seen.body).max_tokens, 100);
});

test('writeLine surfaces an HTTP error with its detail', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => 'invalid x-api-key' });
  await assert.rejects(() => writeLine(group, { key: 'bad', fetchImpl }), /HTTP 401.*invalid x-api-key/);
});

test('writeLine rejects an empty completion rather than publishing a blank', async () => {
  await assert.rejects(() => writeLine(group, { key: 'k', fetchImpl: reply('   ') }), /empty summary/);
});

test('writeLines marks which events were written and which fell back', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n += 1;
    if (n === 2) return { ok: false, status: 529, text: async () => 'overloaded' };
    return (await reply('Something happened.')());
  };
  const out = await writeLines([{ group }, { group }, { group }], { key: 'k', fetchImpl });
  assert.equal(out.length, 3);
  assert.equal(out[0].written, true);
  assert.equal(out[1].written, false, 'the failed one is flagged, not dropped');
  assert.equal(out[1].line, undefined);
  assert.equal(out[2].written, true);
});

test('writeLines refuses without a key, and throws if nothing could be written', async () => {
  await assert.rejects(() => writeLines([{ group }], { key: '' }), /no API key/);
  const dead = async () => ({ ok: false, status: 500, text: async () => '' });
  await assert.rejects(() => writeLines([{ group }], { key: 'k', fetchImpl: dead }), /no summary was written/);
});

test('writeLines honours the limit so a busy morning cannot run up a bill', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return (await reply('A thing happened.')()); };
  await writeLines(Array.from({ length: 40 }, () => ({ group })), { key: 'k', fetchImpl, limit: 6 });
  assert.equal(calls, 6);
});
