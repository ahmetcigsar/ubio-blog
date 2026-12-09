import { defineMiddleware } from 'astro:middleware';
import { hasSession } from './lib/server/auth';
import { startBackupSchedule } from './lib/server/backup';

startBackupSchedule();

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
    return isAdminApi ? new Response('Yetkisiz', { status: 401 }) : context.redirect('/yonetim/giris');
  }

  const response = await next();
  if (isAdminPage || isAdminApi) {
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
});
