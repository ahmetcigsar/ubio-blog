// Taşınabilir yedek: yüklenen kopya kaynakla aynıdır; eksik dosya hiçbir şey yazmaz.
import './setup';
import Database from 'better-sqlite3';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { db, schema, sqlite } from '../src/db';
import { dumpDatabase, loadDatabase } from '../src/db/dump';

const tables = (d: Database.Database) => (d.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all() as { name: string }[]).map((t) => t.name);
const everything = (d: Database.Database) => ({
  schema: d.prepare("select type, name, sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by type, name").all(),
  rows: Object.fromEntries(tables(d).map((t) => [t, d.prepare(`select rowid, * from "${t}" order by rowid`).all()])),
  sequence: d.prepare('select name, seq from sqlite_sequence order by name').all(),
});

describe('taşınabilir yedek', () => {
  it('bütün tablolar, dizinler, satırlar ve sayaçlar aynen döner', () => {
    const add = (title: string, body: string) => {
      const { id } = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date() }).returning({ id: schema.posts.id }).get();
      db.insert(schema.postTranslations).values({ postId: id, locale: 'tr', title, slug: `y-${id}`, body, tags: ['a'] }).run();
      return id;
    };
    add("Tırnak ' \" ve satır\nsonu", 'x'.repeat(300_000));
    for (let i = 0; i < 450; i++) add(`Yazı ${i} 日本語`, 'metin');
    const gone = add('silinecek', 'x');
    sqlite.prepare('delete from post_translations where post_id = ?').run(gone);
    sqlite.prepare('delete from posts where id = ?').run(gone);

    const copy = new Database(':memory:');
    loadDatabase(copy, dumpDatabase(sqlite));
    const now = everything(copy);
    const before = everything(sqlite);
    expect(now.schema).toEqual(before.schema);
    expect(now.sequence).toEqual(before.sequence);
    // Satır numarası yalnızca sayısal anahtarlı tablolarda anlamlıdır.
    const plain = (rows: unknown[]) => rows.map((r) => JSON.stringify({ ...(r as object), rowid: 0 })).sort();
    for (const t of tables(sqlite)) expect(plain(now.rows[t]!), t).toEqual(plain(before.rows[t]!));
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(copy.pragma('foreign_key_check')).toEqual([]);
  });

  it('yarım ya da yabancı dosya hata verir ve boş veritabanı boş kalır', () => {
    const lines = gunzipSync(dumpDatabase(sqlite)).toString().split('\n');
    for (const bad of [lines.slice(0, -5).join('\n'), '{"format":"baska"}']) {
      const copy = new Database(':memory:');
      expect(() => loadDatabase(copy, gzipSync(bad))).toThrow();
      expect(tables(copy)).toEqual([]);
    }
  });
});
