import { closeSync, mkdirSync, openSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

export class LockHeldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LockHeldError';
  }
}

/**
 * Acquire a single-process lock via an exclusively-created file.
 *
 * Shared hosting runs the collector from cron, so overlapping ticks are
 * possible if a run takes longer than the cron interval. A stale lock (older
 * than `staleMs`, e.g. after a kill -9) is stolen once, then we give up.
 *
 * Returns a release function. Never throws once acquired.
 */
export function acquireLock(lockPath: string, staleMs: number): () => void {
  mkdirSync(dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeSync(fd, `${JSON.stringify({ pid: process.pid, startedAt: Date.now() })}\n`);

      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          closeSync(fd);
        } catch {
          // already closed
        }
        try {
          unlinkSync(lockPath);
        } catch {
          // already gone
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

      const ageMs = Date.now() - statSync(lockPath).mtimeMs;
      if (ageMs > staleMs && attempt === 0) {
        try {
          unlinkSync(lockPath);
        } catch {
          // raced with the owner; retry will surface EEXIST again
        }
        continue;
      }

      throw new LockHeldError(
        `Collector lock is held: ${lockPath} (age ${Math.round(ageMs / 1000)}s)`,
      );
    }
  }

  throw new LockHeldError(`Could not acquire collector lock: ${lockPath}`);
}
