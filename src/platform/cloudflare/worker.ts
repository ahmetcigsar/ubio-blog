// Cloudflare girişi. Sitenin tamamı tek bir Durable Object'in içinde çalışır: veritabanı onun SQLite'ıdır ve sorgular
// eşzamanlıdır. Worker yalnızca isteği ona iletir (derlenmiş dosyaları Cloudflare doğrudan sunar).
import { DurableObject } from 'cloudflare:workers';
import { restoreIfEmpty } from './backups';
import { setContext, type Bindings } from './context';
import { onAlarm } from './schedule';

type Handler = typeof import('@astrojs/cloudflare/handler');
let failure: unknown;

export class Site extends DurableObject<Bindings> {
  private app!: Handler;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    setContext({ ctx, env, fetch: (request) => this.fetch(request) });
    void ctx.blockConcurrencyWhile(async () => {
      // Yarım yüklenen modül yeniden yüklenemez: ilk hata (örn. eksik ayar, göç hatası) sonraki isteklerde de gösterilir.
      if (failure) throw failure;
      try {
        await restoreIfEmpty();
        await (await import('./draw')).drawingReady;
        this.app = await import('@astrojs/cloudflare/handler');
        // Ara katman da şimdi yüklenir: göçler ilk isteği beklemeden uygulanır, zamanlanmış işler alarmdan önce bildirilir.
        await import('../../middleware');
      } catch (err) {
        console.error('[start] the site could not be started:', err);
        failure = err;
        throw err;
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    return this.app.handle(request as never, this.env as never, this.ctx as never) as unknown as Promise<Response>;
  }

  alarm = onAlarm;
}

// SITE_OBJECT: sitenin veritabanını taşıyan nesnenin adı. Değiştirilince site boş bir veritabanıyla (ya da geri yüklenecek
// yedekle) açılır; eski nesne yerinde kalır ve eski ad yazılınca geri gelir.
const toSite = (request: Request, env: Bindings) => env.SITE.get(env.SITE.idFromName(env.SITE_OBJECT || 'site')).fetch(request);

export default {
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext) {
    // Görsel dosyaları değişmez (yeni görsel yeni ad alır): bir kez okunur, sonra Cloudflare'in önbelleğinden sunulur.
    if (request.method !== 'GET' || request.headers.has('range') || !new URL(request.url).pathname.startsWith('/media/')) return toSite(request, env);
    const key = new Request(request.url);
    const { default: cache } = caches as unknown as { default: Cache };
    const cached = await cache.match(key);
    if (cached) return cached;
    const res = await toSite(request, env);
    if (res.status === 200 && res.headers.get('cache-control')?.includes('immutable') && !res.headers.has('set-cookie')) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  },
};
