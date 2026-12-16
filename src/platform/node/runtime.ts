// Uygulamanın çalıştığı ortam: sürekli açık Node sunucusu.

/** Süreç sinyalle kapatılır: kapanırken süren işler beklenir (bkz. lifecycle). */
export const LONG_RUNNING = true;
/** İstekler Cloudflare dışından da gelebilir: başlıklarına yalnızca bağlanan adres uygunsa güvenilir (bkz. client-ip). */
export const ON_CLOUDFLARE = false;
/** İndirmeler modülünde tek dosyanın en büyük boyutu (bkz. astro.config → bodySizeLimit). */
export const UPLOAD_LIMIT = 2 * 1024 * 1024 * 1024;

/** Sunucunun kendi iç adresi: genel adres dışarı çıkıp geri dönemeyebilir (NAT) ya da yavaş olabilir. INTERNAL_URL ile değiştirilir. */
const INTERNAL = (process.env.INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 4321}`).replace(/\/$/, '');
export const selfFetch = (path: string, init: RequestInit) => fetch(INTERNAL + path, init);
