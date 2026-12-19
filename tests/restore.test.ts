// Panelden geri yükleme: içerik yedekteki duruma döner; giriş yöntemleri, yedek ayarı ve panel adresi yerinde kalır.
import './setup';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/lib/server/env';
import { db, schema, sqlite } from '../src/db';
import { dumpDatabase } from '../src/db/dump';
import { backupForm, backupReady, chooseBackup, listBackups, readBackup, restoreBackup, runBackup, snapshot } from '../src/lib/server/backup';
import { getSettings, setSetting } from '../src/lib/server/content';
import { listCategories, saveCategory } from '../src/lib/server/categories';
import { moduleOn, saveModule } from '../src/lib/server/modules';

const dir = mkdtempSync(join(tmpdir(), 'ubio-yedek-'));
const before = env.databasePath;
beforeAll(() => { env.databasePath = join(dir, 'site.db'); });
afterAll(() => { env.databasePath = before; rmSync(dir, { recursive: true, force: true }); });

const addPost = (title: string, extra = {}) => {
  const { id } = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date(), ...extra }).returning({ id: schema.posts.id }).get();
  db.insert(schema.postTranslations).values({ postId: id, locale: 'tr', title, slug: `p-${id}-${title.length}`, body: 'x', tags: [] }).run();
  return id;
};
const titles = () => db.select({ t: schema.postTranslations.title }).from(schema.postTranslations).all().map((r) => r.t);

describe('yedek deposu', () => {
  it('seçilmeden kapalıdır; klasör seçilince yedek alınır ve eskiler silinir', async () => {
    expect(backupReady()).toBe(false);
    await expect(chooseBackup({ kind: 'own', keep: '-1' })).rejects.toThrow();
    await chooseBackup({ kind: 'own', keep: '2' });
    expect(backupForm()).toMatchObject({ kind: 'own', keep: 2, locked: false });
    for (let i = 0; i < 3; i++) { await runBackup(); await new Promise((r) => setTimeout(r, 5)); }
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(2);
    const [newest] = await listBackups();
    expect((await readBackup(newest!.key)).size).toBe(newest!.size);
  });
  it('görsel bucket’ı yedek için kabul edilmez', async () => {
    const s3 = { ...env.s3 };
    Object.assign(env.s3, { endpoint: 'https://s3.test', bucket: 'medya' });
    await expect(chooseBackup({ kind: 's3', endpoint: 'https://s3.test', bucket: 'medya', accessKeyId: 'a', secretAccessKey: 'b' })).rejects.toThrow();
    Object.assign(env.s3, s3);
  });
});

describe('geri yükleme', () => {
  for (const [name, make] of [['SQLite dosyası', () => snapshot()], ['taşınabilir kopya', async () => dumpDatabase(sqlite)]] as const) {
    it(`${name}: içerik döner, oturum ve ayarlar kalır`, async () => {
      const old = addPost(`Eski ${name}`);
      setSetting('siteName', 'Yedekteki ad');
      setSetting('adminPath', 'eski-yol');
      const copy = await make();
      const added = addPost(`Yeni ${name}`);
      setSetting('siteName', 'Sonraki ad');
      setSetting('adminPath', 'yeni-yol');
      db.insert(schema.sessions).values({ tokenHash: `h-${name}`, expiresAt: new Date(Date.now() + 1e6) }).run();

      await restoreBackup(copy);
      expect(titles()).toContain(`Eski ${name}`);
      expect(titles()).not.toContain(`Yeni ${name}`);
      expect(getSettings().siteName).toBe('Yedekteki ad');
      expect(getSettings().adminPath).toBe('yeni-yol');
      expect(backupForm().kind).toBe('own');
      expect(db.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, `h-${name}`)).get()).toBeTruthy();
      // Gitmiş olabilecek duyuru yeniden gönderilmez; silinen yazının numarası yeniden kullanılabilir.
      expect(db.select().from(schema.posts).where(eq(schema.posts.id, old)).get()!.announce).toBe(false);
      expect(addPost('Sonraki')).toBeGreaterThan(old);
      expect(added).toBeGreaterThan(old);
      expect(sqlite.pragma('foreign_key_check')).toEqual([]);
      // Geri yüklemeden önceki durum da yedeklendi.
      await restoreBackup(new Uint8Array(await new Response((await readBackup((await listBackups())[0]!.key)).body as BodyInit).arrayBuffer()));
      expect(titles()).toContain(`Yeni ${name}`);
    });
  }
  it('bellekte tutulanlar da yedekteki duruma döner: modüller ve bölümler', async () => {
    saveModule('likes', { enabled: false });
    const sections = listCategories().map((c) => c.title);
    const copy = await snapshot();
    saveModule('likes', { enabled: true });
    saveCategory({ title: 'Sonradan eklenen' }, null);
    expect(moduleOn('likes')).toBe(true);
    expect(listCategories().map((c) => c.title)).toContain('Sonradan eklenen');

    await restoreBackup(copy);
    expect(moduleOn('likes')).toBe(false);
    expect(listCategories().map((c) => c.title)).toEqual(sections);
    saveModule('likes', { enabled: true });
  });

  it('bozuk ya da daha yeni sürümün yedeği hiçbir şeyi değiştirmez', async () => {
    const now = titles();
    await expect(restoreBackup(new TextEncoder().encode('merhaba'))).rejects.toThrow();
    const good = dumpDatabase(sqlite);
    await expect(restoreBackup(good.subarray(0, good.length - 40))).rejects.toThrow();
    sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values ('x', 9999999999999)").run();
    const newer = dumpDatabase(sqlite);
    sqlite.prepare("delete from __drizzle_migrations where hash = 'x'").run();
    await expect(restoreBackup(newer)).rejects.toThrow(/yeni|newer/);
    expect(titles()).toEqual(now);
  });
});
