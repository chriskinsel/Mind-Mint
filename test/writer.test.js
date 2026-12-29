import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidy, promptFor, writeLine, writeLines, authHeaders, sentenceEnd, SYSTEM, takePromptFor, writeTake, writeTakes, TAKE_SYSTEM, summaryFailure } from '../src/sources/writer.js';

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
  // Not a fixed number: the requirement is enough room for the model to think
  // and still reach a sentence. This asserted 100, which was the bug — a
  // cluster thought about for longer came back with no text at all.
  assert.ok(JSON.parse(seen.body).max_tokens >= 512, 'room to think, not just to answer');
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
  const out = await writeLines([{ sources: group }, { sources: group }, { sources: group }], { key: 'k', fetchImpl });
  assert.equal(out.length, 3);
  assert.equal(out[0].written, true);
  assert.equal(out[1].written, false, 'the failed one is flagged, not dropped');
  assert.equal(out[1].line, undefined);
  assert.equal(out[2].written, true);
});

test('writeLines refuses without a credential, and throws if nothing could be written', async () => {
  await assert.rejects(() => writeLines([{ sources: group }], { key: '' }), /no credential/);
  const dead = async () => ({ ok: false, status: 500, text: async () => '' });
  await assert.rejects(() => writeLines([{ sources: group }], { key: 'k', fetchImpl: dead }), /no summary was written/);
});

test('writeLines honours the limit so a busy morning cannot run up a bill', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return (await reply('A thing happened.')()); };
  await writeLines(Array.from({ length: 40 }, () => ({ sources: group })), { key: 'k', fetchImpl, limit: 6 });
  assert.equal(calls, 6);
});


test('authHeaders sends a federated token as a bearer, not as a key', () => {
  assert.deepEqual(authHeaders({ token: 'sk-ant-oat01-x' }), { authorization: 'Bearer sk-ant-oat01-x' });
  assert.deepEqual(authHeaders({ key: 'sk-ant-key' }), { 'x-api-key': 'sk-ant-key' });
  // A run that has both is a run someone set a key on deliberately upstream;
  // the token still wins here because it is the narrower credential.
  assert.deepEqual(authHeaders({ key: 'sk-ant-key', token: 't' }), { authorization: 'Bearer t' });
  assert.throws(() => authHeaders({}), /no credential/);
});

test('writeLine authenticates with a token when given one', async () => {
  let seen;
  const line = await writeLine(group, {
    token: 'sk-ant-oat01-x',
    fetchImpl: async (_url, init) => {
      seen = init;
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'A thing happened.' }] }) };
    }
  });
  assert.equal(line, 'A thing happened.');
  assert.equal(seen.headers.authorization, 'Bearer sk-ant-oat01-x');
  assert.equal('x-api-key' in seen.headers, false);
});

test('writeLines accepts a token in place of a key', async () => {
  const out = await writeLines([{ sources: group }], {
    token: 't',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'It happened.' }] }) })
  });
  assert.equal(out[0].written, true);
  assert.equal(out[0].line, 'It happened.');
});

// The bug these cover: writeLines reached for `event.group`, which exists
// inside the clustering step and not in what buildDigest hands back. Both
// modules' own tests passed because each built its own input. Anything that
// crosses the seam goes here, against buildDigest's real output.
test('promptFor refuses an event with no headlines rather than sending a blank prompt', () => {
  assert.throws(() => promptFor(undefined), /no headlines/);
  assert.throws(() => promptFor([]), /no headlines/);
});

test('writeLines reads the shape buildDigest actually produces', async () => {
  const { buildDigest } = await import('../src/sources/digest.js');
  const now = Date.parse('2026-12-29T12:00:00Z');
  const at = (mins) => new Date(now - mins * 60000).toISOString();
  const pool = [
    { headline: 'US strikes three military sites in Cuba', url: 'https://a.test/1', source: 'BBC', publisher: 'BBC', publishedAt: at(60) },
    { headline: 'United States launches strikes on Cuba sites', url: 'https://b.test/1', source: 'NPR', publisher: 'NPR', publishedAt: at(70) },
    { headline: 'Cuba hit by US military strikes overnight', url: 'https://c.test/1', source: 'WSJ', publisher: 'WSJ', publishedAt: at(80) }
  ];
  const events = buildDigest(pool, { now });
  assert.ok(events.length > 0, 'the fixture must actually cluster, or this proves nothing');

  const prompts = [];
  const written = await writeLines(events, {
    key: 'k',
    fetchImpl: async (_url, init) => {
      prompts.push(JSON.parse(init.body).messages[0].content);
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'The US struck sites in Cuba.' }] }) };
    }
  });
  assert.equal(written[0].written, true);
  assert.equal(written[0].line, 'The US struck sites in Cuba.');
  // The headlines have to reach the model; an empty list would still have
  // produced a line and hidden the fault.
  assert.match(prompts[0], /strikes/i);
  // Every source the event carries reaches the prompt — pinned to the event's
  // own count rather than the fixture's, because dedupeGroup legitimately
  // collapses near-identical wire copies before this point.
  assert.equal((prompts[0].match(/^- /gm) ?? []).length, events[0].sources.length);
  // The page's own fields survive being written over.
  assert.ok(Array.isArray(written[0].sources) && written[0].sources.length >= 2);
  assert.ok(written[0].publishers.length >= 2);
});


// From the first live run: the model wrote "U.S. stocks slipped as Treasury
// yields rose" and the page showed "U.S." — tidy cut at the first period that
// had a space after it.
test('tidy does not mistake an abbreviation for the end of the sentence', () => {
  assert.equal(tidy('U.S. stocks slipped as Treasury yields rose. Analysts disagreed.'),
    'U.S. stocks slipped as Treasury yields rose.');
  assert.equal(tidy('The U.S. carried out strikes on Cuba.'), 'The U.S. carried out strikes on Cuba.');
  assert.equal(tidy('Dr. Smith resigned from the agency. He gave no reason.'),
    'Dr. Smith resigned from the agency.');
  assert.equal(tidy('The F.B.I. opened an inquiry. It is ongoing.'), 'The F.B.I. opened an inquiry.');
  assert.equal(tidy('Rates were cut in the U.S.'), 'Rates were cut in the U.S.');
});

test('tidy still cuts a genuine second sentence', () => {
  assert.equal(tidy('The Fed held rates steady. Markets rallied.'), 'The Fed held rates steady.');
  assert.equal(tidy('Did it happen? Nobody knows.'), 'Did it happen?');
});

test('sentenceEnd reports -1 when nothing ends the sentence', () => {
  assert.equal(sentenceEnd('A thing happened'), -1);
  assert.equal(sentenceEnd('Rates fell in the U.S.'), -1);
  assert.equal(sentenceEnd('It ended. And more'), 9, 'the index just past the full stop');
});

/* ------------------------------------------------------------- takeaways -- */

const voice = {
  author: 'Chris Williamson',
  outlet: 'Modern Wisdom',
  title: 'The #1 Thing Destroying Your Focus (And How To Fix It)',
  notes: 'Cal Newport returns. Why context switching costs more than people think, '
       + 'the research showing attention residue lingers past twenty minutes, and why '
       + 'the answer is structure rather than willpower. Sponsored by Ag1.'
};

test('the take prompt sends the notes, not just the title', () => {
  const p = takePromptFor(voice);
  assert.match(p, /attention residue/);
  assert.match(p, /Chris Williamson — Modern Wisdom/);
  assert.match(p, /State the idea/);
});

test('the take prompt falls back to the excerpt, and refuses an empty piece', () => {
  assert.match(takePromptFor({ title: 'A', excerpt: 'some words' }), /some words/);
  assert.throws(() => takePromptFor({ title: 'A' }), /no notes/);
});

test('the take instruction forbids the register the section used to have', () => {
  assert.match(TAKE_SYSTEM, /never that it was discussed/i);
  assert.match(TAKE_SYSTEM, /in this episode/i);
  assert.match(TAKE_SYSTEM, /NONE/);
});

test('writeTake returns the stated idea', async () => {
  const line = await writeTake(voice, {
    key: 'k',
    fetchImpl: async () => ({
      ok: true, status: 200,
      json: async () => ({ content: [{ type: 'text', text: 'Attention residue from switching tasks lingers past twenty minutes.' }] })
    })
  });
  assert.equal(line, 'Attention residue from switching tasks lingers past twenty minutes.');
});

test('NONE is an answer, not a failure: notes that are only promotion get no line', async () => {
  const none = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'NONE' }] }) });
  assert.equal(await writeTake(voice, { key: 'k', fetchImpl: none }), null);
});

test('one voice failing costs its line, not the section', async () => {
  let n = 0;
  const out = await writeTakes([voice, voice, voice], {
    key: 'k',
    fetchImpl: async () => {
      n += 1;
      if (n === 2) return { ok: false, status: 500, text: async () => '' };
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'An idea.' }] }) };
    }
  });
  assert.equal(out.length, 3);
  assert.equal(out[0].takeaway, 'An idea.');
  assert.equal(out[1].takeaway, null, 'the failed one keeps its row and loses its line');
  assert.equal(out[2].takeaway, 'An idea.');
  assert.equal(out[1].title, voice.title, 'the voice itself survives');
});

test('writeTakes refuses without a credential', async () => {
  await assert.rejects(() => writeTakes([voice], {}), /no credential/);
});

test('a take is authenticated the same way a digest line is', async () => {
  let seen;
  await writeTake(voice, {
    token: 'sk-ant-oat01-x',
    fetchImpl: async (_u, init) => {
      seen = init;
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'An idea.' }] }) };
    }
  });
  assert.equal(seen.headers.authorization, 'Bearer sk-ant-oat01-x');
});

/* ------------------------------------------- running out of room to think -- */

// Thinking is on by default on the model this uses, so max_tokens has to cover
// the reasoning as well as the sentence. At 100 it did not, and a cluster the
// model thought about for longer came back with no text block — reported as
// "empty summary", indistinguishable from the model declining to state an
// event, and intermittent, because how long it thinks depends on the cluster.

const replied = (body) => ({ ok: true, json: async () => body });

test('a truncated summary says it ran out of tokens, not that there was nothing to say', () => {
  assert.equal(summaryFailure({ stop_reason: 'max_tokens' }),
    'ran out of tokens before writing the sentence');
  assert.equal(summaryFailure({ stop_reason: 'end_turn' }), 'empty summary');
  assert.equal(summaryFailure({}), 'empty summary');
  assert.equal(summaryFailure(), 'empty summary');
});

test('writeLine surfaces a truncation as a truncation', async () => {
  const fetchImpl = async () => replied({ stop_reason: 'max_tokens', content: [{ type: 'thinking', text: '' }] });
  await assert.rejects(
    () => writeLine([{ headline: 'Coinbase Loses Estimated $86 Million in Christmas Day Hack' }],
      { key: 'k', fetchImpl }),
    /ran out of tokens/
  );
});

test('the request reserves room for thinking as well as the sentence', async () => {
  let sent = null;
  const fetchImpl = async (_url, init) => {
    sent = JSON.parse(init.body);
    return replied({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Something happened.' }] });
  };
  await writeLine([{ headline: 'A thing happened' }], { key: 'k', fetchImpl });
  assert.ok(sent.max_tokens >= 512,
    `max_tokens is ${sent.max_tokens}; a thinking model needs room to reach one sentence`);
});

test('a takeaway cut short is a failure, not a verdict about the show', async () => {
  // The page says "posted nothing worth pulling out" about a show with no
  // takeaway. A truncation has made no such judgement.
  const fetchImpl = async () => replied({ stop_reason: 'max_tokens', content: [{ type: 'thinking', text: '' }] });
  await assert.rejects(
    () => writeTake({ notes: 'Long show notes about compounding.' }, { key: 'k', fetchImpl }),
    /ran out of tokens/
  );
});

test('a genuine NONE is still a quiet, valid answer', async () => {
  const fetchImpl = async () => replied({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'NONE' }] });
  assert.equal(await writeTake({ notes: 'Sponsor read and a guest bio.' }, { key: 'k', fetchImpl }), null);
});
