// Üretim başlangıcı (Dockerfile → CMD):
// 1. Bekleyen veritabanı göçü varsa önce veritabanının anlık kopyası alınır (/data/gocten-once-*.db, son üçü saklanır).
// 2. Göçler sunucu açılmadan uygulanır; göç başarısız olursa süreç hata koduyla çıkar (kapsayıcı yarım açık kalmaz,
//    eski sürüm çalışmaya devam eder).
// 3. Sunucu açılır ve bir kez /saglik istenir: ara katman yüklenir, zamanlanmış işler (yedek, bülten…) ilk ziyaretçiyi
//    beklemeden başlar.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const MIGRATIONS = resolve('drizzle');
const KEEP = 3;

/** src/lib/server/env.ts'teki kuralla aynı: varsayılan site.db; yanında önceki adla (ahmet.db) bir veritabanı varsa o. */
function databasePath() {
  const file = process.env.DATABASE_PATH?.trim() || './data/site.db';
  const old = join(dirname(file), 'ahmet.db');
  return basename(file) === 'site.db' && !existsSync(file) && existsSync(old) ? old : file;
}

function prepareDatabase() {
  const file = resolve(databasePath());
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const fresh = !existsSync(file);
  const sqlite = new Database(file);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('busy_timeout = 5000');
    const total = readMigrationFiles({ migrationsFolder: MIGRATIONS }).length;
    let applied = 0;
    try {
      applied = sqlite.prepare('select count(*) as n from __drizzle_migrations').get().n;
    } catch {
      applied = 0;
    }
    if (!fresh && applied > 0 && applied < total) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const copy = join(dir, `gocten-once-${stamp}.db`);
      sqlite.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`);
      console.log(`[start] ${total - applied} pending migrations; a copy was taken first: ${copy}`);
      const old = readdirSync(dir).filter((f) => /^gocten-once-.*\.db$/.test(f)).sort().slice(0, -KEEP);
      for (const f of old) rmSync(join(dir, f), { force: true });
    }
    migrate(drizzle(sqlite), { migrationsFolder: MIGRATIONS });
  } finally {
    sqlite.close();
  }
}

try {
  prepareDatabase();
} catch (err) {
  console.error('[start] the database migration failed; the server is not starting.', err);
  process.exit(1);
}

await import('../dist/server/entry.mjs');

const url = `http://127.0.0.1:${process.env.PORT ?? 4321}/saglik`;
for (let i = 0; i < 40; i++) {
  try {
    if ((await fetch(url)).ok) break;
  } catch {
    // sunucu henüz dinlemiyor
  }
  await new Promise((r) => setTimeout(r, 250));
}
