// Depolama değişince dosyalar yeni depoya kopyalanır ve ancak ondan sonra yeni depo etkin olur.
import './setup';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';

const target = mkdtempSync(join(tmpdir(), 'tasima-hedef-'));
let pending = true;
let activated = 0;
// Hedef S3 deposunun yerine geçen bir klasör: S3 sunucusu gerektirmeden taşıma mantığı denenir.
const bucket = { kind: 's3' as const, endpoint: '', region: '', bucket: 'hedef', baseUrl: '', accessKeyId: '', secretAccessKey: '', pathStyle: false };
vi.mock('../src/lib/server/storage', async (orig) => {
  const real = await orig<typeof import('../src/lib/server/storage')>();
  return {
    ...real,
    putObjectIn: async (c: { kind: string }, key: string, body: Uint8Array, type: string) => {
      if (c.kind !== 's3') return real.putObjectIn(c as never, key, body, type);
      mkdirSync(dirname(join(target, key)), { recursive: true });
      writeFileSync(join(target, key), body);
    },
    removeObjectIn: async (c: { kind: string }, key: string) => (c.kind === 's3' ? rmSync(join(target, key)) : real.removeObjectIn(c as never, key)),
  };
});
vi.mock('../src/lib/server/providers', async (orig) => {
  const real = await orig<typeof import('../src/lib/server/providers')>();
  return {
    ...real,
    pendingStorage: () => (pending ? bucket : null),
    activatePendingStorage: () => { activated++; pending = false; },
  };
});

afterAll(() => rmSync(target, { recursive: true, force: true }));

describe('depolama taşıma', () => {
  it('bütün dosyaları kopyalar, eksik dosyada durmaz, sonunda yeni depoyu etkinleştirir', async () => {
    const { db, schema } = await import('../src/db');
    const { createImage } = await import('../src/lib/server/images');
    const { filesLocation: mediaDir } = await import('../src/platform/node/files');
    const { moveStatus, startStorageMove, storageMoveSettled } = await import('../src/lib/server/storage-move');
    const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#22aa66' } }).png().toBuffer();
    const id = await createImage(new Uint8Array(png), 'image/png');
    const row = db.select().from(schema.images).all().find((r) => r.id === id)!;
    // Veritabanında adı olan ama depoda bulunmayan bir dosya.
    db.insert(schema.images).values({ id: 'kayipGorsel1', originalKey: 'originals/kayipGorsel1.png', variants: [] }).run();

    startStorageMove();
    expect(moveStatus().running).not.toBeNull();
    await storageMoveSettled();

    const st = moveStatus();
    expect(st.running).toBeNull();
    expect(st.last).toMatchObject({ ok: true, copied: 1 + row.variants.length, missing: 1 });
    expect(activated).toBe(1);
    for (const key of [row.originalKey, ...row.variants.map((v) => v.key)]) expect(existsSync(join(target, key))).toBe(true);
    // Eski depodaki dosyalar yerinde durur.
    expect(existsSync(join(mediaDir(), row.originalKey))).toBe(true);
    // Deneme dosyası hedefte bırakılmaz.
    expect(readdirSync(join(target, 'panel-deneme'))).toEqual([]);
  });
});
