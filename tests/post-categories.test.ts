// Yazı kategorileri: kaydetme, adres değişince yönlendirme, silme, yazı listesinde süzme, toplu taşıma ve içe aktarma.
import './setup';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { listPosts } from '../src/lib/server/content';
import { bulkPosts } from '../src/lib/server/posts';
import { deletePostCategory, ensurePostCategory, getPostCategory, postCategoryBySlug, postCategoryPath, PostCategoryError, savePostCategory } from '../src/lib/server/post-categories';
import { fromMarkdown, fromWordPress, importPosts } from '../src/lib/server/post-importer';
import { resolveRedirect } from '../src/lib/server/redirects';

const { posts, postTranslations } = schema;
const addPost = (slug: string, categoryId: number | null) => {
  const { id } = db.insert(posts).values({ status: 'published', publishedAt: new Date(Date.now() - 60_000), categoryId }).returning({ id: posts.id }).get();
  db.insert(postTranslations).values({ postId: id, locale: 'tr', title: slug, slug, body: 'Metin' }).run();
  return id;
};

describe('yazı kategorileri', () => {
  it('kaydedilir; adres başlıktan üretilir ve yazıların altındadır', () => {
    const id = savePostCategory({ title: 'Teknoloji' }, null);
    const c = getPostCategory(id)!;
    expect(c.slug).toBe('teknoloji');
    expect(postCategoryPath('tr', c)).toBe('/yazilar/kategori/teknoloji');
    expect(postCategoryBySlug('tr', 'teknoloji')?.id).toBe(id);
  });

  it('aynı adres iki kategoride olamaz; ad zorunludur', () => {
    savePostCategory({ title: 'Seyahat' }, null);
    expect(() => savePostCategory({ title: 'Gezi', slug: 'seyahat' }, null)).toThrow(PostCategoryError);
    expect(() => savePostCategory({ title: '  ' }, null)).toThrow(PostCategoryError);
  });

  it('adres değişince eski adres yenisine yönlenir', () => {
    const id = savePostCategory({ title: 'Notlar' }, null);
    savePostCategory({ title: 'Notlar', slug: 'kisa-notlar' }, id);
    expect(resolveRedirect('/yazilar/kategori/notlar')?.to).toBe('/yazilar/kategori/kisa-notlar');
  });

  it('yazı listesi kategoriye göre süzülür; toplu işlemle taşınır', async () => {
    const tech = postCategoryBySlug('tr', 'teknoloji')!.id;
    const travel = postCategoryBySlug('tr', 'seyahat')!.id;
    const a = addPost('kategori-a', tech);
    const b = addPost('kategori-b', null);
    expect(listPosts('tr', { category: tech }).map((r) => r.post.id)).toContain(a);
    expect(listPosts('tr', { category: tech }).map((r) => r.post.id)).not.toContain(b);
    expect(await bulkPosts([a, b], 'setCategory', undefined, { category: travel })).toBe(2);
    expect(db.select({ c: posts.categoryId }).from(posts).where(eq(posts.id, b)).get()?.c).toBe(travel);
    await expect(bulkPosts([a], 'setCategory', undefined, { category: 99_999 })).rejects.toThrow();
    expect(await bulkPosts([a], 'setCategory', undefined, { category: null })).toBe(1);
  });

  it('silinen kategorinin yazıları kategorisiz kalır, adresi yazılara yönlenir', () => {
    const id = savePostCategory({ title: 'Geçici' }, null);
    const p = addPost('gecici-yazi', id);
    deletePostCategory(id);
    expect(getPostCategory(id)).toBeNull();
    expect(db.select({ c: posts.categoryId }).from(posts).where(eq(posts.id, p)).get()?.c).toBeNull();
    expect(resolveRedirect('/yazilar/kategori/gecici')?.to).toBe('/yazilar');
  });

  it('içe aktarmada kategori adıyla bulunur ya da açılır', () => {
    expect(ensurePostCategory('teknoloji')).toBe(postCategoryBySlug('tr', 'teknoloji')!.id);
    const id = ensurePostCategory('Fotoğraf')!;
    expect(getPostCategory(id)?.slug).toBe('fotograf');
  });
});

describe('içe aktarma', () => {
  it('Markdown: category alanı, yoksa categories listesinin ilki', () => {
    expect(fromMarkdown('a.md', '---\ntitle: A\ncategory: Teknoloji\ncategories: [Bir, İki]\ntags: [x]\n---\nMetin')).toMatchObject({ category: 'Teknoloji', tags: ['x', 'Bir', 'İki'] });
    expect(fromMarkdown('b.md', '---\ntitle: B\ncategories: [Gezi, Deniz]\n---\nMetin')).toMatchObject({ category: 'Gezi', tags: ['Deniz'] });
    expect(fromMarkdown('c.md', '---\ntitle: C\n---\nMetin')).toMatchObject({ category: null });
  });

  it('WordPress: ilk kategori yazının kategorisidir, diğerleri etikettir; "Genel" sayılmaz', async () => {
    const xml = `<rss><channel><language>tr</language><item><title>Kahve</title><link>https://wp.site/kahve/</link><wp:post_id>5</wp:post_id><wp:post_name>kahve-yazisi</wp:post_name><wp:post_type>post</wp:post_type><wp:status>publish</wp:status><wp:post_date_gmt>2024-01-02 10:00:00</wp:post_date_gmt><content:encoded><![CDATA[<p>Metin</p>]]></content:encoded><category domain="category" nicename="genel"><![CDATA[Genel]]></category><category domain="category" nicename="yemek"><![CDATA[Yemek]]></category><category domain="category" nicename="icecek"><![CDATA[İçecek]]></category><category domain="post_tag" nicename="sabah"><![CDATA[Sabah]]></category></item></channel></rss><!-- wordpress.org/export/1.2/ -->`;
    expect(fromWordPress(xml)[0]).toMatchObject({ category: 'Yemek', tags: ['İçecek', 'Sabah'] });
    const result = await importPosts('wp.xml', Buffer.from(xml), { locale: 'tr', drafts: false, images: false });
    expect(result.added).toBe(1);
    const row = db.select({ c: posts.categoryId }).from(postTranslations).innerJoin(posts, eq(posts.id, postTranslations.postId)).where(eq(postTranslations.slug, 'kahve-yazisi')).get();
    expect(getPostCategory(row?.c)?.title).toBe('Yemek');
  });
});
