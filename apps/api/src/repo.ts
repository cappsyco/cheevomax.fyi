import { eq } from 'drizzle-orm';
import { users, type Db, type User } from '@cheevomax/shared';

export interface SteamProfile {
  personaName: string | null;
  avatar: string | null;
}

export function getUserBySteamId(db: Db, steamId: string): User | undefined {
  return db.select().from(users).where(eq(users.steamId, steamId)).get();
}

export function ensureUser(db: Db, steamId: string, profile: SteamProfile): User {
  const now = Date.now();
  const existing = getUserBySteamId(db, steamId);

  if (existing) {
    db.update(users)
      .set({ username: profile.personaName, avatarUrl: profile.avatar })
      .where(eq(users.id, existing.id))
      .run();
    return { ...existing, username: profile.personaName, avatarUrl: profile.avatar };
  }

  return db
    .insert(users)
    .values({
      steamId,
      username: profile.personaName,
      avatarUrl: profile.avatar,
      createdAt: now,
    })
    .returning()
    .get();
}
