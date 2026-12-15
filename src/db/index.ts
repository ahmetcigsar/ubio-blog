import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { env } from '../lib/server/env';
import * as schema from './schema';
import { ensureSiteLocale } from './site-locale';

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
  ensureSiteLocale(sqlite);
  return { db, sqlite };
}

// Geliştirmede modül yeniden yüklenince ikinci bağlantı açılmasın.
const g = globalThis as { __db?: ReturnType<typeof open> };
const handle = (g.__db ??= open());
export const db = handle.db;
/** Ham bağlantı; yedekleme, kapanış ve önbellek damgası için. */
export const sqlite = handle.sqlite;
export { schema };

// Veri damgası: bu bağlantının yaptığı her yazmada (total_changes) ya da başka bir bağlantı veritabanını
// değiştirdiğinde (data_version) değişir. Okuma önbellekleri bununla geçersiz kılınır; yazma yolu bilmek gerekmez.
const changes = handle.sqlite.prepare('select total_changes() as c');
export const dataStamp = () => `${(changes.get() as { c: number }).c}:${handle.sqlite.pragma('data_version', { simple: true })}`;

/** Veri değişene kadar (ve verilirse `ttlMs` süresince) aynı sonucu döndüren okuma önbelleği. */
export function memo<T>(cache: Map<string, { stamp: string; at: number; value: T }>, key: string, read: () => T, ttlMs = Infinity): T {
  const stamp = dataStamp();
  const hit = cache.get(key);
  if (hit && hit.stamp === stamp && Date.now() - hit.at < ttlMs) return hit.value;
  const value = read();
  if (cache.size > 200) cache.clear();
  cache.set(key, { stamp, at: Date.now(), value });
  return value;
}
