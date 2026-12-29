// A credit budget, spent at the rate a provider allows.
//
// Twelve Data's free tier bills one credit per symbol and refills eight per
// minute. That is the whole reason this exists: the watchlist wants seven
// symbols and the movers ranking wants the five hundred odd members of the
// index, and both go to the same account, so neither can be paced on its own.
// One bucket, shared, is the only arrangement that cannot overspend.
//
// Nothing here is Twelve Data specific — it is a token bucket — but the
// defaults are its free tier.

export const FREE_CREDITS_PER_MINUTE = 8;

export class Pace {
  // `capacity` is how many credits may be spent at once. It is also the
  // largest single request that can ever go through, so a caller batching
  // symbols must keep its batch at or below it.
  constructor({ perMinute = FREE_CREDITS_PER_MINUTE, now = () => Date.now(), sleep } = {}) {
    this.perMinute = perMinute;
    this.capacity = perMinute;
    this.credits = perMinute;      // start full: a fresh run has spent nothing
    this.now = now;
    this.last = now();
    this.sleep = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.waited = 0;               // total ms spent waiting, for the build log
  }

  // Credits earned since the last look, capped at the bucket's size.
  refill() {
    const t = this.now();
    const earned = ((t - this.last) / 60000) * this.perMinute;
    if (earned > 0) {
      this.credits = Math.min(this.capacity, this.credits + earned);
      this.last = t;
    }
  }

  // Milliseconds until `n` credits are available. Zero when they already are.
  waitFor(n) {
    this.refill();
    if (this.credits >= n) return 0;
    return Math.ceil(((n - this.credits) / this.perMinute) * 60000);
  }

  // Waits until `n` credits are available, then spends them. A request larger
  // than the bucket could never be satisfied, so it is refused rather than
  // waited on forever.
  async spend(n) {
    if (n > this.capacity) {
      throw new Error(`request of ${n} credits exceeds the ${this.capacity}-credit limit`);
    }
    const ms = this.waitFor(n);
    if (ms > 0) {
      this.waited += ms;
      await this.sleep(ms);
      this.refill();
    }
    this.credits -= n;
    return n;
  }
}

// The build makes one of these and hands it to every source that spends from
// the same account.
export const freeTierPace = () => new Pace();
