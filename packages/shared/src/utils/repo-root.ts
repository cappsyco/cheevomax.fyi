import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let cached: string | undefined;

/**
 * Locate the monorepo root by walking up from this file until we find the
 * pnpm workspace manifest. Used to anchor .env and collector lock paths so the
 * collector behaves identically whether it is run from the repo root, from
 * apps/collector, or from cron with an arbitrary working directory.
 */
export function repoRoot(): string {
  if (cached) return cached;

  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i += 1) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      cached = dir;
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  cached = process.cwd();
  return cached;
}
