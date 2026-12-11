import type { APIRoute } from 'astro';
import { logRssResponse } from '../lib/server/rss';
// /kayitlar.xml · /en/log.xml (dil ön eki ve adres sözcüğü middleware'de çözülür)
export const GET: APIRoute = ({ locals }) => logRssResponse(locals.locale);
