import { randomBytes } from 'node:crypto';
import { type Db, sessions, type User, users } from '@cheevomax/shared';
import { and, eq, gt, lt, sql } from 'drizzle-orm';

export interface SteamProfile {
  personaName: string | null;
  avatar: string | null;
}

export async function getUserBySteamId(db: Db, steamId: string): Promise<User | undefined> {
  const rows = await db.select().from(users).where(eq(users.steamId, steamId)).limit(1);
  return rows[0];
}

export async function ensureUser(db: Db, steamId: string, profile: SteamProfile): Promise<User> {
  const now = Date.now();
  await db
    .insert(users)
    .values({
      steamId,
      username: profile.personaName,
      avatarUrl: profile.avatar,
      createdAt: now,
    })
    .onDuplicateKeyUpdate({
      // A failed profile fetch yields nulls; keep the stored values rather than wiping them.
      set: {
        username: profile.personaName ?? sql`${users.username}`,
        avatarUrl: profile.avatar ?? sql`${users.avatarUrl}`,
      },
    });

  const user = await getUserBySteamId(db, steamId);
  if (!user) throw new Error(`Failed to load user after upsert (Steam ID ${steamId})`);
  return user;
}

/** Create a server-side session and return its id. Expired sessions for the user are pruned. */
export async function createSession(
  db: Db,
  userId: number,
  ttlMs: number,
): Promise<{ id: string; expiresAt: number }> {
  const now = Date.now();
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, now)));

  const id = randomBytes(32).toString('base64url');
  const expiresAt = now + ttlMs;
  await db.insert(sessions).values({ id, userId, createdAt: now, expiresAt });
  return { id, expiresAt };
}

/** The user behind a live session, or undefined if it was revoked, expired, or never existed. */
export async function getSessionUser(db: Db, sessionId: string): Promise<User | undefined> {
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, Date.now())))
    .limit(1);
  return rows[0]?.user;
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}
