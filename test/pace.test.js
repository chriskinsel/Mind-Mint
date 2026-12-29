import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace, freeTierPace, FREE_CREDITS_PER_MINUTE } from '../src/sources/pace.js';

// A fake clock, so an hour of pacing takes no time to test.
function fake() {
  let t = 0;
  const slept = [];
  const pace = new Pace({
    now: () => t,
    sleep: async (ms) => { slept.push(ms); t += ms; }
  });
  return { pace, slept, advance: (ms) => { t += ms; } };
}

test('the free tier default is eight credits a minute', () => {
  const p = freeTierPace();
  assert.equal(p.perMinute, FREE_CREDITS_PER_MINUTE);
  assert.equal(p.capacity, 8);
});

test('a fresh bucket spends its first burst without waiting', async () => {
  const { pace, slept } = fake();
  for (let i = 0; i < 8; i += 1) await pace.spend(1);
  assert.deepEqual(slept, [], 'the first eight credits are already there');
  assert.equal(pace.credits, 0);
});

test('the ninth credit waits for the refill', async () => {
  const { pace, slept } = fake();
  for (let i = 0; i < 8; i += 1) await pace.spend(1);
  await pace.spend(1);
  assert.equal(slept.length, 1);
  assert.equal(slept[0], 7500, 'one credit at eight a minute is 7.5 seconds');
});

test('credits refill with the passage of time, not with calls', async () => {
  const { pace, advance } = fake();
  await pace.spend(8);
  assert.equal(pace.waitFor(4), 30000);
  advance(30000);
  assert.equal(pace.waitFor(4), 0);
});

test('the bucket does not fill past its capacity while idle', async () => {
  const { pace, advance } = fake();
  advance(60 * 60 * 1000);          // an idle hour
  pace.refill();
  assert.equal(pace.credits, 8, 'an idle hour does not buy a burst of 480');
});

test('a request larger than the burst is refused, not awaited forever', async () => {
  const { pace } = fake();
  await assert.rejects(() => pace.spend(100), /exceeds the 8-credit limit/);
});

test('a full index round costs about an hour, which is the figure the design rests on', async () => {
  const { pace } = fake();
  const batches = Math.ceil(503 / 8);
  for (let i = 0; i < batches; i += 1) await pace.spend(8);
  const minutes = pace.waited / 60000;
  assert.ok(minutes > 55 && minutes < 70, `expected roughly an hour, got ${minutes.toFixed(1)} minutes`);
});

test('spending is shared, so two sections cannot each have the full burst', async () => {
  const { pace, slept } = fake();
  await pace.spend(7);              // the watchlist
  await pace.spend(8);              // the first movers batch
  assert.equal(slept.length, 1, 'the second caller waits for what the first spent');
});
