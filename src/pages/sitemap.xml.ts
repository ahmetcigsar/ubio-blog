// Site haritası: bir sayfanın açık dillerdeki karşılıkları birbirine hreflang ile bağlanır.
import { sitemapXml } from '../lib/server/sitemap';

export const GET = () =>
  new Response(sitemapXml(), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
