import type { ReactNode } from 'react';
import type { Me, SyncResult } from './api';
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
import type { PageView } from './navigation';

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

function syncLabel(syncing: boolean, syncProgress: SyncResult | null): string {
  if (syncing) return 'Syncing…';
  return syncProgress && !syncProgress.complete ? 'Resume sync' : 'Sync library';
}

export function AppHeader({
  me,
  view,
  selectedAppId,
  syncing,
  syncProgress,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onOpenDashboard,
  onOpenDiscover,
  onOpenNext100,
  onOpenAllAchievements,
  onOpenProfile,
  onSync,
  onLogout,
}: {
  me: Me;
  view: PageView | null;
  selectedAppId: number | null;
  syncing: boolean;
  syncProgress: SyncResult | null;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onOpenDashboard: () => void;
  onOpenDiscover: () => void;
  onOpenNext100: () => void;
  onOpenAllAchievements: () => void;
  onOpenProfile: () => void;
  onSync: () => void;
  onLogout: () => void;
}) {
  const dashboardActive = selectedAppId === null && view === null;
  const label = syncLabel(syncing, syncProgress);

  return (
    <header className="relative flex items-center gap-2 border-b border-zinc-800 bg-zinc-950/80 px-4 py-3 backdrop-blur sm:gap-4 sm:px-6 sm:py-4">
      <button
        type="button"
        onClick={() => {
          onCloseMenu();
          onOpenProfile();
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
          onClick={onOpenDashboard}
          icon={<DashboardIcon />}
          label="Dashboard"
          active={dashboardActive}
        />
        <NavLink
          onClick={onOpenDiscover}
          icon={<CompassIcon />}
          label="Discover"
          active={view === 'discover'}
        />
        <NavLink
          onClick={onOpenNext100}
          icon={<TargetIcon />}
          label="Next 100%"
          active={view === 'next-100'}
        />
        <NavLink
          onClick={onOpenAllAchievements}
          icon={<TrophyIcon />}
          label="Your achievements"
          active={view === 'all-achievements'}
        />
        <button
          type="button"
          onClick={onSync}
          disabled={syncing}
          className="ml-2 flex items-center gap-2 rounded-md bg-pink-600 px-3 py-2 text-sm font-medium hover:bg-pink-500 disabled:opacity-50"
        >
          <SyncIcon className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
          {label}
        </button>
        <NavLink onClick={onLogout} icon={<SignOutIcon />} label="Sign out" />
      </nav>

      <button
        type="button"
        onClick={onToggleMenu}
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
              onClick={onOpenDashboard}
              icon={<DashboardIcon />}
              label="Dashboard"
              close={onCloseMenu}
              active={dashboardActive}
            />
            <MobileNavLink
              onClick={onOpenDiscover}
              icon={<CompassIcon />}
              label="Discover"
              close={onCloseMenu}
              active={view === 'discover'}
            />
            <MobileNavLink
              onClick={onOpenNext100}
              icon={<TargetIcon />}
              label="Next 100%"
              close={onCloseMenu}
              active={view === 'next-100'}
            />
            <MobileNavLink
              onClick={onOpenAllAchievements}
              icon={<TrophyIcon />}
              label="Your achievements"
              close={onCloseMenu}
              active={view === 'all-achievements'}
            />
            <button
              type="button"
              onClick={() => {
                onCloseMenu();
                onSync();
              }}
              disabled={syncing}
              className="mt-1 flex items-center gap-3 rounded-md bg-pink-600 px-3 py-2.5 text-sm font-medium hover:bg-pink-500 disabled:opacity-50"
            >
              <SyncIcon className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
              {label}
            </button>
            <MobileNavLink
              onClick={onLogout}
              icon={<SignOutIcon />}
              label="Sign out"
              close={onCloseMenu}
            />
          </nav>
        </div>
      )}
    </header>
  );
}
