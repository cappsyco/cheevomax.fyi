// Steam OpenID 2.0 (not OAuth2 — Steam has no scopes; see decisions.md D5).
// Flow: redirect to Steam -> Steam redirects back with openid.* params ->
// we POST them back to Steam with mode=check_authentication to verify.

const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';

export function buildLoginUrl(realm: string, returnTo: string): string {
  const params = new URLSearchParams({
    'openid.ns': OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': realm,
    'openid.identity': IDENTIFIER_SELECT,
    'openid.claimed_id': IDENTIFIER_SELECT,
  });
  return `${STEAM_OPENID_ENDPOINT}?${params.toString()}`;
}

export function extractSteamId(claimedId: string): string | null {
  const match = /\/openid\/id\/(\d{17})$/.exec(claimedId);
  return match ? match[1]! : null;
}

export async function verifyAssertion(
  query: Record<string, unknown>,
): Promise<string | null> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith('openid.') && typeof value === 'string') {
      params.set(key, value);
    }
  }
  params.set('openid.mode', 'check_authentication');

  const response = await fetch(STEAM_OPENID_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return null;

  const body = await response.text();
  if (!/(^|\n)is_valid:true(\n|$)/.test(body)) return null;

  const claimedId = query['openid.claimed_id'];
  return typeof claimedId === 'string' ? extractSteamId(claimedId) : null;
}
