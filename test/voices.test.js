import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excerpt, durationMinutes, shapeVoice, selectVoices, fetchVoices, stripLinks } from '../src/sources/voices.js';

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();

/* --------------------------------------------------------- excerpts -- */

test('a long post is trimmed, a short one is left alone', () => {
  const long = 'word '.repeat(200);
  assert.ok(excerpt(long).split(/\s+/).length <= 43);
  assert.match(excerpt(long), /\u2026$/);
  assert.equal(excerpt('Just a short note.'), 'Just a short note.');
});

test('Substack sends the whole essay, so markup is stripped too', () => {
  // An untrimmed excerpt would put an entire post inside a disclosure row.
  const html = '<p>The <em>first</em> point.</p><img src="x.png"/><p>The second.</p>';
  const out = excerpt(html, 5);
  assert.ok(!out.includes('<'), out);
  assert.match(out, /^The first point/);
});

/* -------------------------------------------------------- durations -- */

test('every shape of itunes:duration parses', () => {
  assert.equal(durationMinutes('3600'), 60);       // plain seconds
  assert.equal(durationMinutes('60:00'), 60);      // mm:ss
  assert.equal(durationMinutes('1:08:00'), 68);    // hh:mm:ss
  assert.equal(durationMinutes('0:45'), 1);        // rounds up off zero
});

test('a duration that cannot be trusted is dropped, not guessed', () => {
  assert.equal(durationMinutes(''), null);
  assert.equal(durationMinutes('about an hour'), null);
  assert.equal(durationMinutes(), null);
});

/* ---------------------------------------------------------- shaping -- */

const item = {
  headline: 'The constraint nobody prices',
  url: 'https://example.com/post',
  summary: '<p>An argument about interconnect queues.</p>',
  publishedAt: daysAgo(1)
};

test('the author comes from config, not from whatever the feed says', () => {
  // dc:creator is often the publication rather than the person.
  const v = shapeVoice(item, { kind: 'essay', author: 'Jane Writer', outlet: 'Her Substack' });
  assert.equal(v.author, 'Jane Writer');
  assert.equal(v.outlet, 'Her Substack');
  assert.equal(v.kind, 'essay');
});

test('a podcast carries a duration and an essay does not', () => {
  const pod = shapeVoice(item, { kind: 'podcast', author: 'Host' },
    '<item><itunes:duration>1:02:30</itunes:duration></item>');
  assert.equal(pod.durationMinutes, 63);
  const essay = shapeVoice(item, { kind: 'essay', author: 'Writer' },
    '<item><itunes:duration>1:02:30</itunes:duration></item>');
  assert.equal(essay.durationMinutes, undefined, 'an essay has no running time');
});

test('takeaway is null rather than invented', () => {
  assert.equal(shapeVoice(item, { author: 'X' }).takeaway, null);
});

/* -------------------------------------------------------- selecting -- */

const voice = (author, days, url) => ({
  kind: 'essay', author, outlet: `${author} Substack`,
  title: `${author} on something`, excerpt: 'x', url,
  publishedAt: daysAgo(days), takeaway: null
});

test('one voice each before anyone gets a second', () => {
  const out = selectVoices([
    voice('Prolific', 0, 'a'), voice('Prolific', 1, 'b'), voice('Prolific', 2, 'c'),
    voice('Quiet', 5, 'd')
  ], 3, { now: NOW });
  assert.ok(out.some((v) => v.author === 'Quiet'), 'the quieter writer must get in');
  assert.equal(out.filter((v) => v.author === 'Prolific').length, 2, 'two at most, even when there is room');
});

test('a short section beats one writer filling it', () => {
  // Deliberately unlike the news brief: Voices is a spread of thinkers, so a
  // single prolific author does not get to be all six of them.
  const only = [voice('Solo', 0, 'a'), voice('Solo', 1, 'b'), voice('Solo', 2, 'c')];
  assert.equal(selectVoices(only, 6, { now: NOW }).length, 2);
});

test('an essay keeps longer than a news story but not forever', () => {
  const out = selectVoices([voice('Old', 40, 'a'), voice('Recent', 10, 'b')], 6, { now: NOW });
  assert.deepEqual(out.map((v) => v.author), ['Recent']);
});

test('ids are sequential and newest comes first', () => {
  const out = selectVoices([voice('A', 5, 'a'), voice('B', 1, 'b')], 6, { now: NOW });
  assert.deepEqual(out.map((v) => v.id), ['v1', 'v2']);
  assert.equal(out[0].author, 'B');
});

/* --------------------------------------------------------- fetching -- */

const PODCAST = `<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
  <title>A Podcast</title>
  <item><title>Episode two</title><link>https://pod.example.com/2</link>
    <pubDate>Sun, 27 Dec 2026 09:00:00 GMT</pubDate>
    <description>The second one.</description>
    <itunes:duration>1:12:00</itunes:duration></item>
  <item><title>Episode one</title><link>https://pod.example.com/1</link>
    <pubDate>Sat, 20 Dec 2026 09:00:00 GMT</pubDate>
    <description>The first one.</description>
    <itunes:duration>0:30:00</itunes:duration></item>
</channel></rss>`;

const ok = (body) => async () => ({ ok: true, status: 200, text: async () => body });

test('each episode gets its own duration, not the first in the feed', async () => {
  const out = await fetchVoices(
    [{ url: 'https://pod.example.com/feed', kind: 'podcast', author: 'Host', outlet: 'A Podcast' }],
    { fetchImpl: ok(PODCAST), now: NOW, limit: 6 }
  );
  // Both episodes are from one host, so two at most — newest first, and each
  // must carry its own running time rather than the first in the feed.
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'Episode two');
  assert.equal(out[0].durationMinutes, 72);
  assert.equal(out[1].durationMinutes, 30, 'the older episode keeps its own duration');
});

test('one dead feed costs one voice, not the section', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('dead')) throw new Error('ENOTFOUND');
    return { ok: true, status: 200, text: async () => PODCAST };
  };
  const out = await fetchVoices([
    { url: 'https://dead.example.com/feed', author: 'Gone' },
    { url: 'https://pod.example.com/feed', kind: 'podcast', author: 'Host' }
  ], { fetchImpl, now: NOW });
  assert.ok(out.length >= 1);
  assert.ok(out.every((v) => v.author === 'Host'), 'the dead feed contributes nothing');
});

test('every feed failing is an error the build falls back from', async () => {
  await assert.rejects(
    () => fetchVoices([{ url: 'https://x/feed', author: 'A' }],
                      { fetchImpl: async () => { throw new Error('nope'); }, now: NOW }),
    /no voice feed returned anything/
  );
});

test('an empty configured list is an error, not an empty section', async () => {
  // With no feeds the build should fall back to sample rather than publish a
  // section that looks deliberately blank.
  await assert.rejects(() => fetchVoices([], { now: NOW }), /no voice feed/);
});

/* ----------------------------------------------------------- stripLinks -- */

test('stripLinks removes tracking URLs and bare domains', () => {
  assert.equal(
    stripLinks('Explore businesses for sale: bizscout.com/buy-a-business Bobby Graham is the president.'),
    'Explore businesses for sale: Bobby Graham is the president.'
  );
  assert.equal(
    stripLinks('Free roadmap: https://link.acquisition.com/roadmap-pod Alex made $106 million.'),
    'Free roadmap: Alex made $106 million.'
  );
});

test('stripLinks leaves notes that carry no link alone', () => {
  const clean = 'Your breath is one of the few things your body does on its own.';
  assert.equal(stripLinks(clean), clean);
  assert.equal(stripLinks(''), '');
  assert.equal(stripLinks(undefined), '');
});

test('stripLinks does not eat ordinary sentences with full stops', () => {
  assert.equal(stripLinks('He left. She stayed. No one spoke.'), 'He left. She stayed. No one spoke.');
});

test('the notes the writer reads are longer than the excerpt and have no links', () => {
  const summary = `Get the deal: example.com/offer ${'word '.repeat(120)}the actual idea.`;
  const v = shapeVoice({ headline: 'T', summary, url: 'u', publishedAt: '2026-12-29T00:00:00Z' },
                       { kind: 'podcast', author: 'A' });
  assert.ok(!/example\.com/.test(v.notes), 'the link is gone');
  assert.ok(v.notes.split(/\s+/).length > v.excerpt.split(/\s+/).length,
            'the writer sees more of the notes than the reader does');
});
