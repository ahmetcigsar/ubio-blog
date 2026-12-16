// Tema önizlemesi: ?id= ile site yalnızca bu tarayıcıda, oturum açıkken o temayla görünür; id verilmezse önizleme biter.
// Bağlantıyla açıldığı için GET'tir: değiştirdiği tek şey yöneticinin kendi görünümüdür.
import type { APIRoute } from 'astro';
import { env } from '../../../lib/server/env';
import { siteTheme, THEME_PREVIEW_COOKIE } from '../../../lib/server/themes';

/** Önizleme bitince gelinen sayfaya dönülür; yalnızca sitenin kendi adresleri. */
function back(request: Request, own: string[]) {
  try {
    const from = new URL(request.headers.get('referer') ?? '');
    return own.includes(from.origin) ? from.pathname + from.search : '/';
  } catch {
    return '/';
  }
}

export const GET: APIRoute = ({ url, cookies, request }) => {
  const id = url.searchParams.get('id');
  const theme = id ? siteTheme(id) : null;
  if (theme) cookies.set(THEME_PREVIEW_COOKIE, theme.id, { path: '/', httpOnly: true, sameSite: 'lax', secure: !env.dev, maxAge: 3600 });
  else cookies.delete(THEME_PREVIEW_COOKIE, { path: '/' });
  const to = theme ? '/' : back(request, [new URL(env.siteUrl).origin, url.origin]);
  // "//ornek.com" biçimindeki yol tarayıcıda başka bir siteye giderdi.
  return new Response(null, { status: 302, headers: { Location: to.startsWith('//') ? '/' : to } });
};
