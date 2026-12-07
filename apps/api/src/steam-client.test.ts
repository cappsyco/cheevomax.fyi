import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SteamClient, SteamHttpError, TokenBucket } from '@cheevomax/shared';

describe('SteamClient error messages', () => {
  it('never includes the API key in an HTTP error', async () => {
    const client = new SteamClient({
      steamApiKey: 'SECRET_KEY_123',
      baseUrl: 'https://api.steampowered.com',
      timeoutMs: 1000,
      bucket: new TokenBucket(100, 100),
      fetchImpl: (async () => new Response('err', { status: 500 })) as unknown as typeof fetch,
      maxRetries: 0,
    });

    const error = await client.getOwnedGames('76561198000000000').catch((e: unknown) => e);
    assert.ok(error instanceof SteamHttpError);
    assert.ok(!error.message.includes('SECRET_KEY_123'));
    assert.ok(!error.url.includes('SECRET_KEY_123'));
    assert.match(error.url, /key=REDACTED/);
  });
});
