import {
  config,
  openDb,
  refreshDiscover,
  StoreClient,
  StoreTagsClient,
  TokenBucket,
  users,
} from '@cheevomax/shared';

// Warm the Discover caches: tags for every user's completed games, "more like
// this" candidate seeds, and store rows + tags for the candidates. Bounded by
// DISCOVER_TAG_BUDGET fresh scrapes per run; safe to re-run (idempotent).

async function main(): Promise<void> {
  const db = await openDb();
  try {
    const store = new StoreClient({
      baseUrl: config.STEAM_STORE_API_BASE,
      timeoutMs: config.REQUEST_TIMEOUT_MS,
      bucket: new TokenBucket(60, 30, 5),
    });
    const storeTags = new StoreTagsClient({
      baseUrl: config.STEAM_STORE_BASE,
      timeoutMs: config.REQUEST_TIMEOUT_MS,
      bucket: new TokenBucket(5, 0.5, 5),
    });

    const userIds = await db.select({ id: users.id }).from(users);
    if (userIds.length === 0) {
      console.log('[discover] no users; nothing to warm');
      return;
    }

    for (const user of userIds) {
      const progress = await refreshDiscover(
        {
          db,
          store,
          storeTags,
          tagBudget: config.DISCOVER_TAG_BUDGET,
          maxCandidates: config.DISCOVER_MAX_CANDIDATES,
        },
        user.id,
      );
      console.log(
        `[discover] user=${user.id}${progress.skipped ? ' skipped=1' : ''} profile=${progress.profileGames} candidates=${progress.candidateAppids} tagsFetched=${progress.tagsFetched} tagsCached=${progress.tagsCached} resolved=${progress.resolved}`,
      );
    }
  } finally {
    await db.$client.end();
  }
}

main().catch((error) => {
  console.error('[discover] fatal:', error);
  process.exit(1);
});
