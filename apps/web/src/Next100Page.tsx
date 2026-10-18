import { useEffect, useState } from 'react';
import {
  fetchNext100,
  type Next100Response,
  type PlayedFilter,
} from './api';

const FILTERS: Array<{ value: PlayedFilter; label: string }> = [
  { value: 'all', label: 'All games' },
  { value: 'never', label: 'Never played' },
  { value: 'played', label: 'Played' },
];

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'] as const;

const TIER_CLASS: Record<(typeof TIERS)[number], string> = {
  Bronze: 'bg-amber-800/40 text-amber-300 border-amber-700/60',
  Silver: 'bg-slate-500/20 text-slate-200 border-slate-400/50',
  Gold: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  Diamond: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
};

function formatPlaytime(minutes: number): string {
  if (minutes <= 0) return 'never played';
  const hours = minutes / 60;
  return hours >= 10 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

function TierChips({
  tiers,
  unscored,
}: {
  tiers: Record<(typeof TIERS)[number], number>;
  unscored: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {TIERS.map((t) =>
        tiers[t] > 0 ? (
          <span
            key={t}
            className={`rounded border px-1.5 py-0.5 text-xs font-medium ${TIER_CLASS[t]}`}
          >
            {tiers[t]} {t}
          </span>
        ) : null,
      )}
      {unscored > 0 ? (
        <span className="rounded border border-slate-700 px-1.5 py-0.5 text-xs text-slate-500">
          {unscored} unscored
        </span>
      ) : null}
    </div>
  );
}

export function Next100Page({
  onBack,
  onOpenGame,
  backLabel,
}: {
  onBack: () => void;
  onOpenGame: (appid: number) => void;
  backLabel: string;
}) {
  const [played, setPlayed] = useState<PlayedFilter>('all');
  const [data, setData] = useState<Next100Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchNext100(played)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError((e as Error).message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [played]);

  return (
    <div>
      <a
        href="/"
        onClick={(event) => {
          event.preventDefault();
          onBack();
        }}
        className="mb-4 inline-block rounded-md border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800"
      >
        ← {backLabel}
      </a>

      <h1 className="mb-4 text-2xl font-semibold">Next to 100%</h1>

      {error && (
        <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading && <div className="text-slate-400">Ranking your library…</div>}

      {!loading && !error && data && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="flex overflow-hidden rounded-md border border-slate-700">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  onClick={() => setPlayed(f.value)}
                  className={`px-3 py-1.5 text-sm ${
                    played === f.value
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500">
              {data.count} game{data.count === 1 ? '' : 's'} ranked by hardest achievement
              still missing, then effort
              {data.completedCount > 0 ? (
                <> · {data.completedCount} already at 100%</>
              ) : null}
              {data.unobtainableHidden > 0 ? (
                <> · {data.unobtainableHidden} hidden (unobtainable achievements)</>
              ) : null}
            </div>
          </div>

          {data.count === 0 && data.unscoredGames.length === 0 ? (
            <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
              Nothing left to complete here.
            </div>
          ) : (
            data.count > 0 && (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-800 text-sm">
                  <thead>
                    <tr>
                      <th className="px-3 py-2 text-left font-medium text-slate-400">Game</th>
                      <th className="px-3 py-2 text-left font-medium text-slate-400">
                        Progress
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-slate-400">
                        Hardest left
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-slate-400">
                        Remaining
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400">
                        Effort
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {data.games.map((g) => (
                      <tr
                        key={g.appid}
                        onClick={() => onOpenGame(g.appid)}
                        className="cursor-pointer hover:bg-slate-900/50"
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            {g.iconUrl ? (
                              <img
                                src={g.iconUrl}
                                alt=""
                                className="h-8 w-8 shrink-0 rounded"
                              />
                            ) : null}
                            <div className="min-w-0">
                              <span
                                className="block max-w-[260px] truncate font-medium"
                                title={g.name}
                              >
                                {g.name}
                              </span>
                              <span className="text-xs text-slate-500">
                                {formatPlaytime(g.playtimeMinutes)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="min-w-[120px]">
                            <div className="text-xs text-slate-400">
                              {g.unlockedCount}/{g.totalCount}
                              {g.completionPct !== null ? ` (${g.completionPct}%)` : ''}
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800">
                              <div
                                className="h-full bg-sky-500"
                                style={{ width: `${g.completionPct ?? 0}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-xs font-medium ${TIER_CLASS[g.hardestTier]}`}
                          >
                            {g.hardestTier}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <TierChips tiers={g.tiers} unscored={g.unscoredRemaining} />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-300">
                          {g.totalDifficulty.toFixed(0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {data.unscoredGames.length > 0 && (
            <div className="mt-8">
              <div className="mb-2 text-sm font-medium text-slate-300">
                Not yet scored ({data.unscoredGames.length})
              </div>
              <p className="mb-3 text-xs text-slate-500">
                These have no difficulty scores yet — they join the ranking once the
                collector has crawled them.
              </p>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-800 text-sm">
                  <tbody className="divide-y divide-slate-800">
                    {data.unscoredGames.map((g) => (
                      <tr
                        key={g.appid}
                        onClick={() => onOpenGame(g.appid)}
                        className="cursor-pointer hover:bg-slate-900/50"
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            {g.iconUrl ? (
                              <img
                                src={g.iconUrl}
                                alt=""
                                className="h-8 w-8 shrink-0 rounded"
                              />
                            ) : null}
                            <div className="min-w-0">
                              <span
                                className="block max-w-[260px] truncate font-medium"
                                title={g.name}
                              >
                                {g.name}
                              </span>
                              <span className="text-xs text-slate-500">
                                {formatPlaytime(g.playtimeMinutes)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-400">
                          {g.unlockedCount}/{g.totalCount}
                          {g.completionPct !== null ? ` (${g.completionPct}%)` : ''}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-400">
                          {g.remaining} remaining
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
