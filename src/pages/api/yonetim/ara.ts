import type { APIRoute } from 'astro';
import { searchSource, SourceError } from '../../../lib/server/sources';

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json({ results: await searchSource(url.searchParams.get('kaynak') ?? '', url.searchParams.get('q') ?? '') });
  } catch (err) {
    const message = err instanceof SourceError ? err.message : 'Arama yapılamadı. Biraz sonra yeniden deneyin.';
    if (!(err instanceof SourceError)) console.error('[arama]', err);
    return Response.json({ error: message }, { status: 502 });
  }
};
