// İçeriği taşınabilir biçimde dışa aktarır: yazılar ve sayfalar Markdown, kayıtlar JSON ve CSV.
// Veritabanı yedeğinden farkı: başka bir araca taşınabilir, elle okunabilir dosyalar üretir.
import { pt } from '../pt';
import { crc32, deflateRawSync } from 'node:zlib';
import { asc, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { allLanguages, defaultLocale, own, path } from '../i18n';
import { env } from './env';
import { publicUrl } from './storage';
import { mediaPath } from './media';
import { getCategory } from './categories';
import { getPostCategory, postCategoryTitle } from './post-categories';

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
  `---\n${Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}: ${yaml(v)}`).join('\n')}\n---\n\n`;
const csv = (rows: (string | number | boolean | null)[][]) =>
  rows.map((r) => r.map((c) => (c === null ? '' : /[",\n\r]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\r\n') + '\r\n';
const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);

export function buildExport() {
  const { posts, postTranslations, images, mediaItems, pages, links, settings, comments, lists, listItems } = schema;
  const files: Entry[] = [];
  const imgs = new Map(db.select().from(images).all().map((i) => [i.id, i]));
  const imageOf = (id: string | null) => (id && imgs.get(id) ? abs(publicUrl(imgs.get(id)!.originalKey)) : null);

  // Yazılar: her dil ayrı bir Markdown dosyası
  const postRows = db.select().from(posts).all();
  const trs = db.select().from(postTranslations).all();
  for (const p of postRows) {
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

  // Kayıtlar: JSON (tam) ve CSV (tablo programları için)
  const media = db.select().from(mediaItems).orderBy(asc(mediaItems.consumedAt)).all();
  const mediaOut = media.map((m) => ({
    id: m.id,
    category: getCategory(m.categoryId)?.title ?? null,
    kind: m.kind,
    status: m.status,
    title: m.title,
    creator: m.creator,
    year: m.year,
    rating: m.rating ? m.rating / 2 : null,
    favorite: m.favorite,
    times: m.times,
    date: m.consumedAt.toISOString().slice(0, 10),
    overview: m.overview,
    note: m.note,
    /** Diğer dillerdeki başlık, özet ve not: { en: { title, overview, note } } */
    i18n: m.i18n,
    extras: m.extras,
    genres: m.genres,
    runtime: m.runtime,
    source: m.source,
    sourceId: m.sourceId,
    externalUrl: m.externalUrl,
    image: imageOf(m.imageId),
    url: m.slug && m.categoryId ? env.siteUrl + mediaPath(defaultLocale(), m) : null,
  }));
  files.push({ name: 'entries.json', data: JSON.stringify(mediaOut, null, 2) });
  // Tabloda her dilin başlık ve not sütunu ayrıdır (Türkçe başlık "Başlık" sütunundadır).
  const others = allLanguages().map((l) => l.code).filter((l) => l !== defaultLocale());
  files.push({
    name: 'entries.csv',
    data:
      '﻿' +
      csv([
        [
          pt('Section ##entries'), pt('Status'), pt('Title'), ...others.map((l) => pt('Title ({l})', { l: l.toUpperCase() })), pt('Person'), pt('Year'), pt('Rating (out of 5)'), pt('Favourite'), pt('Times completed'), pt('Date'),
          ...[defaultLocale(), ...others].map((l) => pt('Note ({l})', { l: l.toUpperCase() })), pt('Link'),
        ],
        ...mediaOut.map((m) => [
          m.category, m.status, m.title, ...others.map((l) => own(m, 'title', l)), m.creator, m.year, m.rating, m.favorite ? pt('yes') : '', m.times, m.date,
          ...[defaultLocale(), ...others].map((l) => own(m, 'note', l)), m.externalUrl,
        ]),
      ]),
  });

  // Listeler
  const listOut = db.select().from(lists).all().map((l) => ({
    ...l,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
    items: db.select({ mediaId: listItems.mediaId }).from(listItems).where(eq(listItems.listId, l.id)).orderBy(asc(listItems.position)).all().map((x) => x.mediaId),
    // Listeye özel notlar ve ara başlıklar: kayıt kimliği → not, başlık ve çevirileri.
    notes: Object.fromEntries(db.select().from(listItems).where(eq(listItems.listId, l.id)).all().filter((x) => x.note || x.heading || Object.keys(x.i18n).length).map((x) => [x.mediaId, { note: x.note, heading: x.heading, i18n: x.i18n }])),
  }));
  files.push({ name: 'lists.json', data: JSON.stringify(listOut, null, 2) });

  // Bağlantılar ve ayarlar (iç kullanım anahtarları dışında)
  files.push({ name: 'links.json', data: JSON.stringify(db.select().from(links).orderBy(asc(links.position)).all().map((l) => ({ kind: l.kind, label: l.label, note: l.note, i18n: l.i18n, url: l.url, icon: l.icon, slug: l.slug, featured: l.featured, hideOn: l.hideOn, followers: l.followers, clicks: l.clicks, hidden: l.hidden, startsOn: l.startsOn, endsOn: l.endsOn })), null, 2) });
  const skip = new Set(['importQueue', 'avatar', 'keys', 'providers', 'mediaSyncSeen', 'postImageQueue', 'apiKeys', 'webhooks', 'adminPassword']);
  files.push({ name: 'settings.json', data: JSON.stringify(Object.fromEntries(db.select().from(settings).all().filter((s) => !skip.has(s.key) && !s.key.startsWith('backup')).map((s) => [s.key, s.value])), null, 2) });

  // Yayımlanmış yorumlar: yalnızca sitede zaten görünen bilgiler (ad, metin, tarih). E-posta adresleri aktarılmaz.
  const listSlug = new Map(db.select({ id: lists.id, slug: lists.slug }).from(lists).all().map((l) => [l.id, l.slug]));
  const slugOf = new Map(trs.map((t) => [`${t.postId}:${t.locale}`, t.slug]));
  files.push({
    name: 'comments.json',
    data: JSON.stringify(
      db.select().from(comments).where(eq(comments.status, 'approved')).orderBy(asc(comments.createdAt)).all().map((c) => ({
        id: c.id,
        parentId: c.parentId,
        list: listSlug.get(c.listId ?? 0) ?? null,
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
    data: pt('{hostname} content export · {date}\n\nposts/<language>/<address>.md   Posts (Markdown with front matter)\npages/                         About and Privacy pages\nentries.json / .csv            Films, books and music\nlists.json                     Lists (with entry ids)\nlinks.json                     Social accounts and links\ncomments.json                  Published comments (without email addresses)\nsettings.json                  Site settings\n\nImages are not included; their addresses are in the matching records.\nThe subscriber list, pending comments and messages are not in this file; they are in the database backup.\n', { hostname: new URL(env.siteUrl).hostname, date: new Date().toISOString() }),
  });

  return { zip: zip(files), counts: { posts: postRows.length, media: media.length } };
}
