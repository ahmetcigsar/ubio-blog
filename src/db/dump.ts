// Veritabanının taşınabilir kopyası (.jsonl.gz): satır satır JSON. Cloudflare'de veritabanı dosyası alınamadığı için yedek bu
// biçimdedir; iki hedef arasında geçişte de kullanılır (scripts/database.mjs). SQL metni yerine JSON: uzun yazılar
// Cloudflare'in sorgu uzunluğu sınırını (100 KB) aşardı, burada değerler bağlanarak eklenir.
import { gunzipSync, gzipSync } from 'node:zlib';

/** better-sqlite3 ile Cloudflare karşılığının (platform/cloudflare/sqlite) ortak, burada kullanılan kısmı. */
interface Sqlite {
  prepare(sql: string): { raw(): { all(...args: unknown[]): unknown }; all(...args: unknown[]): unknown[]; run(...args: unknown[]): unknown };
  exec(sql: string): unknown;
  transaction<R>(fn: () => R): () => R;
}

const FORMAT = 'site-database';
const CHUNK = 1 << 20;
/** Çalışma ortamının kendi tabloları. */
const OWN = /^(sqlite_|_cf_|__miniflare)/;
const id = (name: string) => `"${name.replaceAll('"', '""')}"`;

const encode = (v: unknown) => (ArrayBuffer.isView(v) ? { base64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') } : v);
const decode = (v: unknown) => (v && typeof v === 'object' ? Buffer.from((v as { base64: string }).base64, 'base64') : v);

/** Tek seferde (araya yazma giremeden) alınan sıkıştırılmış kopya. Metin parça parça sıkıştırılır: bellekte bütünü durmaz. */
export function dumpDatabase(db: Sqlite): Buffer {
  const parts: Buffer[] = [];
  let text = '';
  const flush = () => {
    if (text) parts.push(gzipSync(text));
    text = '';
  };
  const line = (v: unknown) => {
    text += JSON.stringify(v) + '\n';
    if (text.length > CHUNK) flush();
  };

  const objects = (db.prepare("select type, name, sql from sqlite_master where sql is not null order by type = 'table' desc, rowid").all() as { type: string; name: string; sql: string }[]).filter((o) => !OWN.test(o.name));
  line({ format: FORMAT, version: 1 });
  for (const o of objects) if (o.type === 'table') line({ create: o.sql });
  for (const o of objects) {
    if (o.type !== 'table') continue;
    const columns = (db.prepare(`select name from pragma_table_info('${o.name.replaceAll("'", "''")}')`).all() as { name: string }[]).map((c) => c.name);
    line({ table: o.name, columns });
    const page = db.prepare(`select rowid, ${columns.map(id).join(', ')} from ${id(o.name)} where rowid > ? order by rowid limit 200`).raw();
    for (let last: unknown = Number.MIN_SAFE_INTEGER; ; ) {
      const rows = page.all(last) as unknown[][];
      for (const r of rows) line(r.slice(1).map(encode));
      if (rows.length < 200) break;
      last = rows.at(-1)![0];
    }
  }
  // Silinmiş kayıtların numaraları yeniden kullanılmasın.
  if ((db.prepare("select name from sqlite_master where name = 'sqlite_sequence'").all()).length) line({ sequence: db.prepare('select name, seq from sqlite_sequence').all() });
  // Dizin ve tetikleyiciler satırlardan sonra kurulur.
  for (const o of objects) if (o.type !== 'table') line({ create: o.sql });
  line({ end: true });
  flush();
  return Buffer.concat(parts);
}

/** Kopyayı boş bir veritabanına yükler; yarıda kalırsa hiçbir şey yazılmamış olur. */
export function loadDatabase(db: Sqlite, data: Uint8Array) {
  const text = gunzipSync(data);
  db.transaction(() => load(db, text))();
}

/** Kopya okunabiliyor ve tam mı (hiçbir yere yüklenmeden); değilse hata. Satır sayısını döndürür. */
export function checkDump(data: Uint8Array) {
  const text = gunzipSync(data);
  let rows = 0;
  let last = '';
  for (let at = 0; at < text.length; ) {
    let end = text.indexOf(10, at);
    if (end < 0) end = text.length;
    last = text.toString('utf8', at, end);
    const v = JSON.parse(last);
    if (!at && (v.format !== FORMAT || v.version !== 1)) throw new Error('This file is not a database backup that can be restored.');
    if (Array.isArray(v)) rows++;
    at = end + 1;
  }
  if (last !== '{"end":true}') throw new Error('The backup file is incomplete.');
  return rows;
}

/** Çalışan veritabanının içeriğini kopyanınkiyle değiştirir (panelden geri yükleme). `check` yükleme bitince, işlem
 *  kapanmadan çağrılır: hata verirse eski içerik aynen kalır. */
export function replaceDatabase(db: Sqlite, data: Uint8Array, check: () => void) {
  const text = gunzipSync(data);
  db.transaction(() => {
    db.exec('pragma defer_foreign_keys = on');
    const tables = new Set((db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((t) => t.name).filter((n) => !OWN.test(n)));
    // Başka tablonun gösterdiği tablo sonra silinir (gösteren önce gider).
    while (tables.size) {
      const used = new Set([...tables].flatMap((t) => (db.prepare(`select "table" as name from pragma_foreign_key_list('${t.replaceAll("'", "''")}')`).all() as { name: string }[]).map((r) => r.name).filter((n) => n !== t)));
      const free = [...tables].filter((t) => !used.has(t));
      for (const t of free.length ? free : tables) {
        db.exec(`drop table ${id(t)}`);
        tables.delete(t);
      }
    }
    load(db, text);
    check();
  })();
}

function load(db: Sqlite, text: Buffer) {
  db.exec('pragma defer_foreign_keys = on');
  let insert: ReturnType<Sqlite['prepare']> | null = null;
  let started = false;
  let ended = false;
  for (let at = 0; at < text.length; ) {
    let end = text.indexOf(10, at);
    if (end < 0) end = text.length;
    const v = JSON.parse(text.toString('utf8', at, end));
    at = end + 1;
    if (!started) {
      if (v.format !== FORMAT || v.version !== 1) throw new Error('This file is not a database backup that can be restored.');
      started = true;
    } else if (Array.isArray(v)) insert!.run(...v.map(decode));
    else if (v.create) db.exec(creates(v.create));
    else if (v.table) insert = db.prepare(`insert into ${id(v.table)} (${v.columns.map(id).join(', ')}) values (${v.columns.map(() => '?').join(', ')})`);
    else if (v.sequence) {
      db.exec('delete from sqlite_sequence');
      const add = db.prepare('insert into sqlite_sequence (name, seq) values (?, ?)');
      for (const s of v.sequence) if (!OWN.test(s.name)) add.run(s.name, s.seq);
    } else if (v.end) ended = true;
  }
  if (!ended) throw new Error('The backup file is incomplete.');
}

/** Kopyadaki bir `create` satırı yalnızca tek bir tablo ya da dizin kurabilir. Yazılımın kendisi başka bir şey kurmaz;
 *  tetikleyici, görünüm ya da araya eklenmiş ikinci bir komut (ATTACH gibi) ise geri yüklemede korunan tabloları
 *  (giriş yöntemleri, oturumlar, giriş ayarları) yeniden yazılırken değiştirebilirdi. */
export function creates(sql: unknown): string {
  if (typeof sql !== 'string' || !/^\s*create\s+(?:table|(?:unique\s+)?index)\s/i.test(sql) || !oneStatement(sql)) throw new Error('The backup file contains a statement that cannot be restored.');
  return sql;
}

/** Tırnak ve yorumların dışında `;` yoksa (ya da yalnızca sonda varsa) metin tek komuttur. */
function oneStatement(sql: string) {
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    const close = c === "'" || c === '"' || c === '`' ? c : c === '[' ? ']' : '';
    if (close) {
      // İkiye katlanmış tırnak ('it''s') kapanıp yeniden açılır; sonuç aynıdır.
      const end = sql.indexOf(close, i + 1);
      if (end < 0) return false;
      i = end;
    } else if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      if (end < 0) return true;
      i = end;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if (c === ';') return /^[\s;]*$/.test(sql.slice(i + 1));
  }
  return true;
}
