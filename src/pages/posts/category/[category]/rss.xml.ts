// Yazı kategorisinin RSS akışı: yalnızca o kategorideki yazılar.
import type { APIRoute } from 'astro';
import { internalSegment } from '../../../../lib/site-paths';
import { rssResponse } from '../../../../lib/server/rss';

export const GET: APIRoute = ({ locals }) => rssResponse(locals.locale, undefined, internalSegment(locals.internal, 2)) ?? new Response(null, { status: 404 });
