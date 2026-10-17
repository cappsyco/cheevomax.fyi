/**
 * Simple token bucket. The collector tick is the only consumer, so this exists
 * to smooth request pacing and enforce a per-tick budget rather than to
 * coordinate multiple processes.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    initialTokens: number = capacity,
  ) {
    this.tokens = Math.min(initialTokens, capacity);
    this.lastRefill = Date.now();
  }

  private refill(): void {
    const now = Date.now();
    const elapsedSeconds = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(
      this.capacity,
      this.tokens + elapsedSeconds * this.refillPerSecond,
    );
    this.lastRefill = now;
  }

  async take(count = 1): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= count) {
        this.tokens -= count;
        return;
      }
      const deficit = count - this.tokens;
      const waitMs = Math.ceil((deficit / this.refillPerSecond) * 1000);
      await new Promise((r) => setTimeout(r, Math.max(waitMs, 50)));
    }
  }
}
