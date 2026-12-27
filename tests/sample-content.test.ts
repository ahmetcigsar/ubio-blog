// Örnek içerik: sekiz dilin metinleri aynı yapıdadır; eklenen yazılar tek çağrıyla silinir, sahibinin dokunduğu kalır.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, schema } from '../src/db';
import { slugify } from '../src/lib/format';
import { allLanguages } from '../src/lib/i18n';
import { getSettings } from '../src/lib/server/content';
import { renderMarkdown } from '../src/lib/server/markdown';
import { addSampleContent, canAddSamples, removeSampleContent, SAMPLE_COUNT, sampleContent, sampleText } from '../src/lib/server/sample-content';
import { setupState } from '../src/lib/server/setup';

// Kaç dosya okuması başarısız olsun: depo hatası denemesi için.
const broken = vi.hoisted(() => ({ left: 0 }));
vi.mock('@platform/files', async (original) => {
  const real = await original<typeof import('../src/platform/node/files')>();
  return { ...real, readBundled: async (url: string) => (broken.left-- > 0 ? Promise.reject(new Error('depo yanıt vermedi')) : real.readBundled(url)) };
});

const { posts, postCategories, images, redirects, settings } = schema;
const count = (t: typeof posts | typeof postCategories | typeof redirects) => db.select().from(t).all().length;
const live = () => db.select().from(images).all();

describe('metinler', () => {
  it('her dilde vardır, adresleri çakışmaz ve İngilizceyle aynı blokları taşır', async () => {
    const en = await sampleText('en');
    const shape = (body: string) => ({
      headings: body.match(/^## /gm)?.length ?? 0, boxes: body.match(/^> \[!\w+\]/gm) ?? [], items: body.match(/^(- |\d+\. )/gm)?.length ?? 0,
      rows: body.match(/^\|/gm)?.length ?? 0, notes: body.match(/\[\^1\]/g)?.length ?? 0,
    });
    for (const { code } of allLanguages()) {
      const t = await sampleText(code);
      if (code !== 'en') expect(t, code).not.toBe(en);
      const slugs = Object.values(t.posts).map((p) => slugify(p.title));
      expect(new Set(slugs).size, code).toBe(SAMPLE_COUNT.posts);
      expect(slugs.every(Boolean), code).toBe(true);
      expect(new Set(Object.values(t.categories).map((c) => slugify(c.title))).size, code).toBe(SAMPLE_COUNT.categories);
      for (const [key, p] of Object.entries(t.posts)) {
        expect(shape(p.body), `${code}/${key}`).toEqual(shape(en.posts[key as keyof typeof en.posts].body));
        expect(p.tags.length, `${code}/${key}`).toBe(en.posts[key as keyof typeof en.posts].tags.length);
        expect(p.title && p.excerpt && p.alt, `${code}/${key}`).toBeTruthy();
      }
    }
  });

  it('kutular, tablo, işaretli liste ve dipnot çizilir', async () => {
    const html = String(renderMarkdown((await sampleText('en')).posts.editor.body));
    for (const x of ['<table', 'task-done', '<details', 'callout', '<pre']) expect(html, x).toContain(x);
    expect(html).not.toContain('[^1]');
  });
});

describe('ekleme ve silme', () => {
  beforeEach(async () => {
    await removeSampleContent();
    for (const t of [posts, postCategories, redirects]) db.delete(t).run();
  });

  it('ekler, ikinci kez eklemez, hepsini siler', async () => {
    expect(canAddSamples()).toBe(true);
    await addSampleContent();
    await addSampleContent();
    expect(sampleContent()).toMatchObject({ posts: SAMPLE_COUNT.posts });
    expect(count(posts)).toBe(SAMPLE_COUNT.posts);
    expect(count(postCategories)).toBe(SAMPLE_COUNT.categories);
    const rows = db.select().from(posts).all();
    // Duyuru, webhook ve paylaşım gitmesin; görsel ve kategori her yazıda olsun.
    expect(rows.every((p) => p.status === 'published' && p.announce === false && p.liveAt && p.coverImageId && p.categoryId && p.publishedAt! < new Date())).toBe(true);
    expect(rows.filter((p) => p.featured)).toHaveLength(1);
    expect(live()).toHaveLength(SAMPLE_COUNT.posts);
    expect(live().every((i) => i.alt)).toBe(true);

    expect(await removeSampleContent()).toEqual({ removed: SAMPLE_COUNT.posts, kept: 0 });
    expect([count(posts), count(postCategories), count(redirects), live().length]).toEqual([0, 0, 0, 0]);
    expect(sampleContent()).toBeNull();
    expect(getSettings().sampleContent).toBeUndefined();
  }, 60_000);

  it('geçici hata yeniden denenir; süren hatada sitede yarım içerik kalmaz', async () => {
    // Hepsi, ya da üç görsel birlikte işlenirken yalnızca ilki.
    for (const left of [1000, 4]) {
      broken.left = left;
      await expect(addSampleContent()).rejects.toThrow('depo yanıt vermedi');
      expect([count(posts), count(postCategories), live().length, sampleContent()], String(left)).toEqual([0, 0, 0, null]);
    }
    broken.left = 1;
    await addSampleContent();
    expect(count(posts)).toBe(SAMPLE_COUNT.posts);
  }, 60_000);

  it('değiştirilen yazı kategorisi ve görseliyle kalır', async () => {
    await addSampleContent();
    const later = new Date(Date.now() + 2000);
    const [text, cover, bin] = db.select().from(posts).all();
    // Metni, yalnızca kapağı ya da kategorisi değişen ve çöpe atılan yazı.
    db.update(posts).set({ contentUpdatedAt: later, updatedAt: later }).where(eq(posts.id, text!.id)).run();
    db.update(posts).set({ updatedAt: later }).where(eq(posts.id, cover!.id)).run();
    db.update(posts).set({ updatedAt: later, deletedAt: later }).where(eq(posts.id, bin!.id)).run();
    expect(sampleContent()).toMatchObject({ posts: SAMPLE_COUNT.posts - 3 });
    expect(await removeSampleContent()).toEqual({ removed: SAMPLE_COUNT.posts - 2, kept: 2 });
    expect(db.select().from(posts).all().map((p) => p.id)).toEqual([text!.id, cover!.id]);
    expect([count(postCategories), live().length]).toEqual([new Set([text!.categoryId, cover!.categoryId]).size, 2]);
    // Artık kendi yazısı olan sitedir: örnek önerilmez.
    expect(canAddSamples()).toBe(false);
  }, 60_000);
});

describe('eski kurulumlar', () => {
  it('dört adımlı sihirbazı bitmiş site yeniden kuruluma dönmez; yarım kalan sürer', () => {
    const state = (value: string) => {
      db.insert(settings).values({ key: 'setup', value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
      return setupState()!.done;
    };
    expect(state('{"done":4}')).toBe(5);
    expect(state('{"done":3}')).toBe(3);
    expect(state('{"done":4,"steps":5}')).toBe(4);
    db.delete(settings).where(eq(settings.key, 'setup')).run();
  });
});
