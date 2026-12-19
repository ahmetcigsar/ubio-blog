// Adres denetçisinin yan etkisiz parçası: bir sayfanın HTML'inden arama motorunun okuduğu alanları çıkarır.
// Sunucu sayfayı getirip buraya verir (bkz. lib/server/seo-inspect).
import { parseAlternates } from './seo-rules';
import { extractJsonLd } from './schema-check';

export interface PageFacts {
  lang: string | null;
  title: string | null;
  description: string | null;
  /** robots meta etiketinin içeriği (küçük harf); yoksa null. */
  robots: string | null;
  canonical: string | null;
  alternates: { lang: string; href: string }[];
  h1: string[];
  og: { title: string | null; description: string | null; image: string | null; type: string | null };
  twitterCard: string | null;
  /** JSON-LD blokları; okunamayan blok null. */
  jsonLd: (unknown | null)[];
  /** Bloklardaki @type adları (iç içe olanlar dahil), tekrarsız. */
  schemaTypes: string[];
}

const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#39|#x27|nbsp);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'", nbsp: ' ' })[e] ?? '').replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? decode(m[1] ?? m[2] ?? '') : null;
};

function typesIn(v: unknown, out: Set<string>) {
  if (Array.isArray(v)) v.forEach((x) => typesIn(x, out));
  else if (v && typeof v === 'object') {
    const t = (v as Record<string, unknown>)['@type'];
    for (const x of Array.isArray(t) ? t : [t]) if (typeof x === 'string') out.add(x);
    for (const [k, x] of Object.entries(v)) if (k !== '@context') typesIn(x, out);
  }
}

export function parsePage(html: string): PageFacts {
  const head = html.slice(0, html.search(/<\/head>/i) >= 0 ? html.search(/<\/head>/i) : html.length);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (key: string) => {
    const tag = metas.find((t) => (attr(t, 'name') ?? attr(t, 'property') ?? '').toLowerCase() === key);
    return tag ? attr(tag, 'content') : null;
  };
  const links = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const canonical = links.find((t) => (attr(t, 'rel') ?? '').toLowerCase() === 'canonical');
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  // Betik ve stil içindeki "<h1" yazıları başlık sayılmaz.
  const body = html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ');
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => decode(m[1]!.replace(/<[^>]+>/g, ' ')));
  const jsonLd = extractJsonLd(html);
  const types = new Set<string>();
  typesIn(jsonLd, types);
  return {
    lang: attr(html.match(/<html\b[^>]*>/i)?.[0] ?? '', 'lang'),
    title: title === undefined ? null : decode(title) || null,
    description: meta('description') || null,
    robots: meta('robots')?.toLowerCase() ?? null,
    canonical: canonical ? attr(canonical, 'href') : null,
    alternates: parseAlternates(head),
    h1,
    og: { title: meta('og:title'), description: meta('og:description'), image: meta('og:image'), type: meta('og:type') },
    twitterCard: meta('twitter:card'),
    jsonLd,
    schemaTypes: [...types],
  };
}

/** Denetlenecek adres: sitenin kendi adresi (tam ya da / ile başlayan); başka siteyse ya da bozuksa null. */
export function ownAddress(raw: string, siteUrl: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  try {
    const site = new URL(siteUrl);
    const u = new URL(v.startsWith('/') && !v.startsWith('//') ? v : /^https?:\/\//i.test(v) ? v : `/${v}`, site);
    if (u.hostname.replace(/^www\./, '') !== site.hostname.replace(/^www\./, '')) return null;
    // Adres çözülmüş biçimde döner (istek atılırken yeniden kodlanır).
    let path = u.pathname.replace(/\/{2,}/g, '/') || '/';
    try {
      path = decodeURI(path);
    } catch {
      /* bozuk kodlama: olduğu gibi */
    }
    return path + u.search;
  } catch {
    return null;
  }
}
