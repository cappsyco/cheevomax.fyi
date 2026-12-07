import { useEffect, useMemo, useState } from 'react';
import { type AllAchievement, fetchAllAchievements } from './api';
import { ArrowLeftIcon } from './icons';
import { SearchInput } from './SearchInput';

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'] as const;

type SortKey = 'difficulty' | 'rarity';
type SortDir = 'desc' | 'asc';

/**
 * Sort value per key. Rarity is negated so that "desc" (highest first) means
 * rarest first, keeping one direction control for both keys. Null values sort
 * last in either direction.
 */
function sortValue(a: AllAchievement, key: SortKey): number | null {
  if (key === 'difficulty') return a.finalDifficulty;
  return a.globalPct == null ? null : -a.globalPct;
}

function compareAchievements(
  a: AllAchievement,
  b: AllAchievement,
  key: SortKey,
  dir: SortDir,
): number {
  const av = sortValue(a, key);
  const bv = sortValue(b, key);
  if (av == null && bv == null) return a.displayName?.localeCompare(b.displayName ?? '') ?? 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  const delta = dir === 'desc' ? bv - av : av - bv;
  if (delta !== 0) return delta;
  // Tie-break on the other metric, hardest first, then name for stability.
  const other: SortKey = key === 'difficulty' ? 'rarity' : 'difficulty';
  const ao = sortValue(a, other);
  const bo = sortValue(b, other);
  if (ao != null && bo != null && ao !== bo) return bo - ao;
  return (a.displayName ?? a.apiName).localeCompare(b.displayName ?? b.apiName);
}

const TIER_CLASS: Record<(typeof TIERS)[number], string> = {
  Bronze: 'bg-amber-800/40 text-amber-300 border-amber-700/60',
  Silver: 'bg-zinc-500/20 text-zinc-200 border-zinc-400/50',
  Gold: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  Diamond: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
};

function fmt(n: number | null): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toFixed(1);
}

function pct(value: number | null): string {
  if (value == null) return '—';
  return `${value.toFixed(1)}%`;
}

function TierBadge({ tier }: { tier: string | null }) {
  if (!tier) {
    return (
      <span className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-500">
        unscored
      </span>
    );
  }
  const key = tier as (typeof TIERS)[number];
  const cls = TIER_CLASS[key] ?? 'border-zinc-700 text-zinc-500';
  return <span className={`rounded border px-2 py-0.5 text-xs font-medium ${cls}`}>{tier}</span>;
}

export function AchievementsPage({ onBack, backLabel }: { onBack: () => void; backLabel: string }) {
  const [data, setData] = useState<AllAchievement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tier, setTier] = useState<'All' | (typeof TIERS)[number]>('All');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('difficulty');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchAllAchievements()
      .then((res) => {
        setData(res.achievements);
        setLoading(false);
      })
      .catch((e) => {
        setError((e as Error).message);
        setLoading(false);
      });
  }, []);

  const sortLabel =
    sortKey === 'difficulty'
      ? sortDir === 'desc'
        ? 'difficulty, hardest first'
        : 'difficulty, easiest first'
      : sortDir === 'desc'
        ? 'rarity, rarest first'
        : 'rarity, most common first';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data
      .filter((a) => {
        if (tier !== 'All' && a.tier !== tier) return false;
        if (q) {
          const text =
            `${a.gameName ?? ''} ${a.displayName ?? ''} ${a.apiName} ${a.description ?? ''}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => compareAchievements(a, b, sortKey, sortDir));
  }, [data, tier, query, sortKey, sortDir]);

  return (
    <div>
      <a
        href="/"
        onClick={(event) => {
          event.preventDefault();
          onBack();
        }}
        className="mb-4 inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-1.5 text-sm leading-none hover:bg-zinc-800"
      >
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        <span className="leading-none">{backLabel}</span>
      </a>

      <h1 className="mb-4 text-2xl font-semibold">Your achievements</h1>

      {error && (
        <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading && <div className="text-zinc-400">Loading achievements…</div>}

      {!loading && !error && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="flex overflow-hidden rounded-md border border-zinc-700">
              {(['All', ...TIERS] as const).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => setTier(t)}
                  className={`px-3 py-1.5 text-sm ${
                    tier === t ? 'bg-pink-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex overflow-hidden rounded-md border border-zinc-700">
              {(['difficulty', 'rarity'] as const).map((key) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => setSortKey(key)}
                  className={`px-3 py-1.5 text-sm capitalize ${
                    sortKey === key ? 'bg-pink-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              aria-label={`Sort direction: ${sortLabel}. Click to reverse.`}
              title={`Sort direction: ${sortLabel}. Click to reverse.`}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              <span aria-hidden="true">{sortDir === 'desc' ? '↓' : '↑'}</span>
              {sortDir === 'desc' ? 'Highest first' : 'Lowest first'}
            </button>
            <SearchInput value={query} onChange={setQuery} placeholder="Search achievements…" />
          </div>

          <div className="mb-2 text-xs text-zinc-500">
            {filtered.length} of {data.length} shown (ordered by {sortLabel})
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-lg border border-zinc-800 p-8 text-center text-zinc-400">
              No achievements match these filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-zinc-800 text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-zinc-400">Achievement</th>
                    <th className="px-3 py-2 text-left font-medium text-zinc-400">Game</th>
                    <th className="px-3 py-2 text-left font-medium text-zinc-400">Tier</th>
                    <th className="px-3 py-2 text-left font-medium text-zinc-400">CM Score</th>
                    <th className="px-3 py-2 text-left font-medium text-zinc-400">Global %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {filtered.map((a) => (
                    <tr key={`${a.appid}-${a.apiName}`} className="hover:bg-zinc-900/50">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {a.icon ? (
                            <img
                              src={a.icon}
                              alt=""
                              className="h-8 w-8 rounded"
                              loading="lazy"
                              decoding="async"
                            />
                          ) : null}
                          <div>
                            <div className="font-medium">{a.displayName ?? a.apiName}</div>
                            {a.description && (
                              <div
                                className="text-xs text-zinc-400 truncate max-w-[400px]"
                                title={a.description}
                              >
                                {a.description}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <span className="truncate max-w-[200px] block" title={a.gameName}>
                          {a.gameName}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <TierBadge tier={a.tier} />
                      </td>
                      <td className="px-3 py-2 text-zinc-300">{fmt(a.finalDifficulty)}</td>
                      <td className="px-3 py-2 text-zinc-400">{pct(a.globalPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
