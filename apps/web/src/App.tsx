import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AccountPage } from './AccountPage';
import { AchievementsPage } from './AchievementsPage';
import {
  advanceLibrarySync,
  fetchCurrentLibrarySync,
  fetchLibrary,
  fetchMe,
  type Library,
  login,
  logout,
  type Me,
  type SyncResult,
  syncLibrary,
} from './api';
import { DiscoverPage } from './DiscoverPage';
import { Footer } from './Footer';
import { GameDetail } from './GameDetail';
import {
  CloseIcon,
  CompassIcon,
  DashboardIcon,
  MenuIcon,
  SignOutIcon,
  SyncIcon,
  TargetIcon,
  TrophyIcon,
} from './icons';
import { MethodologyPage } from './MethodologyPage';
import { Next100Page } from './Next100Page';
import { ProfilePage } from './ProfilePage';

const LOGIN_TIER_PILLS: Array<{ label: string; cls: string }> = [
  { label: 'Bronze', cls: 'border-amber-700/60 bg-amber-800/40 text-amber-300' },
  { label: 'Silver', cls: 'border-zinc-400/50 bg-zinc-500/20 text-zinc-200' },
  { label: 'Gold', cls: 'border-yellow-500/50 bg-yellow-500/20 text-yellow-300' },
  { label: 'Diamond', cls: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200' },
];

const LOGIN_FEATURES = [
  'One shared 0–100 difficulty score across your entire Steam library',
  'Bronze → Diamond tiers for every achievement in every game',
  'Ranked picks for your next easy 100% completion',
];

function StarBullet() {
  return (
    <svg viewBox="0 0 64 64" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        d="M32 12 L36.72 25.57 L51.02 25.82 L39.61 34.47 L43.76 48.18 L32 40 L20.24 48.18 L24.39 34.47 L12.98 25.82 L27.28 25.57 Z"
        fill="#f472b6"
      />
    </svg>
  );
}

function LoginScreen() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-8 overflow-hidden bg-zinc-950 px-6 py-12 text-zinc-100">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.18),transparent_65%)]" />

      <div className="relative flex flex-col items-center gap-4">
        <div className="relative">
          <div
            className="absolute -inset-2 rounded-[28px] bg-pink-500/15 blur-xl"
            aria-hidden="true"
          />
          <img src="/favicon.svg" alt="" className="relative h-24 w-24" />
        </div>
        <div className="text-center">
          <h1 className="text-4xl font-bold tracking-tight">Cheevomax</h1>
          <p className="mx-auto mt-2 max-w-md text-zinc-400">
            Cross-game Steam achievement difficulty, ranked by one shared metric.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {LOGIN_TIER_PILLS.map((p) => (
            <span
              key={p.label}
              className={`rounded border px-2 py-0.5 text-xs font-medium ${p.cls}`}
            >
              {p.label}
            </span>
          ))}
        </div>
      </div>

      <div className="relative w-full max-w-md divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/60">
        {LOGIN_FEATURES.map((feature) => (
          <div key={feature} className="flex items-center gap-3 px-5 py-3.5 text-sm text-zinc-300">
            <StarBullet />
            <span>{feature}</span>
          </div>
        ))}
      </div>

      <div className="relative flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={login}
          className="inline-flex items-center gap-2.5 rounded-md bg-pink-600 px-6 py-3 font-semibold shadow-lg shadow-pink-950/60 hover:bg-pink-500"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
            <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
          </svg>
          Sign in with Steam
        </button>
        <p className="max-w-xs text-center text-xs text-zinc-500">
          Steam OpenID sign-in — your password never touches Cheevomax.
        </p>
      </div>

      <p className="relative max-w-md text-center text-xs text-zinc-600">
        Data from the{' '}
        <a
          href="https://steamcommunity.com/dev"
          target="_blank"
          rel="noreferrer"
          className="text-zinc-500 hover:text-zinc-300"
        >
          Steam Web API
        </a>
        . Owner estimates from SteamSpy. Not affiliated with Valve.
      </p>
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

type PageView = 'all-achievements' | 'next-100' | 'discover' | 'methodology' | 'profile';

function viewFromLocation(): PageView | null {
  const params = new URLSearchParams(window.location.search);
  const v = params.get(VIEW_PARAM);
  return v === 'all-achievements' ||
    v === 'next-100' ||
    v === 'discover' ||
    v === 'methodology' ||
    v === 'profile'
    ? v
    : null;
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
  if (from === 'view:discover') return 'Back to Discover';
  if (from === 'view:methodology') return 'Back to methodology';
  if (from === 'view:profile') return 'Back to profile';
  return 'Back to dashboard';
}

function NavLink({
  onClick,
  icon,
  label,
  active,
}: {
  onClick: () => void;
  icon: ReactNode;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm ${
        active ? 'bg-pink-600/10 text-white' : 'text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function MobileNavLink({
  onClick,
  icon,
  label,
  close,
  active,
}: {
  onClick: () => void;
  icon: ReactNode;
  label: string;
  close: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        close();
        onClick();
      }}
      className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm ${
        active ? 'bg-pink-600/10 text-white' : 'text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

const AUTO_SYNC_KEY = 'cheevomax:lastSyncDay:';

/** Local calendar day of the last completed sync for this account in this browser. */
function autoSyncDue(steamId: string): boolean {
  const stored = localStorage.getItem(AUTO_SYNC_KEY + steamId);
  return stored !== new Date().toDateString();
}

function markAutoSynced(steamId: string): void {
  localStorage.setItem(AUTO_SYNC_KEY + steamId, new Date().toDateString());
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
  const [menuOpen, setMenuOpen] = useState(false);

  // Refs keep the sync loop reachable from the mount effect without making it
  // re-run when progress changes, and guarantee a single loop per tab.
  const syncProgressRef = useRef<SyncResult | null>(null);
  const syncRunningRef = useRef(false);
  syncProgressRef.current = syncProgress;

  // Refreshing aborts in-flight fetches; their rejections are expected noise.
  // Without this guard React renders the error banner one last time on the
  // dying page (while the new one boots) — a red flash on every refresh.
  const unloadingRef = useRef(false);
  // Firefox can reject in-flight fetches before `pagehide` fires, so the flag is
  // also set on `beforeunload`, which always runs first.
  useEffect(() => {
    const onUnload = () => {
      unloadingRef.current = true;
    };
    const onPageShow = () => {
      unloadingRef.current = false;
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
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
  const runSync = useCallback(
    async (start?: SyncResult | null): Promise<boolean> => {
      if (syncRunningRef.current) return false;
      syncRunningRef.current = true;
      setSyncing(true);
      setError(null);
      let completed = false;
      try {
        const resume = start ?? syncProgressRef.current;
        let progress = resume && !resume.complete ? resume : await syncLibrary();
        setSyncProgress(progress);
        syncProgressRef.current = progress;
        while (!progress.complete) {
          const next = await advanceLibrarySync(progress.jobId);
          // Job disappeared (superseded by a newer sync or expired): stop
          // quietly rather than surfacing a phantom error.
          if (!next) break;
          progress = next;
          setSyncProgress(progress);
          syncProgressRef.current = progress;
        }
        completed = progress.complete;
        await loadLibrary();
      } catch (e) {
        // Interrupted by a page unload/refresh — the request aborting is expected.
        if (!unloadingRef.current) showError(e);
      } finally {
        syncRunningRef.current = false;
        setSyncing(false);
      }
      return completed;
    },
    [loadLibrary, showError],
  );

  useEffect(() => {
    fetchMe()
      .then(async (user) => {
        setMe(user);
        if (user) {
          const [currentSync] = await Promise.all([fetchCurrentLibrarySync(), loadLibrary()]);
          setSyncProgress(currentSync);
          syncProgressRef.current = currentSync;
          const markDone = (done: boolean) => {
            if (done) markAutoSynced(user.steamId);
          };
          // A job left incomplete by a refresh or closed tab picks up
          // automatically; the server-side job row is the source of truth.
          if (currentSync && !currentSync.complete) {
            void runSync(currentSync).then(markDone);
          } else if (autoSyncDue(user.steamId)) {
            void runSync().then(markDone);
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

  // Each view is a new page conceptually, but the SPA keeps the scroll offset.
  // Without this, following a link (e.g. the footer) from the bottom of a long
  // page lands at the bottom of the destination. The deps are intentional
  // triggers even though neither value is read inside the effect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: view and appid changes should reset scroll
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, selectedAppId]);

  const openGame = useCallback(
    (appid: number) => {
      const nextFrom = view === null ? 'library' : `view:${view}`;
      const params = new URLSearchParams(window.location.search);
      params.set(GAME_PARAM, String(appid));
      params.delete(VIEW_PARAM);
      window.history.pushState(
        { cheevomaxGame: appid, from: nextFrom },
        '',
        `${libraryUrl()}?${params.toString()}`,
      );
      setView(null);
      setFrom(nextFrom);
      setSelectedAppId(appid);
    },
    [view],
  );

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
    const nextFrom = selectedAppId !== null ? 'game' : view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'all-achievements');
    params.delete(GAME_PARAM);
    window.history.pushState(
      { view: 'all-achievements', from: nextFrom },
      '',
      `${libraryUrl()}?${params.toString()}`,
    );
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
    window.history.replaceState(
      null,
      '',
      params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl(),
    );
    setFrom(null);
    setView(null);
  }, []);

  const openNext100 = useCallback(() => {
    const nextFrom = selectedAppId !== null ? 'game' : view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'next-100');
    params.delete(GAME_PARAM);
    window.history.pushState(
      { view: 'next-100', from: nextFrom },
      '',
      `${libraryUrl()}?${params.toString()}`,
    );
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
    window.history.replaceState(
      null,
      '',
      params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl(),
    );
    setFrom(null);
    setView(null);
  }, []);

  const openDiscover = useCallback(() => {
    const nextFrom = selectedAppId !== null ? 'game' : view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'discover');
    params.delete(GAME_PARAM);
    window.history.pushState(
      { view: 'discover', from: nextFrom },
      '',
      `${libraryUrl()}?${params.toString()}`,
    );
    setSelectedAppId(null);
    setFrom(nextFrom);
    setView('discover');
  }, [selectedAppId, view]);

  const closeDiscover = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === 'discover') {
      window.history.back();
      return;
    }
    window.history.replaceState(
      null,
      '',
      params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl(),
    );
    setFrom(null);
    setView(null);
  }, []);

  const openMethodology = useCallback(() => {
    const nextFrom = selectedAppId !== null ? 'game' : view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'methodology');
    params.delete(GAME_PARAM);
    window.history.pushState(
      { view: 'methodology', from: nextFrom },
      '',
      `${libraryUrl()}?${params.toString()}`,
    );
    setSelectedAppId(null);
    setFrom(nextFrom);
    setView('methodology');
  }, [selectedAppId, view]);

  const closeMethodology = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === 'methodology') {
      window.history.back();
      return;
    }
    window.history.replaceState(
      null,
      '',
      params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl(),
    );
    setFrom(null);
    setView(null);
  }, []);

  const handleSync = useCallback(() => {
    void runSync();
  }, [runSync]);

  const openDashboard = useCallback(() => {
    if (selectedAppId === null && view === null) return;
    window.history.pushState(null, '', libraryUrl());
    setSelectedAppId(null);
    setView(null);
    setFrom(null);
  }, [selectedAppId, view]);

  const openProfile = useCallback(() => {
    const nextFrom = selectedAppId !== null ? 'game' : view === null ? 'library' : `view:${view}`;
    const params = new URLSearchParams(window.location.search);
    params.set(VIEW_PARAM, 'profile');
    params.delete(GAME_PARAM);
    window.history.pushState(
      { view: 'profile', from: nextFrom },
      '',
      `${libraryUrl()}?${params.toString()}`,
    );
    setSelectedAppId(null);
    setFrom(nextFrom);
    setView('profile');
  }, [selectedAppId, view]);

  const closeProfile = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === 'profile') {
      window.history.back();
      return;
    }
    window.history.replaceState(
      null,
      '',
      params.toString() ? `${libraryUrl()}?${params.toString()}` : libraryUrl(),
    );
    setFrom(null);
    setView(null);
  }, []);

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

  const backLabel = backLabelFor(from);

  if (me === undefined) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-950 text-zinc-100">
        {error ? (
          <>
            <div className="max-w-md rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-center text-sm text-red-300">
              {error}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800"
            >
              Retry
            </button>
          </>
        ) : (
          <div className="text-zinc-400">Loading…</div>
        )}
      </div>
    );
  }

  if (me === null) return <LoginScreen />;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="relative flex items-center gap-2 border-b border-zinc-800 bg-zinc-950/80 px-4 py-3 backdrop-blur sm:gap-4 sm:px-6 sm:py-4">
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            openProfile();
          }}
          className="mr-auto flex items-center gap-3 rounded-md px-1 py-1 text-left hover:bg-zinc-800"
          title="Your profile"
        >
          {me.avatarUrl && (
            <img src={me.avatarUrl} alt="" className="h-9 w-9 rounded sm:h-10 sm:w-10" />
          )}
          <div className="min-w-0">
            <div className="truncate font-semibold">{me.username ?? me.steamId}</div>
            <div className="hidden text-xs text-zinc-500 sm:block">{me.steamId}</div>
          </div>
        </button>

        <nav className="hidden items-center gap-1 sm:flex">
          <NavLink
            onClick={openDashboard}
            icon={<DashboardIcon />}
            label="Dashboard"
            active={selectedAppId === null && view === null}
          />
          <NavLink
            onClick={openDiscover}
            icon={<CompassIcon />}
            label="Discover"
            active={view === 'discover'}
          />
          <NavLink
            onClick={openNext100}
            icon={<TargetIcon />}
            label="Next 100%"
            active={view === 'next-100'}
          />
          <NavLink
            onClick={openAllAchievements}
            icon={<TrophyIcon />}
            label="Your achievements"
            active={view === 'all-achievements'}
          />
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="ml-2 flex items-center gap-2 rounded-md bg-pink-600 px-3 py-2 text-sm font-medium hover:bg-pink-500 disabled:opacity-50"
          >
            <SyncIcon className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
            {syncing
              ? 'Syncing…'
              : syncProgress && !syncProgress.complete
                ? 'Resume sync'
                : 'Sync library'}
          </button>
          <NavLink onClick={handleLogout} icon={<SignOutIcon />} label="Sign out" />
        </nav>

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          className="rounded-md border border-zinc-700 p-2 hover:bg-zinc-800 sm:hidden"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen}
        >
          {menuOpen ? <CloseIcon className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
        </button>

        {menuOpen && (
          <div className="absolute inset-x-0 top-full z-20 border-b border-zinc-800 bg-zinc-950 p-3 shadow-lg sm:hidden">
            <nav className="flex flex-col gap-1">
              <MobileNavLink
                onClick={openDashboard}
                icon={<DashboardIcon />}
                label="Dashboard"
                close={() => setMenuOpen(false)}
                active={selectedAppId === null && view === null}
              />
              <MobileNavLink
                onClick={openDiscover}
                icon={<CompassIcon />}
                label="Discover"
                close={() => setMenuOpen(false)}
                active={view === 'discover'}
              />
              <MobileNavLink
                onClick={openNext100}
                icon={<TargetIcon />}
                label="Next 100%"
                close={() => setMenuOpen(false)}
                active={view === 'next-100'}
              />
              <MobileNavLink
                onClick={openAllAchievements}
                icon={<TrophyIcon />}
                label="Your achievements"
                close={() => setMenuOpen(false)}
                active={view === 'all-achievements'}
              />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleSync();
                }}
                disabled={syncing}
                className="mt-1 flex items-center gap-3 rounded-md bg-pink-600 px-3 py-2.5 text-sm font-medium hover:bg-pink-500 disabled:opacity-50"
              >
                <SyncIcon className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
                {syncing
                  ? 'Syncing…'
                  : syncProgress && !syncProgress.complete
                    ? 'Resume sync'
                    : 'Sync library'}
              </button>
              <MobileNavLink
                onClick={handleLogout}
                icon={<SignOutIcon />}
                label="Sign out"
                close={() => setMenuOpen(false)}
              />
            </nav>
          </div>
        )}
      </header>

      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.07),transparent_65%)]"
      />
      <main className="mx-auto max-w-5xl px-6 py-8">
        {error && (
          <div className="mb-4 rounded-md border border-red-800 bg-red-950/50 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}
        {syncProgress && (
          <div className="mb-5 rounded-md border border-zinc-800 bg-zinc-900 px-4 py-3">
            <div className="mb-2 flex justify-between gap-4 text-sm">
              <span>
                {syncProgress.complete
                  ? syncProgress.withAchievements > 0
                    ? `Sync complete: ${syncProgress.withAchievements} games with achievements`
                    : 'Sync complete'
                  : `Library sync: ${syncProgress.processed} of ${syncProgress.total} games`}
              </span>
              <span className="text-zinc-400">
                {syncProgress.total === 0
                  ? '100%'
                  : `${Math.floor((syncProgress.processed / syncProgress.total) * 100)}%`}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded bg-zinc-800"
              role="progressbar"
              aria-label="Library sync progress"
              aria-valuemin={0}
              aria-valuemax={syncProgress.total}
              aria-valuenow={syncProgress.processed}
            >
              <div
                className="h-full bg-pink-400 transition-[width]"
                style={{
                  width: `${
                    syncProgress.total === 0
                      ? 100
                      : (syncProgress.processed / syncProgress.total) * 100
                  }%`,
                }}
              />
            </div>
            {syncProgress.complete && (syncProgress.failed > 0 || syncProgress.unavailable > 0) && (
              <p className="mt-2 text-xs text-zinc-400">
                {syncProgress.failed > 0 && (
                  <>
                    {syncProgress.failed} game{syncProgress.failed === 1 ? '' : 's'} couldn&apos;t
                    be synced (Steam error) — re-run sync to retry.
                  </>
                )}
                {syncProgress.failed > 0 && syncProgress.unavailable > 0 && ' '}
                {syncProgress.unavailable > 0 && (
                  <>{syncProgress.unavailable} had no achievements to import.</>
                )}
              </p>
            )}
          </div>
        )}

        {view === 'all-achievements' ? (
          <AchievementsPage onBack={closeAllAchievements} backLabel={backLabel} />
        ) : view === 'next-100' ? (
          <Next100Page onBack={closeNext100} onOpenGame={openGame} backLabel={backLabel} />
        ) : view === 'discover' ? (
          <DiscoverPage onBack={closeDiscover} backLabel={backLabel} />
        ) : view === 'methodology' ? (
          <MethodologyPage onBack={closeMethodology} backLabel={backLabel} />
        ) : view === 'profile' ? (
          <AccountPage
            me={me as Me}
            onBack={closeProfile}
            backLabel={backLabel}
            onSignOut={handleLogout}
            onAccountDeleted={handleLogout}
          />
        ) : selectedAppId !== null ? (
          <GameDetail appid={selectedAppId} onBack={closeGame} backLabel={backLabel} />
        ) : (
          <ProfilePage
            library={library}
            onOpenGame={openGame}
            onOpenMethodology={openMethodology}
          />
        )}
      </main>
      <Footer onOpenMethodology={openMethodology} />
    </div>
  );
}
