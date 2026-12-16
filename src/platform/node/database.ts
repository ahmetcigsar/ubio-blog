// Veritabanı: diskteki SQLite dosyası (better-sqlite3) ve onun bakım işleri.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import * as schema from '../../db/schema';
import { env } from '../../lib/server/env';

/** Bağlantıyı açar ve bekleyen göçleri uygular. */
export function openDatabase() {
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
/** Geri yüklenen eski bir yedeğe eksik göçleri uygular. */
export const migrateDatabase = (sqlite: Sqlite) => migrate(drizzle(sqlite), { migrationsFolder: resolve('drizzle') });
type Sqlite = ReturnType<typeof openDatabase>['sqlite'];

/** Veri değiştikçe değişen damga: bu bağlantının yaptığı her yazmada (total_changes) ya da başka bir bağlantı
 *  veritabanını değiştirdiğinde (data_version). */
export function stampOf(sqlite: Sqlite) {
  const changes = sqlite.prepare('select total_changes() as c');
  return () => `${(changes.get() as { c: number }).c}:${sqlite.pragma('data_version', { simple: true })}`;
}

export function closeDatabase(sqlite: Sqlite) {
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.close();
}

/** Veri klasörüne yazılabiliyor mu (disk dolu ya da salt okunur kalmış olabilir); yazılamıyorsa hata verir. */
export const probeDisk = () => writeFileSync(join(dirname(resolve(env.databasePath)), '.saglik'), String(Date.now()));

/** Veri klasörünün diski, veritabanı ve WAL dosyası boyutu, geri kazanılabilir boş sayfalar. */
export function storageHealth(sqlite: Sqlite) {
  const file = env.databasePath;
  const size = (p: string) => {
    try {
      return statSync(p).size;
    } catch {
      return 0;
    }
  };
  let disk: { free: number; total: number } | null = null;
  try {
    const st = statfsSync(dirname(file));
    disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
  } catch {
    disk = null;
  }
  const pageSize = sqlite.pragma('page_size', { simple: true }) as number;
  const freePages = sqlite.pragma('freelist_count', { simple: true }) as number;
  return { disk, db: size(file), wal: size(`${file}-wal`), reclaimable: freePages * pageSize };
}

/** Hızlı bütünlük denetimi: "ok" ya da bulunan ilk sorunlar. */
export function checkIntegrity(sqlite: Sqlite) {
  const rows = sqlite.pragma('quick_check(20)') as { quick_check: string }[];
  const problems = rows.map((r) => r.quick_check).filter((v) => v !== 'ok');
  return { ok: problems.length === 0, problems };
}

/** Bakım: WAL dosyası ana dosyaya işlenip kısaltılır, boş sayfalar geri kazanılır, sorgu planlayıcı istatistikleri
 *  güncellenir. Küçük veritabanında bir iki saniye sürer; bu sırada yazmalar bekler. */
export function compactDatabase(sqlite: Sqlite) {
  const before = storageHealth(sqlite);
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.exec('VACUUM');
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.pragma('optimize');
  const after = storageHealth(sqlite);
  return { saved: Math.max(0, before.db + before.wal - (after.db + after.wal)), size: after.db };
}
