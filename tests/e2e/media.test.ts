// Görsel yükleme, boyutlandırma ve paylaşım kartı: bunları üreten kod hedefe göre değişir (bkz. src/platform).
import sharp from 'sharp';
import { describe, expect, inject, it } from 'vitest';
import { unzip } from '../../src/lib/server/zip';

const url = inject('url');
const CLOUDFLARE = process.env.E2E_TARGET === 'cloudflare';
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

describe('medya kütüphanesi', () => {
  const json = { ...headers, 'content-type': 'application/json' };
  const send = async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${url}/api/admin/images${path}`, { method, headers: json, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };

  it('konum bilgisi özgün dosyadan atılır; aynı dosya ikinci kez saklanmaz', async () => {
    const data = new Uint8Array(await photo(640, 480).withExif({ IFD0: { Make: 'Gizli Kamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 0/1 0/1' } }).toBuffer());
    expect(Buffer.from(data).toString('latin1')).toContain('Gizli Kamera');
    const first = (await upload(data)) as { id: string; duplicate?: boolean; asset?: { original: string; name: string; bytes: number } };
    expect(first.duplicate).toBe(false);
    expect(first.asset).toMatchObject({ name: 'foto.jpg' });
    const original = Buffer.from(await (await fetch(url + first.asset!.original)).arrayBuffer());
    expect(original.toString('latin1')).not.toContain('Gizli Kamera');
    expect(await sharp(original).metadata()).toMatchObject({ width: 640, height: 480 });
    const again = (await upload(data)) as { id: string; duplicate?: boolean };
    expect(again).toMatchObject({ id: first.id, duplicate: true });
  });

  it('kırpma yeni sürüm üretir; odak noktası ve etiket kaydedilir', async () => {
    const out = await upload(new Uint8Array(await photo(900, 600).toBuffer()));
    const cropped = await send('PATCH', `?id=${out.id}`, { edit: { crop: { x: 100 / 900, y: 100 / 600, width: 400 / 900, height: 0.5 } } });
    if (CLOUDFLARE) {
      // Yerel Cloudflare ortamının Images öykünmesi kırpmayı (trim) uygulamaz: görsel kırpılmamış bir kopyayla
      // değiştirilmez, işlem anlaşılır bir hatayla durur. Gerçek Cloudflare Images kırpar.
      expect(cropped.status).toBe(400);
    } else {
      expect(cropped.status).toBe(200);
      expect(cropped.body.asset).toMatchObject({ width: 400, height: 300 });
      expect(await sharp(await (await fetch(url + cropped.body.asset.original)).arrayBuffer()).metadata()).toMatchObject({ width: 400, height: 300 });
    }
    const turned = await send('PATCH', `?id=${out.id}`, { edit: { rotate: 90 } });
    expect(turned.body.asset).toMatchObject(CLOUDFLARE ? { width: 600, height: 900 } : { width: 300, height: 400 });
    expect((await send('PATCH', `?id=${out.id}`, { focus: [25, 75] })).body.asset.focus).toEqual([25, 75]);
    expect((await send('PATCH', `?id=${out.id}`, { tags: ['Deneme', 'deneme', ' gezi '] })).body.asset.tags).toEqual(['deneme', 'gezi']);
    const found = (await (await fetch(`${url}/api/admin/images?f=all&q=gezi`, { headers })).json()) as { items: { id: string }[]; tags: { tag: string }[] };
    expect(found.items.map((i) => i.id)).toEqual([out.id]);
  });

  it('düzenleme geri alınır ve kopya olarak kaydedilir; eski sürüm yalnızca panelden okunur', async () => {
    const out = await upload(new Uint8Array(await photo(820, 410).toBuffer()));
    const turned = (await send('PATCH', `?id=${out.id}`, { edit: { rotate: 90 } })).body.asset;
    expect([turned.width, turned.height, turned.versions.length]).toEqual([410, 820, 1]);
    const old = `${url}/api/admin/images?id=${out.id}&version=${turned.versions[0].v}`;
    const preview = await fetch(old, { headers });
    expect([preview.status, preview.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect((await fetch(old)).status).not.toBe(200);
    const back = (await send('PATCH', `?id=${out.id}`, { revert: turned.versions[0].v })).body.asset;
    expect([back.width, back.height, back.versions.length]).toEqual([820, 410, 1]);
    expect(await sharp(await (await fetch(url + back.url)).arrayBuffer()).metadata()).toMatchObject({ width: 820, height: 410 });
    const copy = (await send('PATCH', `?id=${out.id}`, { edit: { rotate: 90 }, copy: true })).body.asset;
    expect(copy.id).not.toBe(out.id);
    expect([copy.width, copy.height, copy.name]).toEqual([410, 820, 'foto-2.jpg']);
  });

  it('seçilen dosyalar tek ZIP olarak iner; oturumsuz inmez', async () => {
    const a = await upload(new Uint8Array(await photo(330, 220).toBuffer()));
    const b = await upload(new Uint8Array(await photo(340, 220).toBuffer()));
    const at = `${url}/api/admin/media-zip?ids=${a.id},${b.id}`;
    const res = await fetch(at, { headers });
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/zip']);
    const files = unzip(new Uint8Array(await res.arrayBuffer()));
    expect(files.map((f) => f.name).sort()).toEqual(['foto (2).jpg', 'foto.jpg']);
    for (const f of files) expect(await sharp(f.data).metadata()).toMatchObject({ format: 'jpeg', height: 220 });
    expect((await fetch(at, { redirect: 'manual' })).status).not.toBe(200);
  });

  it('video kapak karesiyle yüklenir; yazıya eklenecek yazılar aranır', async () => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypmp42'), 0, 0, 0, 0, ...Buffer.from('mp42isom'), ...new Array(300).fill(9)])], 'kapakli.mp4', { type: 'video/mp4' }));
    form.append('poster', new File([new Uint8Array(await photo(640, 360).toBuffer()) as BlobPart], 'poster.jpg', { type: 'image/jpeg' }));
    for (const [k, v] of Object.entries({ duration: '12.6', width: '640', height: '360' })) form.append(k, v);
    const { asset } = (await (await fetch(`${url}/api/admin/image`, { method: 'POST', headers, body: form })).json()) as { asset: { duration: number; width: number; preview: string } };
    expect(asset).toMatchObject({ duration: 13, width: 640 });
    expect((await fetch(url + asset.preview)).headers.get('content-type')).toBe('image/webp');
    const posts = JSON.stringify(await (await fetch(`${url}/api/admin/post-choices?q=${encodeURIComponent('görünen')}`, { headers })).json());
    expect(posts).toContain('Görünen yazı');
    expect(posts).not.toContain('Gizli yazı');
  });

  it('silinen görsel çöp kutusuna gider, oradan geri alınır', async () => {
    const out = await upload(new Uint8Array(await photo(700, 500).toBuffer()));
    expect((await fetch(url + out.url)).status).toBe(200);
    expect((await send('DELETE', '', { ids: [out.id] })).body.deleted).toEqual([out.id]);
    // Cloudflare'de değişmez diye işaretli dosyalar kenar önbelleğinde bir süre daha kalır (bkz. platform/cloudflare/worker).
    if (!CLOUDFLARE) expect((await fetch(url + out.url)).status).toBe(404);
    const trash = (await (await fetch(`${url}/api/admin/images?f=trash`, { headers })).json()) as { items: { id: string }[] };
    expect(trash.items.some((t) => t.id === out.id)).toBe(true);
    // Çöp öneki herkese açık değildir; önizleme yalnızca panelden okunur.
    const preview = await fetch(`${url}/api/admin/images?trashed=${out.id}`, { headers });
    expect([preview.status, preview.headers.get('content-type')]).toEqual([200, 'image/webp']);
    expect((await fetch(`${url}/api/admin/images?trashed=${out.id}`)).status).not.toBe(200);
    expect((await send('PATCH', '', { restore: [out.id] })).body.restored).toEqual([out.id]);
    expect((await fetch(url + out.url)).status).toBe(200);
    expect((await send('DELETE', '', { ids: [out.id] })).body.deleted).toEqual([out.id]);
    expect((await send('DELETE', '', { purge: [out.id] })).body.purged).toBe(1);
  });

  it('video yüklenir ve parça parça (Range) sunulur; SVG betik çalıştıramaz', async () => {
    const video = new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypmp42'), 0, 0, 0, 0, ...Buffer.from('mp42isom'), ...new Array(200).fill(7)]);
    const form = new FormData();
    form.append('file', new File([video as BlobPart], 'klip.mp4', { type: 'video/mp4' }));
    const made = (await (await fetch(`${url}/api/admin/image`, { method: 'POST', headers, body: form })).json()) as { kind: string; asset: { original: string } };
    expect(made.kind).toBe('video');
    const whole = await fetch(url + made.asset.original);
    expect([whole.status, whole.headers.get('content-type'), whole.headers.get('accept-ranges')]).toEqual([200, 'video/mp4', 'bytes']);
    const part = await fetch(url + made.asset.original, { headers: { range: 'bytes=10-19' } });
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 10-19/${video.byteLength}`]);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(video.slice(10, 20));
    expect((await fetch(url + made.asset.original, { headers: { range: 'bytes=99999-' } })).status).toBe(416);

    const svg = new FormData();
    svg.append('file', new File(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>'], 'cizim.svg', { type: 'image/svg+xml' }));
    const drawn = (await (await fetch(`${url}/api/admin/image`, { method: 'POST', headers, body: svg })).json()) as { kind: string; asset: { original: string } };
    expect(drawn.kind).toBe('svg');
    const served = await fetch(url + drawn.asset.original);
    expect(served.headers.get('content-type')).toBe('image/svg+xml');
    expect(served.headers.get('content-security-policy')).toContain('sandbox');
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
