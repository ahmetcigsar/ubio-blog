// Yazıların kayıt dışı yönetim işlemleri: çöp kutusu, toplu işlemler, yayındaki yazının otomatik kaydı,
// duyuru iptali, etiket yönetimi, şablonlar ve hızlı taslak.
import { pt } from '../pt';
import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, isNotNull, isNull, lt, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale } from '../../db/schema';
import { slugify } from '../format';
import { allLanguages, isLocale, path, tagPath } from '../i18n';
import { audit } from './audit';
import { getSettings, setSetting } from './content';
import { deletePost, FormError } from './admin';
import { pingIndexNow, pingPost } from './indexnow';
import { addRedirect } from './redirects';
import { getPostCategory, postCategoryTitle } from './post-categories';
import { removeFromDigest } from './newsletter';
import { purgeDownloadTrash } from './downloads';
import { purgeImageTrash, purgeOldVersions } from './images';
import { pingPagesGoneLive, purgePageTrash } from './page-admin';
import { retentionTick } from './retention';

const { posts, postTranslations, postAutosaves } = schema;

/** Çöp kutusundaki yazı bu kadar gün sonra kalıcı silinir. */
export const TRASH_DAYS = 30;

const titleOf = (id: number) => db.select({ title: postTranslations.title }).from(postTranslations).where(eq(postTranslations.postId, id)).get()?.title ?? `#${id}`;
const pathsOf = (id: number) => db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all().map((t) => path(t.locale, 'posts', t.slug));

/** Çöp kutusuna taşır: yazı taslağa döner (sitede görünmez), önizleme bağlantısı kapanır, adresi saklı kalır. */
export function trashPost(id: number) {
  const row = db.select().from(posts).where(eq(posts.id, id)).get();
  if (!row) throw new FormError(pt('Post not found.'));
  if (row.deletedAt) return;
  db.update(posts).set({ deletedAt: new Date(), status: 'draft', previewToken: null, updatedAt: new Date() }).where(eq(posts.id, id)).run();
  // Yayındaki adres arama motorlarına bildirilir: bir sonraki taramada 404 görüp dizinden çıkarırlar.
  if (row.status === 'published') pingIndexNow(pathsOf(id));
  audit('yazi-cop', titleOf(id));
}

/** Çöp kutusundan geri alır; WordPress'teki gibi taslak olarak döner. */
export function restorePost(id: number) {
  const hit = db.update(posts).set({ deletedAt: null, updatedAt: new Date() }).where(and(eq(posts.id, id), isNotNull(posts.deletedAt))).returning({ id: posts.id }).get();
  if (!hit) throw new FormError(pt('The post is not in the trash.'));
  audit('yazi-geri-al', titleOf(id));
}

/** Süresi dolan çöpü kalıcı siler. */
export async function purgeTrash(days = TRASH_DAYS) {
  const old = db.select({ id: posts.id }).from(posts).where(lt(posts.deletedAt, new Date(Date.now() - days * 86_400_000))).all();
  for (const { id } of old) await deletePost(id);
  return old.length;
}

export async function emptyTrash() {
  const all = db.select({ id: posts.id }).from(posts).where(isNotNull(posts.deletedAt)).all();
  for (const { id } of all) await deletePost(id);
  return all.length;
}

const GO_LIVE_KEY = 'goLiveCheckedAt';

/** Zamanlanmış yazılar ve sayfalar saatleri gelince arama motorlarına (IndexNow) bildirilir; kaydedilirken henüz yayında
 *  olmadıkları için o an bildirilmemişlerdir. Yayımlandıktan sonra kaydedilen yazı kayıtta bildirildiğinden
 *  (yayın tarihi son kayıttan eskidir) burada atlanır. Abonelere duyuru ayarından bağımsızdır. */
export function pingGoneLive(now = new Date()) {
  const last = new Date(Number(getSettings()[GO_LIVE_KEY]) || now.getTime() - 15 * 60_000);
  const due = db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.status, 'published'), isNull(posts.deletedAt), gt(posts.publishedAt, last), lte(posts.publishedAt, now), gt(posts.publishedAt, posts.updatedAt)))
    .all();
  setSetting(GO_LIVE_KEY, String(now.getTime()));
  for (const { id } of due) pingPost(id);
  pingPagesGoneLive(last, now);
  return due.map((d) => d.id);
}

/** Saatte bir: süresi dolan çöp ve saklama süresi geçen veriler. İşler birbirinden bağımsızdır; biri hata verse de diğerleri yapılır. */
export async function trashTick() {
  const failed: unknown[] = [];
  await purgeTrash().catch((e) => (console.error('[trash]', e), failed.push(e)));
  await purgePageTrash(TRASH_DAYS).catch((e) => (console.error('[page trash]', e), failed.push(e)));
  await purgeImageTrash().catch((e) => (console.error('[image trash]', e), failed.push(e)));
  await purgeDownloadTrash().catch((e) => (console.error('[download trash]', e), failed.push(e)));
  await purgeOldVersions().catch((e) => (console.error('[image versions]', e), failed.push(e)));
  try {
    retentionTick();
  } catch (e) {
    console.error('[retention periods]', e);
    failed.push(e);
  }
  if (failed.length) throw failed[0];
}

export type BulkAction = 'publish' | 'draft' | 'feature' | 'unfeature' | 'trash' | 'restore' | 'undoTrash' | 'delete' | 'addTag' | 'removeTag' | 'reschedule' | 'setCategory';
const ACTIONS: BulkAction[] = ['publish', 'draft', 'feature', 'unfeature', 'trash', 'restore', 'undoTrash', 'delete', 'addTag', 'removeTag', 'reschedule', 'setCategory'];

/** Seçili yazılara tek işlem. Etiket işlemleri her dilde, o dilin küçük harf kuralıyla yapılır. Kaç yazının değiştiğini döndürür.
 *  undoTrash: çöpe taşımayı hemen geri alır; opts.restore'daki yazılar (taşınmadan önce yayındaydı) yeniden yayına döner.
 *  reschedule: takvimde sürüklenen yazının yayın tarihini opts.date'e taşır (yalnızca taslak ve zamanlanmış yazı).
 *  setCategory: yazıları opts.category kategorisine taşır (null: kategorisiz). */
export async function bulkPosts(rawIds: unknown, rawAction: unknown, rawTag?: unknown, opts: { date?: unknown; restore?: unknown; category?: unknown } = {}) {
  const ids = Array.isArray(rawIds) ? [...new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500) : [];
  const action = ACTIONS.find((a) => a === rawAction);
  if (!ids.length || !action) throw new FormError(pt('Invalid request.'));
  const category = action === 'setCategory' ? (opts.category === null ? null : Number(opts.category)) : null;
  if (action === 'setCategory' && category !== null && !getPostCategory(category)) throw new FormError(pt('Category not found.'));
  const rows = db.select().from(posts).where(inArray(posts.id, ids)).all();
  const now = new Date();
  let n = 0;
  for (const p of rows) {
    const trashed = Boolean(p.deletedAt);
    if (action === 'restore') {
      if (trashed) (restorePost(p.id), n++);
      continue;
    }
    if (action === 'undoTrash') {
      if (!trashed) continue;
      restorePost(p.id);
      const republish = Array.isArray(opts.restore) && opts.restore.map(Number).includes(p.id);
      if (republish) {
        db.update(posts).set({ status: 'published', updatedAt: now }).where(eq(posts.id, p.id)).run();
        pingPost(p.id);
      }
      n++;
      continue;
    }
    if (action === 'delete') {
      // Kalıcı silme yalnızca çöp kutusundakilere: yanlışlıkla seçilen yayındaki yazı gitmesin.
      if (trashed) (await deletePost(p.id), n++);
      continue;
    }
    if (trashed) continue;
    if (action === 'reschedule') {
      const date = typeof opts.date === 'string' ? new Date(opts.date) : null;
      if (!date || Number.isNaN(date.getTime())) throw new FormError(pt('Invalid date.'));
      const scheduled = p.status === 'published' && p.publishedAt && p.publishedAt.getTime() > now.getTime();
      if (p.status === 'published' && !scheduled) throw new FormError(pt('The date of a published post cannot be changed from the calendar.'));
      // Zamanlanmış yazı geçmişe çekilirse hemen yayına girerdi; bunu düzenleyiciden bilerek yapmak gerekir.
      if (scheduled && date.getTime() <= now.getTime()) throw new FormError(pt('A scheduled post cannot be moved to a past time.'));
      db.update(posts).set({ publishedAt: date, updatedAt: now }).where(eq(posts.id, p.id)).run();
      n++;
      continue;
    }
    if (action === 'trash') (trashPost(p.id), n++);
    else if (action === 'publish' && p.status !== 'published') {
      db.update(posts).set({ status: 'published', publishedAt: p.publishedAt ?? now, updatedAt: now, contentUpdatedAt: now }).where(eq(posts.id, p.id)).run();
      pingPost(p.id);
      audit('yazi-yayimla', titleOf(p.id));
      n++;
    } else if (action === 'draft' && p.status === 'published') {
      db.update(posts).set({ status: 'draft', updatedAt: now }).where(eq(posts.id, p.id)).run();
      pingIndexNow(pathsOf(p.id));
      n++;
    } else if ((action === 'feature' || action === 'unfeature') && p.featured !== (action === 'feature')) {
      db.update(posts).set({ featured: action === 'feature', updatedAt: now }).where(eq(posts.id, p.id)).run();
      n++;
    } else if (action === 'setCategory' && p.categoryId !== category) {
      db.update(posts).set({ categoryId: category, updatedAt: now }).where(eq(posts.id, p.id)).run();
      n++;
    } else if (action === 'addTag' || action === 'removeTag') {
      const tag = typeof rawTag === 'string' ? rawTag.trim().slice(0, 40) : '';
      if (!tag) throw new FormError(pt('Enter a tag.'));
      let changed = false;
      for (const t of db.select().from(postTranslations).where(eq(postTranslations.postId, p.id)).all()) {
        const g = tag.toLocaleLowerCase(t.locale);
        const tags = action === 'addTag' ? (t.tags.includes(g) || t.tags.length >= 8 ? t.tags : [...t.tags, g]) : t.tags.filter((x) => x !== g);
        if (tags.length === t.tags.length) continue;
        db.update(postTranslations).set({ tags }).where(and(eq(postTranslations.postId, t.postId), eq(postTranslations.locale, t.locale))).run();
        changed = true;
      }
      if (changed) (db.update(posts).set({ updatedAt: now }).where(eq(posts.id, p.id)).run(), n++);
    }
  }
  return n;
}

// --- Yayındaki yazının otomatik kaydı ---
const AUTOSAVE_MAX = 600_000;

/** Düzenleyicinin durumunu saklar; yazının kendisine (ve sitedeki hâline) dokunmaz. */
export function saveAutosave(id: number, data: unknown) {
  const json = JSON.stringify(data ?? null);
  if (json.length > AUTOSAVE_MAX) throw new FormError(pt('The autosave is too large.'));
  const post = db.select({ id: posts.id }).from(posts).where(and(eq(posts.id, id), isNull(posts.deletedAt))).get();
  if (!post) throw new FormError(pt('Post not found.'));
  const updatedAt = new Date();
  db.insert(postAutosaves).values({ postId: id, data: json, updatedAt }).onConflictDoUpdate({ target: postAutosaves.postId, set: { data: json, updatedAt } }).run();
  return updatedAt.toISOString();
}
export const dropAutosave = (id: number) => db.delete(postAutosaves).where(eq(postAutosaves.postId, id)).run();

/** Henüz gönderilmemiş abone duyurusunu iptal eder (yazının "Abonelere duyur" ayarı kapanır). */
export function cancelAnnouncement(id: number) {
  // Haftalık özette bekleyen yazı özetten çıkarılır; işareti durduğu için yeniden kuyruğa girmez.
  const queued = removeFromDigest(id);
  if (queued) db.update(posts).set({ announce: false }).where(eq(posts.id, id)).run();
  const hit = queued || db.update(posts).set({ announce: false }).where(and(eq(posts.id, id), isNull(posts.notifiedAt))).returning({ id: posts.id }).get();
  if (!hit) throw new FormError(pt('The announcement has already been sent.'));
  audit('duyuru-iptal', titleOf(id));
}

// --- Etiketler ---
/** Dil başına etiketler ve kullanıldıkları yazı sayısı (çöp kutusundakiler hariç). */
export function tagUsage() {
  const out: Record<Locale, { tag: string; count: number; published: number }[]> = {};
  const rows = db
    .select({ locale: postTranslations.locale, tags: postTranslations.tags, status: posts.status })
    .from(postTranslations)
    .innerJoin(posts, and(eq(posts.id, postTranslations.postId), isNull(posts.deletedAt)))
    .all();
  const map = new Map<string, { tag: string; count: number; published: number; locale: Locale }>();
  for (const r of rows) {
    for (const g of r.tags) {
      const k = `${r.locale}\u0000${g}`;
      const e = map.get(k) ?? { tag: g, count: 0, published: 0, locale: r.locale };
      e.count++;
      if (r.status === 'published') e.published++;
      map.set(k, e);
    }
  }
  for (const e of map.values()) (out[e.locale] ??= []).push({ tag: e.tag, count: e.count, published: e.published });
  for (const [l, list] of Object.entries(out)) list.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, l));
  return out;
}

/** Etiketi yeniden adlandırır; yeni ad zaten varsa ikisi birleşir. Etiket sayfasının eski adresi yenisine yönlenir. */
export function renameTag(rawLocale: unknown, rawFrom: unknown, rawTo: unknown) {
  if (typeof rawLocale !== 'string' || !isLocale(rawLocale)) throw new FormError(pt('Language not found.'));
  const locale = rawLocale;
  const from = String(rawFrom ?? '').trim();
  const to = String(rawTo ?? '').trim().toLocaleLowerCase(locale).slice(0, 40);
  if (!from || !to) throw new FormError(pt('The tag needs a name.'));
  if (from === to) return 0;
  let n = 0;
  for (const t of db.select().from(postTranslations).where(eq(postTranslations.locale, locale)).all()) {
    if (!t.tags.includes(from)) continue;
    const tags = [...new Set(t.tags.map((g) => (g === from ? to : g)))];
    db.update(postTranslations).set({ tags }).where(and(eq(postTranslations.postId, t.postId), eq(postTranslations.locale, locale))).run();
    n++;
  }
  if (slugify(from) !== slugify(to)) addRedirect(tagPath(locale, slugify(from)), tagPath(locale, slugify(to)));
  audit('etiket-degistir', pt('{from} → {to}', { from, to }));
  return n;
}

export function deleteTag(rawLocale: unknown, rawTag: unknown) {
  if (typeof rawLocale !== 'string' || !isLocale(rawLocale)) throw new FormError(pt('Language not found.'));
  const tag = String(rawTag ?? '').trim();
  let n = 0;
  for (const t of db.select().from(postTranslations).where(eq(postTranslations.locale, rawLocale)).all()) {
    if (!t.tags.includes(tag)) continue;
    db.update(postTranslations).set({ tags: t.tags.filter((g) => g !== tag) }).where(and(eq(postTranslations.postId, t.postId), eq(postTranslations.locale, rawLocale))).run();
    n++;
  }
  audit('etiket-sil', tag);
  return n;
}

// --- Şablonlar ---
export interface PostTemplate { id: string; name: string; body: string }
const TEMPLATE_KEY = 'post_templates';

export function listTemplates(): PostTemplate[] {
  try {
    const raw = JSON.parse(getSettings()[TEMPLATE_KEY] ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is PostTemplate => typeof t?.id === 'string' && typeof t?.name === 'string' && typeof t?.body === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTemplate(rawName: unknown, rawBody: unknown) {
  const name = String(rawName ?? '').trim().slice(0, 60);
  const body = String(rawBody ?? '').slice(0, 50_000);
  if (!name) throw new FormError(pt('Give the template a name.'));
  if (!body.trim()) throw new FormError(pt('The template cannot be empty.'));
  const list = listTemplates();
  const same = list.find((t) => t.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
  const next = same ? list.map((t) => (t === same ? { ...t, body } : t)) : [...list, { id: randomBytes(6).toString('base64url'), name, body }];
  if (next.length > 40) throw new FormError(pt('At most 40 templates can be kept.'));
  setSetting(TEMPLATE_KEY, JSON.stringify(next));
  return next;
}

export function deleteTemplate(id: unknown) {
  const next = listTemplates().filter((t) => t.id !== id);
  setSetting(TEMPLATE_KEY, JSON.stringify(next));
  return next;
}

// --- Seriler ---
/** Kullanılan seri adları (öneri için), dil başına. */
export function seriesPool(): Record<Locale, string[]> {
  const out: Record<Locale, string[]> = {};
  const rows = db
    .selectDistinct({ locale: postTranslations.locale, series: postTranslations.series })
    .from(postTranslations)
    .innerJoin(posts, and(eq(posts.id, postTranslations.postId), isNull(posts.deletedAt)))
    .where(isNotNull(postTranslations.series))
    .all();
  for (const r of rows) if (r.series) (out[r.locale] ??= []).push(r.series);
  return out;
}

/** Abone sayısı, dil başına (onaylanmış): yayımlamadan önce "kaç kişiye gidecek" bilgisi. */
export function subscriberCounts(): Record<Locale, number> {
  const out: Record<Locale, number> = {};
  for (const r of db.select({ locale: schema.subscribers.locale }).from(schema.subscribers).where(isNotNull(schema.subscribers.confirmedAt)).all()) out[r.locale] = (out[r.locale] ?? 0) + 1;
  // Çevirisi olmayan dildeki aboneler varsayılan dilde duyuru alır; düzenleyici toplamı gösterir.
  for (const l of allLanguages()) out[l.code] ??= 0;
  return out;
}

// --- Markdown olarak dışa aktarma ---

/** Önbilgide tek satırlık değer: tırnaklı (içindeki tırnak tek tırnağa çevrilir; düzenleyicinin içe aktarması kaçış çözmez). */
const yaml = (v: string) => JSON.stringify(v.replace(/\s+/g, ' ').trim());

/** Seçili yazıların her dildeki metni, önbilgili (title, slug, date, tags…) birer Markdown dosyası olarak.
 *  Düzenleyicinin "Markdown içe aktar"ı aynı alanları okur. Dosya adı dil/adres.md. */
export function exportPosts(rawIds: unknown): { name: string; data: string; date: Date }[] {
  const ids = Array.isArray(rawIds) ? [...new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500) : [];
  if (!ids.length) throw new FormError(pt('Select posts to export.'));
  const { posts, postTranslations } = schema;
  const rows = db.select({ post: posts, tr: postTranslations }).from(postTranslations).innerJoin(posts, eq(posts.id, postTranslations.postId)).where(inArray(posts.id, ids)).all();
  return rows.map(({ post, tr }) => {
    const front = [
      `title: ${yaml(tr.title)}`,
      `slug: ${tr.slug}`,
      post.publishedAt ? `date: ${post.publishedAt.toISOString()}` : null,
      `status: ${post.deletedAt ? 'trash' : post.status}`,
      tr.tags.length ? `tags: [${tr.tags.map(yaml).join(', ')}]` : null,
      tr.series ? `series: ${yaml(tr.series)}` : null,
      getPostCategory(post.categoryId) ? `category: ${yaml(postCategoryTitle(getPostCategory(post.categoryId)!, tr.locale))}` : null,
      tr.excerpt ? `excerpt: ${yaml(tr.excerpt)}` : null,
      tr.seoTitle ? `seoTitle: ${yaml(tr.seoTitle)}` : null,
      tr.seoDescription ? `seoDescription: ${yaml(tr.seoDescription)}` : null,
      tr.focusKeyword ? `focusKeyword: ${yaml(tr.focusKeyword)}` : null,
      tr.summary ? `summary: ${yaml(tr.summary)}` : null,
      `lang: ${tr.locale}`,
      `translationKey: post-${post.id}`,
    ].filter(Boolean);
    return { name: `${tr.locale}/${tr.slug}.md`, data: `---\n${front.join('\n')}\n---\n\n${tr.body.trim()}\n`, date: post.contentUpdatedAt ?? post.updatedAt };
  });
}
