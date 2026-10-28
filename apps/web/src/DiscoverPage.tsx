import { useEffect, useState } from 'react';
import { blacklistDiscoverAppid, blacklistDiscoverProfile, fetchDiscover, type DiscoverGame, type DiscoverResponse } from './api';
import { ArrowLeftIcon } from './icons';

function MatchBadge({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  let label = 'Low match';
  let barColor = 'bg-slate-400';
  if (pct >= 80) {
    label = 'Great match';
    barColor = 'bg-emerald-400';
  } else if (pct >= 60) {
    label = 'Good match';
    barColor = 'bg-emerald-500';
  } else if (pct >= 40) {
    label = 'Solid match';
    barColor = 'bg-cyan-400';
  } else if (pct >= 25) {
    label = 'Decent match';
    barColor = 'bg-sky-400';
  }
  return (
    <div className="flex flex-col items-end gap-1 text-right">
      <span className="text-xs text-slate-300">{label}</span>
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-16 overflow-hidden rounded bg-slate-800">
          <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs tabular-nums text-slate-400">{pct}%</span>
      </div>
    </div>
  );
}

function DiscoverRow({
  game,
  onHide,
  onIgnoreSource,
}: {
  game: DiscoverGame;
  onHide: (appid: number) => void;
  onIgnoreSource: (appid: number, name: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="relative flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3 hover:bg-slate-900">
      <img
        src={game.headerUrl}
        alt=""
        className="h-20 w-[171px] shrink-0 rounded object-contain bg-slate-950"
        loading="lazy"
        decoding="async"
      />
      <div className="min-w-0 flex-1">
        <a
          href={`https://store.steampowered.com/app/${game.appid}/`}
          target="_blank"
          rel="noreferrer"
          className="block truncate font-medium hover:text-sky-400"
          title={game.name}
        >
          {game.name}
        </a>
        <div className="mt-0.5 truncate text-xs text-slate-400">
          Because you 100%&apos;d <span className="text-slate-300">{game.becauseName}</span>
          {game.releaseDate ? <> · {game.releaseDate}</> : null}
        </div>
        {game.tags.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {game.tags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-slate-700 px-1.5 py-0.5 text-[11px] text-slate-400"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="relative">
          <button
            type="button"
            className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="More actions"
          >
            ⋮
          </button>
          {menuOpen && (
            <div
              className="absolute right-0 top-8 z-10 w-56 rounded-md border border-slate-700 bg-slate-900 shadow-lg"
              onMouseLeave={() => setMenuOpen(false)}
            >
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                onClick={() => {
                  setMenuOpen(false);
                  onHide(game.appid);
                }}
              >
                Hide this recommendation
              </button>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                onClick={() => {
                  setMenuOpen(false);
                  onIgnoreSource(game.becauseAppid, game.becauseName);
                }}
              >
                Don&apos;t match on {game.becauseName}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function DiscoverPage({
  onBack,
  backLabel,
}: {
  onBack: () => void;
  backLabel: string;
}) {
  const [data, setData] = useState<DiscoverResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    fetchDiscover()
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        setError((e as Error).message);
        setLoading(false);
      });
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchDiscover()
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
  }, []);

  const hideGame = async (appid: number) => {
    try {
      await blacklistDiscoverAppid(appid);
      setData((d) => (d ? { ...d, games: d.games.filter((g) => g.appid !== appid), count: d.games.filter((g) => g.appid !== appid).length } : d));
    } catch {
      // ignore
    }
  };

  const ignoreSource = async (appid: number) => {
    try {
      await blacklistDiscoverProfile(appid);
      load();
    } catch {
      // ignore
    }
  };

  const forceRefresh = () => {
    setLoading(true);
    setError(null);
    fetchDiscover(true, true)
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        setError((e as Error).message);
        setLoading(false);
      });
  };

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

      <h1 className="mb-1 text-2xl font-semibold">Discover</h1>
      <p className="mb-4 text-sm text-slate-400">
        Games you don&apos;t own, matched to your taste from the games you&apos;ve 100%&apos;d.
      </p>

      {error && (
        <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading && <div className="text-slate-400">Finding games for you…</div>}

      {!loading && !error && data && (
        <>
          <div className="mb-4 flex items-center justify-between text-xs text-slate-500">
            <span>
              {data.count > 0
                ? `${data.count} match${data.count === 1 ? '' : 'es'}`
                : 'no matches yet'}
              {data.refreshing ? (
                <> · scanned more of your completed games’ stores, refreshing…</>
              ) : null}
            </span>
            <button
              type="button"
              onClick={forceRefresh}
              className="rounded border border-slate-700 px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              Re-check all
            </button>
          </div>

          {data.count === 0 ? (
            <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
              {data.refreshing
                ? 'Building your taste profile from the games you’ve completed — this page will fill in as the store pages are scanned. Reload in a moment.'
                : 'No recommendations yet. Complete a few more games and they’ll seed suggestions here.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
          {data.games.map((game) => (
            <DiscoverRow key={game.appid} game={game} onHide={hideGame} onIgnoreSource={ignoreSource} />
          ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
