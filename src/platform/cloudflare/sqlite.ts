// Durable Object SQLite'ı, better-sqlite3'ün projede kullanılan arayüzüyle. Drizzle'ın aynı sürücüsü ve ham sorgular
// iki ortamda da değişmeden çalışır.
import { site } from './context';

type Value = ArrayBuffer | string | number | null;
/** Sorgu başına en çok bağlanabilen değer. */
const MAX_PARAMS = 100;

let writes = 0;
/** Her yazmada artar (bkz. database → stampOf). */
export const writeCount = () => writes;

const bind = (v: unknown): Value => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return Number(v);
  if (typeof v === 'bigint') return Number(v);
  if (ArrayBuffer.isView(v)) return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer;
  return v as Value;
};
const read = (v: unknown) => (v instanceof ArrayBuffer ? Buffer.from(v) : v);

/** Soru işaretlerini değiştirir; tırnak içindekilere dokunmaz. */
const eachMark = (sql: string, fn: (i: number) => string) => {
  let i = 0;
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\?/g, (m) => (m === '?' ? fn(i++) : m));
};

class Statement {
  private arrays = false;
  constructor(private readonly text: string) {}

  /** Satırlar nesne yerine dizi olarak döner. */
  raw() {
    this.arrays = true;
    return this;
  }

  private run_(args: unknown[]) {
    let sql = this.text;
    let values = args;
    const named = args.length === 1 ? args[0] : null;
    if (named && typeof named === 'object' && !ArrayBuffer.isView(named) && !Array.isArray(named)) {
      values = [];
      sql = sql.replace(/@(\w+)/g, (_, k: string) => (values.push((named as Record<string, unknown>)[k]), '?'));
    }
    let params = values.map(bind);
    if (params.length > MAX_PARAMS) {
      // Fazla değer tek bir JSON dizisinde taşınır.
      if (params.some((p) => p instanceof ArrayBuffer)) throw new Error('Binary values cannot be used in a query with more than 100 values.');
      sql = eachMark(sql, (i) => `json_extract(?1, '$[${i}]')`);
      params = [JSON.stringify(params)];
    }
    return site().ctx.storage.sql.exec(sql, ...params);
  }

  all(...args: unknown[]): unknown[] {
    const cursor = this.run_(args);
    const rows = this.arrays
      ? [...cursor.raw()].map((r) => r.map(read))
      : cursor.toArray().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, read(v)])));
    if (cursor.rowsWritten) writes++;
    return rows;
  }
  get(...args: unknown[]) {
    return this.all(...args)[0];
  }
  run(...args: unknown[]) {
    this.run_(args).toArray();
    writes++;
    return site().ctx.storage.sql.exec('select changes() as changes, last_insert_rowid() as lastInsertRowid').one() as { changes: number; lastInsertRowid: number };
  }
}

export default class Database {
  prepare(text: string) {
    return new Statement(text);
  }
  exec(text: string) {
    site().ctx.storage.sql.exec(text).toArray();
    writes++;
    return this;
  }
  transaction<A extends unknown[], R>(fn: (...args: A) => R) {
    const run = (...args: A) => site().ctx.storage.transactionSync(() => fn(...args));
    return Object.assign(run, { deferred: run, immediate: run, exclusive: run });
  }
  pragma(): never {
    throw new Error('PRAGMA is not available on Cloudflare.');
  }
  serialize(): never {
    throw new Error('A database file cannot be produced on Cloudflare.');
  }
  close() {}
}
