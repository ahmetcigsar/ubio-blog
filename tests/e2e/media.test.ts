// Görsel yükleme, boyutlandırma ve paylaşım kartı: bunları üreten kod hedefe göre değişir (bkz. src/platform).
import sharp from 'sharp';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const headers = { cookie: `panel_oturum=${inject('token')}`, origin: url };
const upload = async (data: Uint8Array) => {
  const form = new FormData();
  form.append('file', new File([data as BlobPart], 'foto.jpg', { type: 'image/jpeg' }));
  const res = await fetch(`${url}/api/admin/image`, { method: 'POST', headers, body: form });
  expect(res.status).toBe(200);
  return (await res.json()) as { id: string; url: string };
};
const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#2a6' } }).jpeg();

describe('görsel', () => {
  it('boyutları üretilir ve /media altından sunulur', async () => {
    const out = await upload(new Uint8Array(await photo(1200, 800).toBuffer()));
    const res = await fetch(url + out.url);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await sharp(await res.arrayBuffer()).metadata()).toMatchObject({ width: 1200, height: 800 });
  });

  it('ikinci istek de aynı dosyayı ve başlıkları verir', async () => {
    const out = await upload(new Uint8Array(await photo(500, 400).toBuffer()));
    const get = async () => {
      const res = await fetch(url + out.url);
      return [res.status, res.headers.get('content-type'), res.headers.get('x-content-type-options'), (await res.arrayBuffer()).byteLength];
    };
    const first = await get();
    expect(first[0]).toBe(200);
    expect(await get()).toEqual(first);
  });

  it('yan çekilmiş telefon fotoğrafı dik sunulur, kayıtlı ölçüsü de döner', async () => {
    const out = await upload(new Uint8Array(await photo(800, 600).withMetadata({ orientation: 6 }).toBuffer()));
    const meta = await sharp(await (await fetch(url + out.url)).arrayBuffer()).metadata();
    expect(meta.height!).toBeGreaterThan(meta.width!);
    const item = (await (await fetch(`${url}/api/admin/images?id=${out.id}`, { headers })).json()) as { width: number; height: number };
    expect([item.width, item.height]).toEqual([600, 800]);
  });

  it('klasörün dışına çıkan ya da olmayan anahtar 404 verir', async () => {
    expect((await fetch(`${url}/media/img/yok/480.webp`)).status).toBe(404);
    expect((await fetch(`${url}/media/..%2f..%2fe2e.webp`)).status).toBe(404);
  });
});

describe('paylaşım kartı ve simge', () => {
  it.each([['/og/yazilar/gorunen.png', 1200, 630], ['/og/index.png', 1200, 630], ['/apple-touch-icon.png', 180, 180]])('%s', async (path, width, height) => {
    const res = await fetch(url + path);
    expect(res.status).toBe(200);
    const image = sharp(await res.arrayBuffer());
    expect(await image.metadata()).toMatchObject({ format: 'png', width, height });
    // Boş bir kart değil: yazı ve renkler çizilmiş.
    expect((await image.stats()).channels[0]!.max).toBeGreaterThan(200);
  });
});
