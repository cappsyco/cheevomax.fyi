import { useEffect, useState } from 'react';
import {
  fetchNext100,
  type Next100Filter,
  type Next100Response,
} from './api';
import { ArrowLeftIcon } from './icons';

const FILTERS: Array<{ value: Next100Filter; label: string }> = [
  { value: 'all', label: 'All games' },
  { value: 'never', label: 'Never played' },
  { value: 'played', label: 'Played' },
  { value: 'foryou', label: 'For you' },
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

// totalDifficulty is the sum of the remaining achievements' scores (0-100
// each), so it grows with how much is left and is heavily skewed. Bands are
// roughly log-spaced so most games land in a readable middle group; the raw
// number stays visible alongside the label.
const EFFORT_BANDS: Array<{ label: string; max: number; cls: string }> = [
  { label: 'Light', max: 500, cls: 'border-emerald-700/60 bg-emerald-800/30 text-emerald-300' },
  { label: 'Moderate', max: 1500, cls: 'border-sky-700/60 bg-sky-800/30 text-sky-300' },
  { label: 'Heavy', max: 3000, cls: 'border-amber-700/60 bg-amber-800/30 text-amber-300' },
  { label: 'Intense', max: 7500, cls: 'border-orange-700/60 bg-orange-800/30 text-orange-300' },
  { label: 'Massive', max: 20000, cls: 'border-rose-700/60 bg-rose-800/30 text-rose-300' },
  { label: 'Epic', max: Infinity, cls: 'border-fuchsia-700/60 bg-fuchsia-800/30 text-fuchsia-300' },
];

function effortBand(value: number): { label: string; cls: string; min: number } {
  let min = 0;
  for (const band of EFFORT_BANDS) {
    if (value < band.max) return { label: band.label, cls: band.cls, min };
    min = band.max;
  }
  const last = EFFORT_BANDS[EFFORT_BANDS.length - 1]!;
  return { label: last.label, cls: last.cls, min };
}

function EffortCell({ value }: { value: number }) {
  const band = effortBand(value);
  const rounded = value.toFixed(0);
  return (
    <div className="flex flex-col items-end gap-1">
      <span className={`rounded border px-1.5 py-0.5 text-xs font-medium ${band.cls}`}>
        {band.label}
      </span>
      <span className="text-xs tabular-nums text-slate-500" title="Total remaining effort score">
        {rounded}
      </span>
    </div>
  );
}

function MatchBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="min-w-[90px]">
      <div className="text-xs text-slate-300 tabular-nums">{pct}</div>
      <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800">
        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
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
  const [played, setPlayed] = useState<Next100Filter>('all');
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
        className="mb-4 inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-sm leading-none hover:bg-slate-800"
      >
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        <span className="leading-none">{backLabel}</span>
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
              {played === 'foryou' ? (
                <>
                  {data.count} match{data.count === 1 ? '' : 'es'} similar to games you
                  100%ed
                  {data.profileCount
                    ? <> (taste profile from {data.profileCount} completed games)</>
                    : null}
                  {data.completedCount > 0 ? (
                    <> · {data.completedCount} already at 100%</>
                  ) : null}
                </>
              ) : (
                <>
                  {data.count} game{data.count === 1 ? '' : 's'} ranked by hardest
                  achievement still missing, then effort
                  {data.completedCount > 0 ? (
                    <> · {data.completedCount} already at 100%</>
                  ) : null}
                  {data.unobtainableHidden > 0 ? (
                    <> · {data.unobtainableHidden} hidden (unobtainable achievements)</>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {data.count === 0 && data.unscoredGames.length === 0 ? (
            <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
              {played === 'foryou'
                ? 'No close matches to your completed games yet.'
                : 'Nothing left to complete here.'}
            </div>
          ) : played === 'foryou' && data.count === 0 ? (
            <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
              No close matches to your completed games yet.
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
                      {played === 'foryou' ? (
                        <th className="px-3 py-2 text-left font-medium text-slate-400">
                          Match
                        </th>
                      ) : null}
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
                                loading="lazy"
                                decoding="async"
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
                        {played === 'foryou' ? (
                          <td className="px-3 py-2">
                            <MatchBar value={g.match ?? 0} />
                          </td>
                        ) : null}
                        <td className="px-3 py-2 text-right tabular-nums text-slate-300">
                          <EffortCell value={g.totalDifficulty} />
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
                                loading="lazy"
                                decoding="async"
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
