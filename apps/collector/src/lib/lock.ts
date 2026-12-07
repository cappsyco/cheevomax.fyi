import {
  closeSync,
  linkSync,
  mkdirSync,
  openSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';

export class LockHeldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LockHeldError';
  }
}

/**
 * Move a stale lock out of the way without risking a live one. The rename is
 * atomic, so only one process can park a given file; if the file we parked is
 * not the stale one we inspected, another process had just replaced it with a
 * fresh lock, and we put it back. Returns true when the stale lock is gone.
 */
function stealStaleLock(lockPath: string, staleMs: number): boolean {
  let inspected: ReturnType<typeof statSync>;
  try {
    inspected = statSync(lockPath);
  } catch {
    return true;
  }
  if (Date.now() - inspected.mtimeMs <= staleMs) return false;

  const parked = `${lockPath}.stale-${process.pid}-${Date.now()}`;
  try {
    renameSync(lockPath, parked);
  } catch {
    return true;
  }

  if (statSync(parked).ino !== inspected.ino) {
    try {
      linkSync(parked, lockPath);
    } catch {
      // Someone created a lock in the gap; they now hold it.
    }
    unlinkSync(parked);
    return false;
  }

  unlinkSync(parked);
  return true;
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

      if (attempt === 0 && stealStaleLock(lockPath, staleMs)) continue;

      let ageMs = 0;
      try {
        ageMs = Date.now() - statSync(lockPath).mtimeMs;
      } catch {
        continue;
      }
      throw new LockHeldError(
        `Collector lock is held: ${lockPath} (age ${Math.round(ageMs / 1000)}s)`,
      );
    }
  }

  throw new LockHeldError(`Could not acquire collector lock: ${lockPath}`);
}
