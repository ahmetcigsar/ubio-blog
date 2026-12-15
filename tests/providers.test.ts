// Sağlayıcı katmanı: Cloudflare olmadan çalışan varsayılanlar (yerel disk, sunucuda boyutlandırma), paneldeki
// seçimlerin doğrulanması ve gizli anahtarların şifreli saklanması.
import './setup';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { getSettings } from '../src/lib/server/content';
import { createImage, deleteImage, imageSources } from '../src/lib/server/images';
import { captchaConfig, chooseCaptcha, chooseMail, chooseStorage, decryptSecret, encryptSecret, imageEngine, mailConfig, pendingStorage, cancelPendingStorage, providerForm, storageConfig } from '../src/lib/server/providers';
import { filesLocation as mediaDir, readStoredFile, putFile } from '../src/platform/node/files';
import { publicUrl, purgeLocalTrash, putObject, readObjectIn, TRASH_PREFIX } from '../src/lib/server/storage';
import { eq } from 'drizzle-orm';

describe('gizli anahtarlar', () => {
  it('şifrelenir ve geri çözülür; bozuk değer boş sayılır', () => {
    const enc = encryptSecret('çok-gizli-1234');
    expect(enc).not.toContain('gizli');
    expect(decryptSecret(enc)).toBe('çok-gizli-1234');
    expect(decryptSecret(enc.slice(0, -3) + 'abc')).toBe('');
    expect(decryptSecret('düz metin')).toBe('');
  });
});

describe('depolama: varsayılan yerel disk', () => {
  it('hiçbir ayar yokken yerel disk etkin ve hazırdır', () => {
    const s = storageConfig();
    expect(s.config.kind).toBe('local');
    expect(s.ready).toBe(true);
    expect(s.source).toBe('default');
    expect(imageEngine().engine).toBe('sharp');
  });

  it('klasörün dışına çıkan anahtar reddedilir', async () => {
    expect(await putFile('../../etc/passwd', new Uint8Array(1), 'text/plain')).toBe(false);
    expect(await readStoredFile('../../etc/passwd')).toBeNull();
  });

  it('görsel yüklenince boyutlar sunucuda üretilir ve /media altından sunulur', async () => {
    const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#3355ff' } }).png().toBuffer();
    const id = await createImage(new Uint8Array(png), 'image/png', 'Mavi');
    const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get()!;
    expect(row.width).toBe(1200);
    expect(row.height).toBe(800);
    expect(row.variants.map((v) => `${v.w}.${v.format}`)).toEqual(['480.avif', '480.webp', '960.avif', '960.webp', '1200.avif', '1200.webp']);
    expect(row.variants.find((v) => v.w === 480)!.h).toBe(320);
    for (const v of row.variants) expect(existsSync(join(mediaDir(), v.key))).toBe(true);
    const src = imageSources(row);
    expect(src.fallback.startsWith('/media/img/')).toBe(true);
    expect(src.avif).toContain(' 480w');

    // Silinen görsel çöpe taşınır; süresi dolunca kalıcı silinir.
    await deleteImage(id);
    expect(existsSync(join(mediaDir(), row.originalKey))).toBe(false);
    expect(existsSync(join(mediaDir(), TRASH_PREFIX, row.originalKey))).toBe(true);
    expect(await purgeLocalTrash(Date.now())).toBe(0);
    expect(await purgeLocalTrash(Date.now() + 46 * 86_400_000)).toBe(7);
  });

  it('okuma: olmayan dosya null döner', async () => {
    await putObject('img/deneme/1.webp', new Uint8Array([1, 2, 3]), 'image/webp');
    expect(publicUrl('img/deneme/1.webp')).toBe('/media/img/deneme/1.webp');
    expect((await readObjectIn(storageConfig().config, 'img/deneme/1.webp'))?.length).toBe(3);
    expect(await readObjectIn(storageConfig().config, 'img/yok/1.webp')).toBeNull();
  });
});

describe('paneldeki seçimler', () => {
  it('S3 seçimi doğrulanır; gizli anahtar şifreli saklanır ve dosyalar taşınana kadar eski depo etkin kalır', () => {
    expect(() => chooseStorage({ kind: 's3', endpoint: 'ftp://x', bucket: 'b', baseUrl: 'https://m.ornek.com', accessKeyId: 'k', secretAccessKey: 's' })).toThrow(/Uç nokta/);
    expect(() => chooseStorage({ kind: 's3', endpoint: 'https://s3.ornek.com', bucket: '', baseUrl: 'https://m.ornek.com', accessKeyId: 'k', secretAccessKey: 's' })).toThrow(/Bucket/);
    const r = chooseStorage({ kind: 's3', endpoint: 'https://s3.ornek.com/', bucket: 'medya', baseUrl: 'https://m.ornek.com/', accessKeyId: 'AKIA', secretAccessKey: 'gizli-anahtar-9876' });
    expect(r.moved).toBe(true);
    expect(getSettings().providers).not.toContain('gizli-anahtar');
    expect(storageConfig().config.kind).toBe('local');
    const next = pendingStorage();
    expect(next).toMatchObject({ kind: 's3', endpoint: 'https://s3.ornek.com', baseUrl: 'https://m.ornek.com', secretAccessKey: 'gizli-anahtar-9876' });
    expect(providerForm().storage.s3?.secretHint).toBe('••••9876');
    cancelPendingStorage();
    expect(pendingStorage()).toBeNull();
  });

  it('e-posta: genel SMTP kaydedilir, parola boş gelince korunur, sunucu boşalınca kaldırılır', () => {
    expect(mailConfig().ready).toBe(false);
    expect(() => chooseMail({ host: 'smtp.ornek.com', port: 587, from: 'adres değil' })).toThrow(/Gönderen/);
    chooseMail({ host: 'smtp.ornek.com', port: 587, secure: false, user: 'ben', pass: 'parola-1', from: 'Site <merhaba@ornek.com>' });
    expect(mailConfig()).toMatchObject({ source: 'panel', ready: true, config: { host: 'smtp.ornek.com', port: 587, secure: false, pass: 'parola-1' } });
    expect(getSettings().providers).not.toContain('parola-1');
    chooseMail({ host: 'smtp.ornek.com', port: 465, user: 'ben', pass: '', from: 'merhaba@ornek.com' });
    expect(mailConfig().config).toMatchObject({ port: 465, secure: true, pass: 'parola-1' });
    chooseMail({ host: '' });
    expect(mailConfig().config).toBeNull();
  });

  it('bot koruması: Turnstile’sız kip bilerek seçilir; Turnstile iki anahtarı da ister', () => {
    chooseCaptcha({ kind: 'none' });
    expect(captchaConfig()).toMatchObject({ mode: 'off', source: 'panel' });
    expect(() => chooseCaptcha({ kind: 'turnstile', siteKey: '0x1' })).toThrow(/gizli/);
    chooseCaptcha({ kind: 'turnstile', siteKey: '0x1', secretKey: 'cok-gizli' });
    expect(captchaConfig()).toMatchObject({ mode: 'on', siteKey: '0x1', secretKey: 'cok-gizli' });
    expect(getSettings().providers).not.toContain('cok-gizli');
  });
});
