// İçeriği taşınabilir biçimde dışa aktarır: yazılar ve sayfalar Markdown, bağlantılar, yorumlar ve ayarlar JSON.
// Veritabanı yedeğinden farkı: başka bir araca taşınabilir, elle okunabilir dosyalar üretir.
import { pt } from '../pt';
import { crc32, deflateRawSync } from 'node:zlib';
import { asc, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path } from '../i18n';
import { allPages, pageBody, pageParent, pagePath, pageSlug } from './pages';
import { env } from './env';
import { publicUrl } from './storage';
import { getPostCategory, postCategoryTitle } from './post-categories';
import { reviewCategoryNames, storedReview } from './reviews';

type Entry = { name: string; data: string | Buffer };

/** Küçük bir ZIP yazıcı (deflate). Dosya adları UTF-8'dir. */
function zip(files: Entry[], at = new Date()) {
  const dosTime = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const dosDate = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = typeof f.data === 'string' ? Buffer.from(f.data, 'utf8') : f.data;
    const packed = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt16LE(dosTime, 12);
    dir.writeUInt16LE(dosDate, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += local.length + name.length + packed.length;
  }
  const dirSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

const yaml = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map((x) => JSON.stringify(String(x))).join(', ')}]` : typeof v === 'string' ? JSON.stringify(v) : String(v);
const frontmatter = (o: Record<string, unknown>) =>
  `---\n${Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${yaml(v)}`).join('\n')}\n---\n\n`;
const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);

export function buildExport() {
  const { posts, postTranslations, images, pages, links, settings, comments } = schema;
  const files: Entry[] = [];
  const imgs = new Map(db.select().from(images).all().map((i) => [i.id, i]));
  const imageOf = (id: string | null) => (id && imgs.get(id) ? abs(publicUrl(imgs.get(id)!.originalKey)) : null);

  // Yazılar: her dil ayrı bir Markdown dosyası
  const postRows = db.select().from(posts).all();
  const trs = db.select().from(postTranslations).all();
  for (const p of postRows) {
    // İnceleme (Reviews modülü): puan 1–10 olarak yazılır (yarım yıldız = 1); kategori adları üstten alta. Türe özel bilgiler,
    // bağlantılar ve güncelleme notları JSON metni olarak yazılır (ön bilginin basit YAML'ında iç içe yapı yoktur).
    const review = storedReview(p.id);
    for (const t of trs.filter((x) => x.postId === p.id)) {
      files.push({
        name: `posts/${t.locale}/${t.slug}.md`,
        data:
          frontmatter({
            title: t.title,
            slug: t.slug,
            locale: t.locale,
            // Aynı yazının dilleri içe aktarılırken bununla eşleşir.
            translationKey: `post-${p.id}`,
            status: p.deletedAt ? 'trash' : p.status,
            series: t.series,
            category: getPostCategory(p.categoryId) ? postCategoryTitle(getPostCategory(p.categoryId)!, t.locale) : null,
            date: p.publishedAt?.toISOString(),
            updated: p.updatedAt.toISOString(),
            tags: t.tags,
            excerpt: t.excerpt,
            seoTitle: t.seoTitle,
            seoDescription: t.seoDescription,
            focusKeyword: t.focusKeyword,
            summary: t.summary,
            featured: p.featured || null,
            ...(review ? {
              review: true,
              reviewRating: review.rating,
              reviewCategory: reviewCategoryNames(review.categoryId),
              reviewItem: t.review?.item,
              reviewVerdict: t.review?.verdict,
              reviewPros: t.review?.pros,
              reviewCons: t.review?.cons,
              reviewCreator: review.creator,
              reviewUrl: review.url,
              reviewDisclosure: review.disclosure,
              reviewBadge: review.badge,
              reviewFacts: review.facts && Object.keys(review.facts).length ? JSON.stringify(review.facts) : null,
              reviewLinks: review.links?.length ? JSON.stringify(review.links) : null,
              reviewUpdates: t.review?.updates?.length ? JSON.stringify(t.review.updates) : null,
            } : {}),
            cover: imageOf(p.coverImageId),
            url: p.status === 'published' ? env.siteUrl + path(t.locale, 'posts', t.slug) : null,
          }) + t.body + '\n',
      });
    }
  }

  // Sabit sayfalar
  for (const pg of db.select().from(pages).all()) {
    files.push({ name: `pages/${pg.key}.${pg.locale}.md`, data: frontmatter({ title: pg.title, key: pg.key, locale: pg.locale, image: imageOf(pg.imageId) }) + pg.body + '\n' });
  }

  // Panelden eklenen sayfalar: pages/<dil>/<adres>.md. Parolanın kendisi (özeti de) aktarılmaz.
  for (const p of allPages()) {
    if (p.deletedAt) continue;
    const parent = pageParent(p);
    for (const x of p.texts) {
      const at = [...(parent ? [pageSlug(parent, x.locale)] : []), x.slug].join('/');
      files.push({
        name: `pages/${x.locale}/${at}.md`,
        data: frontmatter({
          title: x.title, slug: x.slug, locale: x.locale, status: p.status, date: p.publishedAt?.toISOString(), updated: x.contentUpdatedAt.toISOString(),
          parent: parent ? pageSlug(parent, x.locale) : null, kind: p.kind === 'page' ? null : p.kind, excerpt: x.excerpt, seoTitle: x.seoTitle, seoDescription: x.seoDescription, focusKeyword: x.focusKeyword,
          noindex: p.seoNoindex || null, passwordProtected: p.passwordHash ? true : null, cover: imageOf(p.coverImageId), url: p.status === 'published' ? env.siteUrl + pagePath(p, x.locale) : null,
        }) + pageBody(p.id, x.locale) + '\n',
      });
    }
  }

  // Bağlantılar ve ayarlar (iç kullanım anahtarları dışında)
  files.push({ name: 'links.json', data: JSON.stringify(db.select().from(links).orderBy(asc(links.position)).all().map((l) => ({ kind: l.kind, label: l.label, note: l.note, i18n: l.i18n, url: l.url, icon: l.icon, slug: l.slug, featured: l.featured, hideOn: l.hideOn, followers: l.followers, clicks: l.clicks, hidden: l.hidden, startsOn: l.startsOn, endsOn: l.endsOn })), null, 2) });
  const skip = new Set(['importQueue', 'avatar', 'keys', 'providers', 'postImageQueue', 'apiKeys', 'webhooks', 'adminPassword', 'loginTotp']);
  files.push({ name: 'settings.json', data: JSON.stringify(Object.fromEntries(db.select().from(settings).all().filter((s) => !skip.has(s.key) && !s.key.startsWith('backup')).map((s) => [s.key, s.value])), null, 2) });

  // Yayımlanmış yorumlar: yalnızca sitede zaten görünen bilgiler (ad, metin, tarih). E-posta adresleri aktarılmaz.
  const slugOf = new Map(trs.map((t) => [`${t.postId}:${t.locale}`, t.slug]));
  files.push({
    name: 'comments.json',
    data: JSON.stringify(
      db.select().from(comments).where(eq(comments.status, 'approved')).orderBy(asc(comments.createdAt)).all().map((c) => ({
        id: c.id,
        parentId: c.parentId,
        post: slugOf.get(`${c.postId}:${c.locale}`) ?? null,
        locale: c.locale,
        name: c.name,
        body: c.body,
        isAuthor: c.isAuthor,
        date: c.createdAt.toISOString(),
      })),
      null,
      2,
    ),
  });

  files.push({
    name: 'README.txt',
    data: pt('{hostname} content export · {date}\n\nposts/<language>/<address>.md   Posts (Markdown with front matter)\npages/                         About, Privacy and your own pages\nlinks.json                     Social accounts and links\ncomments.json                  Published comments (without email addresses)\nsettings.json                  Site settings\n\nImages are not included; their addresses are in the posts and pages.\nThe subscriber list, pending comments and messages are not in this file; they are in the database backup.\n', { hostname: new URL(env.siteUrl).hostname, date: new Date().toISOString() }),
  });

  return { zip: zip(files), counts: { posts: postRows.length } };
}
