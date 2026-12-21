// Yazı içe aktarma: Markdown (tek dosya ya da .zip; bu sitenin kendi dışa aktarımı, Hugo, Jekyll, Astro…), WordPress
// (WXR .xml) ve Ghost (.json). Üçü de aynı taslağa çevrilir. Yazılar hemen eklenir; başka sitedeki görseller arka
// planda tek tek kopyalanır. Eski adresler yeni yazıya yönlenir; içe aktarılan yazı abonelere duyurulmaz.
import { pt } from '../pt';
import { and, eq } from 'drizzle-orm';
import { posix } from 'node:path';
import { db, schema } from '../../db';
import type { Locale } from '../../db/schema';
import { slugify } from '../format';
import { allLanguages, path } from '../i18n';
import { isSystemSegment } from '../site-paths';
import { getSettings, setSetting } from './content';
import { decodeEntities, htmlToMarkdown } from './html-to-markdown';
import { UserError } from './http';
import { createImage, createImageFromSite, imageTypeOf, imageUrl } from './images';
import { clearRenderCache } from './markdown';
import { storageConfig } from './providers';
import { addRedirect, cleanSource } from './redirects';
import { ensurePostCategory } from './post-categories';
import { cleanReviewText, ensureReviewCategory, saveReview } from './reviews';
import { validRating } from '../reviews';
import type { ReviewText } from '../../db/schema';
import { unzip } from './zip';

const { posts, postTranslations, images } = schema;

export interface PostDraft {
  /** Aynı yazının başka dildeki metniyle ortak anahtar; yoksa yazı tek dillidir. */
  group: string | null;
  locale: string | null;
  title: string;
  slug: string;
  body: string;
  published: boolean;
  date: Date | null;
  updated: Date | null;
  tags: string[];
  /** Yazı kategorisinin adı (varsayılan dilde); sitede yoksa açılır. */
  category: string | null;
  excerpt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  focusKeyword: string | null;
  summary: string | null;
  series: string | null;
  featured: boolean;
  /** İnceleme (bu sitenin dışa aktarımındaki review* alanları): puan 1–10, kategori adları üstten alta, dile göre metinler. */
  review?: { rating: number | null; category: string[]; creator: string | null; url: string | null; disclosure: string | null; badge: number | null; facts: unknown; links: unknown; text: ReviewText | null } | null;
  cover: string | null;
  /** Yazının eski adresleri (tam adres ya da yol). */
  urls: string[];
  /** Arşivdeki klasörü: göreli görsel adresleri buna göre bulunur. */
  dir: string;
}
type Files = Map<string, Buffer>;

const when = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v.trim());
  return Number.isNaN(d.getTime()) ? null : d;
};
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Ön bilgide JSON metni olarak yazılmış değer (bu sitenin dışa aktarımı); bozuksa yok sayılır. */
const json = (v: unknown): unknown => {
  try {
    return typeof v === 'string' && /^[[{]/.test(v.trim()) ? JSON.parse(v) : undefined;
  } catch {
    return undefined;
  }
};
const texts = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);

// ---------- Markdown ----------

type Yaml = string | string[] | boolean;
const scalar = (raw: string): Yaml => {
  const v = raw.trim();
  if (v.startsWith('[') && v.endsWith(']')) return [...v.slice(1, -1).matchAll(/\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^,]+))/g)].map((m) => String(m[3] === undefined ? scalar(m[0]) : m[3].trim())).filter(Boolean);
  if (/^".*"$/s.test(v)) {
    try { return String(JSON.parse(v)); } catch { return v.slice(1, -1); }
  }
  if (/^'.*'$/s.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (v === 'true' || v === 'false') return v === 'true';
  const bare = v.replace(/\s+#.*$/, '');
  return bare === 'null' || bare === '~' ? '' : bare;
};

/** Ön bilgi (YAML'ın yazılarda kullanılan kısmı): anahtar: değer, satır içi ve alt alta listeler, | ve > metinleri. */
export function frontMatter(src: string): { data: Record<string, Yaml>; body: string } {
  const m = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!m) return { data: {}, body: src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') };
  const data: Record<string, Yaml> = {};
  const lines = m[1]!.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i]!.match(/^([\w-]+):(?:[ \t]+(.*)|)$/);
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    const value = (kv[2] ?? '').trim();
    const nested: string[] = [];
    if (!value || /^[|>][+-]?$/.test(value)) while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || /^- /.test(lines[i + 1]!) || (!lines[i + 1]!.trim() && value))) nested.push(lines[++i]!);
    if (/^[|>]/.test(value)) data[key] = nested.map((l) => l.trim()).join(value[0] === '|' ? '\n' : ' ').trim();
    else if (nested.length) data[key] = nested.filter((l) => /^\s*- /.test(l)).map((l) => String(scalar(l.replace(/^\s*- /, ''))));
    else data[key] = scalar(value);
  }
  return { data, body: m[2]! };
}

export function fromMarkdown(name: string, src: string): PostDraft | null {
  const { data: d, body: raw } = frontMatter(src);
  if (String(d.status ?? '') === 'trash') return null;
  let body = raw.trim();
  let title = text(d.title);
  const h1 = body.match(/^# +(.+)\n*/);
  if (h1 && (!title || h1[1]!.trim() === title)) {
    title ??= h1[1]!.trim();
    body = body.slice(h1[0].length).trim();
  }
  const file = posix.basename(name).replace(/\.(md|mdx|markdown)$/i, '');
  // Hugo ve Astro: yazi/index.md → yazi · yazi.en.md → en. Jekyll: 2024-05-01-yazi.md.
  const parts = /^_?index(\..+)?$/.test(file) ? posix.basename(posix.dirname(name)) + file.replace(/^_?index/, '') : file;
  const jekyll = parts.match(/^(\d{4}-\d{2}-\d{2})-(.+)$/);
  const tail = (jekyll?.[2] ?? parts).match(/^(.+)\.([a-z]{2}(?:-[A-Za-z]{2,4})?)$/);
  const base = tail?.[1] ?? jekyll?.[2] ?? parts;
  const folder = posix.dirname(name).split('/').find((p) => allLanguages().some((l) => l.code.toLowerCase() === p.toLowerCase())) ?? null;
  if (!title && !body) return null;
  return {
    group: text(d.translationkey),
    locale: text(d.locale) ?? text(d.lang) ?? text(d.language) ?? tail?.[2] ?? folder,
    title: title ?? base.replace(/[-_]+/g, ' '),
    slug: text(d.slug) ?? base,
    body,
    published: d.draft !== true && String(d.status ?? 'published') !== 'draft' && d.published !== false,
    date: when(d.date) ?? when(d.pubdate) ?? when(d.published) ?? when(d.publishedat) ?? when(jekyll?.[1]),
    updated: when(d.updated) ?? when(d.lastmod) ?? when(d.updateddate),
    // `category` varsa o; yoksa `categories` listesinin ilki kategori olur, kalanı etikettir (Hugo, Jekyll).
    category: text(d.category) ?? texts(d.categories)[0] ?? null,
    tags: [...texts(d.tags), ...texts(d.categories).slice(text(d.category) ? 0 : 1)],
    excerpt: text(d.excerpt) ?? text(d.description),
    seoTitle: text(d.seotitle),
    seoDescription: text(d.seodescription),
    focusKeyword: text(d.focuskeyword),
    summary: text(d.summary),
    series: text(d.series) ?? texts(d.series)[0] ?? null,
    featured: d.featured === true,
    review: d.review === true || text(d.reviewrating) || texts(d.reviewcategory).length
      ? {
          rating: validRating(Number(d.reviewrating)) ? Number(d.reviewrating) : null,
          category: texts(d.reviewcategory),
          creator: text(d.reviewcreator),
          url: text(d.reviewurl),
          disclosure: text(d.reviewdisclosure),
          badge: text(d.reviewbadge) !== null && /^(10|[0-9])$/.test(text(d.reviewbadge)!) ? Number(text(d.reviewbadge)) : null,
          facts: json(d.reviewfacts),
          links: json(d.reviewlinks),
          text: cleanReviewText({ item: text(d.reviewitem), verdict: text(d.reviewverdict), pros: texts(d.reviewpros), cons: texts(d.reviewcons), updates: json(d.reviewupdates) }),
        }
      : null,
    cover: text(d.cover) ?? text(d.image) ?? text(d.thumbnail) ?? text(d.featured_image),
    urls: [text(d.url), text(d.permalink), ...texts(d.aliases), ...texts(d.redirect_from)].filter((u): u is string => Boolean(u)),
    dir: posix.dirname(name),
  };
}

// ---------- WordPress ----------

export function fromWordPress(xml: string): PostDraft[] {
  const value = (src: string, tag: string) => {
    const m = src.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
    if (!m) return '';
    const v = m[1]!.trim();
    return v.startsWith('<![CDATA[') ? v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1') : decodeEntities(v);
  };
  const language = value(xml.split('<item>')[0]!, 'language').slice(0, 2).toLowerCase() || null;
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]!);
  const files = new Map(items.filter((i) => value(i, 'wp:post_type') === 'attachment').map((i) => [value(i, 'wp:post_id'), value(i, 'wp:attachment_url')]));
  return items.filter((i) => value(i, 'wp:post_type') === 'post' && !['trash', 'auto-draft', 'inherit'].includes(value(i, 'wp:status'))).map((i) => {
    const meta = new Map([...i.matchAll(/<wp:postmeta>([\s\S]*?)<\/wp:postmeta>/g)].map((m) => [value(m[1]!, 'wp:meta_key'), value(m[1]!, 'wp:meta_value')]));
    const terms = [...i.matchAll(/<category domain="(post_tag|category)"[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/category>/g)]
      .map((m) => ({ domain: m[1], name: (m[2] ?? decodeEntities(m[3] ?? '')).trim() }))
      .filter((t) => t.name && !/^(uncategorized|genel|uncategorised)$/i.test(t.name));
    // WordPress'in ilk kategorisi yazının kategorisi olur; birden çok kategorisi varsa diğerleri etikete döner.
    const cats = terms.filter((t) => t.domain === 'category').map((t) => t.name);
    const gmt = value(i, 'wp:post_date_gmt');
    const status = value(i, 'wp:status');
    const title = decodeEntities(value(i, 'title'));
    return {
      group: null,
      locale: language,
      title: title || pt('Untitled'),
      slug: decodeURIComponentSafe(value(i, 'wp:post_name')) || title,
      body: wordPressBody(value(i, 'content:encoded')),
      // İleri tarihli yazı da yayında sayılır: zamanı gelince görünür. Parolalı ve özel yazılar taslak kalır.
      published: (status === 'publish' || status === 'future') && !value(i, 'wp:post_password'),
      date: gmt && !gmt.startsWith('0000') ? when(`${gmt.replace(' ', 'T')}Z`) : when(value(i, 'pubDate')),
      updated: value(i, 'wp:post_modified_gmt') && !value(i, 'wp:post_modified_gmt').startsWith('0000') ? when(`${value(i, 'wp:post_modified_gmt').replace(' ', 'T')}Z`) : null,
      category: cats[0] ?? null,
      tags: [...cats.slice(1), ...terms.filter((t) => t.domain === 'post_tag').map((t) => t.name)],
      excerpt: text(htmlToMarkdown(value(i, 'excerpt:encoded'))),
      seoTitle: text(meta.get('_yoast_wpseo_title')?.includes('%%') ? '' : meta.get('_yoast_wpseo_title')),
      seoDescription: text(meta.get('_yoast_wpseo_metadesc')),
      focusKeyword: text(meta.get('_yoast_wpseo_focuskw')),
      summary: null,
      series: null,
      featured: value(i, 'wp:is_sticky') === '1',
      cover: files.get(meta.get('_thumbnail_id') ?? '') || null,
      urls: [value(i, 'link')].filter(Boolean),
      dir: '',
    };
  });
}
const decodeURIComponentSafe = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };

/** Klasik düzenleyicinin metninde paragraf etiketi yoktur: boş satırlar paragraf ayırır. Kısa kodların içi kalır. */
function wordPressBody(html: string) {
  let h = html.replace(/\[caption[^\]]*\]\s*((?:<a[^>]*>)?\s*<img[^>]*>\s*(?:<\/a>)?)([\s\S]*?)\[\/caption\]/g, '<figure>$1<figcaption>$2</figcaption></figure>')
    .replace(/\[embed[^\]]*\]([\s\S]*?)\[\/embed\]/g, '\n\n$1\n\n')
    .replace(/<div class="wp-block-embed__wrapper">\s*(\S+)\s*<\/div>/g, '<p>$1</p>')
    .replace(/<!--more.*?-->/g, '');
  if (!/<!-- wp:|<p[\s>]/.test(h)) {
    const kept: string[] = [];
    h = h.replace(/<pre[\s\S]*?<\/pre>/g, (m) => `\n\n\u0000${kept.push(m) - 1}\u0000\n\n`)
      .split(/\n\s*\n/).map((p) => (/^\s*(?:<(?:h\d|ul|ol|blockquote|figure|table|div|hr)|\u0000)/.test(p) ? p : `<p>${p.trim().replace(/\n/g, '<br>')}</p>`)).join('\n')
      .replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)]!);
  }
  return htmlToMarkdown(h.replace(/\[\/?(?:vc_|et_pb_|gallery|audio|video|playlist)[^\]]*\]/g, '')).replace(/\\_/g, '_');
}

// ---------- Ghost ----------

export function fromGhost(json: string): PostDraft[] {
  const parsed = JSON.parse(json) as { db?: { data?: GhostData }[]; data?: GhostData };
  const data = parsed.db?.[0]?.data ?? parsed.data;
  if (!Array.isArray(data?.posts)) return [];
  const tags = new Map((data.tags ?? []).map((t) => [String(t.id), t]));
  const metas = new Map((data.posts_meta ?? []).map((m) => [String(m.post_id), m]));
  const language = (data.settings ?? []).find((s) => s.key === 'locale' || s.key === 'lang')?.value?.slice(0, 2) ?? null;
  return data.posts.filter((p) => (p.type ?? 'post') === 'post' && !p.page).map((p) => {
    const meta = metas.get(String(p.id));
    return {
      group: null,
      locale: language,
      title: text(p.title) ?? pt('Untitled'),
      slug: text(p.slug) ?? String(p.title ?? ''),
      // Ghost kendi alan adını bu işaretle yazar; göreli adres olarak kalır, görseller indirilemez.
      body: htmlToMarkdown((p.html ?? '').replaceAll('__GHOST_URL__', '')),
      published: p.status === 'published' || p.status === 'scheduled',
      date: when(p.published_at),
      updated: when(p.updated_at),
      category: null,
      tags: (data.posts_tags ?? []).filter((t) => String(t.post_id) === String(p.id)).map((t) => tags.get(String(t.tag_id))).filter((t) => t?.name && !t.name.startsWith('#')).map((t) => t!.name),
      excerpt: text(p.custom_excerpt) ?? text(meta?.custom_excerpt),
      seoTitle: text(meta?.meta_title ?? p.meta_title),
      seoDescription: text(meta?.meta_description ?? p.meta_description),
      focusKeyword: null, summary: null, series: null,
      featured: Boolean(p.featured),
      cover: text(p.feature_image?.replaceAll('__GHOST_URL__', '')),
      urls: p.slug ? [`/${p.slug}`] : [],
      dir: '',
    };
  });
}
interface GhostData {
  posts?: { id: unknown; title?: string; slug?: string; html?: string | null; status?: string; type?: string; page?: unknown; featured?: unknown; feature_image?: string | null; published_at?: string; updated_at?: string; custom_excerpt?: string | null; meta_title?: string | null; meta_description?: string | null }[];
  tags?: { id: unknown; name: string }[];
  posts_tags?: { post_id: unknown; tag_id: unknown }[];
  posts_meta?: { post_id: unknown; meta_title?: string | null; meta_description?: string | null; custom_excerpt?: string | null }[];
  settings?: { key: string; value?: string }[];
}

// ---------- Dosyayı okuma ve ekleme ----------

export type PostFormat = 'markdown' | 'wordpress' | 'ghost';
export const FORMAT_LABEL: Record<PostFormat, string> = { markdown: 'Markdown', wordpress: 'WordPress', ghost: 'Ghost' };
export interface PostImportResult { format: PostFormat; added: number; duplicates: number; /** Sitede olmayan diller ve o dildeki yazı sayısı. */ skipped: { locale: string; n: number }[]; redirects: number; images: number }
export interface PostImportOptions { locale: Locale; drafts: boolean; images: boolean }

function read(name: string, data: Uint8Array): { format: PostFormat; drafts: PostDraft[]; files: Files } {
  const none: Files = new Map();
  if (/\.(md|mdx|markdown)$/i.test(name)) {
    const d = fromMarkdown(name, Buffer.from(data).toString('utf8'));
    return { format: 'markdown', drafts: d ? [d] : [], files: none };
  }
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const files = unzip(data);
    // WordPress ve Ghost dosyası zip içinde de gelebilir.
    const inner = files.find((f) => /\.xml$/i.test(f.name) && f.data.includes('wordpress.org/export/')) ?? files.find((f) => /ghost[^/]*\.json$/i.test(f.name));
    if (inner && !files.some((f) => /\.md$/i.test(f.name))) return read(inner.name, inner.data);
    const drafts = files.filter((f) => /\.(md|mdx|markdown)$/i.test(f.name) && !/(^|\/)(pages|node_modules)\//.test(f.name) && !/(^|\/)(README|LICENSE|CHANGELOG|_index)\./i.test(f.name)).map((f) => fromMarkdown(f.name, f.data.toString('utf8'))).filter((d): d is PostDraft => Boolean(d));
    return { format: 'markdown', drafts, files: new Map(files.filter((f) => imageTypeOf(f.name)).map((f) => [f.name, f.data])) };
  }
  const src = Buffer.from(data).toString('utf8');
  if (src.includes('wordpress.org/export/')) return { format: 'wordpress', drafts: fromWordPress(src), files: none };
  if (src.trimStart().startsWith('{')) return { format: 'ghost', drafts: fromGhost(src), files: none };
  throw new UserError(pt('Unrecognised file. Upload Markdown (.md or .zip), a WordPress export (.xml) or a Ghost export (.json).'));
}

const IMAGE = /!\[((?:[^\]\\]|\\.)*)\]\((<[^>]+>|[^\s)]+)((?:\s+"[^"]*")?)\)/g;
const bare = (url: string) => url.replace(/^<|>$/g, '');
const pathOf = (url: string) => {
  try {
    const p = cleanSource(/^https?:\/\//.test(url) ? new URL(url).pathname : url.startsWith('/') ? url : `/${url}`);
    return !p || p === '/' || isSystemSegment(p.split('/')[1] ?? '') ? null : p;
  } catch {
    return null;
  }
};

/** Dosyadaki yazıları ekler. Aynı dilde aynı adreste bir yazı varsa atlanır: aynı dosyayı yeniden yüklemek güvenlidir. */
export async function importPosts(name: string, data: Uint8Array, opts: PostImportOptions): Promise<PostImportResult> {
  let parsed: ReturnType<typeof read>;
  try {
    parsed = read(name, data);
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError(pt('The file could not be read: {message}', { message: (err as Error).message }));
  }
  const { format, drafts, files } = parsed;
  if (!drafts.length) throw new UserError(pt('There are no posts in this file.'));
  const known = new Map(allLanguages().map((l) => [l.code.toLowerCase(), l.code]));
  const localeOf = (v: string | null) => (v ? known.get(v.toLowerCase()) ?? known.get(v.slice(0, 2).toLowerCase()) ?? null : opts.locale);

  const out: PostImportResult = { format, added: 0, duplicates: 0, skipped: [], redirects: 0, images: 0 };
  const groups = new Map<string, (PostDraft & { to: Locale })[]>();
  drafts.forEach((d, i) => {
    const to = localeOf(d.locale);
    if (!to) {
      const row = out.skipped.find((s) => s.locale === d.locale);
      if (row) row.n++;
      else out.skipped.push({ locale: d.locale!, n: 1 });
      return;
    }
    const key = d.group ?? `#${i}`;
    const group = groups.get(key) ?? [];
    if (!group.some((x) => x.to === to)) groups.set(key, [...group, { ...d, to }]);
  });

  const taken = (locale: Locale, slug: string) => Boolean(db.select({ id: postTranslations.postId }).from(postTranslations).where(and(eq(postTranslations.locale, locale), eq(postTranslations.slug, slug))).get());
  const added: { id: number; rows: { locale: Locale; slug: string; dir: string; urls: string[] }[]; cover: string | null }[] = [];
  // Kategoriler eklemeden önce bulunur ya da açılır; yalnızca gerçekten eklenecek yazılar için.
  const slugOf = (d: PostDraft) => slugify(d.slug) || slugify(d.title) || 'post';
  const categoryIds = new Map<string, number | null>();
  const reviewCategoryIds = new Map<string, number | null>();
  for (const group of groups.values()) {
    if (group.some((d) => taken(d.to, slugOf(d)))) continue;
    const name = group.map((d) => d.category).find(Boolean);
    if (name && !categoryIds.has(name)) categoryIds.set(name, ensurePostCategory(name));
    // İnceleme kategorileri de önceden bulunur ya da açılır.
    const names = group.map((d) => d.review?.category).find((c) => c?.length);
    if (names && !reviewCategoryIds.has(names.join('/'))) reviewCategoryIds.set(names.join('/'), ensureReviewCategory(names));
  }
  db.transaction(() => {
    for (const group of groups.values()) {
      const rows = group.map((d) => ({ d, slug: slugOf(d) }));
      const categoryName = group.map((d) => d.category).find(Boolean);
      if (rows.some((r) => taken(r.d.to, r.slug))) {
        out.duplicates++;
        continue;
      }
      const first = group[0]!;
      const published = !opts.drafts && group.some((d) => d.published);
      const updated = group.map((d) => d.updated).find(Boolean) ?? first.date ?? new Date();
      const { id } = db.insert(posts).values({
        status: published ? 'published' : 'draft',
        publishedAt: first.date ?? (published ? new Date() : null),
        featured: group.some((d) => d.featured),
        categoryId: categoryName ? categoryIds.get(categoryName) ?? null : null,
        announce: false,
        // İçe aktarılan yazı yeni yayımlanmış sayılmaz: webhook, paylaşım ve webmention gitmez.
        liveAt: published && (first.date ?? new Date()) <= new Date() ? new Date() : null,
        createdAt: first.date ?? new Date(),
        updatedAt: updated,
        contentUpdatedAt: updated,
      }).returning({ id: posts.id }).get();
      for (const { d, slug } of rows) {
        db.insert(postTranslations).values({
          postId: id, locale: d.to, slug, body: d.body,
          title: d.title.slice(0, 200),
          excerpt: d.excerpt?.slice(0, 400) ?? null,
          seoTitle: d.seoTitle?.slice(0, 120) ?? null,
          seoDescription: d.seoDescription?.slice(0, 300) ?? null,
          focusKeyword: d.focusKeyword?.slice(0, 200) ?? null,
          summary: d.summary?.slice(0, 600) ?? null,
          series: d.series?.slice(0, 80) ?? null,
          tags: [...new Set(d.tags.map((t) => t.toLocaleLowerCase(d.to)))].slice(0, 8),
          review: d.review?.text ?? null,
          contentUpdatedAt: updated,
        }).run();
      }
      // İnceleme bilgisi dillerde ortaktır: ilk dolu olan alınır. Geçersiz bağlantı yüzünden yazı reddedilmez.
      const review = group.map((d) => d.review).find(Boolean);
      if (review) {
        const input = { categoryId: reviewCategoryIds.get(review.category.join('/')) ?? null, rating: review.rating, creator: review.creator, disclosure: review.disclosure, badge: review.badge, facts: review.facts, links: review.links };
        try {
          saveReview(id, { ...input, url: review.url });
        } catch {
          saveReview(id, input);
        }
      }
      added.push({ id, rows: rows.map(({ d, slug }) => ({ locale: d.to, slug, dir: d.dir, urls: d.urls })), cover: group.map((d) => d.cover).find(Boolean) ?? null });
      out.added++;
    }
  });

  // Eski adresler yeni yazıya gider; yazıların birbirine verdiği bağlantılar doğrudan yeni adresi gösterir.
  const moved = new Map<string, string>();
  for (const a of added) {
    for (const r of a.rows) {
      const to = path(r.locale, 'posts', r.slug);
      for (const url of r.urls) {
        moved.set(url, to);
        const from = pathOf(url);
        if (from && from !== cleanSource(to)) {
          addRedirect(from, to);
          out.redirects++;
        }
      }
    }
  }
  const canStore = opts.images && storageConfig().ready;
  const queue: ImageJob[] = [];
  for (const a of added) {
    for (const r of a.rows) {
      const row = db.select({ body: postTranslations.body }).from(postTranslations).where(and(eq(postTranslations.postId, a.id), eq(postTranslations.locale, r.locale))).get()!;
      let body = row.body.replace(/\]\((https?:\/\/[^\s)]+)\)/g, (all, url: string) => {
        const [base, hash] = url.split('#') as [string, string?];
        const to = moved.get(base) ?? moved.get(base.replace(/\/$/, '')) ?? moved.get(`${base}/`);
        return to ? `](${to}${hash ? `#${hash}` : ''})` : all;
      });
      if (files.size && canStore) body = await localImages(body, r.dir, files);
      if (body !== row.body) db.update(postTranslations).set({ body }).where(and(eq(postTranslations.postId, a.id), eq(postTranslations.locale, r.locale))).run();
      if (canStore) out.images += remoteIn(body).length;
    }
    const inZip = a.cover && files.size ? fileFor(a.cover, a.rows[0]!.dir, files) : null;
    if (inZip && canStore) {
      const coverImageId = await createImage(inZip.data, imageTypeOf(inZip.name)!).catch(() => null);
      if (coverImageId) db.update(posts).set({ coverImageId }).where(eq(posts.id, a.id)).run();
    }
    const cover = !inZip && a.cover && /^https?:\/\//.test(a.cover) ? a.cover : null;
    if (cover && canStore) out.images++;
    if (canStore && (cover || a.rows.length)) queue.push({ id: a.id, ...(cover ? { cover } : {}) });
  }
  clearRenderCache();
  if (out.images) {
    setSetting(QUEUE_KEY, JSON.stringify([...readQueue(), ...queue]));
    void startImageImport();
  }
  return out;
}

function fileFor(url: string, dir: string, files: Files) {
  if (/^https?:/.test(url)) return null;
  const clean = decodeURIComponentSafe(url.split(/[?#]/)[0]!).replace(/^\.\//, '');
  const near = posix.normalize(posix.join(dir, clean.replace(/^\//, '')));
  // Kökten verilen adres (/images/a.jpg) arşivde public/ ya da static/ altında olabilir.
  const name = files.has(near) ? near : [...files.keys()].find((k) => k === clean.replace(/^\//, '') || k.endsWith(`/${clean.replace(/^(\.\.\/|\/)+/, '')}`));
  return name ? { name, data: files.get(name)! } : null;
}

async function localImages(body: string, dir: string, files: Files) {
  for (const m of [...body.matchAll(IMAGE)]) {
    const file = fileFor(bare(m[2]!), dir, files);
    if (!file) continue;
    const id = await createImage(file.data, imageTypeOf(file.name)!, m[1] || undefined).catch(() => null);
    if (id) body = body.replace(m[0], `![${m[1]}](${addressOf(id)}${m[3]})`);
  }
  return body;
}
const addressOf = (id: string) => imageUrl(db.select().from(images).where(eq(images.id, id)).get()!);

// ---------- Başka sitedeki görselleri kopyalama ----------

type ImageJob = { id: number; cover?: string };
const QUEUE_KEY = 'postImageQueue';
const readQueue = (): ImageJob[] => {
  try { return JSON.parse(getSettings()[QUEUE_KEY] || '[]'); } catch { return []; }
};
export const imagesPending = () => readQueue().length;
/** Kendi depomuzda olmayan görseller. */
const remoteIn = (body: string) => [...new Set([...body.matchAll(IMAGE)].map((m) => bare(m[2]!)))].filter((u) => /^https?:\/\//.test(u) && !isOurs(u));
const isOurs = (url: string) => {
  const c = storageConfig().config;
  return c.kind === 's3' && Boolean(c.baseUrl) && url.startsWith(c.baseUrl);
};

async function copyImages(job: ImageJob) {
  const post = db.select().from(posts).where(eq(posts.id, job.id)).get();
  if (!post) return;
  if (job.cover && !post.coverImageId) {
    const coverImageId = await createImageFromSite(job.cover).catch(() => null);
    if (coverImageId) db.update(posts).set({ coverImageId }).where(eq(posts.id, job.id)).run();
  }
  const urls = new Set(db.select({ body: postTranslations.body }).from(postTranslations).where(eq(postTranslations.postId, job.id)).all().flatMap((r) => remoteIn(r.body)));
  for (const url of urls) {
    // İndirilemeyen görsel eski adresinde kalır.
    const id = await createImageFromSite(url).catch(() => null);
    if (!id) continue;
    const to = addressOf(id);
    // Metin yeniden okunur: bu arada panelden düzenlenmiş olabilir.
    for (const r of db.select({ locale: postTranslations.locale, body: postTranslations.body }).from(postTranslations).where(eq(postTranslations.postId, job.id)).all()) {
      const body = r.body.replace(IMAGE, (all, alt: string, src: string, title: string) => (bare(src) === url ? `![${alt}](${to}${title})` : all));
      if (body !== r.body) db.update(postTranslations).set({ body }).where(and(eq(postTranslations.postId, job.id), eq(postTranslations.locale, r.locale))).run();
    }
  }
}

let running = false;
/** Kuyruğu sırayla işler; yarıda kesilirse sonraki turda kaldığı yerden sürer. */
export async function startImageImport() {
  if (running) return;
  running = true;
  try {
    for (let q = readQueue(); q.length; q = readQueue()) {
      const next = q[0]!;
      await copyImages(next).catch((err) => console.error('[post import] images could not be copied:', next.id, err));
      setSetting(QUEUE_KEY, JSON.stringify(readQueue().filter((x) => x.id !== next.id)));
      clearRenderCache();
    }
  } finally {
    running = false;
  }
}
