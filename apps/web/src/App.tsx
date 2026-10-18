import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchLibrary,
  fetchCurrentLibrarySync,
  fetchMe,
  login,
  logout,
  syncLibrary,
  advanceLibrarySync,
  type Library,
  type Me,
  type SyncResult,
} from './api';
import { GameDetail } from './GameDetail';
import { HeaderImage } from './HeaderImage';
import { AchievementsPage } from './AchievementsPage';
import { Next100Page } from './Next100Page';
import { SearchInput } from './SearchInput';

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
const VIEW_PARAM = 'view';

function libraryUrl(): string {
  return window.location.pathname;
}

function appidFromLocation(): number | null {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get(GAME_PARAM);
  if (raw === null || raw === '') return null;
  const appid = Number(raw);
  return Number.isInteger(appid) && appid > 0 ? appid : null;
}

type PageView = 'all-achievements' | 'next-100';

function viewFromLocation(): PageView | null {
  const params = new URLSearchParams(window.location.search);
  const v = params.get(VIEW_PARAM);
  return v === 'all-achievements' || v === 'next-100' ? v : null;
}

/**
 * Every pushed history entry records what was on screen before it (`from`), so
 * back links can name their actual destination: history.back() always returns
 * to the previous entry, which is only "the library" when the entry came from
 * it. Missing `from` (fresh/typed URL) means the fallback path lands on the
 * library.
 */
function readFrom(): string | null {
  const state = window.history.state as { from?: unknown } | null;
  return typeof state?.from === 'string' ? state.from : null;
}

function backLabelFor(from: string | null): string {
  if (from === 'game') return 'Back to game';
  if (from === 'view:next-100') return 'Back to Next 100%';
  if (from === 'view:all-achievements') return 'Back to your achievements';
  return 'Back to library';
}

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [library, setLibrary] = useState<Library | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<number | null>(() => appidFromLocation());
  const [view, setView] = useState<PageView | null>(() => viewFromLocation());
  const [from, setFrom] = useState<string | null>(() => readFrom());
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Refs keep the sync loop reachable from the mount effect without making it
  // re-run when progress changes, and guarantee a single loop per tab.
  const syncProgressRef = useRef<SyncResult | null>(null);
  const syncRunningRef = useRef(false);
  syncProgressRef.current = syncProgress;

  // Refreshing aborts in-flight fetches; their rejections are expected noise.
  // Without this guard React renders the error banner one last time on the
  // dying page (while the new one boots) — a red flash on every refresh.
  const unloadingRef = useRef(false);
  useEffect(() => {
    const onPageHide = () => { unloadingRef.current = true; };
    const onPageShow = () => { unloadingRef.current = false; };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  const showError = useCallback((e: unknown) => {
    if (!unloadingRef.current) setError((e as Error).message);
  }, []);

  const loadLibrary = useCallback(async () => {
    try {
      setLibrary(await fetchLibrary());
    } catch (e) {
      showError(e);
    }
  }, [showError]);

  /**
   * Drive a library sync job to completion, one batch per request. `start`
   * resumes a known job; otherwise the most recent incomplete job (if any) is
   * resumed, or a new one is created. Safe to call from the mount effect and
   * the button: the running-ref ensures a single loop per tab.
   */
  const runSync = useCallback(async (start?: SyncResult | null) => {
    if (syncRunningRef.current) return;
    syncRunningRef.current = true;
    setSyncing(true);
    setError(null);
    try {
      const resume = start ?? syncProgressRef.current;
      let progress = resume && !resume.complete ? resume : await syncLibrary();
      setSyncProgress(progress);
      syncProgressRef.current = progress;
      while (!progress.complete) {
        progress = await advanceLibrarySync(progress.jobId);
        setSyncProgress(progress);
        syncProgressRef.current = progress;
      }
      await loadLibrary();
    } catch (e) {
      showError(e);
    } finally {
      syncRunningRef.current = false;
      setSyncing(false);
    }
  }, [loadLibrary, showError]);

  useEffect(() => {
    fetchMe()
      .then(async (user) => {
        setMe(user);
        if (user) {
          const [currentSync] = await Promise.all([
            fetchCurrentLibrarySync(),
            loadLibrary(),
          ]);
          setSyncProgress(currentSync);
          syncProgressRef.current = currentSync;
          // A job left incomplete by a refresh or closed tab picks up
          // automatically; the server-side job row is the source of truth.
          if (currentSync && !currentSync.complete) {
            void runSync(currentSync);
          }
        }
      })
      .catch(showError);
  }, [loadLibrary, runSync, showError]);

  useEffect(() => {
    const onPopState = () => {
      setSelectedAppId(appidFromLocation());
      setView(viewFromLocation());
      setFrom(readFrom());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openGame = useCallback((appid: number) => {
    const nextFrom = view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(GAME_PARAM, String(appid));
    params.delete(VIEW_PARAM);
    window.history.pushState({ cheevomaxGame: appid, from: nextFrom }, '', `${libraryUrl()}?${params.toString()}`);
    setView(null);
    setFrom(nextFrom);
    setSelectedAppId(appid);
  }, [view]);

  const closeGame = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(GAME_PARAM);
    const q = params.toString();
    if (window.history.state?.cheevomaxGame) {
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', q ? `${libraryUrl()}?${q}` : libraryUrl());
    setFrom(null);
    setSelectedAppId(null);
  }, []);

  const openAllAchievements = useCallback(() => {
    const nextFrom = selectedAppId !== null
      ? 'game'
      : view === null
        ? 'library'
        : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'all-achievements');
    params.delete(GAME_PARAM);
    window.history.pushState({ view: 'all-achievements', from: nextFrom }, '', `${libraryUrl()}?${params.toString()}`);
    setSelectedAppId(null);
    setFrom(nextFrom);
    setView('all-achievements');
  }, [selectedAppId, view]);

  const closeAllAchievements = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === 'all-achievements') {
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl());
    setFrom(null);
    setView(null);
  }, []);

  const openNext100 = useCallback(() => {
    const nextFrom = selectedAppId !== null
      ? 'game'
      : view === null
        ? 'library'
        : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'next-100');
    params.delete(GAME_PARAM);
    window.history.pushState({ view: 'next-100', from: nextFrom }, '', `${libraryUrl()}?${params.toString()}`);
    setSelectedAppId(null);
    setFrom(nextFrom);
    setView('next-100');
  }, [selectedAppId, view]);

  const closeNext100 = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === 'next-100') {
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl());
    setFrom(null);
    setView(null);
  }, []);

  const handleSync = useCallback(() => {
    void runSync();
  }, [runSync]);

  const handleLogout = useCallback(async () => {
    await logout();
    window.history.replaceState(null, '', libraryUrl());
    setMe(null);
    setLibrary(null);
    setSyncProgress(null);
    setSelectedAppId(null);
    setView(null);
    setFrom(null);
  }, []);

  const filteredGames = useMemo(() => {
    if (!library) return [];
    const q = query.trim().toLowerCase();
    if (!q) return library.games;
    return library.games.filter((g) => g.name.toLowerCase().includes(q));
  }, [library, query]);

  const backLabel = backLabelFor(from);

  if (me === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Loading…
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
        <button
          onClick={openNext100}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800"
        >
          Next 100%
        </button>
        <button
          onClick={openAllAchievements}
          className="rounded-md border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800"
        >
          Your achievements
        </button>
        <button
          onClick={handleSync}
          disabled={syncing}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500 disabled:opacity-50"
        >
          {syncing
            ? 'Syncing…'
            : syncProgress && !syncProgress.complete
              ? 'Resume sync'
              : 'Sync library'}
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
        {syncProgress && (
          <div className="mb-5 rounded-md border border-slate-800 bg-slate-900 px-4 py-3">
            <div className="mb-2 flex justify-between gap-4 text-sm">
              <span>
                {syncProgress.complete
                  ? `Sync complete: ${syncProgress.withAchievements} games with achievements`
                  : `Library sync: ${syncProgress.processed} of ${syncProgress.total} games`}
              </span>
              <span className="text-slate-400">
                {syncProgress.total === 0
                  ? '100%'
                  : `${Math.floor((syncProgress.processed / syncProgress.total) * 100)}%`}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded bg-slate-800"
              role="progressbar"
              aria-label="Library sync progress"
              aria-valuemin={0}
              aria-valuemax={syncProgress.total}
              aria-valuenow={syncProgress.processed}
            >
              <div
                className="h-full bg-sky-500 transition-[width]"
                style={{
                  width: `${syncProgress.total === 0
                    ? 100
                    : (syncProgress.processed / syncProgress.total) * 100}%`,
                }}
              />
            </div>
            {syncProgress.complete && (syncProgress.failed > 0 || syncProgress.unavailable > 0) && (
              <p className="mt-2 text-xs text-slate-400">
                {syncProgress.unavailable} unavailable; {syncProgress.failed} failed.
              </p>
            )}
          </div>
        )}

        {view === 'all-achievements' ? (
          <AchievementsPage onBack={closeAllAchievements} backLabel={backLabel} />
        ) : view === 'next-100' ? (
          <Next100Page
            onBack={closeNext100}
            onOpenGame={openGame}
            backLabel={backLabel}
          />
        ) : selectedAppId !== null ? (
          <GameDetail appid={selectedAppId} onBack={closeGame} backLabel={backLabel} />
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
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search your library…"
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
