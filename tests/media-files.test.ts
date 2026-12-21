// Medya kütüphanesinin dosya tarafı: yükleme (üstveri, özet, yinelenen), arama ve süzgeçler, dil başına alt metin,
// odak ve renk, galeri ve oynatıcı çıktısı, kırpma, çöp kutusu, "çıkar ve sil", eski görsellerin taranması, onarım.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

const EXIF = { IFD0: { Make: 'Gizli Kamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 0/1 0/1' } };
const jpeg = async (background: string, width = 1200, height = 800) => new Uint8Array(await sharp({ create: { width, height, channels: 3, background } }).jpeg().withExif(EXIF).toBuffer());
const MP4 = new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypmp42'), 0, 0, 0, 0, ...Buffer.from('mp42isom'), 1, 2, 3, 4]);
const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');

describe('medya kütüphanesi: dosyalar', async () => {
  const m = await import('../src/lib/server/images');
  const { renderMarkdown, clearRenderCache } = await import('../src/lib/server/markdown');
  const { filesLocation } = await import('../src/platform/node/files');
  const { putObject, readObject, TRASH_PREFIX } = await import('../src/lib/server/storage');
  const row = (id: string) => db.select().from(schema.images).where(eq(schema.images.id, id)).get()!;
  const onDisk = (key: string) => existsSync(join(filesLocation(), key));
  const md = (id: string, alt = '') => `![${alt}](${m.imageUrl(row(id), 1600)})`;

  const red = (await m.addImage(await jpeg('#cc2200'), 'image/jpeg', 'Kırmızı duvar', { name: 'klasor/Kirmizi-Duvar.jpg' })).id;
  const blue = (await m.addImage(await jpeg('#1144cc'), 'image/jpeg', undefined, { name: 'mavi.jpg' })).id;

  it('üstveri atılır; ad, büyüklük, özet ve renk kaydedilir', async () => {
    const r = row(red);
    expect(r).toMatchObject({ kind: 'image', name: 'Kirmizi-Duvar.jpg', width: 1200, height: 800 });
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(r.totalBytes!).toBeGreaterThan(r.bytes!);
    const stored = (await readObject(r.originalKey))!;
    expect(stored.byteLength).toBe(r.bytes);
    expect(Buffer.from(stored).toString('latin1')).not.toContain('Gizli Kamera');
  });

  it('aynı dosya ikinci kez saklanmaz; boş alt metni yeni yüklemeden alır', async () => {
    const again = await m.addImage(await jpeg('#1144cc'), 'image/jpeg', 'Mavi duvar', { name: 'baska-ad.jpg' });
    expect(again).toEqual({ id: blue, duplicate: true });
    expect(row(blue)).toMatchObject({ alt: 'Mavi duvar', name: 'mavi.jpg' });
  });

  it('içeriği türüne uymayan dosya ve izinsiz tür reddedilir', async () => {
    await expect(m.addImage(new TextEncoder().encode('<html>'), 'image/png')).rejects.toThrow(m.ImageError);
    // Görsel dışındaki dosyalar yalnızca kütüphane yüklemesinde kabul edilir (kapak, profil görseli video olamaz).
    await expect(m.addImage(MP4, 'video/mp4')).rejects.toThrow(m.ImageError);
    await expect(m.addImage(PDF, 'video/mp4', undefined, { files: true })).rejects.toThrow(m.ImageError);
  });

  it('arama ad, etiket ve alt metne bakar; sayılar, etiketler ve sıralama döner', () => {
    m.tagImages([red, blue], { add: ' Seyahat ' });
    m.tagImages([red], { add: 'duvar' });
    expect(row(red).tags).toEqual(['duvar', 'seyahat']);
    const find = (q: string) => m.listMediaAssets({ filter: 'content', q }).items.map((i) => i.id);
    expect(find('KIRMIZI-duvar')).toEqual([red]);
    expect(find('seyahat').sort()).toEqual([blue, red].sort());
    expect(find('mavi duvar')).toEqual([blue]);
    const page = m.listMediaAssets({ filter: 'content', tag: 'duvar' });
    expect(page.items.map((i) => i.id)).toEqual([red]);
    expect(page.tags).toEqual([{ tag: 'duvar', n: 1 }, { tag: 'seyahat', n: 2 }]);
    expect(page.counts.content).toBe(2);
    expect(page.counts.unused).toBe(2);
    expect(page.bytes).toBe(row(red).totalBytes! + row(blue).totalBytes!);
    expect(m.listMediaAssets({ filter: 'content', sort: 'name' }).items.map((i) => i.name)).toEqual(['Kirmizi-Duvar.jpg', 'mavi.jpg']);
    m.tagImages([red], { remove: 'duvar' });
    expect(row(red).tags).toEqual(['seyahat']);
  });

  it('alt metin dile göre seçilir; o dilde yoksa genel alt metin', () => {
    m.setImageAlt(red, 'Red wall', 'en');
    clearRenderCache();
    expect(renderMarkdown(md(red), { locale: 'en' })).toContain('alt="Red wall"');
    expect(renderMarkdown(md(red), { locale: 'tr' })).toContain('alt="Kırmızı duvar"');
    expect(renderMarkdown(md(red, 'Yazıdaki metin'), { locale: 'en' })).toContain('alt="Yazıdaki metin"');
    m.setImageAlt(red, '', 'en');
    expect(row(red).alts).toEqual({});
  });

  it('odak noktası ve yer tutucu renk çıktıya yazılır', () => {
    m.setImageFocus(red, [20.4, 130]);
    expect(m.imageSources(row(red)).position).toBe('20% 100%');
    clearRenderCache();
    const html = renderMarkdown(md(red));
    expect(html).toContain(`background-color:${row(red).color}`);
    expect(html).toContain('object-position:20% 100%');
    m.setImageFocus(red, null);
    expect(m.imageSources(row(red)).position).toBeNull();
  });

  it('art arda duran görseller galeri olur; tek görsel ve metin içindeki görsel olmaz', () => {
    clearRenderCache();
    const gallery = renderMarkdown(`${md(red, 'a')}\n${md(blue, 'b')}`);
    expect(gallery).toContain('<div class="gallery" data-n="2"><picture>');
    expect(gallery.match(/<picture>/g)).toHaveLength(2);
    expect(renderMarkdown(md(red, 'a'))).not.toContain('gallery');
    expect(renderMarkdown(`Metin ${md(red, 'a')} ${md(blue, 'b')}`)).not.toContain('gallery');
    expect(renderMarkdown(`${md(red, 'a')}\n\n${md(blue, 'b')}`)).not.toContain('gallery');
  });

  it('video, ses ve PDF kütüphaneye girer; metinde oynatıcı ve bağlantı olur', async () => {
    const video = (await m.addImage(MP4, 'video/mp4', 'Tanıtım filmi', { files: true, name: 'klip.mp4' })).id;
    const pdf = (await m.addImage(PDF, 'application/pdf', undefined, { files: true, name: 'rapor.pdf' })).id;
    expect(row(video)).toMatchObject({ kind: 'video', variants: [], originalKey: `originals/${video}.mp4` });
    clearRenderCache();
    expect(renderMarkdown(md(video))).toContain(`<video controls playsinline preload="metadata" src="/media/originals/${video}.mp4" aria-label="Tanıtım filmi"></video>`);
    expect(renderMarkdown(`![](/media/originals/${pdf}.pdf)`)).toContain(`<a href="/media/originals/${pdf}.pdf">rapor.pdf</a>`);
    const files = m.listMediaAssets({ filter: 'files' });
    expect(files.items.map((i) => i.id).sort()).toEqual([pdf, video].sort());
    expect(m.listMediaAssets({ filter: 'content', pictures: true }).items.some((i) => i.id === video)).toBe(false);
    expect(m.listMediaAssets({ filter: 'noalt' }).items.some((i) => i.id === pdf)).toBe(false);
    // Video bir görselle değiştirilemez.
    await expect(m.replaceImage(video, await jpeg('#000000'), 'image/jpeg')).rejects.toThrow(m.ImageError);
    await expect(m.editImageFile(video, { rotate: 90 })).rejects.toThrow(m.ImageError);
    await m.deleteImage(video);
    await m.deleteImage(pdf);
    await m.purgeImageTrash({ all: true });
  });

  it('kırpma ve döndürme yeni sürüm üretir', async () => {
    const before = row(blue);
    m.setImageFocus(blue, [10, 10]);
    await m.editImageFile(blue, { crop: { x: 100 / 1200, y: 50 / 800, width: 0.5, height: 0.375 } });
    let r = row(blue);
    expect([r.width, r.height]).toEqual([600, 300]);
    expect(r.originalKey).toBe(`originals/${blue}-v2.jpg`);
    expect(r.focusX).toBeNull();
    expect(r.alt).toBe(before.alt);
    expect(onDisk(before.originalKey)).toBe(false);
    await m.editImageFile(blue, { rotate: 90 });
    r = row(blue);
    expect([r.width, r.height]).toEqual([300, 600]);
    expect(m.imageVersion(r)).toBe(3);
  });

  it('çöp kutusu: silinen görsel aynı kimlik ve dosyalarla geri alınır, sonra kalıcı silinir', async () => {
    const before = row(blue);
    await m.deleteImage(blue);
    expect(db.select().from(schema.images).where(eq(schema.images.id, blue)).get()).toBeUndefined();
    expect(m.listImageTrash()).toMatchObject([{ id: blue, name: 'mavi.jpg', daysLeft: 45 }]);
    expect(onDisk(before.originalKey)).toBe(false);
    expect((await m.trashedPreview(blue))?.type).toBe('image/webp');

    expect(await m.restoreImages([blue])).toEqual({ restored: [blue], gone: [] });
    expect(row(blue)).toMatchObject({ originalKey: before.originalKey, alt: before.alt, tags: before.tags });
    expect(row(blue).variants).toEqual(before.variants);
    for (const v of before.variants) expect(onDisk(v.key)).toBe(true);
    expect(m.imageTrashCount()).toBe(0);

    await m.deleteImage(blue);
    // Süresi dolmamış çöp zamanlanmış turda kalır.
    expect(await m.purgeImageTrash()).toBe(0);
    expect(await m.purgeImageTrash({ ids: [blue] })).toBe(1);
    expect(onDisk(TRASH_PREFIX + before.originalKey)).toBe(false);
    expect(await m.restoreImages([blue])).toEqual({ restored: [], gone: [] });
  });

  it('çöpteki dosyası kaybolan görsel geri alınamaz', async () => {
    const id = (await m.addImage(await jpeg('#00aa55', 300, 200), 'image/jpeg')).id;
    const key = row(id).originalKey;
    await m.deleteImage(id);
    rmSync(join(filesLocation(), TRASH_PREFIX, key));
    expect(await m.restoreImages([id])).toEqual({ restored: [], gone: [id] });
    await m.purgeImageTrash({ all: true });
  });

  it('“çıkar ve sil”: görsel metinlerden çıkar, kapak boşalır, görsel çöpe gider', async () => {
    const url = m.imageUrl(row(red), 1600);
    expect(m.withoutImage(`Önce\n\n![a](${url} "Altyazı")\n\nSonra ![b](${url}) metin ve [dosya](${url}).\n\n![c](/media/img/baskaGorsel1/960.webp)`, red)).toBe('Önce\n\nSonra  metin ve dosya.\n\n![c](/media/img/baskaGorsel1/960.webp)');
    const postId = db.insert(schema.posts).values({ status: 'draft', coverImageId: red }).returning({ id: schema.posts.id }).get().id;
    db.insert(schema.postTranslations).values({ postId, locale: 'tr', title: 'Duvar yazısı', slug: 'duvar-yazisi', body: `Giriş\n\n![Duvar](${url})\n\nSon` }).run();
    expect(m.imageUsage().get(red)?.length).toBe(2);
    expect((await m.deleteUnusedImages([red])).blocked).toEqual([red]);

    await m.detachAndDelete(red);
    expect(db.select().from(schema.postTranslations).where(eq(schema.postTranslations.postId, postId)).get()!.body).toBe('Giriş\n\nSon');
    expect(db.select().from(schema.posts).where(eq(schema.posts.id, postId)).get()!.coverImageId).toBeNull();
    expect(m.listImageTrash().map((t) => t.id)).toEqual([red]);
    expect(m.imageUsage().has(red)).toBe(false);
  });

  it('gönderilmiş bültendeki görsel kendiliğinden çıkarılmaz', async () => {
    const id = (await m.addImage(await jpeg('#aa00aa', 300, 200), 'image/jpeg')).id;
    db.insert(schema.newsletterIssues).values({ kind: 'letter', status: 'sent', subject: 'Mart bülteni', body: md(id) }).run();
    await expect(m.detachAndDelete(id)).rejects.toThrow(/Mart bülteni/);
    expect(row(id)).toBeDefined();
  });

  it('eski görseller taranır: üstveri atılır, büyüklük ve özet yazılır', async () => {
    const data = await jpeg('#777777', 200, 100);
    await putObject('originals/eskiGorsel01.jpg', data, 'image/jpeg');
    db.insert(schema.images).values({ id: 'eskiGorsel01', originalKey: 'originals/eskiGorsel01.jpg', width: 200, height: 100, variants: [], alt: null }).run();
    db.insert(schema.images).values({ id: 'kayipGorsel1', originalKey: 'originals/kayipGorsel1.jpg', width: 1, height: 1, variants: [], alt: null }).run();
    expect(m.listMediaAssets({ filter: 'content' }).pending).toBe(2);
    expect(await m.imageBackfillTick()).toBe(1);
    const r = row('eskiGorsel01');
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.bytes!).toBeLessThan(data.byteLength);
    expect(Buffer.from((await readObject(r.originalKey))!).toString('latin1')).not.toContain('Gizli Kamera');
    // Dosyası okunamayan görsel işaretlenir ve yeniden denenmez.
    expect(row('kayipGorsel1').hash).toBe('-');
    expect(await m.imageBackfillTick()).toBe(0);
    db.delete(schema.images).where(eq(schema.images.id, 'kayipGorsel1')).run();
  });

  it('dosya denetimi eksik boyutu bulur; onarım özgün dosyadan yeniden üretir', async () => {
    const id = (await m.addImage(await jpeg('#335577', 1000, 600), 'image/jpeg', 'Onarılacak')).id;
    const lost = row(id).variants[0]!.key;
    rmSync(join(filesLocation(), lost));
    m.startHealthCheck();
    await expect.poll(() => m.mediaHealth().running, { timeout: 5000 }).toBeNull();
    expect(m.mediaHealth().last?.problems).toEqual([{ id, label: 'Onarılacak', original: false, variants: 1 }]);
    // Denetimin sonucu ayarlarda durur ama kullanım sayılmaz.
    expect(m.imageUsage().has(id)).toBe(false);
    await m.regenerateImage(id);
    expect(onDisk(lost)).toBe(true);
    expect(m.mediaHealth().last?.problems).toEqual([]);
  });
});
