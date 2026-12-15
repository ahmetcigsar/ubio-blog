import { pt } from './pt';
// Yapılandırılmış veri (JSON-LD) denetimi: sayfadaki schema.org bloklarını okur, Google'ın zengin sonuç için
// istediği zorunlu alanlara ve önerilen alanlara bakar. Yan etkisizdir; site taraması sayfaları getirip buraya verir.

export interface SchemaProblem { severity: 'bad' | 'ok'; type: string; message: string }

type Node = Record<string, unknown>;
const obj = (v: unknown): v is Node => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const has = (n: Node, k: string) => n[k] !== undefined && n[k] !== null && n[k] !== '' && !(Array.isArray(n[k]) && (n[k] as unknown[]).length === 0);
const typesOf = (n: Node) => (Array.isArray(n['@type']) ? (n['@type'] as string[]) : typeof n['@type'] === 'string' ? [n['@type'] as string] : []);

/** HTML'deki JSON-LD blokları; okunamayan blok `null` olur. */
export function extractJsonLd(html: string): (unknown | null)[] {
  return [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try {
      return JSON.parse(m[1]!);
    } catch {
      return null;
    }
  });
}

/** Bloktaki bütün düğümler (@graph ve iç içe varlıklar dahil). `top`: sayfanın kendi düğümü (kök ya da @graph
 *  üyesi); iç içe olanlar (bir listedeki yazı özetleri, yazarın kendisi) başka bir varlığın parçasıdır. */
function nodes(v: unknown, top = true, out: { n: Node; top: boolean }[] = []): { n: Node; top: boolean }[] {
  if (Array.isArray(v)) v.forEach((x) => nodes(x, top, out));
  else if (obj(v)) {
    if (v['@type']) out.push({ n: v, top });
    for (const [k, x] of Object.entries(v)) if (k !== '@context' && (obj(x) || Array.isArray(x))) nodes(x, k === '@graph' ? top : false, out);
  }
  return out;
}

const WORKS = ['Movie', 'TVSeries', 'Book', 'MusicAlbum', 'MusicRecording', 'CreativeWork'];

/** Bir sayfanın JSON-LD bloklarını denetler. */
export function checkJsonLd(blocks: (unknown | null)[]): SchemaProblem[] {
  const out: SchemaProblem[] = [];
  const bad = (type: string, message: string) => out.push({ severity: 'bad', type, message });
  const warn = (type: string, message: string) => out.push({ severity: 'ok', type, message });
  blocks.forEach((b, i) => {
    if (b === null) bad('JSON-LD', pt('Block {v1} cannot be read (invalid JSON).', { v1: i + 1 }));
  });
  for (const { n, top } of blocks.flatMap((b) => (b === null ? [] : nodes(b)))) {
    for (const type of typesOf(n)) {
      // Makale kuralları yalnızca sayfanın kendi makalesine uygulanır; listedeki yazı özetleri kısa olabilir.
      if ((type === 'BlogPosting' || type === 'Article') && top) {
        if (!has(n, 'headline')) bad(type, pt('No headline.'));
        else if (String(n.headline).length > 110) warn(type, pt('The headline has {length} characters; Google shortens anything over 110.', { length: String(n.headline).length }));
        if (!has(n, 'image')) bad(type, pt('No image: required for a rich result.'));
        if (!has(n, 'datePublished')) bad(type, pt('No datePublished.'));
        if (!has(n, 'author')) warn(type, pt('author is missing.'));
      } else if (type === 'Review') {
        const item = obj(n.itemReviewed) ? n.itemReviewed : null;
        if (!item || !has(item, 'name')) bad(type, pt('No name for the reviewed work (itemReviewed.name).'));
        if (!has(n, 'author')) bad(type, pt('No author (who wrote the review).'));
        const r = obj(n.reviewRating) ? n.reviewRating : null;
        if (r) {
          const v = Number(r.ratingValue), lo = Number(r.worstRating ?? 1), hi = Number(r.bestRating ?? 5);
          if (!Number.isFinite(v) || v < lo || v > hi) bad(type, pt('The rating ({ratingValue}) is outside the range {lo}–{hi}.', { ratingValue: String(r.ratingValue), lo, hi }));
        } else if (!has(n, 'reviewBody')) warn(type, pt('Neither a rating nor a review text.'));
      } else if (WORKS.includes(type)) {
        if (!has(n, 'name')) bad(type, pt('No name (of the work).'));
      } else if (type === 'BreadcrumbList') {
        const items = Array.isArray(n.itemListElement) ? (n.itemListElement as unknown[]) : [];
        if (!items.length) bad(type, pt('No items.'));
        items.forEach((x, i) => {
          if (!obj(x) || !has(x, 'name') || !has(x, 'position')) bad(type, pt('Item {v1} has no name or position.', { v1: i + 1 }));
          else if (i < items.length - 1 && !has(x, 'item')) bad(type, pt('Item {v1} has no address (item).', { v1: i + 1 }));
        });
      } else if (type === 'Person' || type === 'Organization') {
        if (!has(n, 'name') && !has(n, '@id')) bad(type, pt('name is missing.'));
        if (type === 'Organization' && has(n, 'name') && !has(n, 'logo')) warn(type, pt('The organisation has no logo.'));
      } else if (type === 'ItemList') {
        if (!Array.isArray(n.itemListElement)) bad(type, pt('No itemListElement.'));
      }
    }
  }
  // Aynı sorun bir sayfada bir kez yazılır.
  return out.filter((p, i) => out.findIndex((q) => q.type === p.type && q.message === p.message) === i);
}
