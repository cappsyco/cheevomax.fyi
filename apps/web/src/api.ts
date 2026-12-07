export interface Me {
  steamId: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface LibraryGame {
  appid: number;
  name: string;
  headerUrl: string;
  playtimeMinutes: number;
  unlockedCount: number;
  totalCount: number;
  completionPct: number | null;
  lastSynced: number | null;
}

export interface Library {
  count: number;
  games: LibraryGame[];
}

export interface SyncResult {
  jobId: string;
  owned: number;
  total: number;
  processed: number;
  withAchievements: number;
  unavailable: number;
  failed: number;
  skipped: number;
  complete: boolean;
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let detail = '';
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string' && body.message.length > 0) {
        detail = `: ${body.message}`;
      }
    } catch {
      // Non-JSON error body (e.g. proxy-generated page); ignore.
    }
    throw new Error(`${response.status} ${response.statusText}${detail}`);
  }
  return (await response.json()) as T;
}

export async function fetchMe(): Promise<Me | null> {
  const response = await fetch('/api/me');
  if (response.status === 401) return null;
  return json<Me>(response);
}

export async function fetchLibrary(): Promise<Library> {
  return json<Library>(await fetch('/api/library'));
}

export interface RarestUnlock {
  appid: number;
  gameName: string;
  displayName: string | null;
  icon: string | null;
  globalPct: number | null;
  difficulty: number | null;
  tier: Tier | null;
  unlockedAt: number | null;
}

export interface ProfileSummary {
  games: number;
  completedGames: number;
  playtimeMinutes: number;
  unlocked: number;
  totalAchievements: number;
  completionPct: number | null;
  tiers: Record<Tier, number>;
  rarestUnlock: RarestUnlock | null;
  hardestUnlock: RarestUnlock | null;
}

export async function fetchProfile(): Promise<ProfileSummary> {
  return json<ProfileSummary>(await fetch('/api/profile'));
}

export type Next100Filter = 'never' | 'played' | 'all' | 'foryou';

export interface Next100Game {
  appid: number;
  name: string;
  headerUrl: string;
  iconUrl: string | null;
  playtimeMinutes: number;
  unlockedCount: number;
  totalCount: number;
  completionPct: number | null;
  remaining: number;
  unscoredRemaining: number;
  totalDifficulty: number;
  hardestTier: Tier;
  tiers: Record<Tier, number>;
  match?: number;
}

export interface Next100UnscoredGame {
  appid: number;
  name: string;
  headerUrl: string;
  iconUrl: string | null;
  playtimeMinutes: number;
  unlockedCount: number;
  totalCount: number;
  completionPct: number | null;
  remaining: number;
  match?: number;
}

export interface Next100Response {
  filter: Next100Filter;
  count: number;
  games: Next100Game[];
  unscoredGames: Next100UnscoredGame[];
  completedCount: number;
  unobtainableHidden: number;
  profileCount?: number;
  matchFloor?: number;
}

export async function fetchNext100(
  filter: Next100Filter = 'all',
): Promise<Next100Response> {
  return json<Next100Response>(
    await fetch(`/api/library/next-100?filter=${encodeURIComponent(filter)}`),
  );
}

export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Diamond';

export interface AchievementDetail {
  apiName: string;
  displayName: string | null;
  description: string | null;
  hidden: boolean;
  icon: string | null;
  globalPct: number | null;
  tier: Tier | null;
  finalDifficulty: number | null;
  calibratedDifficulty: number | null;
  priorDifficulty: number | null;
  confidence: number | null;
  nlpPrior: number | null;
  nlpFlags: string[];
  unlocked: boolean;
  unlockedAt: number | null;
  quickWin: boolean;
}

export interface GameSummary {
  bronze: number;
  silver: number;
  gold: number;
  diamond: number;
  quickWins: number;
  unlocked: number;
}

export interface GameAchievements {
  appid: number;
  name: string;
  headerUrl: string;
  count: number;
  summary: GameSummary;
  achievements: AchievementDetail[];
}

export interface AllAchievement {
  appid: number;
  gameName: string;
  headerUrl: string;
  apiName: string;
  displayName: string | null;
  description: string | null;
  hidden: boolean;
  icon: string | null;
  globalPct: number | null;
  tier: Tier | null;
  finalDifficulty: number | null;
  calibratedDifficulty: number | null;
  priorDifficulty: number | null;
  confidence: number | null;
  nlpPrior: number | null;
  nlpFlags: string[];
  unlockedAt: number | null;
  quickWin: boolean;
}

export interface AllAchievementsResponse {
  count: number;
  achievements: AllAchievement[];
}

export async function fetchGameAchievements(appid: number): Promise<GameAchievements> {
  return json<GameAchievements>(await fetch(`/api/games/${appid}/achievements`));
}

export async function fetchAllAchievements(): Promise<AllAchievementsResponse> {
  return json<AllAchievementsResponse>(await fetch('/api/achievements/all'));
}

export async function syncLibrary(): Promise<SyncResult> {
  return json<SyncResult>(await fetch('/api/library/sync', { method: 'POST' }));
}

export interface GameRefreshResult {
  appid: number;
  unavailable: boolean;
  unlockedCount?: number;
  totalCount?: number;
  lastSynced?: number;
}

export async function refreshLibraryGame(appid: number): Promise<GameRefreshResult> {
  return json<GameRefreshResult>(
    await fetch(`/api/library/games/${appid}/refresh`, { method: 'POST' }),
  );
}
export async function fetchCurrentLibrarySync(): Promise<SyncResult | null> {
  return json<SyncResult | null>(await fetch('/api/library/sync/current'));
}

export async function advanceLibrarySync(jobId: string): Promise<SyncResult | null> {
  const response = await fetch(
    `/api/library/sync/${encodeURIComponent(jobId)}/next`,
    { method: 'POST' },
  );
  // A missing/expired job (e.g. superseded by a newer sync, or evicted after
  // its TTL) is not an error — the loop just stops.
  if (response.status === 404) return null;
  return json<SyncResult>(response);
}

export interface DiscoverGame {
  appid: number;
  name: string;
  headerUrl: string;
  iconUrl: string | null;
  releaseDate: string | null;
  tagScore: number;
  textScore: number | null;
  score: number;
  becauseAppid: number;
  becauseName: string;
  tags: string[];
}

export interface DiscoverResponse {
  count: number;
  games: DiscoverGame[];
  refreshing?: boolean;
}

export async function fetchDiscover(refresh = true): Promise<DiscoverResponse> {
  const qs = refresh ? '' : '?refresh=0';
  return json<DiscoverResponse>(await fetch(`/api/discover${qs}`));
}

/** Start a forced background refresh. Results arrive on the next fetchDiscover. */
export async function requestDiscoverRefresh(): Promise<{ refreshing: boolean }> {
  return json<{ refreshing: boolean }>(
    await fetch('/api/discover/refresh', { method: 'POST', credentials: 'include' }),
  );
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST' });
}

export async function exportAccountData(): Promise<void> {
  const response = await fetch('/api/account/export', { credentials: 'include' });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = match?.[1] ?? 'cheevomax-export.json';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function deleteAccount(): Promise<void> {
  const response = await fetch('/api/account', {
    method: 'DELETE',
    credentials: 'include',
  });
  await json(response);
}

export function login(): void {
  window.location.href = '/auth/steam';
}

export async function blacklistDiscoverAppid(appid: number): Promise<void> {
  const response = await fetch('/api/discover/blacklist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ appid }),
  });
  await json(response);
}

export async function unblacklistDiscoverAppid(appid: number): Promise<void> {
  const response = await fetch(`/api/discover/blacklist/${appid}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  await json(response);
}

export async function blacklistDiscoverProfile(appid: number): Promise<void> {
  const response = await fetch('/api/discover/profile-blacklist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ appid }),
  });
  await json(response);
}

export async function unblacklistDiscoverProfile(appid: number): Promise<void> {
  const response = await fetch(`/api/discover/profile-blacklist/${appid}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  await json(response);
}
