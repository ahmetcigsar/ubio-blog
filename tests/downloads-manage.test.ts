// İndirmelerin yönetimi: çeviriler, adres değişince yönlendirme, çöp kutusu, toplu işlem, sıra, kaynak sayımı, kullanım
// listesi, uyarılar, istatistik ve yeni sürüm bildirimi.
import './setup';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openFile, removeFile } from '@platform/files';
import { db, schema } from '../src/db';
import { downloadsCsv, downloadStats, downloadsTotal, topDownloads } from '../src/lib/server/download-stats';
import { publishVersion } from '../src/lib/server/download-events';
import { downloadTargets, downloadUsage } from '../src/lib/server/download-usage';
import {
  addressFiles, cleanSource, closingSoon, countDownload, createDownload, downloadDescription, downloadState, moveToCollection, publicListing, purgeDownloadTrash, reorderDownloads, resolveAddress, restoreDownloads,
  saveCollection, saveDownload, setExpiry, sourceFrom, storeUpload, trashDownloads, versionStored, warningOf,
} from '../src/lib/server/downloads';
import { env } from '../src/lib/server/env';
import { renderMarkdown } from '../src/lib/server/markdown';
import { saveModule } from '../src/lib/server/modules';
import { resolveRedirect } from '../src/lib/server/redirects';
import { search } from '../src/lib/server/search';
import { addWebhook } from '../src/lib/server/webhooks';

const put = (name: string, content = name) => {
  const body = new TextEncoder().encode(content);
  return storeUpload({ body: new Blob([body]).stream() as ReadableStream<Uint8Array>, size: body.length, name, type: 'text/plain' });
};
const upload = async (name: string, visibility = 'public') => createDownload(await put(name), { visibility });
const row = (id: number) => db.select().from(schema.downloads).where(eq(schema.downloads.id, id)).get()!;
const view = (id: number) => downloadState().downloads.find((d) => d.id === id)!;
const collection = (id: number) => downloadState().collections.find((c) => c.id === id)!;

describe('indirmelerin yönetimi', () => {
  it('yüklerken erişim ve koleksiyon seçilir; şifreli yükleme ve olmayan koleksiyon güvenli değere düşer', async () => {
    const c = saveCollection({ title: 'Yükleme hedefi', visibility: 'closed' });
    const id = createDownload(await put('hedefli.txt'), { visibility: 'unlisted', collectionId: c });
    expect(row(id)).toMatchObject({ visibility: 'unlisted', collectionId: c });
    const other = createDownload(await put('hedefsiz.txt'), { visibility: 'password', collectionId: 99_999 });
    expect(row(other)).toMatchObject({ visibility: 'closed', collectionId: null });
  });

  it('çeviriler: gönderilmezse korunur (dosyada ve koleksiyonda)', async () => {
    const id = await upload('ceviri.txt');
    saveDownload({ id, title: 'Çeviri', visibility: 'public', license: 'MIT', i18n: { en: { title: 'Translation', license: 'MIT License' } } });
    saveDownload({ id, title: 'Çeviri 2', visibility: 'public' });
    expect(row(id)).toMatchObject({ license: 'MIT', i18n: { en: { title: 'Translation', license: 'MIT License' } } });
    const c = saveCollection({ title: 'Basın', visibility: 'public', i18n: { en: { title: 'Press' } } });
    saveCollection({ id: c, title: 'Basın kiti', visibility: 'public' });
    expect(collection(c).i18n).toEqual({ en: { title: 'Press' } });
  });

  it('adres değişince eski adres yenisine gider; gizli dosyanın yeni adı ele verilmez', async () => {
    const id = await upload('eski-ad.txt');
    saveDownload({ id, title: 'Ad', slug: 'yeni-ad', visibility: 'public' });
    expect(resolveAddress('eski-ad')).toBeNull();
    expect(resolveRedirect('/indirilenler/eski-ad')?.to).toBe('/indirilenler/yeni-ad');
    expect(resolveRedirect('/en/downloads/eski-ad')?.to).toBe('/en/downloads/yeni-ad');
    // Geri değiştirilince döngü oluşmaz.
    saveDownload({ id, title: 'Ad', slug: 'eski-ad', visibility: 'public' });
    expect(resolveRedirect('/indirilenler/eski-ad')).toBeNull();
    expect(resolveRedirect('/indirilenler/yeni-ad')?.to).toBe('/indirilenler/eski-ad');

    const hidden = await upload('gizli-eski.txt', 'unlisted');
    saveDownload({ id: hidden, title: 'Gizli', slug: 'gizli-yeni', visibility: 'unlisted' });
    expect(resolveRedirect('/indirilenler/gizli-eski')).toBeNull();

    const c = saveCollection({ title: 'Takım', slug: 'takim-eski', visibility: 'public' });
    saveCollection({ id: c, title: 'Takım', slug: 'takim-yeni', visibility: 'public' });
    expect(resolveRedirect('/indirilenler/takim-eski')?.to).toBe('/indirilenler/takim-yeni');
  });

  it('metindeki eski adres de kart olarak kalır', async () => {
    const id = await upload('kart-eski.txt');
    saveDownload({ id, title: 'Kart dosyası', slug: 'kart-yeni', visibility: 'public' });
    expect(renderMarkdown(`${env.siteUrl}/indirilenler/kart-eski`, { locale: 'tr' })).toContain('Kart dosyası');
  });

  it('depoda bulunamayan dosya sayılmadan önce anlaşılır', async () => {
    const id = await upload('kayip.txt');
    const v = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).get()!;
    expect(await versionStored(v)).toBe(true);
    await removeFile(v.fileKey);
    expect(await versionStored(v)).toBe(false);
  });

  it('çöp kutusu: hiçbir adresten açılmaz, aynı bilgilerle geri gelir; yalnızca süresi dolan kalıcı silinir', async () => {
    const id = await upload('cop.txt');
    const c = saveCollection({ title: 'Çöplü', visibility: 'public', files: [id] });
    countDownload(row(id));
    trashDownloads([id]);
    expect(resolveAddress('cop')).toBeNull();
    expect(resolveAddress('cop', true)).toBeNull();
    expect(view(id)).toBeUndefined();
    expect(publicListing().files.some((f) => f.file.id === id)).toBe(false);
    expect(addressFiles(resolveAddress(collection(c).slug)!, false)).toEqual([]);
    expect(downloadState().trash).toMatchObject([{ id, daysLeft: 30 }]);
    // Çöpteyken koleksiyon kaydedilse de dosya geri gelince yerindedir.
    saveCollection({ id: c, title: 'Çöplü', visibility: 'public', files: [] });
    await purgeDownloadTrash();
    restoreDownloads([id]);
    expect(view(id)).toMatchObject({ slug: 'cop', downloadCount: 1, collectionId: c, visibility: 'public' });

    trashDownloads([id]);
    const key = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.downloadId, id)).get()!.fileKey;
    // Çöpte olmayan dosya kalıcı silinemez.
    const kept = await upload('duran.txt');
    expect(await purgeDownloadTrash([kept])).toEqual([]);
    expect((await purgeDownloadTrash(undefined, Date.now() + 31 * 86_400_000)).map((r) => r.id)).toEqual([id]);
    expect(await openFile(key)).toBeNull();
    expect(row(kept)).toBeTruthy();
  });

  it('sıra: liste ve koleksiyon kendi sırasını tutar; toplu ekleme sona ekler', async () => {
    const [a, b, c] = [await upload('sira-a.txt'), await upload('sira-b.txt'), await upload('sira-c.txt')];
    const set = saveCollection({ title: 'Sıralı', visibility: 'public', files: [c, a] });
    moveToCollection([b, a], set);
    expect(collection(set).files).toEqual([c, a, b]);
    reorderDownloads([a, b, c]);
    expect(downloadState().downloads.slice(0, 3).map((d) => d.id)).toEqual([a, b, c]);
    expect(collection(set).files).toEqual([c, a, b]);
    expect(addressFiles(resolveAddress(collection(set).slug)!, false).map((f) => f.file.id)).toEqual([c, a, b]);
    moveToCollection([a], null);
    expect(collection(set).files).toEqual([c, b]);
  });

  it('uyarı: bitişine bir hafta kalan ve sınırının yüzde sekseni dolan dosya', async () => {
    const id = await upload('uyari.txt');
    const before = closingSoon();
    expect(warningOf(row(id))).toBeNull();
    setExpiry([id], new Date(Date.now() + 3 * 86_400_000).toISOString());
    expect(warningOf(row(id))).toBe('expiring');
    expect(closingSoon()).toBe(before + 1);
    setExpiry([id], new Date(Date.now() + 30 * 86_400_000).toISOString());
    expect(warningOf(row(id))).toBeNull();
    setExpiry([id], '');
    expect(row(id).expiresAt).toBeNull();
    saveDownload({ id, title: 'Uyarı', visibility: 'public', maxDownloads: 5 });
    for (let i = 0; i < 3; i++) countDownload(row(id));
    expect(warningOf(row(id))).toBeNull();
    countDownload(row(id));
    expect(warningOf(row(id))).toBe('near-limit');
    // Sınırı dolan ya da kapalı dosya artık "yakında" değildir.
    countDownload(row(id));
    expect(warningOf(row(id))).toBeNull();
  });

  it('kaynak: sitenin sayfası, başka site ya da doğrudan; uydurma değer yazılmaz', () => {
    const own = { host: 'blog.example', key: 'dosya' };
    const from = (r: string | null) => sourceFrom(r, own);
    expect(from(null)).toBe('direct');
    expect(from('https://www.google.com/search?q=gizli')).toBe('google.com');
    expect(from('https://blog.example/yazilar/bir-yazi?x=1')).toBe('/yazilar/bir-yazi');
    expect(from(`${env.siteUrl}/yazilar/bir-yazi`)).toBe('/yazilar/bir-yazi');
    expect(from('https://blog.example/indirilenler')).toBe('list');
    expect(from('https://blog.example/indirilenler/baska')).toBe('collection');
    expect(from('https://blog.example/indirilenler/dosya')).toBe('direct');
    expect(cleanSource('list')).toBe('list');
    expect(cleanSource('/yazilar/bir-yazi')).toBe('/yazilar/bir-yazi');
    expect(cleanSource('<script>')).toBe('direct');
    expect(cleanSource('/yonetim/x')).toBe('direct');
  });

  it('istatistik: gün, sürüm ve kaynak kırılımı, toplamlar ve CSV', async () => {
    const id = await upload('sayac.txt');
    saveDownload({ id, title: '=Sayaç, dosyası', visibility: 'public' });
    const first = row(id).versionId!;
    const total = downloadsTotal(30);
    countDownload(row(id), first, 'list');
    countDownload(row(id), first, 'google.com');
    const { version } = publishVersion(id, await put('sayac-2.txt'), { label: '2.0' });
    countDownload(row(id), version.id, 'google.com');
    const s = downloadStats(id, 30);
    expect(s).toMatchObject({ total: 3, previous: 0, allTime: 3, versions: [{ label: 'sayac.txt', n: 2 }, { label: '2.0', n: 1 }], sources: [{ label: 'google.com', n: 2 }, { label: 'list', n: 1 }] });
    expect(s.series).toHaveLength(30);
    expect(s.series.at(-1)!.n).toBe(3);
    expect(downloadsTotal(30)).toBe(total + 3);
    expect(downloadsTotal(30, 30)).toBe(0);
    expect(topDownloads(30).find((r) => r.id === id)?.n).toBe(3);
    const csv = downloadsCsv(30, id);
    expect(csv.split('\n')[0]).toBe('\ufeffday,file,version,source,downloads');
    // Hesap tablosunda formül sayılacak ad metin olarak yazılır.
    expect(csv).toContain(`"'=Sayaç, dosyası",2.0,google.com,1`);
    // Kırılımı olmayan eski günler de toplamda kaybolmaz.
    db.delete(schema.downloadSources).where(and(eq(schema.downloadSources.downloadId, id), eq(schema.downloadSources.source, 'list'))).run();
    expect(downloadsCsv(30, id)).toContain(`"'=Sayaç, dosyası",,,1`);
  });

  it('yeni sürüm webhook’a bildirilir; gizli bağlantının adresi gönderilmez', async () => {
    addWebhook({ url: 'https://hook.example/x', events: ['download.version'] });
    const last = () => JSON.stringify(db.select().from(schema.outbox).all().at(-1));
    const open = await upload('duyuru.txt');
    publishVersion(open, await put('duyuru-2.txt'), { label: '2' });
    expect(last()).toContain('download.version');
    expect(last()).toContain('/indirilenler/duyuru');
    const hidden = await upload('gizli-duyuru.txt', 'unlisted');
    publishVersion(hidden, await put('gizli-duyuru-2.txt'), { label: '2' });
    expect(last()).toContain('gizli-duyuru-2.txt');
    expect(last()).not.toContain(row(hidden).token);
  });

  it('kullanım: yazılarda, eski adresle de verilse, bağlantının bulunduğu yer listelenir', async () => {
    const id = await upload('kullanilan.txt');
    const post = db.insert(schema.posts).values({}).returning().get();
    db.insert(schema.postTranslations).values({ postId: post.id, locale: 'tr', title: 'Bağlantılı yazı', slug: 'baglantili-yazi', body: `Bkz. [dosya](/indirilenler/kullanilan).` }).run();
    expect(downloadUsage().get(`f${id}`)).toMatchObject([{ label: expect.stringContaining('Bağlantılı yazı') }]);
    saveDownload({ id, title: 'Kullanılan', slug: 'baska-adres', visibility: 'public' });
    expect(downloadUsage().get(`f${id}`)).toHaveLength(1);
    const page = db.insert(schema.sitePages).values({ status: 'published', publishedAt: new Date() }).returning().get();
    db.insert(schema.sitePageTranslations).values({ pageId: page.id, locale: 'tr', title: 'Bağlantılı sayfa', slug: 'baglantili-sayfa', body: '[dosya](/indirilenler/baska-adres)' }).run();
    expect(downloadUsage().get(`f${id}`)).toContainEqual({ label: expect.stringContaining('Bağlantılı sayfa'), href: expect.stringMatching(new RegExp(`/pages/${page.id}$`)) });
  });

  it('düzenleyici ve site araması: kapalı dosya önerilmez, gizli dosya belirteciyle gelir; sitede yalnızca listelenenler çıkar', async () => {
    const open = await upload('aranan-rapor.pdf');
    const hidden = await upload('aranan-gizli.pdf', 'unlisted');
    const closed = await upload('aranan-kapali.pdf', 'closed');
    const paths = downloadTargets('tr', 'aranan').map((t) => t.path);
    expect(paths).toContain('/indirilenler/aranan-rapor');
    expect(paths).toContain(`/indirilenler/${row(hidden).token}`);
    expect(paths).toHaveLength(2);
    expect(row(closed).visibility).toBe('closed');

    const found = () => search('tr', 'aranan').downloads.map((r) => r.href);
    expect(found()).toEqual([]);
    saveModule('downloads', { settings: { listing: true } });
    expect(found()).toEqual(['/indirilenler/aranan-rapor']);
    expect(open).toBeGreaterThan(0);
    saveModule('downloads', { settings: { listing: false } });
  });

  it('açıklama Markdown’dır; eskiden düz metin olan alanın satır sonları korunur', () => {
    const html = renderMarkdown(downloadDescription({ description: 'Birinci satır\nİkinci **kalın**', i18n: {} }, 'tr'), { plain: true, locale: 'tr' });
    expect(html).toMatch(/Birinci satır<br\s*\/?>/);
    expect(html).toContain('<strong>kalın</strong>');
  });
});
