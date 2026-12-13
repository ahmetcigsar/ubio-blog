// Medya kütüphanesi: kullanım haritası, süzgeçler, kullanılan görselin silinmemesi ve yazı metnindeki boş alt metnin
// görselin kütüphanedeki alt metnine düşmesi.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

const image = (id: string, alt: string | null) =>
  db.insert(schema.images).values({ id, originalKey: `originals/${id}.png`, width: 800, height: 600, variants: [], alt }).run();

describe('medya kütüphanesi', async () => {
  const { imageUsage, listMediaAssets, deleteUnusedImages } = await import('../src/lib/server/images');
  const { renderMarkdown } = await import('../src/lib/server/markdown');

  // Kapak (alt metinsiz), yazı metninde geçen (alt metinsiz), alt metinli ve hiçbir yerde geçmeyen görseller.
  image('kapakGorsel1', null);
  image('metinGorsel1', null);
  image('altliGorsel1', 'Masada bir fincan kahve');
  image('bosGorsel001', null);
  const cat = db.insert(schema.categories).values({ title: 'Filmler', slug: 'filmler-kutuphane' }).returning({ id: schema.categories.id }).get();
  const mediaId = db.insert(schema.mediaItems).values({ categoryId: cat.id, kind: 'film', title: 'Kapaklı film', slug: 'kapakli-film', status: 'done', consumedAt: new Date(), imageId: 'kapakGorsel1' }).returning({ id: schema.mediaItems.id }).get().id;
  const postId = db.insert(schema.posts).values({ status: 'draft' }).returning({ id: schema.posts.id }).get().id;
  db.insert(schema.postTranslations).values({ postId, locale: 'tr', title: 'Kahve yazısı', slug: 'kahve-yazisi', body: '![](/dev-media/originals/metinGorsel1.png)\n\n![](/dev-media/originals/altliGorsel1.png)' }).run();

  it('kullanıldığı yerleri etiket ve düzenleme adresiyle bulur', () => {
    const usage = imageUsage();
    expect(usage.get('kapakGorsel1')).toEqual([{ label: 'Kayıt: Kapaklı film', href: `/yonetim/medya/${mediaId}` }]);
    expect(usage.get('metinGorsel1')).toEqual([{ label: 'Yazı: Kahve yazısı', href: `/yonetim/yazilar/${postId}` }]);
    expect(usage.has('bosGorsel001')).toBe(false);
  });

  it('süzgeçler: kapaklar alt metin denetimine girmez', () => {
    const ids = (filter: 'content' | 'covers' | 'unused' | 'noalt' | 'all') => listMediaAssets({ filter }).items.map((i) => i.id).sort();
    expect(ids('covers')).toEqual(['kapakGorsel1']);
    expect(ids('unused')).toEqual(['bosGorsel001']);
    expect(ids('noalt')).toEqual(['bosGorsel001', 'metinGorsel1']);
    expect(ids('content')).not.toContain('kapakGorsel1');
    expect(listMediaAssets({ filter: 'all' }).items.find((i) => i.id === 'kapakGorsel1')?.cover).toBe(true);
  });

  it('kullanılan görsel silinmez', async () => {
    const res = await deleteUnusedImages(['kapakGorsel1', 'metinGorsel1']);
    expect(res).toEqual({ deleted: [], blocked: ['kapakGorsel1', 'metinGorsel1'] });
    expect(imageUsage().has('kapakGorsel1')).toBe(true);
  });

  it('yazıdaki boş alt metin kütüphanedekine düşer; yazılmış alt metin korunur', () => {
    expect(renderMarkdown('![](/dev-media/originals/altliGorsel1.png)')).toContain('alt="Masada bir fincan kahve"');
    expect(renderMarkdown('![Kendi metnim](/dev-media/originals/altliGorsel1.png)')).toContain('alt="Kendi metnim"');
    // İkisi de boşsa süs görseli: alt boş kalır.
    expect(renderMarkdown('![](/dev-media/originals/bosGorsel001.png)')).toContain('alt=""');
  });
});

describe('görseli değiştir: sürümlü dosya adları', async () => {
  const { imageIdsIn, imageVersion, imageUrl } = await import('../src/lib/server/images');
  const { letterHtml } = await import('../src/lib/server/newsletter');

  it('sürümlü adreslerden de kimlik okunur', () => {
    expect(imageIdsIn('/img/abcdefghijkl/960.webp /img/abcdefghijkl/v3/960.webp')).toEqual(['abcdefghijkl', 'abcdefghijkl']);
    expect(imageIdsIn('https://cdn.ornek.com/originals/abcdefghijkl-v2.jpg')).toEqual(['abcdefghijkl']);
    expect(imageIdsIn('/originals/abcdefghijkl.png')).toEqual(['abcdefghijkl']);
  });

  it('sürüm, kimlikten sonraki addan okunur (kimlik "-v2" ile bitse bile)', () => {
    expect(imageVersion({ id: 'abcdefghijkl', originalKey: 'originals/abcdefghijkl.png' })).toBe(1);
    expect(imageVersion({ id: 'abcdefghijkl', originalKey: 'originals/abcdefghijkl-v4.png' })).toBe(4);
    expect(imageVersion({ id: 'abcdefghi-v2', originalKey: 'originals/abcdefghi-v2.png' })).toBe(1);
    expect(imageVersion({ id: 'abcdefghi-v2', originalKey: 'originals/abcdefghi-v2-v3.png' })).toBe(3);
  });

  it('bülten, metinde eski adresiyle duran görselin şimdiki dosyasını kullanır', () => {
    db.insert(schema.images).values({ id: 'surumluGrsl1', originalKey: 'originals/surumluGrsl1-v2.png', width: 800, height: 600, variants: [], alt: null }).run();
    const html = letterHtml('![Fincan](https://ahmet.bio/originals/surumluGrsl1.png)');
    const now = imageUrl(db.select().from(schema.images).all().find((r) => r.id === 'surumluGrsl1')!, 1600);
    expect(now).toContain('surumluGrsl1-v2.png');
    expect(html).toContain('surumluGrsl1-v2.png');
    expect(html).not.toContain('originals/surumluGrsl1.png');
    // Sitede olmayan görsel olduğu gibi kalır.
    expect(letterHtml('![x](https://baska.example/a.png)')).toContain('https://baska.example/a.png');
  });
});
