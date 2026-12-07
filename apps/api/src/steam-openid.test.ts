import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { verifyAssertion } from './steam-openid';

const RETURN_TO = 'https://api.example.com/auth/steam/return?state=abc';
const CLAIMED = 'https://steamcommunity.com/openid/id/76561198000000001';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockSteam(body: string) {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return () => calls;
}

function assertion(overrides: Record<string, string> = {}) {
  return {
    'openid.mode': 'id_res',
    'openid.return_to': RETURN_TO,
    'openid.claimed_id': CLAIMED,
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to',
    ...overrides,
  };
}

describe('verifyAssertion', () => {
  it('accepts a valid assertion and returns the SteamID', async () => {
    mockSteam('ns:http://specs.openid.net/auth/2.0\nis_valid:true\n');
    assert.equal(await verifyAssertion(assertion(), RETURN_TO), '76561198000000001');
  });

  it('rejects a return_to that differs from the one we issued', async () => {
    const calls = mockSteam('is_valid:true\n');
    const result = await verifyAssertion(assertion(), 'https://api.example.com/other');
    assert.equal(result, null);
    assert.equal(calls(), 0);
  });

  it('rejects an assertion that does not sign claimed_id', async () => {
    const calls = mockSteam('is_valid:true\n');
    const result = await verifyAssertion(assertion({ 'openid.signed': 'return_to' }), RETURN_TO);
    assert.equal(result, null);
    assert.equal(calls(), 0);
  });

  it('rejects when Steam reports the signature invalid', async () => {
    mockSteam('is_valid:false\n');
    assert.equal(await verifyAssertion(assertion(), RETURN_TO), null);
  });
});
