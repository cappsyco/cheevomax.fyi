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
    // Serving against a schema that doesn't match the code produces confusing
    // runtime failures, so production refuses to start. Other environments log
    // loudly and continue so local debugging stays possible.
    console.error(
      '[db] Migrations failed. Compare __drizzle_migrations with packages/shared/drizzle-mysql/ to repair.',
      error,
    );
    if (process.env.NODE_ENV === 'production') {
      await pool.end();
      throw error;
    }
  }
  return db;
}

export async function closeDb(db: Db): Promise<void> {
  await db.$client.end();
}
