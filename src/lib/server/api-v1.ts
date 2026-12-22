// Dışarıdan içerik ekleme (POST /api/v1/posts ve /api/v1/pages). Gövde JSON'dur; alanlar panelin formlarına çevrilir ve
// aynı kayıt işlevlerinden geçer, böylece doğrulama ve sonrasındaki işler (adres, bildirim, yayın olayları) ortaktır.
// Yanıtlar ve hatalar İngilizcedir: bu uçları insanlar değil araçlar okur.
import type { APIContext, APIRoute } from 'astro';
import { toInputDate } from '../format';
import { allLanguages, defaultLocale, path } from '../i18n';
import { postSnapshot, savePost } from './admin';
import { requireApiKey, type ApiScope } from './api-keys';
import { audit } from './audit';
import { listPostCategories, postCategoryBySlug } from './post-categories';
import { listReviewCategories, reviewCategoryBySlugs, reviewsOn } from './reviews';
import { validRating } from '../reviews';
import { getSettings } from './content';
import { env } from './env';
import { UserError } from './http';
import { pingPost } from './indexnow';
import { announceDefault } from './modules';
import { kickOutbox } from './outbox';
import { addToMenu, savePage, type PageTextInput } from './page-admin';
import { activePages, pageById, pageParent, pagePath, pageState } from './pages';
import { PAGE_KINDS, PAGE_LAYOUTS } from '../../db/schema';

type Body = Record<string, unknown>;
const headers = { 'Cache-Control': 'no-store' };
const str = (b: Body, k: string) => {
  const v = b[k];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new UserError(`"${k}" must be text.`);
  return v;
};
const bool = (b: Body, k: string, fallback = false) => {
  const v = b[k];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'boolean') throw new UserError(`"${k}" must be true or false.`);
  return v;
};
/** ISO tarih ya da gün → panel formunun tarih değeri. */
const date = (b: Body, k: string) => {
  const v = str(b, k);
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))) return `${v}T09:00`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new UserError(`"${k}" must be a date, for example 2026-12-31 or 2026-12-31T09:00:00Z.`);
  return toInputDate(d, true);
};
const oneOf = (b: Body, k: string, allowed: string[], fallback: string) => {
  const v = str(b, k) || fallback;
  if (!allowed.includes(v)) throw new UserError(`"${k}" must be one of: ${allowed.join(', ')}.`);
  return v;
};

/** Anahtarı ve gövdeyi denetler; hata her zaman { error } olarak döner. */
export const endpoint = (scope: ApiScope, fn: (body: Body, ctx: APIContext) => Promise<Body>): APIRoute => async (ctx) => {
  try {
    const key = requireApiKey(ctx.request, ctx.locals, scope);
    const body = (await ctx.request.json().catch(() => null)) as Body | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new UserError('Send a JSON object.');
    const out = await fn(body, ctx);
    audit('api-ekle', `${key.name} · ${str(body, 'title').slice(0, 120)}`, { ip: ctx.locals.ip, userAgent: ctx.request.headers.get('user-agent') });
    return Response.json(out, { status: 201, headers });
  } catch (err) {
    if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status, headers });
    console.error('[api]', err);
    return Response.json({ error: 'Something went wrong on the server.' }, { status: 500, headers });
  }
};

export async function addPost(b: Body): Promise<Body> {
  const form = new FormData();
  const known = allLanguages().map((l) => l.code);
  // İnceleme (isteğe bağlı, Reviews modülü açıkken): puan 1–10 (yarım yıldız = 1; 9 = 4,5 yıldız), kategori numarası ya da
  // varsayılan dildeki adresi ("film" ya da "film/bilim-kurgu").
  const review = b.review !== undefined && b.review !== null ? (b.review as Body) : null;
  if (review) {
    if (typeof review !== 'object' || Array.isArray(review)) throw new UserError('"review" must be an object.');
    if (!reviewsOn()) throw new UserError('The Reviews module is switched off on this site.');
    if (review.rating !== undefined && review.rating !== null && !validRating(review.rating)) throw new UserError('"review.rating" must be a whole number from 1 to 10 (9 is 4.5 stars).');
    form.set('review', 'on');
    form.set('reviewRating', review.rating ? String(review.rating) : '');
    if (review.category !== undefined && review.category !== null && review.category !== '') {
      const wanted = typeof review.category === 'number' ? String(review.category) : str(review, 'category');
      const category = listReviewCategories().find((c) => String(c.id) === wanted) ?? reviewCategoryBySlugs(defaultLocale(), wanted.split('/').filter(Boolean));
      if (!category) throw new UserError(`"review.category" was not found. Use a category number or its address, for example "film" or "film/sci-fi".`);
      form.set('reviewCategoryId', String(category.id));
    }
    form.set('reviewCreator', str(review, 'creator'));
    form.set('reviewUrl', str(review, 'url'));
    form.set('reviewDisclosure', oneOf(review, 'disclosure', ['', 'own', 'sample', 'sponsored'], ''));
    // Rozet: yok ya da null kendiliğinden, 0 rozetsiz, 1–10 o eşikteki rozet. Bilgiler { year: "2024", runtime: "121" … },
    // bağlantılar [{ label, url, sponsored }]; türün tanımadığı bilgi ve geçersiz bağlantı atılır.
    if (review.badge !== undefined) {
      if (review.badge !== null && !(Number.isInteger(review.badge) && (review.badge as number) >= 0 && (review.badge as number) <= 10)) throw new UserError('"review.badge" must be null or a whole number from 0 to 10.');
      form.set('reviewBadge', review.badge === null ? '' : String(review.badge));
    }
    if (review.facts !== undefined) {
      if (typeof review.facts !== 'object' || review.facts === null || Array.isArray(review.facts)) throw new UserError('"review.facts" must be an object, for example { "year": "2024" }.');
      form.set('reviewFacts', JSON.stringify(review.facts));
    }
    if (review.links !== undefined) {
      if (!Array.isArray(review.links)) throw new UserError('"review.links" must be a list of { label, url, sponsored }.');
      form.set('reviewLinks', JSON.stringify(review.links));
    }
  }
  const text = (code: string, t: Body) => {
    if (!known.includes(code)) throw new UserError(`The site has no language "${code}". Languages: ${known.join(', ')}.`);
    const tags = t.tags;
    if (tags !== undefined && !(Array.isArray(tags) && tags.every((x) => typeof x === 'string'))) throw new UserError('"tags" must be a list of texts.');
    form.set(`title_${code}`, str(t, 'title'));
    form.set(`body_${code}`, str(t, 'body'));
    form.set(`tags_${code}`, ((tags as string[] | undefined) ?? []).join(', '));
    for (const k of ['excerpt', 'slug', 'series', 'seoTitle', 'seoDescription']) form.set(`${k}_${code}`, str(t, k));
    // İnceleme metinleri (dile göre): review.item, review.verdict, review.pros, review.cons.
    if (review) {
      const r = t.review === undefined || t.review === null ? {} : t.review;
      if (typeof r !== 'object' || Array.isArray(r)) throw new UserError('"review" must be an object.');
      const lines = (k: string) => {
        const v = (r as Body)[k];
        if (v !== undefined && !(Array.isArray(v) && v.every((x) => typeof x === 'string'))) throw new UserError(`"review.${k}" must be a list of texts.`);
        return ((v as string[] | undefined) ?? []).join('\n');
      };
      form.set(`reviewItem_${code}`, str(r as Body, 'item'));
      form.set(`reviewVerdict_${code}`, str(r as Body, 'verdict'));
      form.set(`reviewPros_${code}`, lines('pros'));
      form.set(`reviewCons_${code}`, lines('cons'));
      const updates = (r as Body).updates;
      if (updates !== undefined) {
        if (!Array.isArray(updates)) throw new UserError('"review.updates" must be a list of { date, text }.');
        form.set(`reviewUpdates_${code}`, JSON.stringify(updates));
      }
    }
  };
  text(str(b, 'language') || defaultLocale(), b);
  if (b.translations !== undefined) {
    if (!b.translations || typeof b.translations !== 'object' || Array.isArray(b.translations)) throw new UserError('"translations" must be an object with a language code for each text.');
    for (const [code, t] of Object.entries(b.translations)) text(code, (t ?? {}) as Body);
  }
  // Yazı kategorisi (isteğe bağlı): numarası ya da varsayılan dildeki adresi.
  if (b.category !== undefined && b.category !== null && b.category !== '') {
    const wanted = typeof b.category === 'number' ? String(b.category) : str(b, 'category');
    const category = listPostCategories().find((c) => String(c.id) === wanted) ?? postCategoryBySlug(defaultLocale(), wanted);
    if (!category) throw new UserError(`"category" must be one of: ${listPostCategories().map((c) => c.slug).join(', ') || '(no post categories yet)'}.`);
    form.set('categoryId', String(category.id));
  }
  form.set('status', oneOf(b, 'status', ['draft', 'published'], 'draft'));
  form.set('publishedAt', date(b, 'publishedAt'));
  if (bool(b, 'comments', getSettings().commentsDefault !== 'off')) form.set('commentsOpen', 'on');
  if (bool(b, 'featured')) form.set('featured', 'on');
  if (bool(b, 'announce', announceDefault())) form.set('announce', 'on');
  if (bool(b, 'share')) form.set('syndicate', 'on');
  const id = await savePost(form, null);
  const snap = postSnapshot(id)!;
  if (snap.status === 'published') {
    pingPost(id);
    kickOutbox();
  }
  return { id, status: snap.status, urls: Object.fromEntries(Object.entries(snap.drafts).map(([l, d]) => [l, env.siteUrl + path(l, 'posts', d.slug)])) };
}

/** Sayfa ekler (POST /api/v1/pages). Üst sayfa numarasıyla ya da herhangi bir dildeki adresiyle verilir. */
export async function addPage(b: Body): Promise<Body> {
  const known = allLanguages().map((l) => l.code);
  const texts: Record<string, PageTextInput> = {};
  const text = (code: string, t: Body) => {
    if (!known.includes(code)) throw new UserError(`The site has no language "${code}". Languages: ${known.join(', ')}.`);
    texts[code] = Object.fromEntries(['title', 'slug', 'excerpt', 'body', 'seoTitle', 'seoDescription', 'focusKeyword'].map((k) => [k, str(t, k)]));
  };
  text(str(b, 'language') || defaultLocale(), b);
  if (b.translations !== undefined) {
    if (!b.translations || typeof b.translations !== 'object' || Array.isArray(b.translations)) throw new UserError('"translations" must be an object with a language code for each text.');
    for (const [code, t] of Object.entries(b.translations)) text(code, (t ?? {}) as Body);
  }
  let parentId: number | null = null;
  if (b.parent !== undefined && b.parent !== null && b.parent !== '') {
    const wanted = typeof b.parent === 'number' ? String(b.parent) : str(b, 'parent');
    const parent = activePages().find((p) => !pageParent(p) && (String(p.id) === wanted || p.texts.some((x) => x.slug === wanted)));
    if (!parent) throw new UserError('"parent" was not found. Use the number or the address of a top-level page.');
    parentId = parent.id;
  }
  const inMenu = bool(b, 'menu');
  const { id, warnings } = await savePage({
    texts, parentId,
    status: oneOf(b, 'status', ['draft', 'published'], 'draft') as 'draft' | 'published',
    publishedAt: date(b, 'publishedAt'),
    kind: oneOf(b, 'kind', [...PAGE_KINDS], 'page') as (typeof PAGE_KINDS)[number],
    layout: oneOf(b, 'layout', [...PAGE_LAYOUTS], 'narrow') as (typeof PAGE_LAYOUTS)[number],
    toc: bool(b, 'toc'), showDate: bool(b, 'showDate'), seoNoindex: bool(b, 'noindex'),
  }, null);
  if (inMenu) addToMenu(id);
  const page = pageById(id)!;
  return { id, status: pageState(page), urls: Object.fromEntries(Object.keys(texts).map((l) => [l, env.siteUrl + pagePath(page, l)])), ...(warnings.length ? { warnings } : {}) };
}
