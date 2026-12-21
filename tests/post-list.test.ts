// Yazılar listesi: SEO puanının veritabanında saklanması ve satırdan hızlı düzenleme.
import './setup';
import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { FormError, quickEditPost } from '../src/lib/server/admin';
import { postListRows } from '../src/lib/server/post-list';
import { savePostCategory } from '../src/lib/server/post-categories';

const { posts, postTranslations, postRevisions } = schema;
const addPost = (title: string, status: 'draft' | 'published' = 'draft', body = '') => {
  const { id } = db.insert(posts).values({ status, publishedAt: status === 'published' ? new Date(Date.now() - 60_000) : null }).returning({ id: posts.id }).get();
  db.insert(postTranslations).values({ postId: id, locale: 'tr', title, slug: title.toLowerCase().replace(/\s+/g, '-'), body }).run();
  return id;
};
const cacheOf = (id: number) => db.select({ c: postTranslations.seoCache }).from(postTranslations).where(and(eq(postTranslations.postId, id), eq(postTranslations.locale, 'tr'))).get()!.c;

describe('yazılar listesi: SEO puanı', () => {
  it('boş yazı zayıf puan alır; puan ve en büyük eksik veritabanına yazılır', () => {
    const id = addPost('Bos taslak');
    const row = postListRows().find((r) => r.id === id)!;
    expect(row.seo.tr!.score).toBeLessThan(50);
    expect(row.seo.tr!.tip).toBeTruthy();
    expect(cacheOf(id)).toMatchObject({ score: row.seo.tr!.score, tip: row.seo.tr!.tip });
  });

  it('metin değişmedikçe kayıtlı puan kullanılır; değişince yeniden hesaplanır', () => {
    const id = addPost('Puan denemesi');
    postListRows();
    const first = cacheOf(id)!;
    // Kayıtlı puan değiştirilirse (anahtar aynı kaldıkça) liste onu gösterir: yeniden hesaplamadığının kanıtı.
    db.update(postTranslations).set({ seoCache: { ...first, score: 99 } }).where(eq(postTranslations.postId, id)).run();
    expect(postListRows().find((r) => r.id === id)!.seo.tr!.score).toBe(99);
    db.update(postTranslations).set({ body: 'Yeni bir metin. '.repeat(50) }).where(eq(postTranslations.postId, id)).run();
    const after = postListRows().find((r) => r.id === id)!.seo.tr!.score;
    expect(after).not.toBe(99);
    expect(cacheOf(id)!.key).not.toBe(first.key);
  });
});

describe('yazılar listesi: hızlı düzenleme', () => {
  it('başlığı ve kategoriyi değiştirir; adres aynı kalır, eski başlık sürüm olur', () => {
    const id = addPost('Eski baslik', 'published', 'Yayındaki metin.');
    const category = savePostCategory({ title: 'Hızlı' }, null);
    const slug = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).get()!.slug;
    expect(quickEditPost(id, { titles: { tr: '  Yeni   başlık ' }, categoryId: category })).toBe(1);
    const t = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).get()!;
    expect(t.title).toBe('Yeni başlık');
    expect(t.slug).toBe(slug);
    expect(db.select().from(posts).where(eq(posts.id, id)).get()!.categoryId).toBe(category);
    expect(db.select().from(postRevisions).where(eq(postRevisions.postId, id)).all().some((r) => r.title === 'Eski baslik')).toBe(true);
  });

  it('boş başlık, olmayan kategori ve çöpteki yazı reddedilir; değişiklik yoksa 0', () => {
    const id = addPost('Sabit');
    expect(() => quickEditPost(id, { titles: { tr: '   ' } })).toThrow(FormError);
    expect(() => quickEditPost(id, { categoryId: 99999 })).toThrow(FormError);
    expect(quickEditPost(id, { titles: { tr: 'Sabit' } })).toBe(0);
    db.update(posts).set({ deletedAt: new Date() }).where(eq(posts.id, id)).run();
    expect(() => quickEditPost(id, { titles: { tr: 'Başka' } })).toThrow(FormError);
  });
});
