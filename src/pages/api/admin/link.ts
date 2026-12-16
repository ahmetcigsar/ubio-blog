// Bağlantılar (sosyal hesaplar ve link-in-bio düğmeleri): kaydet, sil, sırala, takipçileri güncelle.
// Her yanıt güncel listeyi döndürür.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { FormError, saveLink } from '../../../lib/server/admin';
import { audit } from '../../../lib/server/audit';
import { listAllLinks } from '../../../lib/server/content';
import { refreshFollowers } from '../../../lib/server/followers';
import { linkRows } from '../../../lib/server/links';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (b?.action === 'save' && b.link && typeof b.link === 'object') {
      const l = b.link as Record<string, unknown>;
      const id = Number(l.id) || 0;
      const rows = listAllLinks();
      const form = new FormData();
      form.set('id', id ? String(id) : '');
      form.set('label', String(l.label ?? ''));
      form.set('i18n', JSON.stringify(l.i18n && typeof l.i18n === 'object' ? l.i18n : {}));
      form.set('url', String(l.url ?? '').trim());
      form.set('startsOn', String(l.startsOn ?? ''));
      form.set('endsOn', String(l.endsOn ?? ''));
      form.set('followers', l.followers == null ? '' : String(l.followers));
      // Sıra yalnızca sürükleyerek değişir; yeni bağlantı sona eklenir.
      form.set('position', String(id ? (rows.find((r) => r.id === id)?.position ?? 0) : Math.max(0, ...rows.map((r) => r.position)) + 1));
      saveLink(form);
    } else if (b?.action === 'delete') {
      const row = db.select().from(schema.links).where(eq(schema.links.id, Number(b.id))).get();
      if (row) {
        db.delete(schema.links).where(eq(schema.links.id, row.id)).run();
        audit('baglanti-sil', row.label);
      }
    } else if (b?.action === 'hide') {
      // Gizlenen bağlantı sitede görünmez; sırası, takipçi ve tıklama sayıları korunur.
      db.update(schema.links).set({ hidden: b.hidden === true }).where(eq(schema.links.id, Number(b.id))).run();
    } else if (b?.action === 'order' && Array.isArray(b.ids)) {
      const ids = b.ids.map(Number).filter(Number.isInteger);
      db.transaction((tx) => ids.forEach((id, i) => tx.update(schema.links).set({ position: i + 1 }).where(eq(schema.links.id, id)).run()));
    } else if (b?.action === 'refresh') {
      const r = await refreshFollowers();
      return Response.json({ links: linkRows(), updated: r.updated, errors: r.errors });
    } else return Response.json({ error: pt('Invalid request.') }, { status: 400 });
    return Response.json({ links: linkRows() });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[link]', err);
    return Response.json({ error: pt('Could not be saved.') }, { status: 500 });
  }
};
