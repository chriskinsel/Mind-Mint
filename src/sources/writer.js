// Writes the one-line event summaries.
//
// This is the part of the brief that cannot be assembled from other people's
// words. A morning's coverage of one event is mostly follow-up — "what's
// next", "how Americans feel", "what remains unanswered" — all of which assume
// the reader already knows what happened. Testing the extractive approach
// against a real morning made that plain: the best available line for the Cuba
// strike was "Trump chose a limited strike on Cuba - but what comes next is
// unclear", which carries the fact but buries it in the analysis the reader
// asked not to get.
//
// So a model reads each cluster and states the event. It runs once per build,
// on a GitHub runner, with a credential obtained there (see auth.js — the run
// trades its own identity for a short-lived token, so no key is stored). With
// no credential the brief falls back to extraction and says which it used,
// because a reader should be able to tell a written summary from a borrowed
// headline.

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-haiku-5-5';

// Deliberately narrow. The instruction is not "summarise" — a summary invites
// context and consequence — but "state what happened", which is what was asked
// for and is also the thing least likely to go wrong unsupervised.
export const SYSTEM = [
  'You turn clusters of news headlines into one plain sentence stating what happened.',
  '',
  'Rules, in order of importance:',
  '1. State only events. No consequences, no reactions, no analysis, no predictions.',
  '2. Only what the headlines support. Never add a detail they do not contain.',
  '3. One sentence, under 15 words, past tense, plain words.',
  '4. No outlet names, no bylines, no "reportedly", no hedging.',
  '5. If the headlines do not agree on a single event, describe the one most of',
  '   them share and ignore the rest.',
  '',
  'Examples of the register wanted:',
  '  "The US carried out limited airstrikes on Cuba."',
  '  "The Federal Reserve held interest rates steady."',
  '  "Anthropic listed on the Nasdaq."',
  '',
  'Write the sentence and nothing else. No preamble, no quotation marks.'
].join('\n');

export function promptFor(headlines) {
  if (!Array.isArray(headlines) || headlines.length === 0) {
    throw new Error('no headlines to summarise');
  }
  const lines = headlines
    .slice(0, 8)
    .map((s) => `- ${s.headline}`)
    .join('\n');
  return `Headlines about one event:\n\n${lines}\n\nState what happened.`;
}

// A period is not always the end of a sentence. The first run of this wired up
// produced the line "U.S." — the model had written "U.S. stocks slipped as
// Treasury yields rose" and the cut landed two words in. Anything that ends in
// a single capital letter followed by a period is an abbreviation mid-sentence,
// as are the usual titles and suffixes.
const ABBREV = /(?:\b[A-Z]|\b(?:Mr|Mrs|Ms|Dr|Prof|Sen|Rep|Gen|Gov|Lt|Sgt|St|Jr|Sr|vs|etc|al|Inc|Corp|Ltd|Co|No|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec))\.$/;

// The index just past the first full stop that really ends a sentence, or -1.
export function sentenceEnd(text = '') {
  const re = /[.!?](\s|$)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!ABBREV.test(text.slice(0, m.index + 1))) return m.index + 1;
  }
  return -1;
}

// A model asked for one sentence will occasionally hand back a preamble or
// wrap the line in quotes. Taking the first sentence and stripping the
// furniture is cheaper and more reliable than asking it again.
export function tidy(text = '') {
  let out = String(text).trim().replace(/^["'\u201c]|["'\u201d]$/g, '').trim();
  // Matched as whole lead-in phrases. A looser rule that stripped anything
  // before a colon would also eat "Cuba: US strikes hit three sites", where the
  // prefix is part of the sentence.
  out = out
    .replace(/^here(?:'s| is)?(?: the)?\s+(?:summary|sentence|line|event|answer)\s*:\s*/i, '')
    .replace(/^(?:summary|event|answer|output)\s*:\s*/i, '')
    .trim();
  const stop = sentenceEnd(out);
  if (stop > 0) out = out.slice(0, stop);
  if (out && !/[.!?]$/.test(out)) out += '.';
  return out.length > 2 ? out : '';
}

// Two ways in: a key, or a short-lived token from the federation exchange.
// They differ only in the header, so the choice is made in one place.
export function authHeaders({ key, token } = {}) {
  if (token) return { authorization: `Bearer ${token}` };
  if (key) return { 'x-api-key': key };
  throw new Error('no credential for summaries');
}

export async function writeLine(headlines, { key, token, fetchImpl = fetch, model = MODEL } = {}) {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...authHeaders({ key, token }),
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: 100,
      system: SYSTEM,
      messages: [{ role: 'user', content: promptFor(headlines) }]
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
  }
  const body = await res.json();
  const text = (body?.content ?? []).map((b) => b?.text ?? '').join(' ');
  const line = tidy(text);
  if (!line) throw new Error('empty summary');
  return line;
}

// One cluster failing costs that cluster its written line, not the section:
// it keeps the extracted headline and is marked as such.
export async function writeLines(events, { key, token, fetchImpl = fetch, model = MODEL, limit = 8 } = {}) {
  if (!key && !token) throw new Error('no credential for summaries');
  const out = [];
  for (const event of events.slice(0, limit)) {
    try {
      // buildDigest emits page-shaped events: the cluster itself is gone by
      // then, and `sources` is what carries the headlines. Reaching for
      // `group` here was a bug the unit tests could not see, because they
      // built their own input instead of taking buildDigest's.
      const line = await writeLine(event.sources, { key, token, fetchImpl, model });
      out.push({ ...event, line, written: true });
    } catch (err) {
      console.warn(`  digest: ${err.message}`);
      out.push({ ...event, written: false });
    }
  }
  if (!out.some((e) => e.written)) throw new Error('no summary was written');
  return out;
}
