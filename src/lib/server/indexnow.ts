// IndexNow: yayımlanan, değişen ya da silinen sayfaları Bing, Yandex, Seznam gibi arama motorlarına
// hemen bildirir (Google bu protokolü kullanmaz; o site haritasını okur). Anahtar APP_SECRET'tan türetilir
// ve /indexnow-anahtar.txt adresinde yayımlanır.
import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { isLocale, path } from '../i18n';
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
      if (!r.ok && r.status !== 202) console.warn(`[indexnow] ${r.status} döndü`);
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
