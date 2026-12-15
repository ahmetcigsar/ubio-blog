// Yedeğin biçimi ve sitenin kendi yedek deposu. Sunucuda kendi deposu yoktur: yedek yalnızca ayrı bir S3 bucket'ına gider.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type BetterSqlite from 'better-sqlite3';

export interface BackupFile { key: string; size: number; at: Date | null }
export interface BackupStore {
  put(key: string, body: Uint8Array): Promise<void>;
  list(prefix: string): Promise<BackupFile[]>;
  read(key: string): Promise<{ body: ReadableStream; size: number | null } | null>;
  remove(keys: string[]): Promise<void>;
}

const gzipAsync = promisify(gzip);
export const BACKUP_EXTENSION = 'db.gz';
export const ownBackupStore = (): BackupStore | null => null;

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
