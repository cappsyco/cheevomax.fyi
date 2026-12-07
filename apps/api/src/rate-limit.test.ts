import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('allows up to max hits per key, then reports a retry delay', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
    assert.equal(limiter.consume('u1'), null);
    assert.equal(limiter.consume('u1'), null);
    const retry = limiter.consume('u1');
    assert.ok(retry !== null && retry > 0 && retry <= 60);
  });

  it('keeps keys independent', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    assert.equal(limiter.consume('a'), null);
    assert.equal(limiter.consume('b'), null);
    assert.notEqual(limiter.consume('a'), null);
  });
});
