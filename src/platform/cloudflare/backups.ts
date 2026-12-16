// Yedek: veritabanı dosyası alınamadığından taşınabilir kopya (bkz. db/dump), herkese kapalı ayrı bir R2 bucket'ına (BACKUPS).
import { gunzipSync } from 'node:zlib';
import type BetterSqlite from 'better-sqlite3';
import { dumpDatabase, loadDatabase } from '../../db/dump';
import { site } from './context';
import Database from './sqlite';

export interface BackupFile { key: string; size: number; at: Date | null }
export interface BackupStore {
  put(key: string, body: Uint8Array): Promise<void>;
  list(prefix: string): Promise<BackupFile[]>;
  read(key: string): Promise<{ body: ReadableStream; size: number | null } | null>;
  remove(keys: string[]): Promise<void>;
}

export const BACKUP_EXTENSION = 'jsonl.gz';
export const snapshotOf = async (sqlite: BetterSqlite.Database): Promise<Uint8Array> => dumpDatabase(sqlite as never);

export const OWN_BACKUPS_BY_DEFAULT = true;
export const ownBackupsLocation = (): string | null => null;

/** Yedek dosyasını taşınabilir biçime çevirir. SQLite dosyası burada açılamaz. */
export function toPortable(data: Uint8Array): Uint8Array {
  const raw = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : Buffer.from(data);
  if (raw.toString('latin1', 0, 15) === 'SQLite format 3') throw new Error('A database file cannot be loaded on Cloudflare; convert it with scripts/database.mjs first.');
  return data;
}

export function ownBackupStore(): BackupStore | null {
  const bucket = site().env.BACKUPS;
  if (!bucket) return null;
  return {
    put: async (key, body) => void (await bucket.put(key, body, { httpMetadata: { contentType: 'application/gzip' } })),
    async list(prefix) {
      const out: BackupFile[] = [];
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, cursor });
        out.push(...page.objects.map((o) => ({ key: o.key, size: o.size, at: o.uploaded })));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return out;
    },
    async read(key) {
      const o = await bucket.get(key);
      return o ? { body: o.body, size: o.size } : null;
    },
    remove: (keys) => bucket.delete(keys),
  };
}

const RESTORE_KEY = 'restore.jsonl.gz';
/** Veritabanı hiç kurulmamışsa ve yedek bucket'ında geri yüklenecek bir kopya varsa site onunla açılır. Yüklenemezse hata
 *  verilir: site boş veritabanıyla sessizce açılmaz. */
export async function restoreIfEmpty() {
  const db = new Database();
  if (db.prepare("select name from sqlite_master where name = '__drizzle_migrations'").get()) return;
  const file = await site().env.BACKUPS?.get(RESTORE_KEY);
  if (!file) return;
  loadDatabase(db, new Uint8Array(await file.arrayBuffer()));
  console.log(`[restore] the database was restored from ${RESTORE_KEY}.`);
}
