/** Legacy CDN header art, used when the store has not given us a hashed image URL. */
export function headerUrl(appid: number, stored: string | null): string {
  return stored && stored.length > 0
    ? stored
    : `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

/** Parse the JSON array of NLP flag names stored on an achievement row. */
export function parseFlags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}
