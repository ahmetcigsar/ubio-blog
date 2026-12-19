// Sitenin varsayılan dilini değiştirmek: metinlerin sütunlarla çeviri alanları arasında yer değiştirmesi, saklanan adresler,
// geri dönüş ve yeni kurulum ile var olan kurulumun ayrılması.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { describe, expect, it } from 'vitest';
import { changeSiteLocale, ensureSiteLocale, LOCAL_SETTINGS, movePath, readSiteLocales } from '../src/db/site-locale';

const open = () => {
  const db = new Database(':memory:');
  migrate(drizzle(db), { migrationsFolder: 'drizzle' });
  return db;
};
const set = (db: Database.Database, key: string, value: string) => db.prepare('insert or replace into settings (key, value) values (?, ?)').run(key, value);
const settings = (db: Database.Database) => Object.fromEntries((db.prepare('select key, value from settings').all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
const rows = <T = Record<string, unknown>>(db: Database.Database, sql: string) => db.prepare(sql).all() as T[];

/** Türkçe bir site: çevirisi olan ve olmayan içerikler, ayarlar, sayaçlar ve yönlendirmeler. */
function turkishSite() {
  const db = open();
  set(db, 'siteLocale', 'tr');
  db.prepare("insert into media_items (id, category_id, kind, title, slug, note, overview, i18n, extras) values (1, 1, 'film', 'Yedinci Mühür', 'yedinci-muhur', 'Satranç.', 'Özet.', ?, ?)")
    .run(JSON.stringify({ en: { title: 'The Seventh Seal', note: 'Chess.' } }), JSON.stringify([{ label: 'Ülke', labels: { en: 'Country' }, value: 'İsveç' }, { label: 'Süre', value: '96' }]));
  db.prepare("insert into media_items (id, category_id, kind, title, slug, note) values (2, 1, 'film', 'Ahlat Ağacı', 'ahlat-agaci', 'Yalnızca Türkçe not.')").run();
  db.prepare("insert into links (label, note, i18n, url) values ('Mağaza', 'Baskılar', '{\"en\":{\"label\":\"Shop\",\"url\":\"https://ornek.com/en\"}}', 'https://ornek.com')").run();
  db.prepare("insert into lists (id, slug, title, intro) values (1, 'en-iyiler', 'En iyiler', 'Giriş')").run();
  db.prepare("insert into list_items (list_id, media_id, note, i18n) values (1, 1, 'İlk sıra', '{\"en\":{\"note\":\"First\"}}')").run();
  db.prepare("insert into media_trash (id, title, data) values (9, 'Silinen', ?)").run(JSON.stringify({
    row: { id: 9, title: 'Silinen', note: 'Not', overview: null, i18n: { en: { title: 'Deleted' } }, extras: [] }, lists: [{ listId: 1, mediaId: 9, position: 0, note: 'Liste notu', i18n: {} }],
  }));
  set(db, 'tagline', 'Yazdıklarım');
  set(db, 'tagline.en', 'My writing');
  set(db, 'footer', 'Alt bilgi');
  set(db, 'meta.en', 'Only English');
  set(db, 'name', 'Ada');
  set(db, 'announceUrl', '/yazilar/duyuru');
  set(db, 'menuLinks', JSON.stringify([{ label: 'Kullandıklarım', url: '/kullandiklarim' }, { label: 'Dış', url: 'https://ornek.com' }]));
  const view = db.prepare('insert into page_views (path, day, n) values (?, ?, ?)');
  for (const [p, n] of [['/', 10], ['/en', 4], ['/yazilar/a', 3], ['/en/posts/a', 2], ['/de', 1]] as const) view.run(p, '2026-12-01', n);
  const redirect = db.prepare('insert into redirects (from_path, to_path, manual) values (?, ?, ?)');
  redirect.run('/yazilar/eski', '/yazilar/a', 0);
  redirect.run('/en/posts/old', '/en/posts/a', 0);
  redirect.run('/kampanya', 'https://ornek.com/x', 1);
  return db;
}

describe('varsayılan dili değiştirmek', () => {
  it('metinler sütunlarla çeviri alanı arasında yer değiştirir; çevirisi olmayan kaybolmaz', () => {
    const db = turkishSite();
    changeSiteLocale(db, 'en');
    const [seal, pear] = rows<{ title: string; note: string | null; overview: string | null; i18n: string; extras: string | null }>(db, 'select title, note, overview, i18n, extras from media_items order by id');
    expect(seal).toMatchObject({ title: 'The Seventh Seal', note: 'Chess.', overview: null });
    expect(JSON.parse(seal!.i18n)).toEqual({ tr: { title: 'Yedinci Mühür', note: 'Satranç.', overview: 'Özet.' } });
    expect(JSON.parse(seal!.extras!)).toEqual([{ label: 'Country', labels: { tr: 'Ülke' }, value: 'İsveç' }, { label: 'Süre', labels: { tr: 'Süre' }, value: '96' }]);
    // Çevirisi olmayan kayıt: zorunlu başlık sütunda kalır, not yalnızca Türkçe alanındadır.
    expect(pear).toMatchObject({ title: 'Ahlat Ağacı', note: null });
    expect(JSON.parse(pear!.i18n)).toEqual({ tr: { title: 'Ahlat Ağacı', note: 'Yalnızca Türkçe not.' } });

    const [watching] = rows<{ title: string; slug: string; i18n: string }>(db, 'select title, slug, i18n from categories order by id limit 1');
    expect(JSON.parse(watching!.i18n).tr.slug).toBe('izlediklerim');
    expect(watching!.slug).not.toContain('~');
    // Dile özel adres de yer değiştirir; çevirisi olmayan açıklama eski dilin alanına geçer.
    expect(rows(db, "select label, note, url, i18n from links where kind = 'auto'")).toEqual([{ label: 'Shop', note: null, url: 'https://ornek.com/en', i18n: JSON.stringify({ tr: { label: 'Mağaza', note: 'Baskılar', url: 'https://ornek.com' } }) }]);
    expect(rows(db, 'select note from list_items')).toEqual([{ note: 'First' }]);
    const trash = JSON.parse(rows<{ data: string }>(db, 'select data from media_trash')[0]!.data);
    expect(trash.row).toMatchObject({ title: 'Deleted', note: null, i18n: { tr: { title: 'Silinen', note: 'Not' } } });
    expect(trash.lists[0]).toMatchObject({ note: null, i18n: { tr: { note: 'Liste notu' } }, listId: 1 });
  });

  it('dile bağlı ayarlar, sayaçlar ve yönlendirme hedefleri yeni adreslere geçer', () => {
    const db = turkishSite();
    changeSiteLocale(db, 'en');
    const s = settings(db);
    expect(s).toMatchObject({ siteLocale: 'en', formerLocales: 'tr', tagline: 'My writing', 'tagline.tr': 'Yazdıklarım', 'footer.tr': 'Alt bilgi', meta: 'Only English', name: 'Ada', announceUrl: '/tr/yazilar/duyuru' });
    expect(s.footer).toBeUndefined();
    expect(s['tagline.en']).toBeUndefined();
    expect(JSON.parse(s.menuLinks!)).toEqual([{ label: 'Kullandıklarım', url: '/tr/kullandiklarim' }, { label: 'Dış', url: 'https://ornek.com' }]);
    expect(rows(db, 'select path, n from page_views order by path')).toEqual([{ path: '/', n: 4 }, { path: '/posts/a', n: 2 }, { path: '/tr', n: 10 }, { path: '/tr/de', n: 1 }, { path: '/tr/yazilar/a', n: 3 }]);
    expect(rows(db, 'select from_path as f, to_path as t from redirects order by from_path')).toEqual([
      { f: '/en/posts/old', t: '/posts/a' }, { f: '/kampanya', t: 'https://ornek.com/x' }, { f: '/yazilar/eski', t: '/tr/yazilar/a' },
    ]);
    expect(rows(db, 'select code, position, enabled from languages order by position limit 2')).toEqual([{ code: 'en', position: 0, enabled: 1 }, { code: 'tr', position: 1, enabled: 1 }]);
  });

  it('geri dönünce site eski hâline gelir', () => {
    const db = turkishSite();
    const snapshot = () => ({
      media: rows(db, 'select id, title, note, overview from media_items order by id'), categories: rows(db, 'select title, slug, intro, creator_label from categories order by id'), links: rows(db, 'select label, note, url from links order by id'),
      lists: rows(db, 'select title, intro from lists'), items: rows(db, 'select note from list_items'), views: rows(db, 'select path, day, n from page_views order by path'), redirects: rows(db, 'select from_path, to_path from redirects order by from_path'),
      settings: Object.fromEntries(Object.entries(settings(db)).filter(([k]) => k !== 'formerLocales')), trash: rows<{ title: string }>(db, 'select title from media_trash'),
    });
    const before = snapshot();
    changeSiteLocale(db, 'en');
    changeSiteLocale(db, 'tr');
    expect(snapshot()).toEqual(before);
    expect(readSiteLocales(db)).toEqual({ current: 'tr', former: ['en'] });
  });

  it('kategori adresleri iki dilde çapraz aynı olsa da çakışmaz; kayıtlı olmayan dil reddedilir', () => {
    const db = turkishSite();
    db.prepare("update categories set slug = 'bir', i18n = '{\"en\":{\"slug\":\"iki\"}}' where id = 1").run();
    db.prepare("update categories set slug = 'iki', i18n = '{\"en\":{\"slug\":\"bir\"}}' where id = 2").run();
    changeSiteLocale(db, 'en');
    expect(rows(db, 'select slug from categories where id in (1, 2) order by id')).toEqual([{ slug: 'iki' }, { slug: 'bir' }]);
    expect(() => changeSiteLocale(db, 'fr')).toThrow(/kayıtlı değil/);
    expect(readSiteLocales(db).current).toBe('en');
  });

  it('çevirisi olmayan zorunlu alan sitede göründüğü gibi İngilizceden dolar', () => {
    const db = turkishSite();
    changeSiteLocale(db, 'ja');
    const [c] = rows<{ title: string; slug: string; i18n: string }>(db, 'select title, slug, i18n from categories order by id limit 1');
    expect(c).toMatchObject({ title: '観たもの', slug: 'watched' });
    expect(JSON.parse(c!.i18n).tr).toMatchObject({ title: 'İzlediklerim', slug: 'izlediklerim' });
    expect(rows(db, 'select title from media_items order by id')).toEqual([{ title: 'The Seventh Seal' }, { title: 'Ahlat Ağacı' }]);
    expect(rows(db, "select enabled from languages where code = 'ja'")).toEqual([{ enabled: 1 }]);
  });

  it('adres çevirisi yalnızca ön eki değiştirir', () => {
    const move = (p: string) => movePath(p, 'tr', 'en', ['tr', 'en', 'de']);
    expect(['/', '/?x=1', '/yazilar#a', '/en', '/en?x=1', '/en/posts/a', '/de/beitraege', '/rss.xml', '/kayitlar.xml'].map(move))
      .toEqual(['/tr', '/tr?x=1', '/tr/yazilar#a', '/', '/?x=1', '/posts/a', '/de/beitraege', '/tr/rss.xml', '/tr/kayitlar.xml']);
    for (const p of ['/robots.txt', '/sitemap.xml', '/og/index.png', '/media/x.webp', '/admin/posts', 'https://x.com/a', '//x.com', '']) expect(move(p)).toBe(p);
  });
});

describe('yeni ve var olan kurulum', () => {
  it('boş veritabanı İngilizce açılır: başlangıç kategorileri İngilizce, Türkçe kapalı', () => {
    const db = open();
    expect(settings(db).siteLocale).toBeUndefined();
    ensureSiteLocale(db);
    expect(readSiteLocales(db)).toEqual({ current: 'en', former: [] });
    expect(JSON.parse(settings(db).setup!)).toEqual({ done: 0 });
    expect(rows(db, 'select code from languages where enabled = 1')).toEqual([{ code: 'en' }]);
    const cats = rows<{ title: string; slug: string; i18n: string }>(db, 'select title, slug, i18n from categories order by id');
    expect(cats.length).toBeGreaterThan(0);
    for (const c of cats) expect(c.title + c.slug).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(cats[0]!.i18n).tr.slug).toBe('izlediklerim');
    // İkinci açılışta bir şey değişmez.
    const before = rows(db, 'select * from categories');
    ensureSiteLocale(db);
    expect(rows(db, 'select * from categories')).toEqual(before);
  });

  it('içeriği olan eski kurulum göçte Türkçe olarak işaretlenir', () => {
    const sql = readFileSync('drizzle/0029_site_dili.sql', 'utf8');
    for (const seed of ["insert into settings (key, value) values ('name', 'Ada')", "insert into posts (status) values ('draft')", "insert into audit_log (action) values ('giris')"]) {
      const db = open();
      db.prepare(seed).run();
      db.exec(sql);
      expect(settings(db).siteLocale, seed).toBe('tr');
      ensureSiteLocale(db);
      expect(readSiteLocales(db).current).toBe('tr');
      // Var olan kurulum sihirbazı görmez.
      expect(settings(db).setup, seed).toBeUndefined();
      expect(rows(db, 'select slug from categories order by id limit 1')).toEqual([{ slug: 'izlediklerim' }]);
    }
  });
});

it('dile bağlı her ayar yer değiştirenler listesindedir', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.(ts|tsx|astro)$/.test(f) ? [join(d, f)] : []));
  const used = new Set<string>();
  for (const f of walk('src')) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/settingKey\('(\w+)'|localSetting\([^,]+(?:\(\))?, '(\w+)'/g)) used.add((m[1] ?? m[2])!);
    // Site kimliği (siteIdentity) ayarları kısa bir yardımcıyla okur.
    if (f.endsWith('server/content.ts')) for (const m of src.matchAll(/\bpick\('(\w+)'\)/g)) used.add(m[1]!);
  }
  expect(used.size).toBeGreaterThan(8);
  expect([...used].filter((k) => !(LOCAL_SETTINGS as readonly string[]).includes(k))).toEqual([]);
});
