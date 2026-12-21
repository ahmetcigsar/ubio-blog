// Panelin yazılar listesi: her yazının durumu, dilleri, SEO puanı, görüntülenme ve yorum sayısı.
import { panelLocale, panelTag, pt } from '../pt';
import { countWords } from '../words';
import { and, count, desc, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { db, schema } from '../../db';
import type { Locale } from '../../db/schema';
import { adminLanguages, path, locales } from '../i18n';
import { analyzeSeo, type SeoReport } from '../seo-analysis';
import { focusKeywordPool, staleLocales } from './admin';
import { siteIdentity } from './content';
import { env } from './env';
import { imageUrl } from './images';
import { postTitleOptions } from './seo-config';
import { viewsByPath } from './traffic';
import { plainExcerpt } from './markdown';
import { fold, snippet } from './search';
import { queuedPostIds } from './newsletter';
import { getReviewCategory, reviewOf, scaleOf, wholeStars } from './reviews';
import { ratingLabel } from '../reviews';

export type PostState = 'draft' | 'scheduled' | 'published' | 'trash';
export interface PostListRow {
  id: number;
  /** Panel dil sırasıyla ilk dolu başlık. */
  title: string;
  titles: Record<Locale, string>;
  state: PostState;
  publishedAt: string | null;
  updatedAt: string;
  deletedAt: string | null;
  words: number;
  /** Son 30 gündeki ve ondan önceki 30 gündeki görüntülenme (bütün dillerde). */
  views: number;
  viewsPrev: number;
  /** Metnin son değiştiği an (sitedeki "Güncellendi"). */
  contentUpdatedAt: string | null;
  comments: number;
  cover: string | null;
  coverAlt: boolean;
  tags: string[];
  /** Yazı kategorisi; boşsa kategorisiz. */
  categoryId: number | null;
  series: string | null;
  /** İnceleme (Reviews modülü açıksa ve yazı inceleme ise): puanın yazılışı ("4,5 / 5") ve inceleme kategorisi. */
  review: { rating: string | null; category: string | null } | null;
  featured: boolean;
  noindex: boolean;
  announce: boolean;
  notified: boolean;
  excerpt: boolean;
  /** Dil başına SEO puanı, odak kelime var mı ve puanı en çok düşüren eksik (yoksa boş). */
  seo: Record<Locale, { score: number; keyword: boolean; tip: string | null }>;
  /** Sitede açık olup çevirisi olmayan diller. */
  missing: Locale[];
  /** Varsayılan dildeki metin kendisinden sonra değiştiği için eskimiş çeviriler. */
  stale: Locale[];
  /** Sitedeki adres (yayındaysa) ya da önizleme için ilk dildeki adres. */
  href: string | null;
  /** Arama için katlanmış başlık, etiket ve özet. */
  search: string;
}

/** Puanı en çok düşüren denetim: önce kötüler, sonra ağırlığı büyük olan. */
export function topTip(r: SeoReport): string | null {
  const rank = { bad: 2, ok: 1, good: 0 } as const;
  const worst = r.groups.flatMap((g) => g.checks).filter((c) => c.status !== 'good' && c.weight > 0)
    .sort((a, b) => rank[b.status] - rank[a.status] || b.weight - a.weight)[0];
  return worst?.label ?? null;
}

export function postListRows(): PostListRow[] {
  const { posts, postTranslations, comments, images } = schema;
  const rows = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .leftJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .orderBy(desc(posts.updatedAt))
    .all();
  const commentCounts = new Map(
    db.select({ id: comments.postId, n: count() }).from(comments).where(eq(comments.status, 'approved')).groupBy(comments.postId).all().map((r) => [r.id, r.n]),
  );
  const codes = adminLanguages().map((l) => l.code);
  const enabled = locales();
  const views = viewsByPath(30);
  const viewsPrev = viewsByPath(30, 30);
  const host = new URL(env.siteUrl).hostname;
  const names = Object.fromEntries(codes.map((l) => [l, siteIdentity(l).name]));
  const pool = focusKeywordPool();
  const titleOpts = postTitleOptions();
  // SEO puanı her açılışta bütün yazılar için yeniden hesaplanmasın: puanı etkileyen her şeyin özeti `key` olarak
  // puanla birlikte veritabanında durur (post_translations.seo_cache); özet değişmedikçe kayıtlı puan kullanılır.
  const stamp = createHash('sha1').update(JSON.stringify([pool, titleOpts, names, host, panelLocale()])).digest('base64');
  const now = Date.now();
  const reviewInfo = (postId: number): PostListRow['review'] => {
    const r = reviewOf(postId);
    const category = getReviewCategory(r?.categoryId);
    const scale = scaleOf(category);
    return r ? { rating: r.rating ? ratingLabel(r.rating, scale, panelTag(), wholeStars(scale)) : null, category: category?.title ?? null } : null;
  };

  const byPost = new Map<number, PostListRow & { _words: Record<string, number>; _dates: { locale: string; contentUpdatedAt: Date | null }[] }>();
  // Haftalık özette bekleyen yazı henüz duyurulmamıştır.
  const queued = queuedPostIds();
  for (const r of rows) {
    const p = r.post;
    const state: PostState = p.deletedAt ? 'trash' : p.status === 'draft' ? 'draft' : p.publishedAt && p.publishedAt.getTime() > now ? 'scheduled' : 'published';
    const e = byPost.get(p.id) ?? {
      id: p.id, title: '', titles: {}, state, publishedAt: p.publishedAt?.toISOString() ?? null, updatedAt: p.updatedAt.toISOString(), deletedAt: p.deletedAt?.toISOString() ?? null,
      words: 0, views: 0, viewsPrev: 0, contentUpdatedAt: p.contentUpdatedAt?.toISOString() ?? null, comments: commentCounts.get(p.id) ?? 0, cover: r.cover ? imageUrl(r.cover, 240) : null, coverAlt: Boolean(r.cover?.alt?.trim()),
      tags: [], categoryId: p.categoryId, series: null, review: reviewInfo(p.id), featured: p.featured, noindex: p.seoNoindex, announce: p.announce, notified: Boolean(p.notifiedAt) && !queued.has(p.id), excerpt: true, seo: {}, missing: [], stale: [], href: null, search: '', _words: {}, _dates: [],
    };
    const t = r.tr;
    if (t) {
      const l = t.locale;
      e.titles[l] = t.title;
      for (const g of t.tags) if (!e.tags.includes(g)) e.tags.push(g);
      e.series ??= t.series;
      e.views += views.get(path(l, 'posts', t.slug)) ?? 0;
      e.viewsPrev += viewsPrev.get(path(l, 'posts', t.slug)) ?? 0;
      e._words[l] = countWords(t.body);
      e._dates.push({ locale: l, contentUpdatedAt: t.contentUpdatedAt });
      if (!t.excerpt?.trim()) e.excerpt = false;
      const kw = (t.focusKeyword ?? '').split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
      const { seoCache, ...content } = t;
      const key = createHash('sha1').update(JSON.stringify([stamp, p.id, content, p.coverImageId, r.cover?.alt])).digest('base64');
      let cached = seoCache?.key === key ? seoCache : null;
      if (!cached) {
        const report = analyzeSeo({
          ...titleOpts,
          // Analiz yalnızca Türkçe küçük harf kurallarını ayırır; diğer diller İngilizce gibi işlenir.
          locale: l as Parameters<typeof analyzeSeo>[0]['locale'], siteName: names[l] ?? '', host, keyword: t.focusKeyword ?? '', title: t.title, seoTitle: t.seoTitle ?? '',
          seoDescription: t.seoDescription ?? '', excerpt: t.excerpt ?? '', summary: t.summary ?? '', slug: t.slug, path: path(l, 'posts', t.slug),
          body: t.body, tags: t.tags, cover: r.cover ? { alt: r.cover.alt ?? '' } : null,
          usedElsewhere: kw ? pool.filter((k) => k.postId !== p.id && k.locale === l && k.keyword.toLocaleLowerCase(l) === kw).map((k) => k.title) : [],
        });
        cached = { key, score: report.score, tip: topTip(report) };
        db.update(postTranslations).set({ seoCache: cached }).where(and(eq(postTranslations.postId, p.id), eq(postTranslations.locale, l))).run();
      }
      e.seo[l] = { score: cached.score, keyword: Boolean(kw), tip: cached.tip };
      e.href ??= path(l, 'posts', t.slug);
    }
    byPost.set(p.id, e);
  }
  return [...byPost.values()].map(({ _words, _dates, ...e }) => {
    e.stale = staleLocales(_dates);
    e.title = codes.map((l) => e.titles[l]).find(Boolean) ?? pt('Untitled');
    e.words = _words[codes.find((l) => _words[l] !== undefined) ?? ''] ?? 0;
    // Başlıksız taslak da o dilde metin sayılır (titles'ta boş başlıkla yer alır).
    e.missing = enabled.filter((l) => !(l in e.titles));
    e.search = fold(`${Object.values(e.titles).join(' ')} ${e.tags.join(' ')} ${e.series ?? ''}`);
    return e;
  });
}

/** Gövdede arama (listede başlık ve etiket anında, metin sunucuda aranır). Çöp kutusundakiler dahil.
 *  Her eşleşen yazı için metinde geçtiği yerden kısa bir alıntı döner (listede neden çıktığı görünsün). */
export function searchPostBodies(raw: string): { id: number; snippet: string }[] {
  const terms = fold(raw.trim()).split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
  if (!terms.length) return [];
  const { postTranslations } = schema;
  const hits = new Map<number, string>();
  for (const r of db.select({ id: postTranslations.postId, body: postTranslations.body, excerpt: postTranslations.excerpt }).from(postTranslations).all()) {
    if (hits.has(r.id)) continue;
    const hay = fold(`${r.excerpt ?? ''} ${r.body}`);
    if (!terms.every((t) => hay.includes(t))) continue;
    // Düz metne çevirmek pahalıdır; yalnızca eşleşen yazılar için yapılır.
    const plain = plainExcerpt(r.body, 1_000_000);
    hits.set(r.id, snippet(terms.some((t) => fold(plain).includes(t)) ? plain : (r.excerpt ?? plain), terms, 140));
  }
  return [...hits].map(([id, s]) => ({ id, snippet: s }));
}
