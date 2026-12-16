// IndexNow: yayımlanan, değişen ya da silinen sayfaları Bing, Yandex, Seznam gibi arama motorlarına
// hemen bildirir (Google bu protokolü kullanmaz; o site haritasını okur). Anahtar APP_SECRET'tan türetilir
// ve /indexnow-anahtar.txt adresinde yayımlanır.
import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, locales, path } from '../i18n';
import { categoryPath, getCategory } from './categories';
import { getPostCategory, postCategoryPath } from './post-categories';
import { listTranslated } from './lists';
import { mediaPath, mediaSeo } from './media';
import { itemNoindex } from './page-seo';
import { env } from './env';
import { hmac } from './security';
import { seoConfig } from './seo-config';

export const indexNowKey = () => hmac('indexnow').slice(0, 32);
export const INDEXNOW_KEY_PATH = '/indexnow-anahtar.txt';

/** Adresleri bildirir. Hata siteyi etkilemez; geliştirmede hiçbir şey gönderilmez. */
export function pingIndexNow(paths: string[]) {
  if (env.dev || !paths.length || !seoConfig().indexNow) return;
  const site = new URL(env.siteUrl);
  const body = {
    host: site.hostname,
    key: indexNowKey(),
    keyLocation: env.siteUrl + INDEXNOW_KEY_PATH,
    urlList: [...new Set(paths)].slice(0, 100).map((p) => env.siteUrl + p),
  };
  fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  })
    .then((r) => {
      if (!r.ok && r.status !== 202) console.warn(`[indexnow] returned ${r.status}`);
    })
    .catch((err) => console.warn('[indexnow] bildirilemedi:', err.message));
}

/** Yazı yayındaysa (zamanı gelmişse) her dildeki adresini, yazı listelerini ve ana sayfaları bildirir. */
export function pingPost(id: number) {
  const { posts, postTranslations } = schema;
  const live = db.select().from(posts).where(and(eq(posts.id, id), eq(posts.status, 'published'), lte(posts.publishedAt, new Date()))).get();
  if (!live) return;
  // Kapatılmış dildeki çeviri sitede açılmaz; bildirilmez.
  const trs = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).all().filter((t) => isLocale(t.locale));
  pingIndexNow(trs.flatMap((t) => [path(t.locale, 'posts', t.slug), path(t.locale, 'posts'), path(t.locale, 'home')]));
}

type MediaRow = typeof schema.mediaItems.$inferSelect;
type ListRow = typeof schema.lists.$inferSelect;

/** Kaydın dizine giren adresleri (bitmiş ve kurallara göre dizine giren kayıtlar). */
const recordPaths = (row: MediaRow) => (mediaSeo(row).indexable ? mediaSeo(row).locales.map((l) => mediaPath(l, row)) : []);
/** Yayımlanmış listenin adresleri: ana dilde ve çevrildiği dillerde. */
const listPaths = (row: ListRow) =>
  row.published && !itemNoindex(row.seo) ? locales().filter((l) => l === defaultLocale() || listTranslated(row, l)).map((l) => path(l, 'lists', row.slug)) : [];

/** Kaydedilen kaydı ve kategori sayfasını bildirir. */
export function pingRecord(id: number) {
  const row = db.select().from(schema.mediaItems).where(eq(schema.mediaItems.id, id)).get();
  const category = row && getCategory(row.categoryId);
  if (!row || !category || category.hidden) return;
  const own = recordPaths(row);
  if (own.length) pingIndexNow([...own, ...locales().map((l) => categoryPath(l, category))]);
}

/** Silinen kayıtların adresleri: arama motoru bir sonraki taramada 404 görüp dizinden çıkarır. */
export const pingRecordsGone = (rows: MediaRow[]) => pingIndexNow(rows.flatMap(recordPaths));

export function pingList(id: number) {
  const row = db.select().from(schema.lists).where(eq(schema.lists.id, id)).get();
  if (row?.published) pingIndexNow([...listPaths(row), ...locales().map((l) => path(l, 'lists'))]);
}
export const pingListGone = (row: ListRow) => pingIndexNow(listPaths(row));

/** Yazı kategorisinin sayfası (her dilde). */
export function pingPostCategory(id: number) {
  const category = getPostCategory(id);
  if (category && !itemNoindex(category.seo)) pingIndexNow(locales().map((l) => postCategoryPath(l, category)));
}

export function pingCategory(id: number) {
  const category = getCategory(id);
  if (category && !category.hidden && !itemNoindex(category.seo)) pingIndexNow(locales().map((l) => categoryPath(l, category)));
}
