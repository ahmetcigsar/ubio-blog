// Şu anda sitede olanlar (JSON): İstatistikler sayfası açıkken birkaç saniyede bir sorar.
import type { APIRoute } from 'astro';
import { liveVisitors } from '../../../lib/server/live';

export const GET: APIRoute = () => Response.json(liveVisitors(), { headers: { 'Cache-Control': 'no-store' } });
