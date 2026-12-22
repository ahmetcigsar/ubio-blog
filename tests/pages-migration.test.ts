// 0047: `pages` tablosundaki eski serbest sayfalar kendi tablolarına taşınır; adres, metin, tarih ve SEO alanları korunur.
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';

const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { idx: number; tag: string }[] };

it('eski serbest sayfalar yeni tablolara taşınır, sabit sayfalar kalır', () => {
  const db = new Database(':memory:');
  const run = (tag: string) => readFileSync(`drizzle/${tag}.sql`, 'utf8').split('--> statement-breakpoint').forEach((s) => s.replace(/^\s*--.*$/gm, '').trim() && db.exec(s));
  for (const e of journal.entries) if (e.idx < 47) run(e.tag);
  const add = db.prepare('insert into pages (key, locale, title, body, updated_at) values (?, ?, ?, ?, ?)');
  add.run('about', 'tr', 'Hakkımda', 'Ben.', 100);
  add.run('sayfa:araclar', 'tr', 'Araçlar', 'Metin', 200);
  add.run('sayfa:araclar', 'en', 'Tools', 'Text', 300);
  db.prepare("insert or replace into settings (key, value) values ('seoPages', ?)").run(JSON.stringify({ about: { title: { tr: 'Ben' } }, 'sayfa:araclar': { title: { tr: 'Arama başlığı' }, noindex: true } }));
  run(journal.entries.find((e) => e.idx === 47)!.tag);
  const [page] = db.prepare('select * from site_pages').all() as Record<string, unknown>[];
  expect(page).toMatchObject({ status: 'published', published_at: 200, updated_at: 300, seo_noindex: 1, preview_token: null });
  expect(db.prepare('select locale, slug, title, body, seo_title, content_updated_at from site_page_translations where page_id = ? order by locale').all(page!.id)).toEqual([
    { locale: 'en', slug: 'araclar', title: 'Tools', body: 'Text', seo_title: null, content_updated_at: 300 },
    { locale: 'tr', slug: 'araclar', title: 'Araçlar', body: 'Metin', seo_title: 'Arama başlığı', content_updated_at: 200 },
  ]);
  expect(db.prepare('select key from pages').all()).toEqual([{ key: 'about' }]);
  expect(JSON.parse((db.prepare("select value from settings where key = 'seoPages'").get() as { value: string }).value)).toEqual({ about: { title: { tr: 'Ben' } } });
  db.close();
});
