// Yedeğin biçimi ve sitenin kendi yedek deposu: sunucuda veritabanının yanındaki `backups` klasörü. Aynı diskte durduğu
// için sunucunun kaybına karşı korumaz; bu yüzden kendiliğinden açılmaz (bkz. lib/server/backup).
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { gunzipSync, gzip } from 'node:zlib';
import BetterSqlite from 'better-sqlite3';
import { dumpDatabase } from '../../db/dump';
import { env } from '../../lib/server/env';

export interface BackupFile { key: string; size: number; at: Date | null }
export interface BackupStore {
  put(key: string, body: Uint8Array): Promise<void>;
  list(prefix: string): Promise<BackupFile[]>;
  read(key: string): Promise<{ body: ReadableStream; size: number | null } | null>;
  remove(keys: string[]): Promise<void>;
}

const gzipAsync = promisify(gzip);
export const BACKUP_EXTENSION = 'db.gz';
/** Kendi deposu, başka bir yer seçilmemişse kullanılsın mı. */
export const OWN_BACKUPS_BY_DEFAULT = false;
export const ownBackupsLocation = (): string | null => join(dirname(resolve(env.databasePath)), 'backups');

export function ownBackupStore(): BackupStore | null {
  const dir = ownBackupsLocation()!;
  // Anahtarın öneki (veritabani/) klasörde kullanılmaz.
  const fileOf = (key: string) => join(dir, basename(key));
  return {
    async put(key, body) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // Yarım kalan yazma yedek gibi görünmesin.
      const tmp = `${fileOf(key)}.tmp`;
      await writeFile(tmp, body, { mode: 0o600 });
      await rename(tmp, fileOf(key));
    },
    async list(prefix) {
      const names = await readdir(dir).catch(() => [] as string[]);
      return Promise.all(names.filter((n) => !n.endsWith('.tmp')).map(async (n) => {
        const st = await stat(join(dir, n));
        return { key: prefix + n, size: st.size, at: st.mtime };
      }));
    },
    async read(key) {
      const st = await stat(fileOf(key)).catch(() => null);
      return st ? { body: Readable.toWeb(createReadStream(fileOf(key))) as unknown as ReadableStream, size: st.size } : null;
    },
    remove: async (keys) => void (await Promise.all(keys.map((k) => rm(fileOf(k), { force: true })))),
  };
}

/** Yedek dosyasını taşınabilir biçime çevirir: SQLite dosyası (sıkıştırılmış ya da değil) ve .jsonl.gz tanınır. */
export function toPortable(data: Uint8Array): Uint8Array {
  const raw = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : Buffer.from(data);
  if (raw.toString('latin1', 0, 15) !== 'SQLite format 3') return data;
  // WAL kipindeki dosya tek başına bellekte açılamaz (bkz. snapshotOf).
  raw[18] = raw[19] = 1;
  const copy = new BetterSqlite(raw);
  try {
    if (copy.pragma('quick_check(1)', { simple: true }) !== 'ok') throw new Error('The database file is damaged.');
    return dumpDatabase(copy);
  } finally {
    copy.close();
  }
}

/** Veritabanının sıkıştırılmış, tek başına açılabilen tutarlı kopyası. Sıkıştırma iş parçacığı havuzunda yapılır:
 *  büyük veritabanında sunucu yanıt vermeye devam eder. */
export async function snapshotOf(sqlite: BetterSqlite.Database): Promise<Uint8Array> {
  const image = sqlite.serialize();
  // Canlı veritabanı WAL kipinde çalışır; kopya ise tek başına duran bir dosyadır.
  // Başlıktaki biçim sürümü baytları (18-19) 1 yapılarak kopya klasik kipte açılır hale getirilir.
  image[18] = 1;
  image[19] = 1;
  return gzipAsync(image, { level: 9 });
}
