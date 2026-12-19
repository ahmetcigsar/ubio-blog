// Bağlantılar (sosyal hesaplar, düğmeler, ara başlıklar, oynatıcılar ve Bağlantılar sayfasının blokları): kaydet, sil,
// gizle, sırala, takipçileri güncelle, blok ekle, sayfa seçenekleri ve toplu içe aktarma.
// Her yanıt güncel listeyi döndürür.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { eq, max } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { FormError, saveLink } from '../../../lib/server/admin';
import { audit } from '../../../lib/server/audit';
import { listAllLinks, nextLinkPosition } from '../../../lib/server/content';
import { refreshFollowers } from '../../../lib/server/followers';
import { UserError } from '../../../lib/server/http';
import { releaseImage } from '../../../lib/server/images';
import { importLinks, previewImport } from '../../../lib/server/link-import';
import { linkPageOptions, linkPageStats, linkRows, saveLinkPageOptions } from '../../../lib/server/links';

/** Bağlantılar sayfasının hazır blokları: her birinden en çok bir tane bulunur. */
const BLOCKS = ['latest', 'sections', 'contact', 'newsletter', 'rss'] as const;
/** Formdan olduğu gibi geçen metin alanları. */
const TEXT_FIELDS = ['label', 'startsOn', 'endsOn', 'kind', 'icon', 'note', 'imageId', 'slug'] as const;

const state = (extra: Record<string, unknown> = {}) => Response.json({ links: linkRows(), stats: linkPageStats(), options: linkPageOptions(), ...extra });

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (b?.action === 'save' && b.link && typeof b.link === 'object') {
      const l = b.link as Record<string, unknown>;
      const id = Number(l.id) || 0;
      const form = new FormData();
      form.set('id', id ? String(id) : '');
      for (const k of TEXT_FIELDS) if (k in l) form.set(k, String(l[k] ?? ''));
      form.set('i18n', JSON.stringify(l.i18n && typeof l.i18n === 'object' ? l.i18n : {}));
      form.set('url', String(l.url ?? '').trim());
      form.set('followers', l.followers == null ? '' : String(l.followers));
      if ('featured' in l) form.set('featured', l.featured === true ? '1' : '');
      if ('badge' in l) form.set('badge', l.badge === true ? '1' : '');
      if ('hideOn' in l) form.set('hideOn', JSON.stringify(Array.isArray(l.hideOn) ? l.hideOn : []));
      // Sıra yalnızca sürükleyerek değişir; yeni bağlantı sona eklenir.
      form.set('position', String(id ? (listAllLinks().find((r) => r.id === id)?.position ?? 0) : nextLinkPosition()));
      const saved = saveLink(form);
      audit('baglanti-kaydet', String(l.label ?? '').slice(0, 80));
      await releaseImage(saved.released);
      return state({ id: saved.id });
    } else if (b?.action === 'delete') {
      const row = db.select().from(schema.links).where(eq(schema.links.id, Number(b.id))).get();
      if (row) {
        db.delete(schema.links).where(eq(schema.links.id, row.id)).run();
        audit('baglanti-sil', row.label || row.kind);
        await releaseImage(row.imageId);
      }
    } else if (b?.action === 'hide') {
      // Gizlenen bağlantı sitede görünmez; sırası, takipçi ve tıklama sayıları korunur.
      const row = db.update(schema.links).set({ hidden: b.hidden === true }).where(eq(schema.links.id, Number(b.id))).returning().get();
      if (row) audit('baglanti-gizle', pt('{label}: {state}', { label: row.label || row.kind, state: row.hidden ? pt('hidden') : pt('shown') }));
    } else if (b?.action === 'order' && Array.isArray(b.ids)) {
      const ids = b.ids.map(Number).filter(Number.isInteger);
      db.transaction((tx) => ids.forEach((id, i) => tx.update(schema.links).set({ position: i + 1 }).where(eq(schema.links.id, id)).run()));
      audit('baglanti-sirala', pt('{n} {n|row|rows}', { n: ids.length }));
    } else if (b?.action === 'refresh') {
      const r = await refreshFollowers();
      return state({ updated: r.updated, errors: r.errors });
    } else if (b?.action === 'block') {
      // Hazır blok (en yeni yazı, bölümler, iletişim, abonelik formu, RSS): yoksa listenin sonuna eklenir.
      const kind = BLOCKS.find((k) => k === b.kind);
      if (!kind) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
      if (!db.select({ id: schema.links.id }).from(schema.links).where(eq(schema.links.kind, kind)).get()) {
        // İletişim bloğu en sona, diğerleri (varsa) İletişim'in önüne eklenir.
        const last = db.select({ n: max(schema.links.position) }).from(schema.links).get()?.n ?? 0;
        db.insert(schema.links).values({ label: '', url: '', kind, position: kind === 'contact' ? last + 1 : nextLinkPosition() }).run();
        audit('baglanti-kaydet', kind);
      }
    } else if (b?.action === 'options') {
      saveLinkPageOptions({ share: b.share === true, vcard: b.vcard === true });
    } else if (b?.action === 'import-preview') {
      return Response.json(await previewImport(String(b.text ?? '').slice(0, 60_000)));
    } else if (b?.action === 'import') {
      const added = importLinks(b.items);
      if (added) audit('baglanti-kaydet', pt('{n} {n|link|links} imported', { n: added }));
      return state({ added });
    } else return Response.json({ error: pt('Invalid request.') }, { status: 400 });
    return state();
  } catch (err) {
    if (err instanceof FormError || err instanceof UserError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[link]', err);
    return Response.json({ error: pt('Could not be saved.') }, { status: 500 });
  }
};
