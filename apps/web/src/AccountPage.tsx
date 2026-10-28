import { useState } from 'react';
import {
  deleteAccount,
  exportAccountData,
  type Me,
} from './api';
import { ArrowLeftIcon, SignOutIcon } from './icons';

export function AccountPage({
  me,
  onBack,
  backLabel,
  onSignOut,
  onAccountDeleted,
}: {
  me: Me;
  onBack: () => void;
  backLabel: string;
  onSignOut: () => void;
  onAccountDeleted: () => void;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200"
      >
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        {backLabel}
      </button>

      <h1 className="mb-1 text-2xl font-semibold">Profile</h1>
      <p className="mb-5 text-sm text-slate-400">Your Steam account and data.</p>

      <section className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
        <div className="flex items-center gap-4">
          {me.avatarUrl && (
            <img src={me.avatarUrl} alt="" className="h-16 w-16 rounded" />
          )}
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{me.username ?? me.steamId}</div>
            <a
              href={`https://steamcommunity.com/profiles/${me.steamId}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-slate-400 hover:text-slate-200"
            >
              {me.steamId}
            </a>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-4 inline-flex items-center gap-2 rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition hover:border-slate-500"
        >
          <SignOutIcon />
          Sign out
        </button>
      </section>

      <DataSection onAccountDeleted={onAccountDeleted} />
    </div>
  );
}

function DataSection({ onAccountDeleted }: { onAccountDeleted: () => void }) {
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setBusy('export');
    setError(null);
    try {
      await exportAccountData();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    setBusy('delete');
    setError(null);
    try {
      await deleteAccount();
      onAccountDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
      setConfirming(false);
    }
  };

  return (
    <section className="mt-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-sm font-semibold text-slate-200">Your data</h2>
      <p className="mt-1 text-sm text-slate-400">
        Download everything Cheevomax stores about you, or permanently remove your account and
        all linked progress.
      </p>

      {error && (
        <div className="mt-3 rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleExport}
          disabled={busy !== null}
          className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition hover:border-slate-500 disabled:opacity-50"
        >
          {busy === 'export' ? 'Preparing…' : 'Export my data'}
        </button>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={busy !== null}
            className="rounded-md border border-red-900/70 px-3 py-1.5 text-sm text-red-300 transition hover:border-red-700 disabled:opacity-50"
          >
            Delete my account
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-900/70 bg-red-950/30 px-3 py-1.5 text-sm text-red-200">
            <span>Delete everything? This can’t be undone.</span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy !== null}
              className="rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
            >
              {busy === 'delete' ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy !== null}
              className="rounded px-2.5 py-1 text-xs text-slate-300 hover:text-white disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
