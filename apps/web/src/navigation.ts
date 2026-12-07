import { useCallback, useState } from 'react';

const GAME_PARAM = 'game';
const VIEW_PARAM = 'view';

export type PageView = 'all-achievements' | 'next-100' | 'discover' | 'methodology' | 'profile';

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

function originFor(selectedAppId: number | null, view: PageView | null): string {
  if (selectedAppId !== null) return 'game';
  return view === null ? 'library' : `view:${view}`;
}

export function useAppNavigation() {
  const [selectedAppId, setSelectedAppId] = useState<number | null>(() => appidFromLocation());
  const [view, setView] = useState<PageView | null>(() => viewFromLocation());
  const [from, setFrom] = useState<string | null>(() => readFrom());

  const syncFromLocation = useCallback(() => {
    setSelectedAppId(appidFromLocation());
    setView(viewFromLocation());
    setFrom(readFrom());
  }, []);

  const openGame = useCallback(
    (appid: number) => {
      const nextFrom = originFor(selectedAppId, view);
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
    [selectedAppId, view],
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

  const openView = useCallback(
    (next: PageView) => {
      const nextFrom = originFor(selectedAppId, view);
      const params = new URLSearchParams(window.location.search);
      params.set(VIEW_PARAM, next);
      params.delete(GAME_PARAM);
      window.history.pushState(
        { view: next, from: nextFrom },
        '',
        `${libraryUrl()}?${params.toString()}`,
      );
      setSelectedAppId(null);
      setFrom(nextFrom);
      setView(next);
    },
    [selectedAppId, view],
  );

  const closeView = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete(VIEW_PARAM);
    if (window.history.state?.view === view) {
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
  }, [view]);

  const openDashboard = useCallback(() => {
    if (selectedAppId === null && view === null) return;
    window.history.pushState(null, '', libraryUrl());
    setSelectedAppId(null);
    setView(null);
    setFrom(null);
  }, [selectedAppId, view]);

  const reset = useCallback(() => {
    window.history.replaceState(null, '', libraryUrl());
    setSelectedAppId(null);
    setView(null);
    setFrom(null);
  }, []);

  return {
    selectedAppId,
    view,
    from,
    backLabel: backLabelFor(from),
    syncFromLocation,
    openGame,
    closeGame,
    openView,
    closeView,
    openDashboard,
    reset,
  };
}
