// Uçtan uca testlerin örnek içeriği (ham SQL; göçleri uygulamak için drizzle'ın migrator'ı kullanılır).
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

const sqlite = new Database(process.env.DATABASE_PATH!);
sqlite.pragma('journal_mode = WAL');
migrate(drizzle(sqlite), { migrationsFolder: 'drizzle' });
// Örnek içerik Türkçedir: varsayılan dili Türkçe olan var olan bir kurulum (yeni kurulum: fresh-install.test.ts).
sqlite.prepare("insert into settings (key, value) values ('siteLocale', 'tr')").run();

const now = Math.floor(Date.now() / 1000);
const post = (slug: string, title: string, extra: { noindex?: boolean; socialTitle?: string; body?: string } = {}) => {
  const id = sqlite.prepare("insert into posts (status, published_at, seo_noindex, created_at, updated_at) values ('published', ?, ?, ?, ?)").run(now - 86400, extra.noindex ? 1 : 0, now, now).lastInsertRowid;
  sqlite.prepare("insert into post_translations (post_id, locale, title, slug, body, tags, social_title) values (?, 'tr', ?, ?, ?, '[]', ?)").run(id, title, slug, extra.body ?? 'Metin.', extra.socialTitle ?? null);
  return Number(id);
};
const gorunen = post('gorunen', 'Görünen yazı', { socialTitle: 'Paylaşım başlığı' });
post('gizli', 'Gizli yazı', { noindex: true });
post('baglantili', 'Bağlantılı yazı', { body: 'Bkz. [eski adres](/eski).' });

// Yazı kategorisi: görünen yazı "Teknoloji"de.
const teknoloji = sqlite.prepare("insert into post_categories (position, title, slug, intro, i18n, seo, created_at) values (0, 'Teknoloji', 'teknoloji', 'Bilgisayarlar ve yazılım.', '{}', '{}', ?)").run(now).lastInsertRowid;
sqlite.prepare('update posts set category_id = ? where id = ?').run(teknoloji, gorunen);

// Site → Yorumlar: daha önce yorumu onaylanmış bir okur (güvenilen yorumcu testi için).
sqlite.prepare("insert into comments (post_id, name, email, body, locale, status, created_at) values (?, 'Dost', 'dost@ornek.com', 'İlk yorum.', 'tr', 'approved', ?)").run(gorunen, now - 3600);

// Bağlantısız kayıt adı testi için bir film kaydı (kategoriler göçlerle gelir; 1: İzlediklerim).
sqlite.prepare("insert into media_items (category_id, kind, title, slug, status, consumed_at) values (1, 'film', 'Stalker', 'stalker-1979', 'done', ?)").run(now - 7200);

const redirect = (from: string, to: string, code: number) => sqlite.prepare('insert into redirects (from_path, to_path, code, manual) values (?, ?, ?, 1)').run(from, to, code);
redirect('/eski', '/yazilar/gorunen', 301);
redirect('/gecici', '/yazilar', 302);
redirect('/kaldirildi', '', 410);
redirect('/arsiv/*', '/yazilar/*', 301);

sqlite.prepare("insert into settings (key, value) values ('seoPages', ?)").run(JSON.stringify({ contact: { title: { tr: 'Bana yazın' }, description: { tr: 'Özel açıklama.' } } }));
// Yönetim testleri için oturum: çerezdeki belirtecin SHA-256 özeti saklanır (bkz. lib/server/auth).
const token = process.env.E2E_SESSION_TOKEN!;
sqlite.prepare('insert into sessions (token_hash, user_agent, expires_at) values (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), 'e2e', now + 86400);
sqlite.close();
