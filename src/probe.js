// Checks a configured price key against the live provider, cheaply.
//
// The morning build prices the whole index, which is about 510 of the free
// tier's 800 daily credits and takes an hour. Finding out from that run that a
// key was pasted wrong costs the day's budget. This spends nine credits and
// answers the same question: does the key work, and do both endpoints the
// build uses still return what the adapters expect.
//
// It never prints the key, only whether one is set and what came back.
//
// It shares one pacer across both calls, exactly as the build does. The first
// version did not, spent one credit and then asked for eight in the same
// minute, and was refused with a 429 — which is the thing the pacer exists to
// prevent, so the probe now proves that too.

import { twelveDataDaily } from './sources/quotes.js';
import { fetchPrices } from './sources/movers.js';
import { freeTierPace } from './sources/pace.js';

const key = process.env.TWELVEDATA_KEY || '';
const probeSymbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'SPY', 'QQQ', 'AMZN', 'GOOGL'];

if (!key) {
  console.error('TWELVEDATA_KEY is not set in this environment.');
  process.exit(1);
}
console.log(`TWELVEDATA_KEY is set (${key.length} characters).`);

let bad = 0;
const pace = freeTierPace();

// 1 credit — the watchlist path.
try {
  const closes = await twelveDataDaily('AAPL', key, fetch, pace);
  console.log(`time_series  ok: ${closes.length} closes, newest ${closes[0]}`);
  if (closes.length < 22) {
    console.warn('  warning: fewer than 22 closes, so the month figure will be short');
  }
  if (!(closes[0] > 0)) { console.error('  newest close is not a price'); bad += 1; }
} catch (err) {
  console.error(`time_series  FAILED: ${err.message}`);
  bad += 1;
}

// 8 credits — the movers path, at exactly the batch size the build uses. The
// pacer makes this wait for the credit the call above spent, so the probe
// takes about eight seconds rather than failing instantly.
try {
  const prices = await fetchPrices(probeSymbols, { key, pace });
  const got = Object.keys(prices);
  console.log(`quote batch  ok: ${got.length}/${probeSymbols.length} symbols`);
  const missing = probeSymbols.filter((s) => !got.includes(s));
  if (missing.length) console.warn(`  missing: ${missing.join(', ')}`);
  const sample = prices[got[0]];
  console.log(`  sample ${got[0]}: close ${sample.close}, change ${sample.changePct}%`);
  if (got.length < probeSymbols.length / 2) bad += 1;
} catch (err) {
  console.error(`quote batch  FAILED: ${err.message}`);
  bad += 1;
}

console.log(bad === 0
  ? 'Both endpoints answered. The full run should work.'
  : 'Something is wrong — do not spend the day\'s credits on a full run yet.');
process.exit(bad === 0 ? 0 : 1);
