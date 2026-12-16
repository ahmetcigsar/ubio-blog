// Kategori kayıtlarının detay sayfaları ve adresleri.
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import { slugify } from '../format';
import { allLanguages, defaultLocale, locales, own, path, type Locale } from '../i18n';
import { categoryPath, getCategory } from './categories';
import { listPosts } from './content';
import { seoConfig } from './seo-config';
import { env } from './env';
import { moduleOn } from './modules';
import type { ItemSeo } from '../item-seo';

const { mediaItems, images } = schema;

/** Kaydın detay sayfası; adres henüz yoksa kategori sayfasına düşer. */
export const mediaPath = (locale: Locale, item: { categoryId: number | null; slug: string | null }) => {
  const category = getCategory(item.categoryId);
  return category ? categoryPath(locale, category, item.slug) : path(locale, 'home');
};

/** Başlık ve yıldan benzersiz bir adres üretir: "yedinci-muhur-1957", çakışırsa "-2", "-3"… */
export function uniqueMediaSlug(title: string, year: number | null, id: number | null) {
  const base = [slugify(title) || 'entry', year].filter(Boolean).join('-').slice(0, 90);
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const clash = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(id ? and(eq(mediaItems.slug, slug), ne(mediaItems.id, id)) : eq(mediaItems.slug, slug))
      .get();
    if (!clash) return slug;
  }
}

/** Adresi olmayan eski kayıtlara adres verir (sunucu açılırken bir kez). */
export function backfillMediaSlugs() {
  const rows = db.select().from(mediaItems).where(isNull(mediaItems.slug)).orderBy(mediaItems.id).all();
  for (const r of rows) {
    db.update(mediaItems).set({ slug: uniqueMediaSlug(r.title, r.year, r.id) }).where(eq(mediaItems.id, r.id)).run();
  }
}

export function getMediaBySlug(categoryId: number, slug: string) {
  return db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(eq(mediaItems.slug, slug), eq(mediaItems.categoryId, categoryId)))
    .get();
}

export type MediaDetail = NonNullable<ReturnType<typeof getMediaBySlug>>;

/** Kaydın arama motorlarındaki durumu.
 *  - Notu olmayan kayıt (yalnızca kapak, ad ve puan) dizine girmez: kendi cümlesi olmayan yüzlerce sayfa
 *    arama motorlarında "ince içerik" sayılır. Sayfa yine açılır ve bağlantıları izlenir.
 *  - Notu bir dilde olmayan kaydın o dildeki sayfası başka dildeki notu gösterir: o sayfanın canonical'ı
 *    asıl dile (notun bulunduğu ilk dile) gider, hreflang ve site haritasında yer almaz.
 *  `locales`: notu kendi dilinde olan (açık) diller; `primary`: canonical dil.
 *  İlk kural SEO → Dizin'den kapatılabilir: o zaman notsuz kayıt da (asıl dilinde) dizine girer. */
export function mediaSeo(item: { note: string | null; i18n: MediaRowI18n; status: string; seo?: ItemSeo | null }) {
  const withNote = locales().filter((l) => own(item, 'note', l));
  // Kayıt düzenleyicisindeki "Arama motorlarında gösterme" her kuralın önündedir.
  const indexable = item.status === 'done' && !(moduleOn('seo') && item.seo?.noindex) && (withNote.length > 0 || !seoConfig().noindex.thinRecords);
  const primary: Locale = withNote[0] ?? defaultLocale();
  return { indexable, primary, locales: withNote.length ? withNote : [primary] };
}
type MediaRowI18n = (typeof mediaItems.$inferSelect)['i18n'];

/** Aynı kategoriden, bu kayıt dışındaki son kayıtlar. */
export const relatedMedia = (categoryId: number, id: number, limit = 6) =>
  db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(eq(mediaItems.categoryId, categoryId), ne(mediaItems.id, id), eq(mediaItems.status, 'done')))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit)
    .all();

/** Aynı kişinin (yönetmen, yazar, sanatçı) diğer kayıtları. Birden çok ad varsa ilki esas alınır. */
export function sameCreatorMedia(item: { id: number; creator: string | null }, limit = 6) {
  const name = item.creator?.split(',')[0]?.trim();
  if (!name || name.length < 3) return { name: null, rows: [] };
  const rows = db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(contains(mediaItems.creator, name), ne(mediaItems.id, item.id), eq(mediaItems.status, 'done')))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit)
    .all();
  return { name, rows };
}

/** Metninde bu kaydın sayfasına bağlantı veren yazılar. */
export function postsMentioning(locale: Locale, item: { categoryId: number | null; slug: string | null }) {
  const category = getCategory(item.categoryId);
  if (!item.slug || !category) return [];
  const targets = [...new Set(allLanguages().map((l) => categoryPath(l.code, category, item.slug)))];
  // Adresin ardından başka bir harf gelmemeli: /izlediklerim/stalker, /izlediklerim/stalker-2 ile karışmasın.
  const hit = (body: string) => targets.some((t) => new RegExp(`${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(body));
  return listPosts(locale).filter((r) => hit(r.tr.body));
}

type WorkFields = { kind: string; sourceId: string | null };
/** Kaydın schema.org türü: biçiminden (film, dizi, kitap); müzikte kaynağa göre albüm ya da parça; bilinmeyen kayıt genel eser. */
export const workSchemaType = (item: WorkFields) =>
  item.kind === 'film' ? 'Movie' : item.kind === 'series' ? 'TVSeries' : item.kind === 'book' ? 'Book' : item.kind === 'game' ? 'VideoGame' : item.kind === 'other' ? 'CreativeWork' : item.sourceId?.startsWith('album/') ? 'MusicAlbum' : 'MusicRecording';

/** Bir yazının bağlantı verdiği kayıtlar (yazının JSON-LD'sinde `mentions` olur): postsMentioning'in tersi.
 *  Bütün kayıtları taramak yerine yazıdaki site içi bağlantıların son parçası (kaydın adresi) ile aranır. */
export function mediaMentionedIn(body: string, locale: Locale) {
  const paths = new Set<string>();
  const host = new URL(env.siteUrl).host;
  const add = (raw: string) => {
    let p = raw;
    if (/^https?:\/\//i.test(p)) {
      try {
        const u = new URL(p);
        if (u.host !== host) return;
        p = u.pathname;
      } catch {
        return;
      }
    }
    if (!p.startsWith('/') || p.startsWith('//')) return;
    try {
      p = decodeURI(p.split(/[?#]/)[0]!);
    } catch {
      /* olduğu gibi */
    }
    paths.add(p.replace(/(.)\/+$/, '$1'));
  };
  for (const m of body.matchAll(/\]\(\s*<?([^)\s>]+)/g)) add(m[1]!);
  for (const m of body.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)) add(m[1]!);
  for (const m of body.matchAll(/href=["']([^"']+)["']/gi)) add(m[1]!);
  const slugs = [...new Set([...paths].map((p) => p.split('/').pop()!).filter(Boolean))];
  if (!slugs.length) return [];
  return db
    .select()
    .from(mediaItems)
    .where(inArray(mediaItems.slug, slugs))
    .all()
    .filter((m) => {
      const category = getCategory(m.categoryId);
      return category && allLanguages().some((l) => paths.has(categoryPath(l.code, category, m.slug)));
    })
    .map((m) => ({ item: m, path: mediaPath(locale, m) }));
}

/** Yazıda adı geçen ama bağlantısı verilmemiş kayıtlar (düzenleyicideki iç bağlantı önerileri). Kaydın o dildeki ve
 *  özgün adı metinde bütün bir kelime grubu olarak aranır; 4 harften kısa adlar ("Up", "It") karışıklık yaratmasın
 *  diye aranmaz. Uzun ad önce gelir: "Yüzüklerin Efendisi: Kralın Dönüşü", "Yüzüklerin Efendisi"nden önce. */
export function unlinkedMentions(body: string, locale: Locale, limit = 8) {
  const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/[’'`]/g, "'");
  const text = ` ${fold(body.replace(/\]\([^)]*\)/g, ']'))} `;
  const linked = mediaMentionedIn(body, locale);
  const linkedIds = new Set(linked.map((r) => r.item.id));
  const rows = db
    .select({ id: mediaItems.id, title: mediaItems.title, i18n: mediaItems.i18n, slug: mediaItems.slug, categoryId: mediaItems.categoryId })
    .from(mediaItems)
    .all();
  const hits: { id: number; title: string; path: string; length: number }[] = [];
  for (const r of rows) {
    if (!r.slug || linkedIds.has(r.id)) continue;
    const names = [...new Set([own(r, 'title', locale), r.title].filter((n): n is string => Boolean(n && n.trim().length >= 4)))];
    const found = names.find((n) => {
      const needle = fold(n.trim());
      for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
        const before = text[i - 1] ?? ' ', after = text[i + needle.length] ?? ' ';
        if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
      }
      return false;
    });
    if (found) hits.push({ id: r.id, title: own(r, 'title', locale) ?? r.title, path: mediaPath(locale, r), length: found.length });
  }
  // Uzun ad kısa adın içinde geçiyorsa (aynı yerde) yalnızca uzunu önerilir.
  hits.sort((a, b) => b.length - a.length);
  const out: typeof hits = [];
  for (const h of hits) if (!out.some((o) => fold(o.title).includes(fold(h.title)))) out.push(h);
  return out.slice(0, limit).map(({ title, path }) => ({ title, path }));
}
