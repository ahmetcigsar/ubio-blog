// Bir üst inceleme kategorisinin RSS akışı: kendi incelemeleri ve alt kategorilerininkiler.
import type { APIRoute } from 'astro';
import { internalSegment } from '../../../lib/site-paths';
import { reviewsRssResponse } from '../../../lib/server/rss';

export const GET: APIRoute = ({ locals }) => reviewsRssResponse(locals.locale, internalSegment(locals.internal, 1)) ?? new Response(null, { status: 404 });
