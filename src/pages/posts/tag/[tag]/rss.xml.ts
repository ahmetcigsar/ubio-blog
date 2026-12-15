// Etiketin RSS akışı: yalnızca o etiketteki yazılar, tam metin.
import type { APIRoute } from 'astro';
import { internalSegment } from '../../../../lib/site-paths';
import { rssResponse } from '../../../../lib/server/rss';

export const GET: APIRoute = ({ locals }) => rssResponse(locals.locale, internalSegment(locals.internal, 2)) ?? new Response(null, { status: 404 });
