import { defineMiddleware } from 'astro:middleware';
import { hasSession, rememberNext } from './lib/server/auth';
import { startBackupSchedule } from './lib/server/backup';
import { env } from './lib/server/env';
import { backfillMediaSlugs } from './lib/server/media';
import { startFollowerSchedule } from './lib/server/followers';
import { startEnrichment } from './lib/server/importer';

startBackupSchedule();
startFollowerSchedule();
startEnrichment();
backfillMediaSlugs();

// Güvenlik başlıkları. Sayfalarda satır içi stil (--i gibi değişkenler) ve Astro'nun satır içi betikleri
// bulunduğundan 'unsafe-inline' açık; dış kaynaklar ise yalnızca Turnstile ve Cloudflare analitiğiyle sınırlı.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "connect-src 'self' https://cloudflareinsights.com",
  'frame-src https://challenges.cloudflare.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const OPEN_ADMIN = ['/yonetim/giris', '/api/yonetim/giris'];

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  context.locals.locale = pathname === '/en' || pathname.startsWith('/en/') ? 'en' : 'tr';
  // Traefik gerçek istemci adresini X-Forwarded-For ile iletir.
  context.locals.ip =
    context.request.headers.get('cf-connecting-ip') ??
    context.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    context.clientAddress;
  context.locals.admin = hasSession(context.cookies);

  const isAdminPage = pathname === '/yonetim' || pathname.startsWith('/yonetim/');
  const isAdminApi = pathname.startsWith('/api/yonetim/');
  if ((isAdminPage || isAdminApi) && !context.locals.admin && !OPEN_ADMIN.some((p) => pathname.startsWith(p))) {
    if (isAdminApi) return new Response('Yetkisiz', { status: 401 });
    if (context.request.method === 'GET') rememberNext(context.cookies, pathname + context.url.search);
    return context.redirect('/yonetim/giris');
  }

  const response = await next();
  // Geliştirmede Vite'ın betikleri ve HMR bağlantısı engellenmesin diye başlıklar yalnızca üretimde eklenir.
  if (!env.dev) for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!response.headers.has(k)) response.headers.set(k, v);
  if (isAdminPage || isAdminApi) {
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
});
