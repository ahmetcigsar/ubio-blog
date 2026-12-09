import { env } from '../lib/server/env';

export const GET = () =>
  new Response(`User-agent: *\nDisallow: /yonetim\nDisallow: /api/\n\nSitemap: ${env.siteUrl}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
