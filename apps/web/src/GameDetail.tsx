import { useEffect, useMemo, useState } from 'react';
import {
  type AchievementDetail,
  fetchGameAchievements,
  type GameAchievements,
  refreshLibraryGame,
  type Tier,
} from './api';
import { HeaderImage } from './HeaderImage';
import { ArrowLeftIcon } from './icons';

const TIERS: Tier[] = ['Bronze', 'Silver', 'Gold', 'Diamond'];

const TIER_CLASS: Record<Tier, string> = {
  Bronze: 'bg-amber-800/40 text-amber-300 border-amber-700/60',
  Silver: 'bg-zinc-500/20 text-zinc-200 border-zinc-400/50',
  Gold: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  Diamond: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
};

function TierBadge({ tier }: { tier: Tier | null }) {
  if (!tier) {
    return (
      <span className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-500">
        unscored
      </span>
    );
  }
  return (
    <span className={`rounded border px-2 py-0.5 text-xs font-medium ${TIER_CLASS[tier]}`}>
      {tier}
    </span>
  );
}

function pct(value: number | null): string {
  if (value == null) return '—';
  return `${value.toFixed(1)}%`;
}

function fmt(n: number | null): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toFixed(1);
}

function AchievementRow({ a }: { a: AchievementDetail }) {
  const name = a.displayName ?? a.apiName;
  const description = a.description;

  return (
    <li className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-3">
      {a.icon ? (
        <img
          src={a.icon}
          alt=""
          className={`mt-0.5 h-16 w-16 shrink-0 rounded ${a.unlocked ? '' : 'opacity-70'}`}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div
          className={`mt-0.5 h-8 w-8 shrink-0 rounded-full border ${
            a.unlocked ? 'border-emerald-400 bg-emerald-500' : 'border-zinc-600 bg-transparent'
          }`}
          title={a.unlocked ? 'unlocked' : 'locked'}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{name}</span>
          {a.quickWin && !a.unlocked && (
            <span className="rounded border border-emerald-600/60 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] text-emerald-300">
              quick win
            </span>
          )}
          {a.nlpFlags.map((flag) => (
            <span
              key={flag}
              className="rounded border border-fuchsia-700/50 bg-fuchsia-500/10 px-1.5 py-0.5 text-[11px] text-fuchsia-300"
            >
              {flag}
            </span>
          ))}
          {a.hidden && (
            <span
              className="rounded border border-zinc-700 bg-zinc-800/60 px-1.5 py-0.5 text-[11px] text-zinc-400"
              title="hidden achievement"
            >
              hidden
            </span>
          )}
        </div>
        {description && <p className="mt-1 text-sm text-zinc-400">{description}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
          <span title="calibrated (corpus-anchored)">cal: {fmt(a.calibratedDifficulty)}</span>
          <span title="S6 prior*nudge">prior: {fmt(a.priorDifficulty)}</span>
          <span title="final difficulty (cal + nudge, 0-100)">final: {fmt(a.finalDifficulty)}</span>
          <span title="NLP prior (0-1)">nlp: {a.nlpPrior?.toFixed(2) ?? '—'}</span>
          <span title="confidence (owner-scaled)">conf: {a.confidence?.toFixed(2) ?? '—'}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        <TierBadge tier={a.tier} />
        <span className="text-xs text-zinc-500" title="global unlock rate">
          {pct(a.globalPct)}
        </span>
      </div>
    </li>
  );
}

export function GameDetail({
  appid,
  onBack,
  backLabel,
}: {
  appid: number;
  onBack: () => void;
  backLabel: string;
}) {
  const [data, setData] = useState<GameAchievements | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tier, setTier] = useState<'All' | Tier>('All');
  const [lockedOnly, setLockedOnly] = useState(false);
  const [quickOnly, setQuickOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    setRefreshNote(null);
    fetchGameAchievements(appid)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [appid]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    setRefreshNote(null);
    try {
      const result = await refreshLibraryGame(appid);
      if (result.unavailable) {
        setRefreshNote('Steam returned no achievement data for this game.');
      }
      setData(await fetchGameAchievements(appid));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.achievements
      .filter((a) => {
        if (tier !== 'All' && a.tier !== tier) return false;
        if (lockedOnly && a.unlocked) return false;
        if (quickOnly && !a.quickWin) return false;
        if (q) {
          const text = `${a.displayName ?? ''} ${a.description ?? ''} ${a.apiName}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.finalDifficulty ?? 101) - (b.finalDifficulty ?? 101));
  }, [data, tier, lockedOnly, quickOnly, query]);

  return (
    <div>
      <a
        href={window.location.pathname}
        onClick={(event) => {
          // Same-origin link: switch views without a reload; middle-click
          // still opens the library in a new tab.
          event.preventDefault();
          onBack();
        }}
        className="mb-4 inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-1.5 text-sm leading-none hover:bg-zinc-800"
      >
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        <span className="leading-none">{backLabel}</span>
      </a>

      {error && (
        <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {!data && !error && <div className="text-zinc-400">Loading achievements…</div>}

      {data && (
        <>
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center">
            <HeaderImage
              src={data.headerUrl}
              alt={data.name}
              className="h-24 w-auto rounded-lg border border-zinc-800"
            />
            <div>
              <h2 className="text-xl font-semibold">{data.name}</h2>
              <p className="text-sm text-zinc-400">
                {data.summary.unlocked}/{data.count} unlocked
                {data.summary.quickWins > 0 && (
                  <span className="ml-2 text-emerald-300">
                    {data.summary.quickWins} quick win
                    {data.summary.quickWins === 1 ? '' : 's'}
                  </span>
                )}
              </p>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="mt-2 rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                {refreshing ? 'Refreshing…' : 'Refresh unlocks'}
              </button>
              {refreshNote && <p className="mt-1 text-xs text-slate-500">{refreshNote}</p>}
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {TIERS.map((t) => (
                  <span key={t} className={`rounded border px-2 py-0.5 ${TIER_CLASS[t]}`}>
                    {t} {data.summary[t.toLowerCase() as Lowercase<Tier>]}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {data.count === 0 ? (
            <div className="rounded-lg border border-zinc-800 p-8 text-center text-zinc-400">
              We have not scored this game's achievements yet. Check back after the next crawl.
            </div>
          ) : (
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
                <label className="flex items-center gap-2 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={lockedOnly}
                    onChange={(e) => setLockedOnly(e.target.checked)}
                  />
                  Locked only
                </label>
                <label className="flex items-center gap-2 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={quickOnly}
                    onChange={(e) => setQuickOnly(e.target.checked)}
                  />
                  Quick wins
                </label>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search achievements…"
                  className="ml-auto w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm placeholder:text-zinc-500 sm:w-64"
                />
              </div>

              <div className="mb-2 text-xs text-zinc-500">
                {filtered.length} of {data.count} shown
              </div>

              {filtered.length === 0 ? (
                <div className="rounded-lg border border-zinc-800 p-8 text-center text-zinc-400">
                  No achievements match these filters.
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {filtered.map((a) => (
                    <AchievementRow key={a.apiName} a={a} />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
