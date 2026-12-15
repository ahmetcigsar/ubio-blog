import { sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

/** Sütun metni içeriyor mu (LIKE gibi, yalnızca a-z'de büyük küçük harf ayırmaz). LIKE yerine bu kullanılır: aranan metindeki
 *  % ve _ özel sayılmaz ve Cloudflare'in LIKE kalıbına koyduğu 50 baytlık sınır aramayı bozmaz. */
export const contains = (column: SQLiteColumn, text: string): SQL => sql`instr(lower(${column}), lower(${text})) > 0`;
