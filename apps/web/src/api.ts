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
  owned: number;
  withAchievements: number;
  skipped: number;
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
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

export async function fetchGameAchievements(appid: number): Promise<GameAchievements> {
  return json<GameAchievements>(await fetch(`/api/games/${appid}/achievements`));
}

export interface AllAchievement {
  appid: number;
  gameName: string;
  headerUrl: string;
  apiName: string;
  displayName: string | null;
  description: string | null;
  icon: string | null;
  globalPct: number | null;
  tier: Tier | null;
  finalDifficulty: number | null;
}

export interface AllAchievements {
  count: number;
  achievements: AllAchievement[];
}

export async function fetchAllAchievements(): Promise<AllAchievements> {
  return json<AllAchievements>(await fetch('/api/achievements/all'));
}

export async function syncLibrary(): Promise<SyncResult> {
  return json<SyncResult>(await fetch('/api/library/sync', { method: 'POST' }));
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST' });
}

export function login(): void {
  window.location.href = '/auth/steam';
}
