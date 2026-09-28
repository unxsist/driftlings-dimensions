/** Simple in-memory token bucket keyed by string (player id or IP). Single-process only. */
export class TokenBucket {
  private buckets = new Map<string, { tokens: number; last: number }>();
  constructor(
    readonly capacity: number,
    /** Tokens regained per second. */
    readonly refillPerSec: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(key: string, cost = 1): boolean {
    const t = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, last: t };
      this.buckets.set(key, b);
    } else {
      b.tokens = Math.min(this.capacity, b.tokens + ((t - b.last) / 1000) * this.refillPerSec);
      b.last = t;
    }
    if (this.buckets.size > 50_000) this.prune(t);
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }

  /** Seconds until `cost` tokens are available. */
  retryAfter(key: string, cost = 1): number {
    const b = this.buckets.get(key);
    if (!b) return 0;
    return Math.max(0, Math.ceil((cost - b.tokens) / this.refillPerSec));
  }

  private prune(t: number): void {
    for (const [k, b] of this.buckets) {
      if (b.tokens + ((t - b.last) / 1000) * this.refillPerSec >= this.capacity) this.buckets.delete(k);
    }
  }
}

export interface RateLimits {
  anon: TokenBucket;
  runs: TokenBucket;
  publish: TokenBucket;
  play: TokenBucket;
  writes: TokenBucket;
}

export function defaultRateLimits(): RateLimits {
  return {
    anon: new TokenBucket(10, 1 / 10),
    runs: new TokenBucket(20, 1 / 3),
    publish: new TokenBucket(5, 1 / 120),
    play: new TokenBucket(3, 1 / 60),
    writes: new TokenBucket(60, 1),
  };
}
