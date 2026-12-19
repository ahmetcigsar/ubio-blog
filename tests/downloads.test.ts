// İndirmeler modülü: yükleme, erişim durumları, şifre kapısı, süre ve sınır, sürümler,
// koleksiyon arşivi ve kaldığı yerden süren indirme.
import './setup';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import type { AstroCookies } from 'astro';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { readStoredFile } from '@platform/files';
import { db, schema } from '../src/db';
import {
  addressFiles, addVersion, countDownload, countVisit, createDownload, deleteDownloads, deleteVersion, downloadState, gateClear, gateOf, parseRange, previewOf, publicListing, resolveAddress,
  saveCollection, saveDownload, sendVersion, setVisibility, storeUpload, thumbOf, unlockWithPassword, zipOf,
} from '../src/lib/server/downloads';
import { saveModule } from '../src/lib/server/modules';
import { unzip } from '../src/lib/server/zip';
import { formatBytes } from '../src/lib/downloads';

const jar = () => {
  const m = new Map<string, string>();
  return { get: (k: string) => (m.has(k) ? { value: m.get(k)! } : undefined), set: (k: string, v: string) => void m.set(k, v) } as unknown as AstroCookies;
};
const bytes = (text: string) => new TextEncoder().encode(text);
const put = (name: string, content: string, type = 'text/plain') => {
  const body = bytes(content);
  return storeUpload({ body: new Blob([body]).stream() as ReadableStream<Uint8Array>, size: body.length, name, type });
};
const upload = async (name: string, content: string) => createDownload(await put(name, content));
const row = (id: number) => db.select().from(schema.downloads).where(eq(schema.downloads.id, id)).get()!;
const view = (id: number) => downloadState().downloads.find((d) => d.id === id)!;
const get = (url = 'http://x/', headers: Record<string, string> = {}) => new Request(url, { headers });

describe('indirmeler', () => {
  it('yükleme: dosya depoya akar, özetleri çıkar; yeni dosya kapalı başlar', async () => {
    const stored = await put('../../Rapor 2026.PDF', 'merhaba dünya', 'application/pdf');
    expect(stored.fileName).toBe('Rapor 2026.PDF');
    expect(stored.fileKey).toMatch(/^downloads\/[0-9a-f]{32}\/rapor-2026\.pdf$/);
    expect(stored.sha256).toBe(createHash('sha256').update('merhaba dünya').digest('hex'));
    expect(stored.crc32).toBe(crc32(Buffer.from('merhaba dünya')) >>> 0);
    expect(Buffer.from((await readStoredFile(stored.fileKey))!).toString()).toBe('merhaba dünya');
    const id = createDownload(stored);
    expect(row(id)).toMatchObject({ title: 'Rapor 2026', slug: 'rapor-2026', visibility: 'closed' });
    // Kapalı dosyayı ziyaretçi açamaz; yönetici önizleyebilir.
    expect(resolveAddress('rapor-2026')).toBeNull();
    expect(resolveAddress('rapor-2026', true)?.kind).toBe('file');
  });

  it('bildirilen boyutla gelen veri uyuşmazsa yükleme reddedilir ve dosya kalmaz', async () => {
    const before = downloadState().storage;
    await expect(storeUpload({ body: new Blob([bytes('kısa')]).stream() as ReadableStream<Uint8Array>, size: 500, name: 'a.txt', type: 'text/plain' })).rejects.toThrow();
    await expect(storeUpload({ body: null, size: 0, name: 'a.txt', type: '' })).rejects.toThrow();
    expect(downloadState().storage).toBe(before);
  });

  it('erişim durumları: açık dosya adıyla, gizli bağlantılı dosya yalnızca belirteciyle açılır', async () => {
    const id = await upload('sunum.key', 'sunum');
    saveDownload({ id, title: 'Sunum', visibility: 'public' });
    expect(resolveAddress('sunum')?.kind).toBe('file');
    expect(publicListing().files.map((f) => f.file.id)).toContain(id);

    saveDownload({ id, title: 'Sunum', visibility: 'unlisted' });
    expect(resolveAddress('sunum')).toBeNull();
    const address = resolveAddress(row(id).token)!;
    expect(gateClear(gateOf(address, jar()))).toBe(true);
    expect(publicListing().files.map((f) => f.file.id)).not.toContain(id);
  });

  it('şifreli dosya: şifresiz kaydedilemez; yanlış şifre açmaz, doğru şifre çerez verir', async () => {
    const id = await upload('sozlesme.pdf', 'gizli');
    expect(() => saveDownload({ id, title: 'Sözleşme', visibility: 'password' })).toThrow();
    expect(() => saveDownload({ id, title: 'Sözleşme', visibility: 'password', password: 'abc' })).toThrow();
    saveDownload({ id, title: 'Sözleşme', visibility: 'password', password: 'kedi1234' });
    expect(row(id).passwordHash).not.toContain('kedi1234');
    const address = resolveAddress('sozlesme')!;
    const cookies = jar();
    expect(gateOf(address, cookies).password).toBe(true);
    expect(unlockWithPassword(address, 'yanlis', cookies)).toBe(false);
    expect(gateOf(address, cookies).password).toBe(true);
    expect(unlockWithPassword(address, 'kedi1234', cookies)).toBe(true);
    expect(gateClear(gateOf(address, cookies))).toBe(true);
    // Şifre değişince eski çerez geçersizleşir.
    saveDownload({ id, title: 'Sözleşme', visibility: 'password', password: 'yeni-sifre' });
    expect(gateOf(resolveAddress('sozlesme')!, cookies).password).toBe(true);
    // Toplu işlemde şifresi olmayan dosya şifreli yapılmaz.
    const plain = await upload('duz.txt', 'x');
    expect(setVisibility([plain, id], 'password')).toEqual({ changed: 1, skipped: 1 });
  });

  it('süre ve indirme sınırı: dolunca dosya kendiliğinden kapanır', async () => {
    const id = await upload('davetiye.pdf', 'davet');
    saveDownload({ id, title: 'Davetiye', visibility: 'public', maxDownloads: 2 });
    expect(countDownload(row(id))).toBe(true);
    expect(countDownload(row(id))).toBe(true);
    expect(countDownload(row(id))).toBe(false);
    expect(row(id).downloadCount).toBe(2);
    expect(view(id)).toMatchObject({ state: 'limit', last30: 2 });
    expect(gateOf(resolveAddress('davetiye')!, jar()).blocked).toBe('limit');
    expect(publicListing().files.map((f) => f.file.id)).not.toContain(id);

    saveDownload({ id, title: 'Davetiye', visibility: 'public', maxDownloads: '', expiresAt: new Date(Date.now() - 60_000).toISOString() });
    expect(gateOf(resolveAddress('davetiye')!, jar()).blocked).toBe('expired');
    expect(gateClear(gateOf(resolveAddress('davetiye', true)!, jar(), true))).toBe(true);
    expect(() => saveDownload({ id, title: 'Davetiye', maxDownloads: '-3' })).toThrow();
  });

  it('aynı ziyaretçinin aynı gün yinelediği indirme bir kez sayılır; sınırı tek başına dolduramaz', async () => {
    const id = await upload('afis.png', 'afiş');
    saveDownload({ id, title: 'Afiş', visibility: 'public', maxDownloads: 3 });
    const version = row(id).versionId!;
    const firefox = { ip: '203.0.113.7', userAgent: 'Firefox' };
    for (let i = 0; i < 5; i++) expect(countVisit(row(id), version, firefox)).toBe(true);
    expect(row(id).downloadCount).toBe(1);
    // Aynı /64 ağından başka bir IPv6 adresi aynı bağlantı sayılır.
    expect(countVisit(row(id), version, { ip: '2001:db8:1:2::a', userAgent: 'Safari' })).toBe(true);
    expect(countVisit(row(id), version, { ip: '2001:db8:1:2::b', userAgent: 'Safari' })).toBe(true);
    expect(row(id).downloadCount).toBe(2);
    // Aynı bağlantıdaki başka bir tarayıcı ayrı sayılır; sınır dolunca yeni ziyaretçi indiremez.
    expect(countVisit(row(id), version, { ...firefox, userAgent: 'Chrome' })).toBe(true);
    expect(countVisit(row(id), version, { ip: '198.51.100.4', userAgent: 'Firefox' })).toBe(false);
    expect(row(id).downloadCount).toBe(3);
  });

  it('sürümler: yeni sürüm güncel olur, bağlantı aynı kalır; önceki sürüm saklanabilir ya da gizlenebilir', async () => {
    const id = await upload('uygulama.dmg', 'v1');
    saveDownload({ id, title: 'Uygulama', visibility: 'public' });
    const first = row(id).versionId!;
    addVersion(id, await put('uygulama.dmg', 'v2 içerik'), { label: '2.0', note: 'Yeni arayüz' });
    let files = addressFiles(resolveAddress('uygulama')!);
    expect(files[0]!.current.label).toBe('2.0');
    expect(files[0]!.older.map((v) => v.id)).toEqual([first]);
    addVersion(id, await put('uygulama.dmg', 'v3'), { label: '3.0', keepPrevious: false });
    files = addressFiles(resolveAddress('uygulama')!);
    // 2.0 gizlendi; 1.0 görünür kaldı.
    expect(files[0]!.older.map((v) => v.id)).toEqual([first]);
    // Güncel sürüm silinince bir önceki güncel olur; tek sürüm silinemez.
    await deleteVersion(row(id).versionId!);
    expect(addressFiles(resolveAddress('uygulama')!)[0]!.current.label).toBe('2.0');
    await deleteVersion(first);
    await expect(deleteVersion(row(id).versionId!)).rejects.toThrow();
  });

  it('koleksiyon: tek bağlantıyla paylaşılır ve ZIP olarak iner; kapalı dosya dışarıda kalır', async () => {
    const a = await upload('a.txt', 'birinci dosya');
    const b = await upload('a.txt', 'ikinci, aynı adlı');
    const c = await upload('kapali.txt', 'kapalı');
    saveDownload({ id: a, title: 'A', visibility: 'unlisted' });
    saveDownload({ id: b, title: 'B', visibility: 'password', password: 'bbbb' });
    const collectionId = saveCollection({ title: 'Konuşma dosyaları', visibility: 'public', files: [a, b, c] });
    const address = resolveAddress('konusma-dosyalari')!;
    expect(address.kind).toBe('collection');
    const files = addressFiles(address);
    expect(files.map((f) => f.file.id).sort()).toEqual([a, b].sort());
    expect(publicListing().collections.find((x) => x.collection.id === collectionId)?.count).toBe(2);

    const response = zipOf(files.map((f) => f.current), 'Konuşma dosyaları')!;
    const data = new Uint8Array(await response.arrayBuffer());
    expect(Number(response.headers.get('content-length'))).toBe(data.length);
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''Konu%C5%9Fma%20dosyalar%C4%B1.zip");
    const entries = unzip(data);
    expect(entries.map((e) => e.name).sort()).toEqual(['a (2).txt', 'a.txt']);
    expect(entries.map((e) => e.data.toString()).sort()).toEqual(['birinci dosya', 'ikinci, aynı adlı']);
    // Şifreli koleksiyon şifresiz kaydedilemez.
    expect(() => saveCollection({ title: 'Şifreli', visibility: 'password' })).toThrow();
  });

  it('gönderim: ek olarak iner, sayfa gibi açılamaz; yarım kalan indirme sürdürülebilir', async () => {
    const id = createDownload(await put('sayfa.html', '<script>alert(1)</script>0123456789', 'text/html'));
    const version = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).get()!;
    const whole = (await sendVersion(version, get()))!;
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('application/octet-stream');
    expect(whole.headers.get('content-disposition')).toContain('attachment');
    expect(whole.headers.get('content-security-policy')).toContain('sandbox');
    expect(await whole.text()).toContain('0123456789');
    const part = (await sendVersion(version, get('http://x/', { range: `bytes=${version.size - 10}-` })))!;
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes ${version.size - 10}-${version.size - 1}/${version.size}`);
    expect(await part.text()).toBe('0123456789');
    expect((await sendVersion(version, get('http://x/', { range: 'bytes=9999-' })))!.status).toBe(416);
    expect(parseRange('bytes=-4', 10)).toEqual({ start: 6, end: 9 });
    expect(parseRange('bytes=2-5', 10)).toEqual({ start: 2, end: 5 });
    expect(parseRange(null, 10)).toBeNull();
  });

  it('önizleme: yalnızca tarayıcının güvenle açtığı türler, sayfada gösterilmek üzere; sınırlı dosyada yok', async () => {
    const open = { maxDownloads: null };
    const mb = 1024 * 1024;
    expect(previewOf(open, { fileName: 'Kapak.JPG', size: 1000 })).toEqual({ kind: 'image', type: 'image/jpeg' });
    expect(previewOf(open, { fileName: 'bolum.mp3', size: 900 * mb })?.kind).toBe('audio');
    expect(previewOf(open, { fileName: 'tanitim.webm', size: 900 * mb })?.kind).toBe('video');
    expect(previewOf(open, { fileName: 'kilavuz.pdf', size: 5 * mb })?.kind).toBe('pdf');
    for (const name of ['logo.svg', 'sayfa.html', 'arsiv.zip', 'adsiz']) expect(previewOf(open, { fileName: name, size: 10 })).toBeNull();
    // Büyük resim sayfada gösterilmez; listede yalnızca küçük resimler görünür.
    expect(previewOf(open, { fileName: 'poster.png', size: 21 * mb })).toBeNull();
    expect(thumbOf(open, { fileName: 'poster.png', size: 2 * mb })).toBe(true);
    expect(thumbOf(open, { fileName: 'poster.png', size: 4 * mb })).toBe(false);
    // İndirme sınırı olan dosya önizlenmez: önizleme sayılmaz.
    expect(previewOf({ maxDownloads: 10 }, { fileName: 'kapak.jpg', size: 1000 })).toBeNull();

    // Tür, yüklemede bildirilene değil uzantıya göre verilir; dosya ek olarak değil sayfa içinde açılır.
    const id = createDownload(await put('kapak.png', 'png-baytlari', 'text/html'));
    const version = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).get()!;
    const res = (await sendVersion(version, get(), previewOf(row(id), version)!))!;
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'; frame-ancestors 'self'");
    expect(await res.text()).toBe('png-baytlari');
    const pdf = createDownload(await put('kilavuz.pdf', '%PDF-1.7', 'application/pdf'));
    const pdfVersion = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, pdf)).get()!;
    expect((await sendVersion(pdfVersion, get(), previewOf(row(pdf), pdfVersion)!))!.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'self'");
  });

  it('silme: dosya, sürümleri ve depodaki dosyalar gider', async () => {
    const id = await upload('gecici.txt', 'silinecek');
    const key = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).get()!.fileKey;
    expect(await readStoredFile(key)).not.toBeNull();
    await deleteDownloads([id]);
    expect(await readStoredFile(key)).toBeNull();
    expect(db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).all()).toEqual([]);
  });

  it('modül kapalıyken hiçbir adres açılmaz', async () => {
    const id = await upload('acik.txt', 'x');
    saveDownload({ id, title: 'Açık', visibility: 'public' });
    expect(resolveAddress('acik')).not.toBeNull();
    saveModule('downloads', { enabled: false });
    expect(resolveAddress('acik')).toBeNull();
    expect(publicListing().files).toEqual([]);
    saveModule('downloads', { enabled: true });
  });

  it('boyut yazımı dile uyar', () => {
    expect(formatBytes(1536, 'en')).toBe('2 kB');
    expect(formatBytes(5 * 1024 * 1024 + 300_000, 'en')).toBe('5.3 MB');
    expect(formatBytes(5 * 1024 * 1024 + 300_000, 'tr')).toBe('5,3 MB');
  });
});
