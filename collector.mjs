import { createRequire } from 'node:module';

// Production entry point for the collector, mirroring server.mjs. Lets cron
// run ticks and maintenance commands with the app's Node binary — no pnpm or
// npx required on the host:
//
//   ~/nodevenv/nodejs/cheevomax/22/bin/node collector.mjs tick
//
const require = createRequire(new URL('./apps/api/package.json', import.meta.url));
const { tsImport } = require('tsx/esm/api');

const command = process.argv[2] ?? 'tick';

if (command === 'tick') {
  // index.ts guards on isMain, so importing it does not self-start; call
  // runTick explicitly and mirror its CLI exit behaviour.
  const { runTick } = await tsImport('./apps/collector/src/index.ts', import.meta.url);
  try {
    await runTick();
  } catch (error) {
    if (error?.name === 'LockHeldError') {
      console.log(`[tick] skipped: ${error.message}`);
      process.exit(0);
    }
    console.error('[tick] fatal:', error);
    process.exit(1);
  }
} else {
  // Every other collector command is a self-executing script (main() runs on
  // import), matching the pnpm script wiring in apps/collector/package.json.
  const commands = {
    seed: './apps/collector/src/seed.ts',
    stats: './apps/collector/src/stats.ts',
    rescore: './apps/collector/src/rescore.ts',
    owners: './apps/collector/src/owners.ts',
    schema: './apps/collector/src/schema.ts',
    community: './apps/collector/src/community.ts',
    store: './apps/collector/src/store.ts',
    'prune-games': './apps/collector/src/prune.ts',
    backfill: './apps/collector/src/backfill.ts',
    'crawl-all': './apps/collector/src/crawl-all.ts',
  };
  const target = commands[command];
  if (target === undefined) {
    console.error(
      `Unknown collector command '${command}'.\n` +
        `Usage: node collector.mjs [${['tick', ...Object.keys(commands)].join('|')}]`,
    );
    process.exit(1);
  }
  await tsImport(target, import.meta.url);
}
