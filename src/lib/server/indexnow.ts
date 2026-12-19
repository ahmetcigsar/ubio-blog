// IndexNow: yayımlanan, değişen ya da silinen sayfaları Bing, Yandex, Seznam gibi arama motorlarına
// hemen bildirir (Google bu protokolü kullanmaz; o site haritasını okur). Anahtar APP_SECRET'tan türetilir
// ve /indexnow-anahtar.txt adresinde yayımlanır.
import { and, eq, lte } from 'drizzle-orm';
import { pt } from '../pt';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, locales, path } from '../i18n';
import { categoryPath, getCategory } from './categories';
import { getPostCategory, postCategoryPath } from './post-categories';
import { listTranslated } from './lists';
import { mediaPath, mediaSeo } from './media';
import { itemNoindex } from './page-seo';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { hmac } from './security';
import { seoConfig } from './seo-config';

export const indexNowKey = () => hmac('indexnow').slice(0, 32);
export const INDEXNOW_KEY_PATH = '/indexnow-anahtar.txt';
/** Protokolün tek istekte kabul ettiği en çok adres; fazlası ayrı isteklerle gönderilir. */
export const INDEXNOW_BATCH = 10_000;

/** Son bildirimler (SEO → Doğrulama'da gösterilir). `status`: dönen HTTP kodu, 0 yanıt alınamadı demektir. */
export interface IndexNowEntry { at: number; count: number; status: number; first: string }
const LOG_KEY = 'indexNowLog';
const LOG_SIZE = 20;
/** 200 ve 202 (anahtar doğrulaması sürüyor) kabul edildi demektir. */
export const indexNowAccepted = (status: number) => status === 200 || status === 202;

/** Reddedilen bildirimin nedeni (IndexNow'ın durum kodlarına göre). */
export function indexNowProblem(status: number) {
  if (status === 0) return pt('IndexNow did not respond; the addresses were not reported.');
  if (status === 403) return pt('IndexNow could not verify the key file (403): check that {path} opens on the site.', { path: INDEXNOW_KEY_PATH });
  if (status === 422) return pt('IndexNow rejected the addresses (422): they do not belong to the site address in the settings.');
  if (status === 429) return pt('IndexNow received too many requests (429); try again later.');
  return pt('IndexNow returned {status}; the addresses were not reported.', { status });
}

export function indexNowLog(): IndexNowEntry[] {
  try {
    const raw = JSON.parse(getSettings()[LOG_KEY] ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw as IndexNowEntry[]).filter((e) => e && typeof e.at === 'number' && typeof e.status === 'number').slice(0, LOG_SIZE) : [];
  } catch {
    return [];
  }
}
const logPing = (entry: IndexNowEntry) => setSetting(LOG_KEY, JSON.stringify([entry, ...indexNowLog()].slice(0, LOG_SIZE)));

/** Adresleri tekrarsız tam adreslere çevirir ve protokolün sınırına göre parçalara böler. */
export function indexNowBatches(paths: string[], siteUrl = env.siteUrl, size = INDEXNOW_BATCH): string[][] {
  const urls = [...new Set(paths.filter(Boolean))].map((p) => siteUrl + p);
  const out: string[][] = [];
  for (let i = 0; i < urls.length; i += size) out.push(urls.slice(i, i + size));
  return out;
}

/** Adresleri bildirir ve her isteğin sonucunu günlüğe yazar. Hata siteyi etkilemez; geliştirmede hiçbir şey gönderilmez.
 *  Çağıranların çoğu sonucu beklemez; elle bildirim sonucu göstermek için bekler (gönderilmediyse boş liste). */
export const pingIndexNow = (paths: string[]): Promise<IndexNowEntry[]> =>
  send(paths).catch((err) => {
    console.warn('[indexnow] could not be reported:', (err as Error).message);
    return [];
  });

async function send(paths: string[]): Promise<IndexNowEntry[]> {
  if (env.dev || !paths.length || !seoConfig().indexNow) return [];
  const site = new URL(env.siteUrl);
  const sent: IndexNowEntry[] = [];
  for (const urlList of indexNowBatches(paths)) {
    const body = { host: site.hostname, key: indexNowKey(), keyLocation: env.siteUrl + INDEXNOW_KEY_PATH, urlList };
    const status = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
      .then(async (r) => {
        await r.body?.cancel();
        if (!indexNowAccepted(r.status)) console.warn(`[indexnow] returned ${r.status}`);
        return r.status;
      })
      .catch((err) => {
        console.warn('[indexnow] could not be reported:', (err as Error).message);
        return 0;
      });
    const entry: IndexNowEntry = { at: Date.now(), count: urlList.length, status, first: urlList[0]!.slice(env.siteUrl.length) || '/' };
    sent.push(entry);
    try {
      logPing(entry);
    } catch (err) {
      console.warn('[indexnow] log could not be written:', (err as Error).message);
    }
  }
  return sent;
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
