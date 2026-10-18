import { fileURLToPath } from 'node:url';
import { createPool } from 'mysql2/promise';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import type { Pool } from 'mysql2/promise';
import { config } from '../config';
import * as schema from './schema';

export type Db = MySql2Database<typeof schema> & { $client: Pool };

const migrationsFolder = fileURLToPath(new URL('../../drizzle-mysql', import.meta.url));

export async function openDb(): Promise<Db> {
  const pool = createPool({
    host: config.MYSQL_HOST,
    port: config.MYSQL_PORT,
    database: config.MYSQL_DATABASE,
    user: config.MYSQL_USER,
    password: config.MYSQL_PASSWORD,
    waitForConnections: true,
    connectionLimit: 5,
    charset: 'utf8mb4',
    // Shared hosts kill idle MySQL connections aggressively; TCP keep-alive
    // stops the pool from handing out sockets the server has already closed.
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
  });

  const db = drizzle(pool, { schema, mode: 'default' });
  try {
    await migrate(db, { migrationsFolder });
  } catch (error) {
    // A migration failure (e.g. __drizzle_migrations desynced from the real
    // schema) must not take the whole app down: every endpoint 503s and the
    // site becomes undebuggable. Serve with the current schema instead and
    // make the drift impossible to miss in the logs.
    console.error(
      '[db] Migrations failed — continuing with the current schema. ' +
        'Compare __drizzle_migrations with packages/shared/drizzle-mysql/ to repair.',
      error,
    );
  }
  return db;
}

export async function closeDb(db: Db): Promise<void> {
  await db.$client.end();
}
