// Yedek gerçekten geri yüklenebiliyor mu: anlık kopya açılır, bütünlük denetimi geçer ve içerik aynıdır.
import Database from 'better-sqlite3';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { snapshot } from '../src/lib/server/backup';

describe('veritabanı yedeği', () => {
  it('sıkıştırılmış kopya açılır, bütünlük denetimini geçer ve aynı satırları taşır', async () => {
    const id = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date() }).returning({ id: schema.posts.id }).get().id;
    db.insert(schema.postTranslations).values({ postId: id, locale: 'tr', title: 'Yedekte görünen yazı', slug: 'yedek-yazi', body: 'Metin.', tags: [] }).run();
    db.insert(schema.settings).values({ key: 'yedek-deneme', value: 'evet' }).run();

    const file = join(tmpdir(), `ubio-blog-geri-yukleme-${process.pid}-${Date.now()}.db`);
    writeFileSync(file, gunzipSync(await snapshot()));
    const copy = new Database(file, { readonly: true });
    try {
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
      const count = (table: string, d: { prepare: (s: string) => { get: () => unknown } }) => (d.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
      for (const table of ['posts', 'post_translations', 'settings', '__drizzle_migrations']) {
        expect(count(table, copy)).toBe(count(table, (db as unknown as { $client: Database.Database }).$client));
      }
      expect((copy.prepare("select title from post_translations where slug = 'yedek-yazi'").get() as { title: string }).title).toBe('Yedekte görünen yazı');
    } finally {
      copy.close();
      rmSync(file, { force: true });
    }
  });
});
