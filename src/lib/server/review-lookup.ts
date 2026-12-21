// İncelemede otomatik doldurma (Reviews modülü): incelenen şeyin adından yapımcısını, yılını, kendi sayfasını ve
// kapak görselini bulur. Anahtar istemeyen açık kaynaklar kullanılır: kitapta Open Library, albümde ve uygulamada
// iTunes araması, diğer her şeyde (film dahil; iTunes film aramasını yanıtlamıyor) Wikidata. İstekler sunucudan gider (safe-fetch: süre ve
// boyut sınırlı); ziyaretçiye ait hiçbir bilgi gönderilmez, yalnızca aranan ad. Film afişleri telifli olduğundan açık
// kaynaklarda yoktur: filmde kapak ancak Wikidata'da serbest bir görsel varsa gelir.
//
// Ayrıştırıcılar saf işlevlerdir (ağsız sınanır, bkz. tests/review-lookup.test.ts); ağ yalnızca `lookupReview`'dadır.
import type { ReviewKind } from '../../db/schema';
import type { Locale } from '../i18n';
import { safeGet } from './safe-fetch';

/** Bir aday: seçilince düzenleyicideki alanları doldurur. */
export interface LookupHit {
  /** Kaynak içinde benzersiz: liste anahtarı. */
  id: string;
  title: string;
  creator: string | null;
  year: number | null;
  /** Kısa açıklama (Wikidata'daki tanım, albümde tür…). */
  note: string | null;
  /** İncelenen şeyin kendi sayfası: resmî site, yoksa kaynağın sayfası. */
  url: string | null;
  /** Kapak olarak indirilebilecek görsel. */
  image: string | null;
  source: 'wikidata' | 'openlibrary' | 'itunes';
}

const UA = 'UbioBlog/1.0 (self-hosted blog; review autofill)';
const MAX = 8;
const clean = (v: unknown, max = 160) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const yearOf = (v: unknown) => {
  const m = typeof v === 'string' ? v.match(/^[+-]?(\d{4})/) : null;
  return m ? Number(m[1]) : null;
};
const https = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null);

/** Kaynak isteği sınırladı (429): kısa süre sonra yeniden denenebilir. Wikidata, kimliği belirsiz istemcilere art arda
 *  gelen istekleri birkaç saniyeliğine geri çevirir. */
class Busy extends Error {}

async function getJson(url: string): Promise<unknown> {
  const res = await safeGet(url, { maxBytes: 1_500_000, timeoutMs: 8_000, userAgent: UA });
  if (res.status === 429) throw new Busy(`${new URL(url).hostname}: 429`);
  if (res.status !== 200) throw new Error(`${new URL(url).hostname}: ${res.status}`);
  return JSON.parse(res.body);
}

// --- Open Library (kitap) ---

export function parseOpenLibrary(json: unknown): LookupHit[] {
  const docs = (json as { docs?: unknown[] })?.docs;
  if (!Array.isArray(docs)) return [];
  return docs.flatMap((raw) => {
    const d = raw as { key?: unknown; title?: unknown; author_name?: unknown; first_publish_year?: unknown; cover_i?: unknown };
    const title = clean(d.title);
    if (!title || typeof d.key !== 'string') return [];
    const authors = Array.isArray(d.author_name) ? d.author_name.filter((x) => typeof x === 'string').slice(0, 3) : [];
    return [{
      id: `ol:${d.key}`,
      title,
      creator: authors.length ? clean(authors.join(', '), 120) : null,
      year: typeof d.first_publish_year === 'number' ? d.first_publish_year : null,
      note: null,
      url: `https://openlibrary.org${d.key}`,
      image: typeof d.cover_i === 'number' ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
      source: 'openlibrary' as const,
    }];
  });
}

// --- iTunes araması (albüm, uygulama) ---

const ITUNES_ENTITY: Partial<Record<ReviewKind, string>> = { MusicAlbum: 'album', SoftwareApplication: 'software' };

export function parseItunes(json: unknown): LookupHit[] {
  const results = (json as { results?: unknown[] })?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((raw) => {
    const r = raw as Record<string, unknown>;
    const title = clean(r.collectionName ?? r.trackName);
    const id = r.collectionId ?? r.trackId;
    if (!title || (typeof id !== 'number' && typeof id !== 'string')) return [];
    // Küçük kapak adresinin boyutu değiştirilerek büyüğü alınır (…/100x100bb.jpg → 1000x1000bb.jpg).
    const art = https(r.artworkUrl512) ?? https(r.artworkUrl100);
    return [{
      id: `it:${id}`,
      title,
      creator: clean(r.artistName, 120) || null,
      year: yearOf(r.releaseDate),
      note: clean(r.primaryGenreName, 60) || null,
      url: https(r.collectionViewUrl) ?? https(r.trackViewUrl),
      image: art ? art.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, '/1000x1000bb.$2') : null,
      source: 'itunes' as const,
    }];
  });
}

// --- Wikidata (her tür) ---

/** Türe göre "kim" alanının Wikidata özellikleri, öncelik sırasıyla (yönetmen, yazar, sanatçı…). */
const CREATOR_PROPS: Record<ReviewKind, string[]> = {
  Movie: ['P57'],
  TVSeries: ['P170', 'P57'],
  Book: ['P50'],
  MusicAlbum: ['P175'],
  VideoGame: ['P178', 'P123'],
  Product: ['P1716', 'P176'],
  SoftwareApplication: ['P178', 'P176'],
  Restaurant: ['P131'],
  LocalBusiness: ['P131'],
  Event: ['P664', 'P276'],
  Course: ['P137'],
  Thing: ['P170', 'P50', 'P57', 'P175', 'P178', 'P176', 'P1716'],
};
const YEAR_PROPS = ['P577', 'P571', 'P580', 'P585'];
// Film afişi, görsel, logo.
const IMAGE_PROPS = ['P3383', 'P18', 'P154'];

type Claims = Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]>;
interface Entity { id?: string; labels?: Record<string, { value?: string }>; descriptions?: Record<string, { value?: string }>; claims?: Claims; sitelinks?: Record<string, { url?: string }> }

const claimValues = (claims: Claims | undefined, prop: string) => (claims?.[prop] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter((v) => v !== undefined);
const pick = (labels: Entity['labels'] | Entity['descriptions'], langs: string[]) => langs.map((l) => labels?.[l]?.value).find((v) => v?.trim()) ?? null;

/** Wikidata'nın dil kodu (zh-Hans → zh). */
const wikiLang = (locale: Locale) => locale.split('-')[0]!.toLowerCase();

/** wbgetentities yanıtındaki kayıtlar; `names`: kişi ve kuruluş kimliklerinin adları (ikinci istekten). */
export function parseWikidata(json: unknown, kind: ReviewKind, locale: Locale, names: Map<string, string> = new Map()): LookupHit[] {
  const entities = (json as { entities?: Record<string, Entity> })?.entities;
  if (!entities) return [];
  const langs = [wikiLang(locale), 'en', 'mul'];
  return Object.values(entities).flatMap((e) => {
    const title = pick(e.labels, langs);
    if (!e.id || !title) return [];
    const people = (CREATOR_PROPS[kind] ?? CREATOR_PROPS.Thing).map((p) => claimValues(e.claims, p)).find((v) => v.length) ?? [];
    const creator = people.map((v) => names.get((v as { id?: string }).id ?? '')).filter(Boolean).slice(0, 3).join(', ') || null;
    const time = YEAR_PROPS.map((p) => claimValues(e.claims, p)[0] as { time?: string } | undefined).find(Boolean);
    const file = IMAGE_PROPS.map((p) => claimValues(e.claims, p)[0]).find((v) => typeof v === 'string') as string | undefined;
    const site = claimValues(e.claims, 'P856').map(https).find(Boolean);
    const wiki = langs.map((l) => e.sitelinks?.[`${l}wiki`]?.url).find(Boolean);
    return [{
      id: `wd:${e.id}`,
      title: clean(title),
      creator: creator ? clean(creator, 120) : null,
      year: yearOf(time?.time),
      note: clean(pick(e.descriptions, langs), 120) || null,
      url: site ?? wiki ?? `https://www.wikidata.org/wiki/${e.id}`,
      image: file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replaceAll(' ', '_'))}?width=1200` : null,
      source: 'wikidata' as const,
    }];
  });
}

/** Wikidata kayıtlarındaki kişi ve kuruluş kimlikleri (adları ayrı bir istekle alınır). */
export function wikidataPeople(json: unknown, kind: ReviewKind) {
  const entities = (json as { entities?: Record<string, Entity> })?.entities ?? {};
  const ids = new Set<string>();
  for (const e of Object.values(entities))
    for (const p of CREATOR_PROPS[kind] ?? CREATOR_PROPS.Thing)
      for (const v of claimValues(e.claims, p)) if (typeof (v as { id?: unknown }).id === 'string') ids.add((v as { id: string }).id);
  return [...ids].slice(0, 40);
}

async function wikidata(q: string, kind: ReviewKind, locale: Locale): Promise<LookupHit[]> {
  const lang = wikiLang(locale);
  const api = 'https://www.wikidata.org/w/api.php?format=json&origin=*';
  const found = (await getJson(`${api}&action=wbsearchentities&type=item&limit=${MAX}&language=${lang}&uselang=${lang}&search=${encodeURIComponent(q)}`)) as { search?: { id?: string }[] };
  const ids = (found.search ?? []).map((x) => x.id).filter((x): x is string => typeof x === 'string' && /^Q\d+$/.test(x));
  if (!ids.length) return [];
  const langs = [...new Set([lang, 'en', 'mul'])].join('|');
  const sites = [...new Set([lang, 'en'])].map((l) => `${l}wiki`).join('|');
  const full = await getJson(`${api}&action=wbgetentities&ids=${ids.join('|')}&props=labels|descriptions|claims|sitelinks/urls&languages=${langs}&sitefilter=${sites}`);
  const people = wikidataPeople(full, kind);
  const names = new Map<string, string>();
  if (people.length) {
    const named = (await getJson(`${api}&action=wbgetentities&ids=${people.join('|')}&props=labels&languages=${langs}`)) as { entities?: Record<string, Entity> };
    for (const [id, e] of Object.entries(named.entities ?? {})) {
      const name = pick(e.labels, [lang, 'en', 'mul']);
      if (name) names.set(id, name);
    }
  }
  // Wikidata arama sırasını korur: en iyi eşleşme başta.
  const hits = parseWikidata(full, kind, locale, names);
  return ids.map((id) => hits.find((h) => h.id === `wd:${id}`)).filter((h): h is LookupHit => Boolean(h));
}

const openLibrary = async (q: string) =>
  parseOpenLibrary(await getJson(`https://openlibrary.org/search.json?limit=${MAX}&fields=key,title,author_name,first_publish_year,cover_i&q=${encodeURIComponent(q)}`));

const itunes = async (q: string, entity: string) =>
  parseItunes(await getJson(`https://itunes.apple.com/search?media=all&limit=${MAX}&entity=${entity}&term=${encodeURIComponent(q)}`));

/** Türe göre kaynaklar (ilk sıradakinin sonuçları önce gelir); biri yanıt vermezse ötekiler yine döner. */
export function lookupSources(kind: ReviewKind): ('openlibrary' | 'itunes' | 'wikidata')[] {
  if (kind === 'Book') return ['openlibrary', 'wikidata'];
  if (ITUNES_ENTITY[kind]) return ['itunes', 'wikidata'];
  return ['wikidata'];
}

/** Aynı şeyi iki kaynak bulduysa (ad ve yıl aynı) ilki kalır; eksik görseli ya da yapımcısı ötekinden tamamlanır. */
export function mergeHits(lists: LookupHit[][]): LookupHit[] {
  const out: LookupHit[] = [];
  const key = (h: LookupHit) => `${h.title.toLocaleLowerCase()}|${h.year ?? ''}`;
  for (const list of lists)
    for (const h of list) {
      const same = out.find((x) => key(x) === key(h));
      if (!same) out.push({ ...h });
      else {
        same.image ??= h.image;
        same.creator ??= h.creator;
        same.note ??= h.note;
      }
    }
  return out.slice(0, MAX);
}

/** Hiçbir kaynak yanıt vermedi: `busy` kaynak isteği sınırladı (birkaç saniye sonra yeniden denenir), `unreachable`
 *  kaynaklara ulaşılamadı. */
export class LookupError extends Error {
  constructor(readonly reason: 'busy' | 'unreachable') {
    super(reason);
  }
}

// Aynı arama (tür, dil ve ad) bir saat bellekte tutulur: düzenleyicide paneli açıp kapamak kaynaklara yeniden gitmez.
const cache = new Map<string, { at: number; hits: LookupHit[] }>();
const HOUR = 3_600_000;

export async function lookupReview(query: string, kind: ReviewKind, locale: Locale): Promise<LookupHit[]> {
  const q = clean(query, 120);
  if (q.length < 2) return [];
  const key = `${kind}|${locale}|${q.toLocaleLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < HOUR) return hit.hits;
  const runs = lookupSources(kind).map((s) => (s === 'openlibrary' ? openLibrary(q) : s === 'itunes' ? itunes(q, ITUNES_ENTITY[kind]!) : wikidata(q, kind, locale)));
  const settled = await Promise.allSettled(runs);
  const ok = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = settled.flatMap((r) => (r.status === 'rejected' ? [r.reason as Error] : []));
  for (const e of failed) console.warn('[review-lookup]', e.message);
  if (!ok.length) throw new LookupError(failed.some((e) => e instanceof Busy) ? 'busy' : 'unreachable');
  const hits = mergeHits(ok);
  // Bir kaynak yanıt vermediyse eksik sonuç saklanmaz: bir sonraki arama yeniden dener.
  if (!failed.length) {
    if (cache.size > 200) cache.clear();
    cache.set(key, { at: Date.now(), hits });
  }
  return hits;
}
