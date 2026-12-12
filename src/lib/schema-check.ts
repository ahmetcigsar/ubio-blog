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
    if (b === null) bad('JSON-LD', `${i + 1}. blok okunamıyor (geçersiz JSON).`);
  });
  for (const { n, top } of blocks.flatMap((b) => (b === null ? [] : nodes(b)))) {
    for (const type of typesOf(n)) {
      // Makale kuralları yalnızca sayfanın kendi makalesine uygulanır; listedeki yazı özetleri kısa olabilir.
      if ((type === 'BlogPosting' || type === 'Article') && top) {
        if (!has(n, 'headline')) bad(type, 'headline (başlık) yok.');
        else if (String(n.headline).length > 110) warn(type, `Başlık ${String(n.headline).length} karakter; Google 110 karakterden uzununu kısaltır.`);
        if (!has(n, 'image')) bad(type, 'image (görsel) yok: zengin sonuç için gerekli.');
        if (!has(n, 'datePublished')) bad(type, 'datePublished (yayın tarihi) yok.');
        if (!has(n, 'author')) warn(type, 'author (yazar) yok.');
      } else if (type === 'Review') {
        const item = obj(n.itemReviewed) ? n.itemReviewed : null;
        if (!item || !has(item, 'name')) bad(type, 'İncelenen eserin adı (itemReviewed.name) yok.');
        if (!has(n, 'author')) bad(type, 'author (incelemeyi yazan) yok.');
        const r = obj(n.reviewRating) ? n.reviewRating : null;
        if (r) {
          const v = Number(r.ratingValue), lo = Number(r.worstRating ?? 1), hi = Number(r.bestRating ?? 5);
          if (!Number.isFinite(v) || v < lo || v > hi) bad(type, `Puan (${r.ratingValue}) ${lo}–${hi} aralığının dışında.`);
        } else if (!has(n, 'reviewBody')) warn(type, 'Ne puan ne de inceleme metni var.');
      } else if (WORKS.includes(type)) {
        if (!has(n, 'name')) bad(type, 'name (eserin adı) yok.');
      } else if (type === 'BreadcrumbList') {
        const items = Array.isArray(n.itemListElement) ? (n.itemListElement as unknown[]) : [];
        if (!items.length) bad(type, 'Öğesi yok.');
        items.forEach((x, i) => {
          if (!obj(x) || !has(x, 'name') || !has(x, 'position')) bad(type, `${i + 1}. öğenin adı ya da sırası yok.`);
          else if (i < items.length - 1 && !has(x, 'item')) bad(type, `${i + 1}. öğenin adresi (item) yok.`);
        });
      } else if (type === 'Person' || type === 'Organization') {
        if (!has(n, 'name') && !has(n, '@id')) bad(type, 'name (ad) yok.');
        if (type === 'Organization' && has(n, 'name') && !has(n, 'logo')) warn(type, 'Kuruluşun logosu (logo) yok.');
      } else if (type === 'ItemList') {
        if (!Array.isArray(n.itemListElement)) bad(type, 'itemListElement yok.');
      }
    }
  }
  // Aynı sorun bir sayfada bir kez yazılır.
  return out.filter((p, i) => out.findIndex((q) => q.type === p.type && q.message === p.message) === i);
}
