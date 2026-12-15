import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { inArray } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { searchSource, SourceError } from '../../../lib/server/sources';

export const GET: APIRoute = async ({ url }) => {
  try {
    const source = url.searchParams.get('kaynak') ?? '';
    const results = await searchSource(source, url.searchParams.get('q') ?? '');
    // Arşivde zaten olan sonuçlar işaretlenir: aynı film ya da kitap yanlışlıkla ikinci kez eklenmesin.
    const ids = results.map((r) => r.sourceId).filter(Boolean);
    const { mediaItems: m } = schema;
    const have = ids.length
      ? db.select({ id: m.id, sourceId: m.sourceId, source: m.source }).from(m).where(inArray(m.sourceId, ids)).all()
      : [];
    const existing = (r: (typeof results)[number]) => have.find((h) => h.sourceId === r.sourceId && h.source === r.source)?.id ?? null;
    return Response.json({ results: results.map((r) => ({ ...r, existingId: existing(r) })) });
  } catch (err) {
    const message = err instanceof SourceError ? err.message : pt('The search failed. Try again shortly.');
    if (!(err instanceof SourceError)) console.error('[search]', err);
    return Response.json({ error: message }, { status: 502 });
  }
};
