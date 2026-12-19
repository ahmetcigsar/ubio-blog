// İndirmeler: dosya gövde olarak yüklenir ve depoya akar; indirme, erişim denetimiyle ve akışla verilir. Akışı okuyan ve
// yazan kod hedefe göre değişir (sunucuda disk, Cloudflare'de R2; bkz. src/platform/*/files.ts).
import { createHash } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const headers = { cookie: `panel_oturum=${inject('token')}`, origin: url };
interface State { id: number; downloads: { id: number; slug: string; token: string; downloadCount: number; current: { id: number; sha256: string; size: number } | null }[]; collections: { token: string }[]; collectionId?: number }

const upload = async (name: string, data: Uint8Array, query = '') => {
  const res = await fetch(`${url}/api/admin/download-file?name=${encodeURIComponent(name)}${query}`, { method: 'PUT', headers: { ...headers, 'content-type': 'application/octet-stream' }, body: data as BodyInit });
  expect(res.status).toBe(200);
  return (await res.json()) as State;
};
const act = async (body: Record<string, unknown>) => {
  const res = await fetch(`${url}/api/admin/download`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  expect(res.status, JSON.stringify(body)).toBe(200);
  return (await res.json()) as State;
};
const fileOf = (s: State, id: number) => s.downloads.find((d) => d.id === id)!;
// 300 KB: tek parçada gelmeyen bir gövde.
const data = new Uint8Array(300_000).map((_, i) => (i * 31) % 251);

describe('indirmeler', () => {
  it('yüklenen dosya kapalı başlar; açılınca aynı baytlarla ve ek olarak iner', async () => {
    const up = await upload('veri seti.bin', data);
    const file = fileOf(up, up.id);
    expect(file.current).toMatchObject({ size: data.length, sha256: createHash('sha256').update(data).digest('hex') });
    expect((await fetch(`${url}/indirilenler/${file.slug}`)).status).toBe(404);
    expect((await fetch(`${url}/api/download/${file.slug}/${file.current!.id}`)).status).toBe(404);

    await act({ action: 'save', id: file.id, title: 'Veri seti', visibility: 'public' });
    const page = await fetch(`${url}/indirilenler/veri-seti`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(`/api/download/veri-seti/${file.current!.id}`);
    const res = await fetch(`${url}/api/download/veri-seti/${file.current!.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('content-length')).toBe(String(data.length));
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(data))).toBe(true);

    // Kaldığı yerden süren indirme: istenen aralık gelir ve yeniden sayılmaz.
    const part = await fetch(`${url}/api/download/veri-seti/${file.current!.id}`, { headers: { range: 'bytes=1000-1999' } });
    expect(part.status).toBe(206);
    expect(Buffer.from(await part.arrayBuffer()).equals(Buffer.from(data.subarray(1000, 2000)))).toBe(true);
    const state = (await (await fetch(`${url}/api/admin/download`, { headers })).json()) as State;
    expect(fileOf(state, file.id).downloadCount).toBe(1);
  });

  it('şifreli dosya şifre girilmeden inmez; gizli bağlantı yalnızca belirteciyle açılır', async () => {
    const up = await upload('gizli.txt', new TextEncoder().encode('gizli içerik'));
    const file = fileOf(up, up.id);
    await act({ action: 'save', id: file.id, title: 'Gizli belge', visibility: 'password', password: 'kedi1234' });
    const direct = await fetch(`${url}/api/download/gizli/${file.current!.id}`, { redirect: 'manual' });
    expect(direct.status).toBe(303);
    const wrong = await fetch(`${url}/indirilenler/gizli`, { method: 'POST', headers: { origin: url, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=yanlis', redirect: 'manual' });
    expect(wrong.status).toBe(400);
    const right = await fetch(`${url}/indirilenler/gizli`, { method: 'POST', headers: { origin: url, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=kedi1234', redirect: 'manual' });
    expect(right.status).toBe(303);
    const cookie = right.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const res = await fetch(`${url}/api/download/gizli/${file.current!.id}`, { headers: { cookie } });
    expect(await res.text()).toBe('gizli içerik');

    await act({ action: 'save', id: file.id, title: 'Gizli belge', visibility: 'unlisted' });
    expect((await fetch(`${url}/indirilenler/gizli`)).status).toBe(404);
    expect((await fetch(`${url}/indirilenler/${file.token}`)).status).toBe(200);
    // Depodaki dosya /media adresinden sunulmaz.
    expect((await fetch(`${url}/media/downloads/x/gizli.txt`)).status).toBe(404);
  });

  it('aynı gün yinelenen indirme bir kez sayılır; geri gönderilen ziyaretçi kendi dilindeki sayfaya döner', async () => {
    const up = await upload('kilavuz.txt', new TextEncoder().encode('kılavuz'));
    const file = fileOf(up, up.id);
    await act({ action: 'save', id: file.id, title: 'Kılavuz', visibility: 'public' });
    for (let i = 0; i < 3; i++) expect((await fetch(`${url}/api/download/kilavuz/${file.current!.id}`)).status).toBe(200);
    const state = (await (await fetch(`${url}/api/admin/download`, { headers })).json()) as State;
    expect(fileOf(state, file.id).downloadCount).toBe(1);

    const english = await fetch(`${url}/en/downloads/kilavuz`);
    expect(english.status).toBe(200);
    expect(await english.text()).toContain(`/api/download/kilavuz/${file.current!.id}?l=en`);

    await act({ action: 'save', id: file.id, title: 'Kılavuz', visibility: 'password', password: 'kedi1234' });
    const back = (q: string) => fetch(`${url}/api/download/kilavuz/${file.current!.id}${q}`, { redirect: 'manual' }).then((r) => r.headers.get('location'));
    expect(await back('?l=en')).toBe('/en/downloads/kilavuz');
    expect(await back('?l=xx')).toBe('/indirilenler/kilavuz');
    expect(await back('')).toBe('/indirilenler/kilavuz');
  });

  it('resim dosyası sayfada önizlenir; önizleme sayılmaz; liste tarihi ve "Yeni" işaretini gösterir', async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const up = await upload('kapak.png', png);
    const file = fileOf(up, up.id);
    await act({ action: 'save', id: file.id, title: 'Kapak', visibility: 'public' });
    const view = `/api/download/kapak/${file.current!.id}/view`;
    expect(await (await fetch(`${url}/indirilenler/kapak`)).text()).toContain(`src="${view}"`);
    const res = await fetch(`${url}${view}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(png))).toBe(true);
    let state = (await (await fetch(`${url}/api/admin/download`, { headers })).json()) as State;
    expect(fileOf(state, file.id).downloadCount).toBe(0);

    // Liste: herkese açık sayfa açılınca satırda küçük resim, tarih ve "Yeni" işareti.
    const listing = (on: boolean) => fetch(`${url}/api/admin/module`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ key: 'downloads', settings: { listing: on } }) });
    expect((await listing(true)).status).toBe(200);
    const list = await (await fetch(`${url}/indirilenler`)).text();
    expect((await listing(false)).status).toBe(200);
    expect(list).toContain(`src="${view}"`);
    expect(list).toContain('class="dl-new"');
    expect(list).toMatch(/<time datetime="\d{4}-/);

    // Sınır konunca önizleme kalkar: önizleme sayılmadığı için sınırı aşmanın yolu olmasın.
    await act({ action: 'save', id: file.id, title: 'Kapak', visibility: 'public', maxDownloads: 5 });
    expect((await fetch(`${url}${view}`)).status).toBe(404);
    expect(await (await fetch(`${url}/indirilenler/kapak`)).text()).not.toContain(view);
    // Şifreli dosyanın önizlemesi şifresiz açılmaz (sayfaya yönlendirme de olmaz).
    await act({ action: 'save', id: file.id, title: 'Kapak', visibility: 'password', password: 'kedi1234', maxDownloads: '' });
    expect((await fetch(`${url}${view}`, { redirect: 'manual' })).status).toBe(404);
    state = (await (await fetch(`${url}/api/admin/download`, { headers })).json()) as State;
    expect(fileOf(state, file.id).downloadCount).toBe(0);
  });

  it('koleksiyon tek arşiv olarak iner', async () => {
    const a = await upload('bir.txt', new TextEncoder().encode('bir'));
    const b = await upload('iki.txt', new TextEncoder().encode('iki'));
    for (const s of [a, b]) await act({ action: 'save', id: s.id, title: `Dosya ${s.id}`, visibility: 'unlisted' });
    const state = await act({ action: 'collection-save', title: 'Takım', visibility: 'unlisted', files: [a.id, b.id] });
    const token = state.collections[0]!.token;
    const res = await fetch(`${url}/api/download/${token}/zip`);
    expect(res.status).toBe(200);
    const zip = Buffer.from(await res.arrayBuffer());
    // Cloudflare, uzunluğu bilinmeyen akışı parça parça gönderir: toplam boyut başlığı yalnızca sunucuda vardır.
    expect(res.headers.get('content-length') ?? String(zip.length)).toBe(String(zip.length));
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    expect(zip.includes(Buffer.from('bir.txt')) && zip.includes(Buffer.from('iki.txt'))).toBe(true);
  });

  it('oturumsuz yükleme reddedilir', async () => {
    const res = await fetch(`${url}/api/admin/download-file?name=a.txt`, { method: 'PUT', headers: { origin: url }, body: 'x' });
    expect(res.status).toBe(401);
  });
});
