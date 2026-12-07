import {
  achievementStats,
  classifyAchievement,
  type Db,
  type SteamClient,
  schemaSnapshots,
} from '@cheevomax/shared';
import { eq, sql } from 'drizzle-orm';

// Achievement schemas change rarely; refetch weekly so S4 (schema diff) can
// detect added/removed achievements without hammering Steam.
const SCHEMA_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SchemaOutcome = 'fetched' | 'skipped' | 'failed';

async function schemaFresh(db: Db, appid: number, now: number): Promise<boolean> {
  const [row] = await db
    .select({ capturedAt: schemaSnapshots.capturedAt })
    .from(schemaSnapshots)
    .where(eq(schemaSnapshots.appid, appid))
    .orderBy(schemaSnapshots.capturedAt)
    .limit(1);
  return row != null && now - row.capturedAt < SCHEMA_TTL_MS;
}

/**
 * Fetch an achievement's display name / description / hidden flag (S6 input),
 * store a raw schema snapshot for S4, and persist the S6 NLP prior + flags
 * onto achievement_stats. Best-effort: any failure is reported, never thrown,
 * so a schema miss does not break the percentage crawl.
 */
export async function ensureSchema(
  db: Db,
  steam: SteamClient,
  appid: number,
  now: number,
): Promise<SchemaOutcome> {
  if (await schemaFresh(db, appid, now)) return 'skipped';

  let schema: Awaited<ReturnType<typeof steam.getSchemaForGame>>;
  try {
    schema = await steam.getSchemaForGame(appid);
  } catch {
    return 'failed';
  }
  if (schema.length === 0) return 'failed';

  await db.insert(schemaSnapshots).values({
    appid,
    rawJson: JSON.stringify(schema),
    capturedAt: now,
  });

  await db.transaction(async (tx) => {
    for (const a of schema) {
      const nlp = classifyAchievement(a.displayName, a.description);
      const flags = JSON.stringify(nlp.flags);
      await tx
        .insert(achievementStats)
        .values({
          appid,
          achievementApiName: a.apiName,
          displayName: a.displayName,
          description: a.description,
          hidden: a.hidden ? 1 : 0,
          icon: a.icon,
          icongray: a.icongray,
          nlpDifficultyPrior: nlp.prior,
          nlpFlags: flags,
          lastUpdated: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            displayName: a.displayName,
            // Steam omits descriptions for hidden achievements; never overwrite
            // a description backfilled from the community page with null.
            description: sql`coalesce(${a.description}, ${achievementStats.description})`,
            hidden: a.hidden ? 1 : 0,
            icon: a.icon,
            icongray: a.icongray,
            nlpDifficultyPrior: nlp.prior,
            nlpFlags: flags,
            lastUpdated: now,
          },
        });
    }
  });

  return 'fetched';
}
