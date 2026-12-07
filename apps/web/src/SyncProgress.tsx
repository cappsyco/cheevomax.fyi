import type { SyncResult } from './api';

export function SyncProgress({ progress }: { progress: SyncResult }) {
  const ratio = progress.total === 0 ? 100 : (progress.processed / progress.total) * 100;
  const percent = Math.floor(ratio);

  return (
    <div className="mb-5 rounded-md border border-zinc-800 bg-zinc-900 px-4 py-3">
      <div className="mb-2 flex justify-between gap-4 text-sm">
        <span>
          {progress.complete
            ? progress.withAchievements > 0
              ? `Sync complete: ${progress.withAchievements} games with achievements`
              : 'Sync complete'
            : `Library sync: ${progress.processed} of ${progress.total} games`}
        </span>
        <span className="text-zinc-400">{percent}%</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded bg-zinc-800"
        role="progressbar"
        aria-label="Library sync progress"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.processed}
      >
        <div className="h-full bg-pink-400 transition-[width]" style={{ width: `${ratio}%` }} />
      </div>
      {progress.complete && (progress.failed > 0 || progress.unavailable > 0) && (
        <p className="mt-2 text-xs text-zinc-400">
          {progress.failed > 0 && (
            <>
              {progress.failed} game{progress.failed === 1 ? '' : 's'} couldn&apos;t be synced
              (Steam error) — re-run sync to retry.
            </>
          )}
          {progress.failed > 0 && progress.unavailable > 0 && ' '}
          {progress.unavailable > 0 && <>{progress.unavailable} had no achievements to import.</>}
        </p>
      )}
    </div>
  );
}
