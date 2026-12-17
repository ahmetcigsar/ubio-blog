import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { markExisting } from '../../../lib/server/add';
import { searchSource, SourceError } from '../../../lib/server/sources';

export const GET: APIRoute = async ({ url }) => {
  try {
    const source = url.searchParams.get('kaynak') ?? '';
    const results = await searchSource(source, url.searchParams.get('q') ?? '');
    return Response.json({ results: markExisting(results) });
  } catch (err) {
    const message = err instanceof SourceError ? err.message : pt('The search failed. Try again shortly.');
    if (!(err instanceof SourceError)) console.error('[search]', err);
    return Response.json({ error: message }, { status: 502 });
  }
};
