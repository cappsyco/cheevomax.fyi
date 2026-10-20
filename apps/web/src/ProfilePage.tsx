import { useEffect, useMemo, useState } from 'react';
import {
  fetchProfile,
  type Library,
  type LibraryGame,
  type ProfileSummary,
  type Tier,
} from './api';
import { HeaderImage } from './HeaderImage';
import { SearchInput } from './SearchInput';

const TIERS: readonly Tier[] = ['Bronze', 'Silver', 'Gold', 'Diamond'];

const TIER_CLASS: Record<Tier, string> = {
  Bronze: 'bg-amber-800/40 text-amber-300 border-amber-700/60',
  Silver: 'bg-slate-500/20 text-slate-200 border-slate-400/50',
  Gold: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  Diamond: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
};

const TIER_BAR: Record<Tier, string> = {
  Bronze: 'bg-amber-600',
  Silver: 'bg-slate-400',
  Gold: 'bg-yellow-400',
  Diamond: 'bg-cyan-400',
};

type GameFilter = 'all' | 'completed' | 'in-progress' | 'unstarted';

const FILTERS: Array<{ key: GameFilter; label: string }> = [
  { key: 'all', label: 'All games' },
  { key: 'completed', label: '100% completed' },
  { key: 'in-progress', label: 'In progress' },
  { key: 'unstarted', label: 'Not started' },
];

function formatPlaytime(minutes: number): string {
  if (minutes <= 0) return 'never played';
  const hours = minutes / 60;
  return hours >= 10 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

function formatHours(minutes: number): string {
  return Math.round(minutes / 60).toLocaleString();
}

function matchesGameFilter(game: LibraryGame, filter: GameFilter): boolean {
  const unlocked = game.unlockedCount;
  const total = game.totalCount;
  switch (filter) {
    case 'completed':
      return total > 0 && unlocked >= total;
    case 'in-progress':
      return unlocked > 0 && (total === 0 || unlocked < total);
    case 'unstarted':
      return unlocked === 0;
    default:
      return true;
  }
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function CompletionTierCard({
  completionPct,
  unlocked,
  totalAchievements,
  tiers,
}: {
  completionPct: number | null;
  unlocked: number;
  totalAchievements: number;
  tiers: Record<Tier, number>;
}) {
  const total = TIERS.reduce((sum, t) => sum + (tiers[t] ?? 0), 0);
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-xs uppercase tracking-wide text-slate-500">
          Overall completion
        </div>
        <div className="text-lg font-semibold tabular-nums">
          {completionPct == null ? '—' : `${completionPct}%`}
        </div>
      </div>

      <div className="mt-2 h-2 overflow-hidden rounded bg-slate-800">
        <div
          className="h-full bg-sky-500"
          style={{ width: `${completionPct ?? 0}%` }}
        />
      </div>
      <div className="mt-1 text-xs text-slate-500">
        {unlocked.toLocaleString()} of {totalAchievements.toLocaleString()} achievements
        unlocked
      </div>

      <div className="mt-4 text-xs uppercase tracking-wide text-slate-500">
        Unlocked by difficulty
      </div>
      <div className="mt-2 flex h-2 overflow-hidden rounded bg-slate-800">
        {TIERS.map((t) => {
          const value = tiers[t] ?? 0;
          const pct = total > 0 ? (value / total) * 100 : 0;
          if (pct === 0) return null;
          return (
            <div key={t} className={TIER_BAR[t]} style={{ width: `${pct}%` }} title={`${t}: ${value}`} />
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {TIERS.map((t) => (
          <span
            key={t}
            className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium ${TIER_CLASS[t]}`}
          >
            {t}
            <span className="tabular-nums opacity-80">{(tiers[t] ?? 0).toLocaleString()}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function MarqueeCard({
  title,
  subtitle,
  unlock,
  stat,
}: {
  title: string;
  subtitle: string;
  unlock: ProfileSummary['rarestUnlock'];
  stat: string | null;
}) {
  if (!unlock) return null;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="text-xs uppercase tracking-wide text-slate-500">{title}</div>
      <div className="mb-3 text-xs text-slate-600">{subtitle}</div>
      <div className="flex items-center gap-3">
        {unlock.icon && (
          <img
            src={unlock.icon}
            alt=""
            className="h-12 w-12 shrink-0 rounded"
            loading="lazy"
            decoding="async"
          />
        )}
        <div className="min-w-0">
          <div className="truncate font-medium" title={unlock.displayName ?? ''}>
            {unlock.displayName ?? 'Unknown achievement'}
          </div>
          <div className="truncate text-xs text-slate-400" title={unlock.gameName}>
            {unlock.gameName}
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs">
            {unlock.tier && (
              <span className={`rounded border px-1.5 py-0.5 font-medium ${TIER_CLASS[unlock.tier]}`}>
                {unlock.tier}
              </span>
            )}
            {stat && <span className="text-slate-400">{stat}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProfilePage({
  library,
  onOpenGame,
}: {
  library: Library | null;
  onOpenGame: (appid: number) => void;
}) {
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<GameFilter>('all');

  useEffect(() => {
    let cancelled = false;
    fetchProfile()
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch((e) => {
        if (!cancelled) setSummaryError((e as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const games = library?.games ?? [];

  const counts = useMemo(() => {
    const c = { all: games.length, completed: 0, 'in-progress': 0, unstarted: 0 };
    for (const g of games) {
      if (matchesGameFilter(g, 'completed')) c.completed += 1;
      else if (matchesGameFilter(g, 'in-progress')) c['in-progress'] += 1;
      else if (matchesGameFilter(g, 'unstarted')) c.unstarted += 1;
    }
    return c;
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter(
      (g) =>
        matchesGameFilter(g, filter) && (q === '' || g.name.toLowerCase().includes(q)),
    );
  }, [games, filter, query]);

  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold">Profile</h1>
      <p className="mb-5 text-sm text-slate-400">
        Your achievement dashboard and game library.
      </p>

      {summaryError && (
        <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
          Couldn’t load your summary: {summaryError}
        </div>
      )}

      {summary && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              label="Games"
              value={summary.games.toLocaleString()}
              sub={`${summary.completedGames.toLocaleString()} completed 100%`}
            />
            <StatCard
              label="Hours played"
              value={formatHours(summary.playtimeMinutes)}
              sub="across your library"
            />
            <StatCard
              label="Achievements"
              value={summary.unlocked.toLocaleString()}
              sub={`of ${summary.totalAchievements.toLocaleString()} tracked`}
            />
          </div>

          <div className="mb-4">
            <CompletionTierCard
              completionPct={summary.completionPct}
              unlocked={summary.unlocked}
              totalAchievements={summary.totalAchievements}
              tiers={summary.tiers}
            />
          </div>

          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            <MarqueeCard
              title="Rarest unlock"
              subtitle="fewest players have this"
              unlock={summary.rarestUnlock}
              stat={
                summary.rarestUnlock?.globalPct != null
                  ? `${summary.rarestUnlock.globalPct}% of players have this`
                  : null
              }
            />
            <MarqueeCard
              title="Hardest unlock"
              subtitle="top of our difficulty ranking"
              unlock={summary.hardestUnlock}
              stat={
                summary.hardestUnlock?.difficulty != null
                  ? `difficulty ${summary.hardestUnlock.difficulty.toFixed(0)}/100`
                  : null
              }
            />
          </div>
        </>
      )}

      {!library || library.count === 0 ? (
        <div className="rounded-lg border border-slate-800 p-10 text-center text-slate-400">
          No library data yet. Click <span className="text-slate-200">Sync library</span> to
          import your Steam games.
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-md border border-slate-800 p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`rounded px-3 py-1.5 text-sm transition ${
                    filter === f.key
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                  <span className="ml-1.5 text-xs tabular-nums opacity-70">
                    {counts[f.key].toLocaleString()}
                  </span>
                </button>
              ))}
            </div>
            <SearchInput value={query} onChange={setQuery} placeholder="Search your library…" />
          </div>

          <div className="mb-3 text-sm text-slate-500">
            {filteredGames.length} of {games.length} game{games.length === 1 ? '' : 's'}
          </div>

          {filteredGames.length === 0 ? (
            <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
              {query.trim() === ''
                ? 'No games in this category.'
                : `No games match “${query}”.`}
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredGames.map((game) => (
                <li key={game.appid}>
                  <a
                    href={`?game=${game.appid}`}
                    onClick={(event) => {
                      event.preventDefault();
                      onOpenGame(game.appid);
                    }}
                    className="block w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-900 text-left transition hover:border-slate-600"
                  >
                    <HeaderImage src={game.headerUrl} alt={game.name} className="w-full" />
                    <div className="p-3">
                      <div className="truncate font-medium" title={game.name}>
                        {game.name}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                        <span>{formatPlaytime(game.playtimeMinutes)}</span>
                        <span>
                          {game.completionPct === null
                            ? '—'
                            : `${game.unlockedCount}/${game.totalCount} (${game.completionPct}%)`}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-800">
                        <div
                          className={`h-full ${
                            game.totalCount > 0 && game.unlockedCount >= game.totalCount
                              ? 'bg-emerald-500'
                              : 'bg-sky-500'
                          }`}
                          style={{ width: `${game.completionPct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
