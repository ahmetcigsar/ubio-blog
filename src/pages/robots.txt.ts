// robots.txt: içerik SEO modülünden gelir (bkz. robotsTxt).
import { robotsTxt } from '../lib/server/seo-config';

export const GET = () =>
  new Response(robotsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
