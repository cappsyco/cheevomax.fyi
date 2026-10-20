import { useEffect, useState } from 'react';
import { fetchDiscover, type DiscoverGame, type DiscoverResponse } from './api';

function MatchBadge({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded bg-slate-800">
        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-slate-300">{pct}</span>
    </div>
  );
}

function DiscoverRow({ game }: { game: DiscoverGame }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3 hover:bg-slate-900">
      <img
        src={game.headerUrl}
        alt=""
        className="h-12 w-20 shrink-0 rounded object-cover"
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
      <MatchBadge value={game.score} />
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
          <div className="mb-4 text-xs text-slate-500">
            {data.count > 0
              ? `${data.count} match${data.count === 1 ? '' : 'es'}`
              : 'no matches yet'}
            {data.refreshing ? (
              <> · scanned more of your completed games’ stores, refreshing…</>
            ) : null}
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
                <DiscoverRow key={game.appid} game={game} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
