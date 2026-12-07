import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountPage } from './AccountPage';
import { AchievementsPage } from './AchievementsPage';
import { AppHeader } from './AppHeader';
import {
  advanceLibrarySync,
  fetchCurrentLibrarySync,
  fetchLibrary,
  fetchMe,
  type Library,
  logout,
  type Me,
  type SyncResult,
  syncLibrary,
} from './api';
import { DiscoverPage } from './DiscoverPage';
import { Footer } from './Footer';
import { GameDetail } from './GameDetail';
import { LoginScreen } from './LoginScreen';
import { MethodologyPage } from './MethodologyPage';
import { Next100Page } from './Next100Page';
import { useAppNavigation } from './navigation';
import { ProfilePage } from './ProfilePage';
import { SyncProgress } from './SyncProgress';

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
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const {
    selectedAppId,
    view,
    backLabel,
    syncFromLocation,
    openGame,
    closeGame,
    openView,
    closeView,
    openDashboard,
    reset,
  } = useAppNavigation();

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
    window.addEventListener('popstate', syncFromLocation);
    return () => window.removeEventListener('popstate', syncFromLocation);
  }, [syncFromLocation]);

  // Each view is a new page conceptually, but the SPA keeps the scroll offset.
  // Without this, following a link (e.g. the footer) from the bottom of a long
  // page lands at the bottom of the destination. The deps are intentional
  // triggers even though neither value is read inside the effect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: view and appid changes should reset scroll
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, selectedAppId]);

  const handleSync = useCallback(() => {
    void runSync();
  }, [runSync]);

  const handleLogout = useCallback(async () => {
    await logout();
    reset();
    setMe(null);
    setLibrary(null);
    setSyncProgress(null);
    syncProgressRef.current = null;
  }, [reset]);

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
      <AppHeader
        me={me}
        view={view}
        selectedAppId={selectedAppId}
        syncing={syncing}
        syncProgress={syncProgress}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen((open) => !open)}
        onCloseMenu={() => setMenuOpen(false)}
        onOpenDashboard={openDashboard}
        onOpenDiscover={() => openView('discover')}
        onOpenNext100={() => openView('next-100')}
        onOpenAllAchievements={() => openView('all-achievements')}
        onOpenProfile={() => openView('profile')}
        onSync={handleSync}
        onLogout={handleLogout}
      />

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
        {syncProgress && <SyncProgress progress={syncProgress} />}

        {view === 'all-achievements' ? (
          <AchievementsPage onBack={closeView} backLabel={backLabel} />
        ) : view === 'next-100' ? (
          <Next100Page onBack={closeView} onOpenGame={openGame} backLabel={backLabel} />
        ) : view === 'discover' ? (
          <DiscoverPage onBack={closeView} backLabel={backLabel} />
        ) : view === 'methodology' ? (
          <MethodologyPage onBack={closeView} backLabel={backLabel} />
        ) : view === 'profile' ? (
          <AccountPage
            me={me}
            onBack={closeView}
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
            onOpenMethodology={() => openView('methodology')}
          />
        )}
      </main>
      <Footer onOpenMethodology={() => openView('methodology')} />
    </div>
  );
}
