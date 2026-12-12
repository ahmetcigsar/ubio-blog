// SEO → Toplu düzenleme: yazıların arama başlığı, açıklaması, odak kelimesi ve noindex'i tek tabloda.
// Yalnızca değişen satırlar yazılır; yazının güncellenme tarihi değişmez (içerik değişmedi).
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { isLocale, type Locale } from '../i18n';
import { postScores } from './seo-audit';

const { posts, postTranslations } = schema;

export interface BulkRow {
  postId: number;
  locale: Locale;
  title: string;
  status: string;
  seoTitle: string;
  seoDescription: string;
  focusKeyword: string;
  excerpt: string;
  noindex: boolean;
  score: number | null;
}

/** Bir dildeki yazılar (taslaklar dahil), en yeni önce. */
export function bulkRows(locale: Locale, opts: { q?: string; missing?: boolean } = {}): BulkRow[] {
  const scores = new Map(postScores().map((p) => [`${p.id}:${p.locale}`, p.score]));
  const q = opts.q?.trim().toLocaleLowerCase(locale) ?? '';
  return db
    .select({ post: posts, tr: postTranslations })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .where(eq(postTranslations.locale, locale))
    .all()
    .sort((a, b) => (b.post.publishedAt ?? b.post.updatedAt).getTime() - (a.post.publishedAt ?? a.post.updatedAt).getTime())
    .map(({ post, tr }) => ({
      postId: post.id,
      locale,
      title: tr.title,
      status: post.status,
      seoTitle: tr.seoTitle ?? '',
      seoDescription: tr.seoDescription ?? '',
      focusKeyword: tr.focusKeyword ?? '',
      excerpt: tr.excerpt ?? '',
      noindex: post.seoNoindex,
      score: scores.get(`${post.id}:${locale}`) ?? null,
    }))
    .filter((r) => !q || `${r.title} ${r.seoTitle} ${r.focusKeyword}`.toLocaleLowerCase(locale).includes(q))
    .filter((r) => !opts.missing || !r.seoDescription.trim() || !r.focusKeyword.trim());
}

const text = (form: FormData, key: string, max: number) => {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
};

/** Formdaki satırları kaydeder: `row` alanları "kimlik:dil" listesidir. Değişen satır sayısını döndürür. */
export function saveBulk(form: FormData) {
  let changed = 0;
  const seen = new Set<number>();
  db.transaction((tx) => {
    for (const key of form.getAll('row')) {
      if (typeof key !== 'string') continue;
      const [rawId, locale] = key.split(':');
      const postId = Number(rawId);
      if (!Number.isInteger(postId) || !locale || !isLocale(locale)) continue;
      const tr = tx.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
      if (!tr) continue;
      const next = {
        seoTitle: text(form, `t:${key}`, 120) || null,
        seoDescription: text(form, `d:${key}`, 300) || null,
        focusKeyword: text(form, `k:${key}`, 200) || null,
      };
      if (next.seoTitle !== tr.seoTitle || next.seoDescription !== tr.seoDescription || next.focusKeyword !== tr.focusKeyword) {
        tx.update(postTranslations).set(next).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).run();
        changed++;
      }
      // noindex yazının kendisindedir (bütün dillerde aynı).
      if (!seen.has(postId)) {
        seen.add(postId);
        const noindex = form.get(`n:${postId}`) === 'on';
        const row = tx.select({ v: posts.seoNoindex }).from(posts).where(eq(posts.id, postId)).get();
        if (row && row.v !== noindex) {
          tx.update(posts).set({ seoNoindex: noindex }).where(eq(posts.id, postId)).run();
          changed++;
        }
      }
    }
  });
  return changed;
}
