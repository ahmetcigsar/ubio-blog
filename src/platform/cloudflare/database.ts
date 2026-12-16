// Veritabanı: Durable Object'in kendi SQLite'ı. Dosya, disk ve WAL Cloudflare'in işidir.
import type BetterSqlite from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import journal from '../../../drizzle/meta/_journal.json';
import * as schema from '../../db/schema';
import { site } from './context';
import Database, { writeCount } from './sqlite';

const files = import.meta.glob<string>('../../../drizzle/*.sql', { query: '?raw', import: 'default', eager: true });

/** Bekleyen göçleri tek işlemde uygular; kayıt tablosu Drizzle'ınkiyle aynıdır (`created_at` günlükteki `when`). */
function migrate(sqlite: Database) {
  sqlite.exec('CREATE TABLE IF NOT EXISTS __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric)');
  const last = Number((sqlite.prepare('select max(created_at) as at from __drizzle_migrations').get() as { at: number | null }).at ?? 0);
  const pending = journal.entries.filter((e) => e.when > last);
  if (!pending.length) return;
  sqlite.transaction(() => {
    for (const e of pending) {
      const text = files[`../../../drizzle/${e.tag}.sql`];
      if (text === undefined) throw new Error(`Missing migration: ${e.tag}`);
      for (const s of text.split('--> statement-breakpoint')) if (s.trim()) sqlite.exec(s);
      sqlite.prepare('insert into __drizzle_migrations (hash, created_at) values (?, ?)').run(e.tag, e.when);
    }
  })();
}

export function openDatabase() {
  const own = new Database();
  migrate(own);
  const sqlite = own as unknown as BetterSqlite.Database;
  return { db: drizzle(sqlite, { schema }), sqlite };
}
type Sqlite = BetterSqlite.Database;
/** Geri yüklenen eski bir yedeğe eksik göçleri uygular. */
export const migrateDatabase = (sqlite: Sqlite) => migrate(sqlite as unknown as Database);

/** Veritabanına bu nesneden başka yazan yoktur: yazma sayısı yeter. */
export const stampOf = (_sqlite: Sqlite) => () => String(writeCount());
export const closeDatabase = (_sqlite: Sqlite) => {};
export const probeDisk = () => {};

export const storageHealth = (_sqlite: Sqlite): { disk: { free: number; total: number } | null; db: number; wal: number; reclaimable: number } =>
  ({ disk: null, db: site().ctx.storage.sql.databaseSize, wal: 0, reclaimable: 0 });
/** Bütünlüğü ve boş sayfaları Cloudflare yönetir. */
export const checkIntegrity = (_sqlite: Sqlite): { ok: boolean; problems: string[] } => ({ ok: true, problems: [] });
export const compactDatabase = (sqlite: Sqlite) => ({ saved: 0, size: storageHealth(sqlite).db });
