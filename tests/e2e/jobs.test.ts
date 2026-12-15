// Zamanlanmış işler, e-posta ve yedek: sürekli açık olmayan Cloudflare nesnesi alarmla uyanıp aynı işleri yapar.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLOUDFLARE, freePort, startSite, type Running } from './target';

const TOKEN = 'is-testi-oturumu';
const dir = mkdtempSync(join(tmpdir(), 'ubio-blog-jobs-'));
const inbox: { to: string; text: string }[] = [];
let smtp: Server;
let site: Running;
let vars: Record<string, string>;

/** Gelen e-postaları toplayan en küçük SMTP sunucusu. */
const mailServer = () =>
  createServer((s) => {
    let data: string[] | null = null;
    let to = '';
    let rest = '';
    s.write('220 test\r\n');
    s.on('error', () => {});
    s.on('data', (chunk) => {
      const lines = (rest + chunk).split('\r\n');
      rest = lines.pop()!;
      for (const l of lines) {
        if (data) {
          if (l !== '.') data.push(l);
          else {
            inbox.push({ to, text: data.join('\n') });
            data = null;
            s.write('250 ok\r\n');
          }
        } else if (/^DATA/i.test(l)) {
          data = [];
          s.write('354 go\r\n');
        } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n');
        else {
          if (/^RCPT TO:/i.test(l)) to = l.match(/<(.+)>/)![1]!;
          s.write('250 ok\r\n');
        }
      }
    });
  });

beforeAll(async () => {
  const port = await freePort();
  smtp = mailServer().listen(port, '127.0.0.1');
  const seed = join(dir, 'seed.db');
  execFileSync('node', ['--experimental-strip-types', 'tests/e2e/seed.ts'], { env: { ...process.env, DATABASE_PATH: seed, E2E_SESSION_TOKEN: TOKEN } });
  const db = new Database(seed);
  const now = Math.floor(Date.now() / 1000);
  for (const n of [1, 2]) db.prepare("insert into subscribers (email, locale, token, confirmed_at) values (?, 'tr', ?, ?)").run(`okur${n}@example.com`, `t${n}`, now);
  db.prepare("insert into newsletter_issues (kind, subject, body, send_at) values ('letter', 'Zamanlanmis bulten', 'Merhaba.', ?)").run(now - 60);
  // Yedek indirmek taze kimlik ister.
  db.prepare('update sessions set verified_at = ?').run(now);
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
  vars = { APP_SECRET: 'jobs-secret', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: '0', EMAIL_FROM: 'Site <site@example.com>', TURNSTILE_OFF: '1' };
  site = await startSite(dir, vars, seed);
});
afterAll(async () => {
  await site?.stop();
  smtp?.close();
  rmSync(dir, { recursive: true, force: true });
});

const post = (url: string, body: unknown) =>
  fetch(`${url}/api/admin/system`, { method: 'POST', headers: { cookie: `panel_oturum=${TOKEN}`, origin: url, 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('zamanlanmış işler', () => {
  it('siteye istek gelmeden zamanı gelen bülten her aboneye bir kez gider', { timeout: 90_000 }, async () => {
    for (let i = 0; i < 800 && inbox.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
    expect(inbox.map((m) => m.to).sort()).toEqual(['okur1@example.com', 'okur2@example.com']);
    expect(inbox[0]!.text).toContain('Zamanlanmis bulten');
    // İşin son turu Sistem sayfasında görünür.
    await new Promise((r) => setTimeout(r, 1000));
    const db = new Database(site.dbPath, { readonly: true });
    expect(db.prepare('select status, sent_count from newsletter_issues').all()).toEqual([{ status: 'sent', sent_count: 2 }]);
    db.close();
  });
});

describe.runIf(CLOUDFLARE)('Cloudflare yedeği', () => {
  it('alınır, listelenir, indirilir; boş bir nesne onunla açılır', { timeout: 120_000 }, async () => {
    expect(await (await post(site.url, { action: 'backup' })).json()).toMatchObject({ ok: true });
    const { items } = (await (await post(site.url, { action: 'backups' })).json()) as { items: { name: string; size: number }[] };
    // Zamanlanmış iş de bir yedek almış olabilir; en yenisi öndedir.
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]!.name).toMatch(/\.jsonl\.gz$/);
    const res = await fetch(`${site.url}/api/admin/backup?ad=${encodeURIComponent(items[0]!.name)}`, { headers: { cookie: `panel_oturum=${TOKEN}` } });
    expect(res.status).toBe(200);
    const file = join(dir, 'backup.jsonl.gz');
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));

    // Docker'a geçiş: yedekten SQLite dosyası.
    const asFile = join(dir, 'moved.db');
    execFileSync('node', ['scripts/database.mjs', 'import', file, asFile]);
    const db = new Database(asFile, { readonly: true });
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.prepare("select title from post_translations where slug = 'gorunen'").pluck().get()).toBe('Görünen yazı');
    db.close();

    // Geri yükleme: yedek bucket'a konur ve site yeni bir nesneyle açılır.
    await site.stop();
    execFileSync('node_modules/.bin/wrangler', ['r2', 'object', 'put', 'my-site-backup/restore.jsonl.gz', '--file', file, '--local', '--persist-to', join(dir, 'state'), '-c', 'dist/cloudflare/worker/wrangler.json'], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
    site = await startSite(dir, { ...vars, SITE_OBJECT: 'site-2' });
    expect(site.log()).toContain('[restore]');
    expect(await (await fetch(`${site.url}/yazilar/gorunen`)).text()).toContain('Görünen yazı');
    // Gönderilmiş bülten yeniden gitmez.
    expect(inbox).toHaveLength(2);
  });
});
