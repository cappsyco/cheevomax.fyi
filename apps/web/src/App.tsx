import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchLibrary,
  fetchMe,
  login,
  logout,
  syncLibrary,
  type Library,
  type Me,
} from './api';
import { GameDetail } from './GameDetail';
import { HeaderImage } from './HeaderImage';
import { AchievementsPage } from './AchievementsPage';

function formatPlaytime(minutes: number): string {
  if (minutes <= 0) return 'never played';
  const hours = minutes / 60;
  return hours >= 10 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

function LoginScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-950 text-slate-100">
      <h1 className="text-3xl font-bold">Cheevomax</h1>
      <p className="max-w-md text-center text-slate-400">
        Cross-game achievement difficulty, ranked by one shared metric.
      </p>
      <button
        onClick={login}
        className="rounded-md bg-sky-600 px-5 py-2.5 font-medium hover:bg-sky-500"
      >
        Sign in with Steam
      </button>
    </div>
  );
}

const GAME_PARAM = 'game';

/** The library is always the path without any query string. */
function libraryUrl(): string {
  return window.location.pathname;
}

/** Reads `?game=<appid>` from the current URL. */
function appidFromLocation(): number | null {
  const raw = new URLSearchParams(window.location.search).get(GAME_PARAM);
  if (raw === null || raw === '') return null;
  const appid = Number(raw);
  return Number.isInteger(appid) && appid > 0 ? appid : null;
}

/** True when `game` is present in the query string but not a valid appid. */
function invalidGameParam(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has(GAME_PARAM) && appidFromLocation() === null;
}

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [library, setLibrary] = useState<Library | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<number | null>(() =>
    appidFromLocation(),
  );
  const [showAchievements, setShowAchievements] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const loadLibrary = useCallback(async () => {
    try {
      setLibrary(await fetchLibrary());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    fetchMe()
      .then(async (user) => {
        setMe(user);
        if (user) await loadLibrary();
      })
      .catch((e) => setError((e as Error).message));
  }, [loadLibrary]);

  // Keep the selected game in sync with browser back/forward, and drop an
  // unusable ?game= value from the URL without adding a history entry.
  useEffect(() => {
    const onPopState = () => setSelectedAppId(appidFromLocation());
    window.addEventListener('popstate', onPopState);
    if (invalidGameParam()) {
      window.history.replaceState(null, '', libraryUrl());
    }
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openGame = useCallback((appid: number) => {
    window.history.pushState({ cheevomaxGame: appid }, '', `?${GAME_PARAM}=${appid}`);
    setSelectedAppId(appid);
    setShowAchievements(false);
  }, []);

  const closeGame = useCallback(() => {
    // If we pushed this game entry ourselves, going back returns to the
    // library and fires `popstate`, which clears the selection. On a direct
    // deep link we own no earlier entry, so replace instead of leaving the site.
    if (window.history.state?.cheevomaxGame) {
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', libraryUrl());
    setSelectedAppId(null);
  }, []);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      await syncLibrary();
      await loadLibrary();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [loadLibrary]);

  const handleLogout = useCallback(async () => {
    await logout();
    window.history.replaceState(null, '', libraryUrl());
    setMe(null);
    setLibrary(null);
    setSelectedAppId(null);
    setShowAchievements(false);
  }, []);

  const filteredGames = useMemo(() => {
    if (!library) return [];
    const q = query.trim().toLowerCase();
    if (!q) return library.games;
    return library.games.filter((g) => g.name.toLowerCase().includes(q));
  }, [library, query]);

  if (me === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
        {error ? (
          <div className="max-w-lg rounded-lg border border-red-800 bg-slate-900 p-6 text-center">
            <h1 className="text-lg font-semibold">Could not reach the Cheevomax API</h1>
            <p className="mt-2 text-sm text-slate-300">
              The API request did not return the expected response. Check that
              the production API is running and that the web server routes
              <code className="mx-1 text-slate-100">/api</code> to it.
            </p>
            <p className="mt-3 break-words text-xs text-red-300">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 rounded-md bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="text-slate-400">Loading…</div>
        )}
      </div>
    );
  }

  if (me === null) return <LoginScreen />;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="flex items-center gap-4 border-b border-slate-800 px-6 py-4">
        {me.avatarUrl && (
          <img src={me.avatarUrl} alt="" className="h-10 w-10 rounded" />
        )}
        <div className="mr-auto">
          <div className="font-semibold">{me.username ?? me.steamId}</div>
          <div className="text-xs text-slate-500">{me.steamId}</div>
        </div>
        {selectedAppId === null && (
          <button
            onClick={() => setShowAchievements(true)}
            className="rounded-md border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800"
          >
            Achievement list
          </button>
        )}
        <button
          onClick={handleSync}
          disabled={syncing}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500 disabled:opacity-50"
        >
          {syncing ? 'Syncing…' : 'Sync library'}
        </button>
        <button
          onClick={handleLogout}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800"
        >
          Sign out
        </button>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">
        {error && (
          <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        {selectedAppId !== null ? (
          <GameDetail appid={selectedAppId} onBack={closeGame} />
        ) : showAchievements ? (
          <AchievementsPage onBack={() => setShowAchievements(false)} />
        ) : !library || library.count === 0 ? (
          <div className="rounded-lg border border-slate-800 p-10 text-center text-slate-400">
            No library data yet. Click <span className="text-slate-200">Sync library</span> to
            import your Steam games.
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="text-sm text-slate-500">
                {filteredGames.length} of {library.count} game{library.count === 1 ? '' : 's'}
              </div>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your library…"
                className="ml-auto w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm placeholder:text-slate-500 sm:w-64"
              />
            </div>
            {filteredGames.length === 0 ? (
              <div className="rounded-lg border border-slate-800 p-8 text-center text-slate-400">
                No games match “{query}”.
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredGames.map((game) => (
                  <li key={game.appid}>
                    <a
                      href={`?${GAME_PARAM}=${game.appid}`}
                      onClick={(event) => {
                        // Same-origin navigation, but switch views without a
                        // full reload; middle-click still opens a new tab.
                        event.preventDefault();
                        openGame(game.appid);
                      }}
                      className="block w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-900 text-left transition hover:border-slate-600"
                    >
                      <HeaderImage
                        src={game.headerUrl}
                        alt={game.name}
                        className="w-full"
                      />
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
                            className="h-full bg-sky-500"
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
      </main>
    </div>
  );
}
