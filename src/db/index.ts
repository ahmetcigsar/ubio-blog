import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { env } from '../lib/server/env';
import * as schema from './schema';

function open() {
  const file = resolve(env.databasePath);
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: resolve('drizzle') });
  return { db, sqlite };
}

// Geliştirmede modül yeniden yüklenince ikinci bağlantı açılmasın.
const g = globalThis as { __db?: ReturnType<typeof open> };
const handle = (g.__db ??= open());
export const db = handle.db;
/** Ham bağlantı; yalnızca yedekleme için kullanılır. */
export const sqlite = handle.sqlite;
export { schema };
