// Uçtan uca testlerin örnek içeriği (ham SQL; göçleri uygulamak için drizzle'ın migrator'ı kullanılır).
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

const sqlite = new Database(process.env.DATABASE_PATH!);
sqlite.pragma('journal_mode = WAL');
migrate(drizzle(sqlite), { migrationsFolder: 'drizzle' });

const now = Math.floor(Date.now() / 1000);
const post = (slug: string, title: string, extra: { noindex?: boolean; socialTitle?: string } = {}) => {
  const id = sqlite.prepare("insert into posts (status, published_at, seo_noindex, created_at, updated_at) values ('published', ?, ?, ?, ?)").run(now - 86400, extra.noindex ? 1 : 0, now, now).lastInsertRowid;
  sqlite.prepare("insert into post_translations (post_id, locale, title, slug, body, tags, social_title) values (?, 'tr', ?, ?, 'Metin.', '[]', ?)").run(id, title, slug, extra.socialTitle ?? null);
};
post('gorunen', 'Görünen yazı', { socialTitle: 'Paylaşım başlığı' });
post('gizli', 'Gizli yazı', { noindex: true });

const redirect = (from: string, to: string, code: number) => sqlite.prepare('insert into redirects (from_path, to_path, code, manual) values (?, ?, ?, 1)').run(from, to, code);
redirect('/eski', '/yazilar/gorunen', 301);
redirect('/gecici', '/yazilar', 302);
redirect('/kaldirildi', '', 410);
redirect('/arsiv/*', '/yazilar/*', 301);

sqlite.prepare("insert into settings (key, value) values ('seoPages', ?)").run(JSON.stringify({ contact: { title: { tr: 'Bana yazın' }, description: { tr: 'Özel açıklama.' } } }));
sqlite.close();
