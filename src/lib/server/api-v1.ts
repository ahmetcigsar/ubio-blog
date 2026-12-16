// Dışarıdan içerik ekleme (POST /api/v1/posts, /api/v1/entries). Gövde JSON'dur; alanlar panelin formlarına çevrilir ve
// aynı kayıt işlevlerinden geçer, böylece doğrulama ve sonrasındaki işler (adres, bildirim, yayın olayları) ortaktır.
// Yanıtlar ve hatalar İngilizcedir: bu uçları insanlar değil araçlar okur.
import type { APIContext, APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { toInputDate } from '../format';
import { allLanguages, defaultLocale, path } from '../i18n';
import { postSnapshot, savePost } from './admin';
import { requireApiKey } from './api-keys';
import { audit } from './audit';
import { categoryBySlug, listCategories } from './categories';
import { listPostCategories, postCategoryBySlug } from './post-categories';
import { getSettings } from './content';
import { env } from './env';
import { UserError } from './http';
import { pingPost, pingRecord } from './indexnow';
import { mediaPath } from './media';
import { announceDefault } from './modules';
import { kickOutbox } from './outbox';
import { saveMedia } from './records';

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
export const endpoint = (fn: (body: Body, ctx: APIContext) => Promise<Body>): APIRoute => async (ctx) => {
  try {
    const key = requireApiKey(ctx.request, ctx.locals.ip);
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
  const text = (code: string, t: Body) => {
    if (!known.includes(code)) throw new UserError(`The site has no language "${code}". Languages: ${known.join(', ')}.`);
    const tags = t.tags;
    if (tags !== undefined && !(Array.isArray(tags) && tags.every((x) => typeof x === 'string'))) throw new UserError('"tags" must be a list of texts.');
    form.set(`title_${code}`, str(t, 'title'));
    form.set(`body_${code}`, str(t, 'body'));
    form.set(`tags_${code}`, ((tags as string[] | undefined) ?? []).join(', '));
    for (const k of ['excerpt', 'slug', 'series', 'seoTitle', 'seoDescription']) form.set(`${k}_${code}`, str(t, k));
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

export async function addEntry(b: Body): Promise<Body> {
  const wanted = typeof b.category === 'number' ? String(b.category) : str(b, 'category');
  const category = listCategories().find((c) => String(c.id) === wanted) ?? categoryBySlug(defaultLocale(), wanted);
  if (!category) throw new UserError(`"category" must be one of: ${listCategories().map((c) => c.slug).join(', ')}.`);
  const form = new FormData();
  form.set('categoryId', String(category.id));
  for (const k of ['title', 'creator', 'note']) form.set(k, str(b, k));
  form.set('externalUrl', str(b, 'link'));
  form.set('imageUrl', str(b, 'image'));
  form.set('status', oneOf(b, 'status', ['done', 'current', 'planned'], 'done'));
  form.set('consumedAt', date(b, 'date'));
  for (const [k, min, max] of [['year', 1, 3000], ['rating', 1, 10], ['times', 1, 99]] as const) {
    const v = b[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new UserError(`"${k}" must be a whole number from ${min} to ${max}.`);
    form.set(k, String(v));
  }
  if (bool(b, 'favorite')) form.set('favorite', 'on');
  const id = await saveMedia(form, null);
  pingRecord(id);
  const row = db.select().from(schema.mediaItems).where(eq(schema.mediaItems.id, id)).get()!;
  return { id, url: env.siteUrl + mediaPath(defaultLocale(), row) };
}
