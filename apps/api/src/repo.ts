import { eq } from 'drizzle-orm';
import { users, type Db, type User } from '@cheevomax/shared';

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
      set: { username: profile.personaName, avatarUrl: profile.avatar },
    });

  const user = await getUserBySteamId(db, steamId);
  if (!user) throw new Error(`Failed to load user after upsert (Steam ID ${steamId})`);
  return user;
}
