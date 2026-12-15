import { openDatabase, stampOf } from '@platform/database';
import * as schema from './schema';
import { ensureSiteLocale } from './site-locale';

function open() {
  const handle = openDatabase();
  ensureSiteLocale(handle.sqlite);
  return handle;
}

// Geliştirmede modül yeniden yüklenince ikinci bağlantı açılmasın.
const g = globalThis as { __db?: ReturnType<typeof open> };
const handle = (g.__db ??= open());
export const db = handle.db;
/** Ham bağlantı; yedekleme, kapanış ve önbellek damgası için. */
export const sqlite = handle.sqlite;
export { schema };

/** Veri değiştikçe değişen damga: okuma önbellekleri bununla geçersiz kılınır; yazma yolu bilmek gerekmez. */
export const dataStamp = stampOf(handle.sqlite);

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
