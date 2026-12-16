// Yazı içe aktarma: kendi dışa aktarımımız, Hugo/Jekyll biçimleri, WordPress ve Ghost; yönlendirmeler, diller, görseller.
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { htmlToMarkdown } from '../src/lib/server/html-to-markdown';
import { fromGhost, fromMarkdown, fromWordPress, importPosts } from '../src/lib/server/post-importer';
import { exportPosts } from '../src/lib/server/posts';
import { resolveRedirect } from '../src/lib/server/redirects';
import { unzip, zip } from '../src/lib/server/zip';

const opts = { locale: 'tr', drafts: false, images: false };
const bySlug = (locale: string, slug: string) => db.select({ tr: schema.postTranslations, post: schema.posts }).from(schema.postTranslations).innerJoin(schema.posts, eq(schema.posts.id, schema.postTranslations.postId)).where(and(eq(schema.postTranslations.locale, locale), eq(schema.postTranslations.slug, slug))).get();

describe('HTML → Markdown', () => {
  it('yazı etiketlerini çevirir', () => {
    expect(htmlToMarkdown('<h2>Başlık</h2><p>Bir <strong>kalın </strong>ve <a href="https://a.b/c">bağlantı</a>&nbsp;&amp; *yıldız*</p><ul><li>bir</li><li>iki<ol><li>iç</li></ol></li></ul>'))
      .toBe('## Başlık\n\nBir **kalın** ve [bağlantı](https://a.b/c) & \\*yıldız\\*\n\n- bir\n- iki\n  1. iç');
    expect(htmlToMarkdown('<pre><code class="language-js">a &lt; b\n  c()</code></pre><blockquote><p>söz</p></blockquote><script>kötü("<p>")</script>')).toBe('```js\na < b\n  c()\n```\n\n> söz');
    expect(htmlToMarkdown('<figure><a href="https://x.y/b.jpg"><img src="https://x.y/k.jpg" alt="Kedi"></a><figcaption>Alt yazı</figcaption></figure><iframe src="https://www.youtube.com/embed/abcdefghijk?x=1"></iframe>')).toBe('![Kedi](https://x.y/k.jpg "Alt yazı")\n\nhttps://www.youtube.com/watch?v=abcdefghijk');
    expect(htmlToMarkdown('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2|3</td></tr></tbody></table>')).toBe('| A | B |\n| --- | --- |\n| 1 | 2\\|3 |');
  });
});

describe('zip', () => {
  it('yazılanı geri okur, aşırı büyüyen arşivi açmaz', () => {
    const packed = zip([{ name: 'a/ğ.md', data: 'merhaba' }, { name: '__MACOSX/a.md', data: 'x' }, { name: 'b.txt', data: 'y'.repeat(5000) }]);
    expect(unzip(packed).map((f) => [f.name, f.data.length])).toEqual([['a/ğ.md', 7], ['b.txt', 5000]]);
    expect(() => unzip(packed, 1000)).toThrow();
  });
});

describe('Markdown', () => {
  it('Hugo ve Jekyll adlarını ve listeleri tanır', () => {
    expect(fromMarkdown('_posts/2024-05-01-ilk-yazi.md', '---\ntitle: \'O\'\'nun yazısı\'\ntags:\n  - Bir\n  - "İki"\naliases: ["/eski/", /daha-eski]\ndraft: true\n---\nMetin')).toMatchObject({ title: "O'nun yazısı", slug: 'ilk-yazi', tags: ['Bir', 'İki'], urls: ['/eski/', '/daha-eski'], published: false, body: 'Metin' });
    expect(fromMarkdown('content/posts/gezi/index.en.md', '# Trip\n\nText')).toMatchObject({ title: 'Trip', slug: 'gezi', locale: 'en', body: 'Text', published: true });
    expect(fromMarkdown('not.md', '---\ntitle: Uzun\ndescription: >\n  ilk satır\n  ikinci satır\ndate: 2023-01-02\n---\nx')!).toMatchObject({ excerpt: 'ilk satır ikinci satır', date: new Date('2023-01-02') });
  });

  it('sitenin kendi dışa aktarımı dilleriyle birlikte aynen döner', async () => {
    const { id } = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date('2025-03-04T05:06:07Z') }).returning({ id: schema.posts.id }).get();
    const row = { tags: ['a, b', 'c'], excerpt: 'Öz: "tırnak"', seoTitle: 'Arama', summary: 'Yanıt' };
    db.insert(schema.postTranslations).values([{ postId: id, locale: 'tr', title: 'Gidip dönen', slug: 'gidip-donen', body: 'Metin\n\n## Ara', ...row }, { postId: id, locale: 'en', title: 'There and back', slug: 'there-and-back', body: 'Text', ...row }]).run();
    const archive = zip(exportPosts([id]));
    db.delete(schema.posts).where(eq(schema.posts.id, id)).run();
    expect(await importPosts('posts.zip', archive, opts)).toMatchObject({ added: 1, duplicates: 0 });
    const [tr, en] = [bySlug('tr', 'gidip-donen')!, bySlug('en', 'there-and-back')!];
    expect(tr.post.id).toBe(en.post.id);
    expect(tr.tr).toMatchObject({ title: 'Gidip dönen', body: 'Metin\n\n## Ara', ...row });
    expect(tr.post).toMatchObject({ status: 'published', announce: false, publishedAt: new Date('2025-03-04T05:06:07Z') });
    expect(await importPosts('posts.zip', archive, opts)).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('sitede olmayan dili atlar, eski adresi yönlendirir, yazılar arası bağlantıyı günceller', async () => {
    const r = await importPosts('a.zip', zip([
      { name: 'bir.md', data: '---\ntitle: Aktarılan bir\nurl: https://eski.site/2020/bir/\n---\n[diğeri](https://eski.site/2020/iki/#son)' },
      { name: 'iki.md', data: '---\ntitle: Aktarılan iki\nurl: https://eski.site/2020/iki/\n---\nx' },
      { name: 'uc.md', data: '---\ntitle: Üç\nlang: fi\n---\nx' },
    ]), opts);
    expect(r).toMatchObject({ added: 2, skipped: [{ locale: 'fi', n: 1 }], redirects: 2 });
    expect(bySlug('tr', 'bir')!.tr.body).toBe('[diğeri](/yazilar/iki#son)');
    expect(resolveRedirect('/2020/bir')?.to).toBe('/yazilar/bir');
  });
  it('arşivdeki görseller metne ve kapağa bağlanır', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await importPosts('b.zip', zip([{ name: 'post/gorselli/index.md', data: '---\ntitle: Görselli\ncover: ./kapak.png\n---\n![a](/images/x.png "Alt")' }, { name: 'post/gorselli/kapak.png', data: png }, { name: 'static/images/x.png', data: png }]), { ...opts, images: true });
    const { tr, post } = bySlug('tr', 'gorselli')!;
    expect(tr.body).toMatch(/^!\[a\]\(\/media\/\S+ "Alt"\)$/);
    expect(post.coverImageId).toBeTruthy();
  });
});

describe('WordPress ve Ghost', () => {
  const item = (o: Record<string, string>, extra = '') => `<item><title><![CDATA[${o.title}]]></title><link>${o.link ?? ''}</link><content:encoded><![CDATA[${o.body ?? ''}]]></content:encoded><excerpt:encoded><![CDATA[]]></excerpt:encoded><wp:post_id>${o.id}</wp:post_id><wp:post_date_gmt><![CDATA[2020-01-02 03:04:05]]></wp:post_date_gmt><wp:post_name><![CDATA[${o.slug ?? ''}]]></wp:post_name><wp:status><![CDATA[${o.status ?? 'publish'}]]></wp:status><wp:post_type><![CDATA[${o.type ?? 'post'}]]></wp:post_type>${extra}</item>`;
  const wxr = (...items: string[]) => `<rss xmlns:wp="http://wordpress.org/export/1.2/"><channel><language>tr-TR</language>${items.join('')}</channel></rss>`;
  it('WXR: klasik ve blok metin, kapak, etiket, taslak', () => {
    const [a, b, ...rest] = fromWordPress(wxr(
      item({ id: '1', title: 'Klasik &amp; eski', slug: 'klasik', link: 'https://wp.site/klasik/', body: 'Birinci\nsatır\n\n[caption id="x"]<img src="https://wp.site/a.jpg" alt="A" /> Alt yazı[/caption]\n\nSnake_case' }, '<category domain="post_tag" nicename="x"><![CDATA[Gezi]]></category><category domain="category" nicename="g"><![CDATA[Genel]]></category><wp:postmeta><wp:meta_key><![CDATA[_thumbnail_id]]></wp:meta_key><wp:meta_value><![CDATA[9]]></wp:meta_value></wp:postmeta>'),
      item({ id: '2', title: 'Blok', slug: 'blok', status: 'draft', body: '<!-- wp:paragraph --><p>Metin</p><!-- /wp:paragraph -->' }),
      item({ id: '3', title: 'Sayfa', type: 'page' }),
      item({ id: '9', title: 'Dosya', type: 'attachment' }, '<wp:attachment_url><![CDATA[https://wp.site/kapak.jpg]]></wp:attachment_url>'),
    ));
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ title: 'Klasik & eski', locale: 'tr', tags: ['Gezi'], cover: 'https://wp.site/kapak.jpg', published: true, urls: ['https://wp.site/klasik/'], date: new Date('2020-01-02T03:04:05Z') });
    expect(a!.body).toBe('Birinci  \nsatır\n\n![A](https://wp.site/a.jpg "Alt yazı")\n\nSnake_case');
    expect(b).toMatchObject({ body: 'Metin', published: false });
  });
  it('Ghost: etiketler, meta ve sayfaların ayrılması', () => {
    const out = fromGhost(JSON.stringify({ db: [{ data: { posts: [{ id: 'p1', title: 'Hayalet', slug: 'hayalet', html: '<p>Selam</p>', status: 'published', type: 'post', published_at: '2021-01-01T00:00:00Z' }, { id: 'p2', title: 'S', slug: 's', type: 'page' }], tags: [{ id: 't', name: 'Not' }, { id: 'u', name: '#gizli' }], posts_tags: [{ post_id: 'p1', tag_id: 't' }, { post_id: 'p1', tag_id: 'u' }], posts_meta: [{ post_id: 'p1', meta_description: 'Açıklama' }] } }] }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ body: 'Selam', tags: ['Not'], seoDescription: 'Açıklama', urls: ['/hayalet'] });
  });
  it('tanınmayan dosyayı reddeder', async () => {
    await expect(importPosts('a.txt', new TextEncoder().encode('merhaba'), opts)).rejects.toThrow();
    vi.restoreAllMocks();
  });
});
