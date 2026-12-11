import { indexNowKey } from '../lib/server/indexnow';

export const GET = () =>
  new Response(indexNowKey(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
