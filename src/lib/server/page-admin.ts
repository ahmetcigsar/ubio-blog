// Sayfaların yönetimi (Panel → Sayfalar): kayıt, taslak ve zamanlama, çöp kutusu, sürümler, otomatik kayıt, menü ve toplu
// işlemler. Okuma ve adresler `pages.ts`'tedir.
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNotNull, isNull, lt, lte, notInArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import { PAGE_KINDS, PAGE_LAYOUTS, type PageKind, type PageLayout } from '../../db/schema';
import { fromInputDate, slugify, toInputDate } from '../format';
import { allLanguages, defaultLocale, isLocale, locales, reservedSegments, type Locale } from '../i18n';
import { MAX_MENU_LINKS, MAX_MENU_NAME, parseMenuLinks, type MenuLink } from '../menu';
import { panelTag, pt } from '../pt';
import { countWords, plainCommas } from '../words';
import { staleLocales, stripUploads, type VersionText } from './admin';
import { audit, type AuditCtx } from './audit';
import { getSettings, setSetting } from './content';
import { hashPassword } from './downloads';
import { UserError } from './http';
import { imageUrl } from './images';
import { pingIndexNow } from './indexnow';
import { clearRenderCache } from './markdown';
import { activePages, allPages, pageBody, pageById, pageChildren, pageIndexable, pageLive, pageParent, pagePath, pagePaths, pageSlug, pageTitle, type PageText, type SitePage } from './pages';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo, manualRedirect } from './redirects';

const { sitePages, sitePageTranslations: trs, sitePageRevisions: revisions, sitePageAutosaves: autosaves, images, links } = schema;

export class PageError extends UserError {}
/** Sayfa, düzenleyicinin açtığı hâlinden sonra başka bir sekmede ya da cihazda kaydedilmiş. */
export class PageConflict extends PageError {
  constructor() {
    super(pt('This page was changed in another tab or on another device.'), 409);
  }
}

export interface PageTextInput { title?: string; slug?: string; excerpt?: string; body?: string; seoTitle?: string; seoDescription?: string; focusKeyword?: string }
/** Verilmeyen (undefined) alanlar olduğu gibi kalır; `texts`te bulunmayan dile dokunulmaz (kapalı dillerin metni silinmesin). */
export interface PageInput {
  /** Düzenleyicinin elindeki sürümün kayıt zamanı; arada başka bir kayıt olduysa üzerine yazılmaz. */
  base?: string;
  status?: 'draft' | 'published';
  /** Sitenin saat diliminde `2026-12-31T09:00`; boşsa yayımlanınca şu an. */
  publishedAt?: string;
  parentId?: number | null;
  kind?: PageKind;
  layout?: PageLayout;
  toc?: boolean;
  showDate?: boolean;
  showChildren?: boolean;
  coverId?: string | null;
  coverAlt?: string;
  seoNoindex?: boolean;
  /** Yeni parola; null ya da boş: parola kaldırılır. */
  password?: string | null;
  texts: Record<Locale, PageTextInput>;
}

const LIMITS = { title: 120, slug: 120, excerpt: 300, body: 200_000, seoTitle: 120, seoDescription: 300, focusKeyword: 200 } as const;
/** Yüklenmekte olan görselin yer tutucusu metne yazılmaz (bkz. admin → UPLOAD_PLACEHOLDER). */
const UPLOADING = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)[ \t]*\n{0,2}/g;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const oneLine = (v: unknown, max: number) => clean(v, max * 2).replace(/\s+/g, ' ').slice(0, max).trim();

const PLACEHOLDER = /^taslak(-\d+)?$/;
type TrRow = typeof trs.$inferSelect;
const rowsOf = (id: number) => db.select().from(trs).where(eq(trs.pageId, id)).all();
const languageName = (code: Locale) => allLanguages().find((l) => l.code === code)?.name ?? code;

/** Adreslerin sorunu (yoksa null): sitenin kendi sözcükleri ve aynı düzeydeki başka bir sayfanın adresi. Metni olmayan dilde
 *  yedek dilin adresi kullanıldığı için her açık dil ayrı denetlenir. */
function addressProblem(p: SitePage): string | null {
  const parentId = pageParent(p)?.id ?? null;
  if (!parentId) {
    for (const x of p.texts)
      if ([defaultLocale(), ...allLanguages().map((l) => l.code)].some((l) => reservedSegments(l).has(x.slug)))
        return pt('“{slug}” is the address of one of the site’s own pages; choose another address.', { slug: x.slug });
  }
  for (const other of activePages()) {
    if (other.id === p.id || (pageParent(other)?.id ?? null) !== parentId) continue;
    const clash =
      locales().map((l) => pageSlug(p, l)).find((slug, i) => p.texts.some((x) => isLocale(x.locale)) && slug === pageSlug(other, locales()[i]!)) ??
      p.texts.find((x) => other.texts.some((y) => y.locale === x.locale && y.slug === x.slug))?.slug;
    if (clash) return pt('There is already a page at “{slug}”: {title}', { slug: clash, title: pageTitle(other) });
  }
  return null;
}

/** Kaydı engellemeyen sorunlar: elle eklenmiş bir yönlendirme sayfanın önüne geçer, kısa adres sayfanın arkasında kalır. */
export function pageWarnings(p: SitePage): string[] {
  const out: string[] = [];
  for (const l of locales()) {
    const at = pagePath(p, l);
    if (manualRedirect(at)) out.push(pt('{path} has a redirect added by hand, so visitors will not reach this page. Remove it under SEO → Redirects.', { path: decodeURI(at) }));
  }
  if (!pageParent(p)) {
    const slug = pageSlug(p, defaultLocale());
    if (db.select({ id: links.id }).from(links).where(eq(links.slug, slug)).get()) out.push(pt('The short address “/{slug}” of a link stops working while this page is on the site.', { slug }));
  }
  return [...new Set(out)];
}

/** Yayındaki sayfanın (ve alt sayfalarının) adresleri; kayıttan önce ve sonra karşılaştırılır. */
const liveMap = (id: number) => {
  const p = pageById(id);
  return new Map((p ? [p, ...pageChildren(id)] : []).filter((x) => pageLive(x)).map((x) => [x.id, { paths: pagePaths(x), indexable: pageIndexable(x) }]));
};
type LiveMap = ReturnType<typeof liveMap>;

/** Adresi değişen sayfaların eski adresleri yenisine yönlenir, menüdeki bağlantıları güncellenir; yeni açılan adresten çıkan
 *  eski yönlendirmeler kaldırılır. */
function followAddresses(before: LiveMap, id: number) {
  const p = pageById(id);
  if (!p) return;
  const moved = new Map<string, string>();
  for (const x of [p, ...pageChildren(id)]) {
    const now = pagePaths(x);
    const old = before.get(x.id)?.paths;
    if (old) for (const [l, from] of Object.entries(old)) if (now[l] && now[l] !== from) moved.set(from, now[l]);
    if (pageLive(x)) for (const to of Object.values(now)) dropRedirectsFrom(to);
  }
  // İki sayfanın adresi yer değiştirmediği sürece eski adreste artık sayfa yoktur.
  const taken = new Set(Object.values(pagePaths(p)));
  for (const [from, to] of moved) if (!taken.has(from)) addRedirect(from, to);
  if (moved.size) moveMenuLinks(moved);
}

/** Arama motorlarına yalnızca gerçekten değişen ve dizine girebilen (ya da az önce girebilen) adresler bildirilir. */
function pingChanged(before: LiveMap, id: number, changed: boolean) {
  const after = liveMap(id);
  const out = new Set<string>();
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key);
    const b = after.get(key);
    if (!a?.indexable && !b?.indexable) continue;
    const same = a && b && a.indexable === b.indexable && JSON.stringify(a.paths) === JSON.stringify(b.paths);
    if (same && !(changed && key === id)) continue;
    for (const p of [...Object.values(a?.paths ?? {}), ...Object.values(b?.paths ?? {})]) out.add(p);
  }
  if (out.size) void pingIndexNow([...out]);
}

/** Sayfayı kaydeder; `id` yoksa yenisini oluşturur. */
export async function savePage(input: PageInput, id: number | null, ctx?: AuditCtx): Promise<{ id: number; warnings: string[] }> {
  const existing = id ? pageById(id) : null;
  if (id && !existing) throw new PageError(pt('Page not found.'));
  if (existing?.deletedAt) throw new PageError(pt('The page is in the trash. Restore it before editing.'));
  if (existing && input.base && existing.updatedAt.toISOString() !== input.base) throw new PageConflict();

  const previous = new Map((id ? rowsOf(id) : []).map((r) => [r.locale, r]));
  const known = new Set(allLanguages().map((l) => l.code));
  const touched = Object.keys(input.texts ?? {}).filter((l) => known.has(l));
  const status = input.status === undefined ? (existing?.status ?? 'draft') : input.status === 'published' ? 'published' : 'draft';

  // Dillerin yeni metni: verilmeyen alan öncekini korur; başlığı, metni ve tanıtımı boş kalan dil silinir.
  const next = new Map<Locale, Omit<TrRow, 'pageId' | 'contentUpdatedAt' | 'seoCache'> & { asked: string | null }>();
  for (const l of touched) {
    const x = input.texts[l] ?? {};
    const old = previous.get(l);
    const title = x.title === undefined ? (old?.title ?? '') : oneLine(x.title, LIMITS.title);
    const body = x.body === undefined ? (old?.body ?? '') : clean(x.body.replace(UPLOADING, ''), LIMITS.body);
    const excerpt = x.excerpt === undefined ? (old?.excerpt ?? null) : oneLine(x.excerpt, LIMITS.excerpt) || null;
    if (!title && !body && !excerpt) continue;
    const opt = (key: 'seoTitle' | 'seoDescription', max: number) => (x[key] === undefined ? (old?.[key] ?? null) : oneLine(x[key], max) || null);
    const asked = x.slug === undefined ? (old?.slug ?? null) : slugify(clean(x.slug, LIMITS.slug)) || null;
    next.set(l, {
      locale: l, title, body, excerpt, slug: '', asked,
      seoTitle: opt('seoTitle', LIMITS.seoTitle), seoDescription: opt('seoDescription', LIMITS.seoDescription),
      focusKeyword: x.focusKeyword === undefined ? (old?.focusKeyword ?? null) : plainCommas(clean(x.focusKeyword, LIMITS.focusKeyword)) || null,
    });
  }
  const untouched = [...previous.values()].filter((r) => !touched.includes(r.locale));
  if (!next.size && !untouched.length) throw new PageError(pt('Write a title or text to save.'));
  if (status === 'published') {
    const untitled = [...next.values()].find((x) => !x.title);
    if (untitled) throw new PageError(pt('To publish, give the {v1} text a title.', { v1: languageName(untitled.locale) }));
  }

  const parentId = input.parentId === undefined ? (existing?.parentId ?? null) : input.parentId ? Number(input.parentId) : null;
  if (parentId && parentId !== existing?.parentId) {
    const parent = pageById(parentId);
    if (!parent || parent.deletedAt || parent.id === id) throw new PageError(pt('The parent page was not found.'));
    if (pageParent(parent)) throw new PageError(pt('A subpage cannot have its own subpages.'));
    if (id && pageChildren(id).length) throw new PageError(pt('This page has subpages, so it cannot be placed under another page.'));
  }

  let coverImageId = existing?.coverImageId ?? null;
  if (input.coverId !== undefined) {
    coverImageId = input.coverId || null;
    if (coverImageId && !db.select({ id: images.id }).from(images).where(eq(images.id, coverImageId)).get()) throw new PageError(pt('Cover image not found.'));
  }
  const pass = typeof input.password === 'string' ? input.password.trim() : input.password;
  if (typeof pass === 'string' && pass && pass.length < 4) throw new PageError(pt('The password must be at least 4 characters.'));

  // Tarih boşsa: taslakta silinir, ilk yayımlamada şu an yazılır, yayındaki sayfada korunur.
  const wasPublished = existing?.status === 'published';
  const date = input.publishedAt === undefined ? (wasPublished || status === 'draft' ? (existing?.publishedAt ?? null) : null) : fromInputDate(input.publishedAt);
  const publishedAt = date ?? (status === 'published' ? ((wasPublished ? existing!.publishedAt : null) ?? new Date()) : null);

  const now = new Date();
  const values = {
    status, publishedAt, parentId, coverImageId,
    kind: input.kind === undefined ? (existing?.kind ?? 'page') : (PAGE_KINDS.find((k) => k === input.kind) ?? 'page'),
    layout: input.layout === undefined ? (existing?.layout ?? 'narrow') : (PAGE_LAYOUTS.find((k) => k === input.layout) ?? 'narrow'),
    toc: input.toc ?? existing?.toc ?? false,
    showDate: input.showDate ?? existing?.showDate ?? true,
    showChildren: input.showChildren ?? existing?.showChildren ?? true,
    seoNoindex: input.seoNoindex ?? existing?.seoNoindex ?? false,
    passwordHash: pass === undefined ? (existing?.passwordHash ?? null) : pass ? hashPassword(pass.slice(0, 200)) : null,
    updatedAt: now,
  };

  // Adresler: elle yazılan ya da kayıtlı adres sorunluysa kayıt durur; başlıktan üretilen adresin sonuna sayı eklenir.
  const draft: SitePage = { ...(existing ?? { id: 0, previewToken: null, createdAt: now, deletedAt: null }), ...values, texts: untouched.map((r) => r as PageText) };
  for (const [l, x] of next) {
    // Başlıksız taslağın geçici adresi; başlık yazılınca ondan üretilir.
    if (x.asked && PLACEHOLDER.test(x.asked) && x.title) x.asked = null;
    const base = x.asked || slugify(x.title) || 'taslak';
    const add = (slug: string) => {
      draft.texts = [...draft.texts.filter((t) => t.locale !== l), { pageId: draft.id, locale: l, title: x.title, slug, excerpt: null, seoTitle: null, seoDescription: null, focusKeyword: null, contentUpdatedAt: now }];
      return addressProblem(draft);
    };
    let problem = add(base);
    for (let i = 2; problem && !x.asked && i < 100; i++) problem = add(`${base}-${i}`);
    if (problem) throw new PageError(problem);
    x.slug = draft.texts.find((t) => t.locale === l)!.slug;
  }
  // Yalnızca üst sayfası ya da dilleri değişen kayıtta kalan adresler de çakışabilir.
  const left = addressProblem(draft);
  if (left) throw new PageError(left);

  const before = id ? liveMap(id) : new Map();
  const firstPublish = status === 'published' && !wasPublished;
  let contentChanged = false;
  let metaChanged = false;
  const pageId = db.transaction((tx) => {
    const key = existing ? (tx.update(sitePages).set(values).where(eq(sitePages.id, existing.id)).run(), existing.id) : tx.insert(sitePages).values(values).returning({ id: sitePages.id }).get().id;
    for (const l of touched) {
      const old = previous.get(l);
      const row = next.get(l);
      if (!row) {
        if (!old) continue;
        keepRevision(old, { force: true });
        tx.delete(trs).where(and(eq(trs.pageId, key), eq(trs.locale, l))).run();
        contentChanged = true;
        continue;
      }
      const { asked: _, ...fields } = row;
      const textChanged = !old || old.title !== row.title || old.body !== row.body;
      const meta = !old || old.excerpt !== row.excerpt || old.seoTitle !== row.seoTitle || old.seoDescription !== row.seoDescription || old.focusKeyword !== row.focusKeyword;
      contentChanged ||= textChanged;
      metaChanged ||= meta;
      if (old && (textChanged || meta)) keepRevision(old, { force: firstPublish });
      // "Güncellendi" tarihi ve site haritası yalnızca metni değişen dilde ilerler.
      const set = { ...fields, contentUpdatedAt: textChanged ? now : old.contentUpdatedAt };
      tx.insert(trs).values({ pageId: key, ...set }).onConflictDoUpdate({ target: [trs.pageId, trs.locale], set }).run();
      if (firstPublish) keepRevision({ pageId: key, seoCache: null, ...set }, { force: true, published: true });
    }
    if (coverImageId && input.coverAlt !== undefined) tx.update(images).set({ alt: oneLine(input.coverAlt, 200) || null }).where(eq(images.id, coverImageId)).run();
    tx.delete(autosaves).where(eq(autosaves.pageId, key)).run();
    return key;
  });
  followAddresses(before, pageId);
  pingChanged(before, pageId, contentChanged || metaChanged);
  if (contentChanged) clearRenderCache();
  const saved = pageById(pageId)!;
  if (status === 'published') audit(firstPublish ? 'sayfa-yayimla' : 'sayfa-kaydet', pageTitle(saved), ctx);
  return { id: pageId, warnings: status === 'published' ? pageWarnings(saved) : [] };
}

// --- Yalnızca arama alanları (SEO → Toplu düzenleme) ---
export function savePageSeoFields(id: number, locale: Locale, seo: { seoTitle: string; seoDescription: string; noindex: boolean }) {
  const p = pageById(id);
  if (!p || p.deletedAt) return false;
  const old = rowsOf(id).find((r) => r.locale === locale);
  const next = { seoTitle: oneLine(seo.seoTitle, LIMITS.seoTitle) || null, seoDescription: oneLine(seo.seoDescription, LIMITS.seoDescription) || null };
  const text = Boolean(old) && (old!.seoTitle !== next.seoTitle || old!.seoDescription !== next.seoDescription);
  if (!text && p.seoNoindex === seo.noindex) return false;
  const before = liveMap(id);
  if (text) {
    keepRevision(old!, { force: false });
    db.update(trs).set(next).where(and(eq(trs.pageId, id), eq(trs.locale, locale))).run();
  }
  db.update(sitePages).set({ seoNoindex: seo.noindex, updatedAt: new Date() }).where(eq(sitePages.id, id)).run();
  pingChanged(before, id, text);
  return true;
}

// --- Sürümler ---
const REVISION_GAP_MS = 10 * 60_000;
const REVISION_KEEP = 30;
const metaOf = (r: Pick<TrRow, 'excerpt' | 'seoTitle' | 'seoDescription' | 'focusKeyword'>) => ({ excerpt: r.excerpt ?? null, seoTitle: r.seoTitle ?? null, seoDescription: r.seoDescription ?? null, focusKeyword: r.focusKeyword ?? null });

/** Değişmeden önceki metni saklar: aynı sayfaya en fazla on dakikada bir, yayımlama anında her zaman (bkz. admin → keepRevision). */
function keepRevision(row: TrRow, opts: { force: boolean; published?: boolean; label?: string }) {
  if (!row.body.trim()) return;
  const where = and(eq(revisions.pageId, row.pageId), eq(revisions.locale, row.locale));
  const last = db.select().from(revisions).where(where).orderBy(desc(revisions.createdAt), desc(revisions.id)).get();
  const meta = metaOf(row);
  if (last && last.title === row.title && last.body === row.body && JSON.stringify(last.meta ?? null) === JSON.stringify(meta)) {
    if ((opts.published && !last.published) || opts.label) db.update(revisions).set({ published: last.published || Boolean(opts.published), ...(opts.label ? { label: opts.label } : {}) }).where(eq(revisions.id, last.id)).run();
    return;
  }
  if (!opts.force && last && Date.now() - last.createdAt.getTime() < REVISION_GAP_MS) return;
  db.insert(revisions).values({ pageId: row.pageId, locale: row.locale, title: row.title, body: row.body, meta, published: Boolean(opts.published), label: opts.label ?? null }).run();
  const keep = db.select({ id: revisions.id }).from(revisions).where(and(where, isNull(revisions.label))).orderBy(desc(revisions.createdAt), desc(revisions.id)).limit(REVISION_KEEP).all().map((r) => r.id);
  if (keep.length === REVISION_KEEP) db.delete(revisions).where(and(where, isNull(revisions.label), notInArray(revisions.id, keep))).run();
}
export function snapshotPage(id: number, locale: Locale) {
  const row = rowsOf(id).find((r) => r.locale === locale);
  if (row) keepRevision(row, { force: true });
}
const REVISION_LABEL_MAX = 80;
/** Düzenleyicideki metni adıyla saklar; adı olan sürüm silinmez (bkz. admin → nameVersion). */
export function namePageVersion(id: number, locale: Locale, name: string, text: VersionText) {
  const row = rowsOf(id).find((r) => r.locale === locale);
  const label = name.trim().slice(0, REVISION_LABEL_MAX);
  const body = stripUploads(text.body).trim();
  if (!row) throw new PageError(pt('Save the page first.'));
  if (!label || !body) throw new PageError(pt('Write a name for the version.'));
  const or = (v: string | undefined, was: string | null) => (v === undefined ? was : v.trim() || null);
  keepRevision({ ...row, title: text.title.trim().slice(0, 200), body, excerpt: or(text.excerpt, row.excerpt), seoTitle: or(text.seoTitle, row.seoTitle), seoDescription: or(text.seoDescription, row.seoDescription), focusKeyword: or(text.focusKeyword, row.focusKeyword) }, { force: true, label });
}
export function labelPageRevision(id: number, name: string) {
  const label = name.trim().slice(0, REVISION_LABEL_MAX) || null;
  if (!db.update(revisions).set({ label }).where(eq(revisions.id, id)).returning({ id: revisions.id }).get()) throw new PageError(pt('Version not found.'));
  return label;
}
export const listPageRevisions = (id: number) =>
  db.select().from(revisions).where(eq(revisions.pageId, id)).orderBy(desc(revisions.createdAt), desc(revisions.id)).all()
    .map((r) => ({ id: r.id, locale: r.locale, title: r.title, words: countWords(r.body), published: r.published, label: r.label, createdAt: r.createdAt.toISOString() }));
export const getPageRevision = (id: number) => db.select().from(revisions).where(eq(revisions.id, id)).get() ?? null;

/** Metni toplu değiştiren araçlar (kırık bağlantı onarımı, "görseli çıkar ve sil") için: eski hâli sürüm olarak kalır. */
export function rewritePageBodies(change: (body: string) => string) {
  let n = 0;
  for (const r of db.select().from(trs).all()) {
    const body = change(r.body);
    if (body === r.body) continue;
    keepRevision(r, { force: true });
    db.update(trs).set({ body }).where(and(eq(trs.pageId, r.pageId), eq(trs.locale, r.locale))).run();
    n++;
  }
  return n;
}

// --- Otomatik kayıt ---
const AUTOSAVE_MAX = 600_000;
export function savePageAutosave(id: number, data: unknown) {
  const json = JSON.stringify(data ?? null);
  if (json.length > AUTOSAVE_MAX) throw new PageError(pt('The autosave is too large.'));
  const p = pageById(id);
  if (!p || p.deletedAt) throw new PageError(pt('Page not found.'));
  const updatedAt = new Date();
  db.insert(autosaves).values({ pageId: id, data: json, updatedAt }).onConflictDoUpdate({ target: autosaves.pageId, set: { data: json, updatedAt } }).run();
  return updatedAt.toISOString();
}
export const dropPageAutosave = (id: number) => void db.delete(autosaves).where(eq(autosaves.pageId, id)).run();
export const pageAutosave = (id: number) => db.select().from(autosaves).where(eq(autosaves.pageId, id)).get() ?? null;

/** Taslağı oturum açmadan okutan gizli bağlantıyı açar (yeni belirteç) ya da kapatır. */
export function setPagePreview(id: number, on: boolean) {
  const previewToken = on ? randomBytes(18).toString('base64url') : null;
  if (!db.update(sitePages).set({ previewToken }).where(eq(sitePages.id, id)).returning({ id: sitePages.id }).get()) throw new PageError(pt('Page not found.'));
  return previewToken;
}

/** Sayfanın taslak bir kopyası. Kapak ve parola kopyalanmaz. */
export async function duplicatePage(id: number) {
  const src = pageById(id);
  if (!src) throw new PageError(pt('Page not found.'));
  const texts = Object.fromEntries(rowsOf(id).map((r) => [r.locale, {
    title: `${r.title} (${r.locale === 'tr' ? 'kopya' : 'copy'})`.slice(0, LIMITS.title), excerpt: r.excerpt ?? '', body: r.body, seoDescription: r.seoDescription ?? '', focusKeyword: r.focusKeyword ?? '',
  }]));
  return (await savePage({ parentId: pageParent(src)?.id ?? null, kind: src.kind, layout: src.layout, toc: src.toc, showDate: src.showDate, showChildren: src.showChildren, texts }, null)).id;
}

// --- Yayımlama, çöp kutusu ---
function setStatus(p: SitePage, status: 'draft' | 'published', ctx?: AuditCtx) {
  if (status === 'published') {
    const untitled = p.texts.find((x) => !x.title);
    if (!p.texts.length || untitled) throw new PageError(pt('To publish, give the {v1} text a title.', { v1: languageName(untitled?.locale ?? defaultLocale()) }));
  }
  const before = liveMap(p.id);
  const now = new Date();
  db.update(sitePages).set({ status, publishedAt: status === 'published' ? (p.publishedAt ?? now) : p.publishedAt, updatedAt: now }).where(eq(sitePages.id, p.id)).run();
  followAddresses(before, p.id);
  pingChanged(before, p.id, false);
  if (status === 'published') audit('sayfa-yayimla', pageTitle(p), ctx);
}

/** Çöp kutusuna taşır: taslağa döner, önizleme bağlantısı kapanır. Alt sayfası olan sayfa taşınmaz: adresleri kopardı. */
export function trashPage(id: number, ctx?: AuditCtx) {
  const p = pageById(id);
  if (!p) throw new PageError(pt('Page not found.'));
  if (p.deletedAt) return;
  if (pageChildren(id).length) throw new PageError(pt('“{title}” has subpages. Move them to another page or delete them first.', { title: pageTitle(p) }));
  const before = liveMap(id);
  db.update(sitePages).set({ deletedAt: new Date(), status: 'draft', previewToken: null, updatedAt: new Date() }).where(eq(sitePages.id, id)).run();
  pingChanged(before, id, false);
  audit('sayfa-cop', pageTitle(p), ctx);
}

/** Geri alır; taslak olarak döner. Adresi bu arada başka bir sayfaya verildiyse sonuna sayı eklenir. */
export function restorePage(id: number, ctx?: AuditCtx) {
  const p = pageById(id);
  if (!p?.deletedAt) throw new PageError(pt('The page is not in the trash.'));
  const back: SitePage = { ...p, deletedAt: null, parentId: pageParent(p)?.id ?? null };
  const wanted = p.texts;
  for (let i = 2; addressProblem(back) && i < 100; i++) back.texts = wanted.map((x) => ({ ...x, slug: `${x.slug}-${i}` }));
  db.update(sitePages).set({ deletedAt: null, parentId: back.parentId, updatedAt: new Date() }).where(eq(sitePages.id, id)).run();
  for (const x of back.texts) db.update(trs).set({ slug: x.slug }).where(and(eq(trs.pageId, id), eq(trs.locale, x.locale))).run();
  audit('sayfa-geri-al', pageTitle(p), ctx);
}

export async function deletePage(id: number, ctx?: AuditCtx) {
  const p = pageById(id);
  if (!p) return;
  for (const at of Object.values(pagePaths(p))) dropRedirectsTo(at);
  removeFromMenu(p);
  db.delete(sitePages).where(eq(sitePages.id, id)).run();
  audit('sayfa-sil', pageTitle(p), ctx);
}

const trashed = () => allPages().filter((p) => p.deletedAt);
export async function emptyPageTrash(ctx?: AuditCtx) {
  const all = trashed();
  for (const p of all) await deletePage(p.id, ctx);
  return all.length;
}
/** Süresi dolan çöpü kalıcı siler (bkz. posts → trashTick). */
export async function purgePageTrash(days: number) {
  const old = db.select({ id: sitePages.id }).from(sitePages).where(lt(sitePages.deletedAt, new Date(Date.now() - days * 86_400_000))).all();
  for (const { id } of old) await deletePage(id);
  return old.length;
}

/** Zamanı gelen sayfalar arama motorlarına bildirilir (bkz. posts → pingGoneLive); kaydedilirken henüz görünmüyorlardı. */
export function pingPagesGoneLive(last: Date, now: Date) {
  const due = db.select({ id: sitePages.id }).from(sitePages)
    .where(and(eq(sitePages.status, 'published'), isNull(sitePages.deletedAt), isNotNull(sitePages.publishedAt), gt(sitePages.publishedAt, last), lte(sitePages.publishedAt, now), gt(sitePages.publishedAt, sitePages.updatedAt)))
    .all();
  for (const { id } of due) {
    const p = pageById(id);
    if (!p) continue;
    for (const at of Object.values(pagePaths(p))) dropRedirectsFrom(at);
    if (pageIndexable(p)) void pingIndexNow(Object.values(pagePaths(p)));
  }
  return due.map((d) => d.id);
}

// --- Menü ---
const menuLinks = () => parseMenuLinks(getSettings().menuLinks, defaultLocale()).links;
const writeMenu = (list: MenuLink[]) => setSetting('menuLinks', JSON.stringify(list));
const pointsTo = (p: SitePage) => {
  const paths = new Set(Object.values(pagePaths(p)));
  return (l: MenuLink) => paths.has(l.url);
};
/** Menüde bağlantısı olan sayfalar (gizlenmiş bağlantılar sayılmaz). */
export function pagesInMenu(pages: SitePage[] = activePages()) {
  const shown = menuLinks().filter((l) => !l.off);
  return new Set(pages.filter((p) => shown.some(pointsTo(p))).map((p) => p.id));
}
export function addToMenu(id: number) {
  const p = pageById(id);
  if (!p || p.deletedAt) throw new PageError(pt('Page not found.'));
  const list = menuLinks();
  const there = list.find(pointsTo(p));
  if (there) {
    // Menüden gizlenmiş bağlantı yeniden gösterilir.
    if (there.off) writeMenu(list.map((l) => (l === there ? { ...l, off: undefined } : l)));
    return;
  }
  if (list.length >= MAX_MENU_LINKS) throw new PageError(pt('The menu can have at most {n} links. Remove one under Site → Menu and home page first.', { n: MAX_MENU_LINKS }));
  const names = Object.fromEntries(p.texts.filter((x) => x.title).map((x) => [x.locale, x.title.slice(0, MAX_MENU_NAME)]));
  writeMenu([...list, { label: pageTitle(p).slice(0, MAX_MENU_NAME), url: pagePath(p, defaultLocale()), names }]);
}
export function removeFromMenu(p: SitePage) {
  const list = menuLinks();
  const rest = list.filter((l) => !pointsTo(p)(l));
  if (rest.length !== list.length) writeMenu(rest);
}
function moveMenuLinks(moved: Map<string, string>) {
  const list = menuLinks();
  if (list.some((l) => moved.has(l.url))) writeMenu(list.map((l) => ({ ...l, url: moved.get(l.url) ?? l.url })));
  // Duyuru şeridinin bağlantısı da yeni adrese çevrilir.
  const announce = moved.get(getSettings().announceUrl ?? '');
  if (announce) setSetting('announceUrl', announce);
}

// --- Toplu işlemler ---
const ACTIONS = ['publish', 'draft', 'trash', 'restore', 'undoTrash', 'delete', 'hide', 'show', 'addMenu', 'removeMenu'] as const;
export type PageBulkAction = (typeof ACTIONS)[number];

/** Seçili sayfalara tek işlem; değişen sayfa sayısını döndürür. undoTrash: çöpe taşımayı geri alır, `restore`daki sayfalar
 *  yeniden yayına döner. hide/show: arama motorlarından gizler ya da gösterir. */
export async function bulkPages(rawIds: unknown, rawAction: unknown, restore: unknown, ctx?: AuditCtx) {
  const ids = Array.isArray(rawIds) ? [...new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500) : [];
  const action = ACTIONS.find((a) => a === rawAction);
  if (!ids.length || !action) throw new PageError(pt('Invalid request.'));
  const republish = new Set(Array.isArray(restore) ? restore.map(Number) : []);
  const picked = allPages().filter((p) => ids.includes(p.id));
  // Çöpe taşırken önce alt sayfalar (üst sayfa boşalsın), geri alırken önce üst sayfalar (yerlerine dönsünler).
  picked.sort((a, b) => (action === 'trash' ? Number(Boolean(b.parentId)) - Number(Boolean(a.parentId)) : Number(Boolean(a.parentId)) - Number(Boolean(b.parentId))));
  let n = 0;
  for (const { id } of picked) {
    const p = pageById(id);
    if (!p) continue;
    const gone = Boolean(p.deletedAt);
    if (action === 'restore' || action === 'undoTrash' || action === 'delete') {
      // Kalıcı silme yalnızca çöp kutusundakilere.
      if (!gone) continue;
      if (action === 'delete') await deletePage(id, ctx);
      else {
        restorePage(id, ctx);
        if (action === 'undoTrash' && republish.has(id)) setStatus(pageById(id)!, 'published', ctx);
      }
      n++;
      continue;
    }
    if (gone) continue;
    if (action === 'trash') trashPage(id, ctx);
    else if (action === 'publish' || action === 'draft') {
      if ((p.status === 'published') === (action === 'publish')) continue;
      setStatus(p, action === 'publish' ? 'published' : 'draft', ctx);
    } else if (action === 'hide' || action === 'show') {
      if (p.seoNoindex === (action === 'hide')) continue;
      const before = liveMap(id);
      db.update(sitePages).set({ seoNoindex: action === 'hide', updatedAt: new Date() }).where(eq(sitePages.id, id)).run();
      pingChanged(before, id, false);
    } else if (action === 'addMenu') addToMenu(id);
    else removeFromMenu(p);
    n++;
  }
  return n;
}

/** Sayfaların odak anahtar kelimeleri ve iç bağlantı önerileri. Yazı düzenleyicisi yazıları kimliğiyle ayırdığından sayfalar
 *  eksi kimlikle verilir: bir yazıyla karışmaz. */
export const pageKeywordPool = () =>
  activePages().flatMap((p) => p.texts.flatMap((x) => (x.focusKeyword ?? '').split(',').map((k) => k.trim()).filter(Boolean).map((keyword) => ({ postId: -p.id, locale: x.locale, keyword, title: x.title }))));
export const pageLinkPool = () =>
  activePages().filter((p) => pageIndexable(p)).flatMap((p) => p.texts.filter((x) => isLocale(x.locale)).map((x) => ({ postId: -p.id, locale: x.locale, title: x.title, path: pagePath(p, x.locale), keyword: (x.focusKeyword ?? '').split(',')[0]?.trim() ?? '', tags: [] as string[] })));

/** Varsayılan dildeki metin kendisinden sonra değiştiği için eskimiş çeviriler. */
export const stalePageLocales = (p: SitePage) => staleLocales(p.texts);
/** Eski görünen çeviriyi gözden geçirildi sayar. */
export function markPageTranslationFresh(id: number, locale: Locale) {
  db.update(trs).set({ contentUpdatedAt: new Date() }).where(and(eq(trs.pageId, id), eq(trs.locale, locale))).run();
}

export interface PageDraft { title: string; slug: string; excerpt: string; body: string; seoTitle: string; seoDescription: string; focusKeyword: string }
/** Düzenleyicinin açacağı ve her kayıttan sonra alacağı durum. */
export interface PageSnapshot {
  id: number | null;
  status: 'draft' | 'published';
  publishedAt: string;
  updatedAt: string | null;
  deletedAt: string | null;
  parentId: number | null;
  kind: PageKind;
  layout: PageLayout;
  toc: boolean;
  showDate: boolean;
  showChildren: boolean;
  seoNoindex: boolean;
  hasPassword: boolean;
  previewToken: string | null;
  cover: { id: string; url: string; alt: string } | null;
  drafts: Record<Locale, PageDraft>;
  /** Kayıtlı adresler, açık diller için. */
  paths: Record<Locale, string>;
  inMenu: boolean;
  children: { id: number; title: string }[];
  stale: Locale[];
  autosave: { at: string; data: string } | null;
}
export function pageSnapshot(id: number | null): PageSnapshot | null {
  if (id === null)
    return { id: null, status: 'draft', publishedAt: '', updatedAt: null, deletedAt: null, parentId: null, kind: 'page', layout: 'narrow', toc: false, showDate: true, showChildren: true, seoNoindex: false, hasPassword: false, previewToken: null, cover: null, drafts: {}, paths: {}, inMenu: false, children: [], stale: [], autosave: null };
  const p = pageById(id);
  if (!p) return null;
  const cover = p.coverImageId ? db.select().from(images).where(eq(images.id, p.coverImageId)).get() : null;
  const saved = pageAutosave(id);
  return {
    id, status: p.status, publishedAt: p.publishedAt ? toInputDate(p.publishedAt, true) : '', updatedAt: p.updatedAt.toISOString(), deletedAt: p.deletedAt?.toISOString() ?? null,
    parentId: pageParent(p)?.id ?? null, kind: p.kind, layout: p.layout, toc: p.toc, showDate: p.showDate, showChildren: p.showChildren, seoNoindex: p.seoNoindex, hasPassword: Boolean(p.passwordHash), previewToken: p.previewToken,
    cover: cover ? { id: cover.id, url: imageUrl(cover, 960), alt: cover.alt ?? '' } : null,
    drafts: Object.fromEntries(p.texts.map((x) => [x.locale, { title: x.title, slug: x.slug, excerpt: x.excerpt ?? '', body: pageBody(id, x.locale), seoTitle: x.seoTitle ?? '', seoDescription: x.seoDescription ?? '', focusKeyword: x.focusKeyword ?? '' }])),
    paths: pagePaths(p), inMenu: pagesInMenu([p]).has(id), children: pageChildren(id).map((c) => ({ id: c.id, title: pageTitle(c) })), stale: stalePageLocales(p),
    autosave: saved && saved.updatedAt > p.updatedAt ? { at: saved.updatedAt.toISOString(), data: saved.data } : null,
  };
}
/** Üst sayfa olarak seçilebilecek sayfalar: kendisi ve başka bir sayfanın altındakiler dışında. */
export const parentOptions = (id: number | null) =>
  activePages().filter((p) => p.id !== id && !pageParent(p)).map((p) => ({ id: p.id, title: pageTitle(p), slugs: Object.fromEntries(allLanguages().map((l) => [l.code, pageSlug(p, l.code)])) })).sort((a, b) => a.title.localeCompare(b.title, panelTag()));
