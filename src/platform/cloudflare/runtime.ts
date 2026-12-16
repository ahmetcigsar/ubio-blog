// Uygulamanın çalıştığı ortam: Cloudflare.
import { env } from '../../lib/server/env';
import { site } from './context';

/** Kapanış sinyali yoktur: yarıda kalan işler sonraki uyanışta sürer. */
export const LONG_RUNNING = false;
/** Bütün istekler Cloudflare'den gelir: ziyaretçinin adresi ve ülkesi başlıktan okunur. */
export const ON_CLOUDFLARE = true;
/** İndirmeler modülünde tek dosyanın en büyük boyutu: Cloudflare bir isteğin gövdesini 100 MB ile sınırlar. */
export const UPLOAD_LIMIT = 100 * 1024 * 1024;

export const selfFetch = (path: string, init: RequestInit) => site().fetch(new Request(env.siteUrl + path, init as never) as never) as unknown as Promise<Response>;
