// Testler gerçek veritabanına dokunmaz: her test dosyası geçici bir SQLite dosyası açar; göçler burada uygulanır.
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll } from 'vitest';
import { setPanelText } from '../src/lib/pt';
import panelTr from '../src/panel-text/tr.json';

const file = join(tmpdir(), `ahmet-bio-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DATABASE_PATH = file;
process.env.APP_SECRET ??= 'test-secret';
// Görseller de geçici bir klasöre yazılır (geliştirme klasörüne dokunulmaz).
const media = `${file}-media`;
process.env.MEDIA_DIR = media;
// Testler geliştiricinin .env dosyasındaki sağlayıcı ayarlarından etkilenmesin.
for (const k of Object.keys(process.env)) if (/^(R2_|S3_|SMTP_|TURNSTILE_|CF_EMAIL|EMAIL_FROM|IMAGE_ENGINE|MEDIA_BASE_URL)/.test(k)) delete process.env[k];
// Testlerin örnek içeriği ve adresleri Türkçedir: site, varsayılan dili Türkçe olan var olan bir kurulum gibi açılır.
// Yeni (İngilizce) kurulum tests/site-locale.test.ts ve tests/e2e/fresh-install.test.ts'te denenir.
const prepared = new Database(file);
migrate(drizzle(prepared), { migrationsFolder: 'drizzle' });
prepared.prepare("insert into settings (key, value) values ('siteLocale', 'tr')").run();
prepared.close();
// Panel metinleri de Türkçe beklenir (sunucuda ara katman ayardan eşitler; bkz. server/panel-locale).
setPanelText('tr', panelTr);
// Önceki test dosyasının bağlantısı yeniden kullanılmasın.
delete (globalThis as { __db?: unknown }).__db;

afterAll(() => {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
  rmSync(media, { recursive: true, force: true });
});
