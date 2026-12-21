// İncelemeler (Reviews modülü): sunucunun ve paneldeki React adacıklarının ortak sabitleri ve küçük yardımcıları.
// Sunucuya özgü bir şey içe aktarmaz. Veri ve kayıt lib/server/reviews'tadır.
import { pt } from './pt';
import type { ReviewDisclosure, ReviewKind } from '../db/schema';

/** İncelenen şeyin türleri. `creator`: "kim" alanının paneldeki adı. `prop`: schema.org'da o alanın karşılığı ve değerinin türü
 *  (Review → itemReviewed); yoksa alan yapısal veriye girmez. Tür üst kategoride seçilir. */
export const REVIEW_KINDS: readonly { value: ReviewKind; label: string; creator: string; prop?: readonly [name: string, type: string | null] }[] = [
  { value: 'Thing', get label() { return pt('Other ##review kind'); }, get creator() { return pt('Maker or brand'); } },
  { value: 'Movie', get label() { return pt('Film'); }, get creator() { return pt('Director'); }, prop: ['director', 'Person'] },
  { value: 'TVSeries', get label() { return pt('TV series'); }, get creator() { return pt('Creator ##tv'); }, prop: ['creator', 'Person'] },
  { value: 'Book', get label() { return pt('Book'); }, get creator() { return pt('Author'); }, prop: ['author', 'Person'] },
  { value: 'MusicAlbum', get label() { return pt('Album'); }, get creator() { return pt('Artist'); }, prop: ['byArtist', 'MusicGroup'] },
  { value: 'VideoGame', get label() { return pt('Game'); }, get creator() { return pt('Developer'); }, prop: ['author', 'Organization'] },
  { value: 'Product', get label() { return pt('Product'); }, get creator() { return pt('Brand'); }, prop: ['brand', 'Brand'] },
  { value: 'SoftwareApplication', get label() { return pt('App or software'); }, get creator() { return pt('Developer'); }, prop: ['author', 'Organization'] },
  { value: 'Restaurant', get label() { return pt('Restaurant or café'); }, get creator() { return pt('City or district'); }, prop: ['address', null] },
  { value: 'LocalBusiness', get label() { return pt('Place or business'); }, get creator() { return pt('City or district'); }, prop: ['address', null] },
  { value: 'Event', get label() { return pt('Event'); }, get creator() { return pt('Organiser'); }, prop: ['organizer', 'Organization'] },
  { value: 'Course', get label() { return pt('Course'); }, get creator() { return pt('Provider ##course'); }, prop: ['provider', 'Organization'] },
];
export const reviewKind = (value: string | null | undefined) => REVIEW_KINDS.find((k) => k.value === value) ?? REVIEW_KINDS[0]!;

/** Şeffaflık notu: incelenen şeyin nasıl edinildiği. Sitedeki metni dilin iletilerindedir (review.disclosure.*). */
export const REVIEW_DISCLOSURES: readonly { value: ReviewDisclosure; label: string }[] = [
  { value: 'own', get label() { return pt('I bought it myself'); } },
  { value: 'sample', get label() { return pt('The maker sent it for review'); } },
  { value: 'sponsored', get label() { return pt('Sponsored'); } },
];

/** Puanın gösterimi. Puan her durumda 1–10 saklanır; ölçek yalnızca yazılışı belirler, istendiği an değiştirilebilir:
 *  9 → 4,5 yıldız · 9 / 10 · 90 / 100 · %90 · A. */
export type ReviewScale = 'stars' | 'ten' | 'hundred' | 'percent' | 'letter';
export const REVIEW_SCALES: readonly { value: ReviewScale; label: string }[] = [
  { value: 'stars', get label() { return pt('Five stars'); } },
  { value: 'ten', get label() { return pt('Out of 10'); } },
  { value: 'hundred', get label() { return pt('Out of 100'); } },
  { value: 'percent', get label() { return pt('Percentage'); } },
  { value: 'letter', get label() { return pt('Letter grade (A+ to F)'); } },
];
export const isScale = (v: unknown): v is ReviewScale => REVIEW_SCALES.some((x) => x.value === v);
/** Harf notu: 1 → F … 10 → A+. */
const LETTERS = ['F', 'E', 'D', 'D+', 'C', 'C+', 'B', 'B+', 'A', 'A+'];
export const ratingMax = (scale: ReviewScale) => (scale === 'stars' ? 5 : scale === 'hundred' || scale === 'percent' ? 100 : 10);
/** Puanın ölçekteki sayısı: 9 → 4,5 (yıldız) · 9 · 90. `whole`: beş yıldızda yarım yıldız kapalıysa tam yıldıza yuvarlanır. */
export function ratingValue(rating: number, scale: ReviewScale, whole = false) {
  if (scale === 'stars') return whole ? Math.round(rating / 2) : rating / 2;
  return scale === 'hundred' || scale === 'percent' ? rating * 10 : rating;
}
/** Puan metin olarak, dilin sayı biçimiyle: "4,5" · "9" · "90" · "%90" · "A". Ortalamalar (ondalıklı) de böyle yazılır. */
export function ratingText(rating: number, scale: ReviewScale, tag: string, whole = false) {
  if (scale === 'letter') return LETTERS[Math.min(10, Math.max(1, Math.round(rating))) - 1]!;
  if (scale === 'percent') return (rating / 10).toLocaleString(tag, { style: 'percent', maximumFractionDigits: 0 });
  return ratingValue(rating, scale, whole).toLocaleString(tag, { maximumFractionDigits: scale === 'hundred' ? 0 : 1 });
}
/** Sayının yanındaki ölçek: " / 5" · " / 10" · " / 100"; yüzde ve harf notunda yoktur. */
export const ratingSuffix = (scale: ReviewScale) => (scale === 'percent' || scale === 'letter' ? '' : ` / ${ratingMax(scale)}`);
/** Puan dağılımının beş diliminden birinin adı (0 → 1–2 … 4 → 9–10), ölçeğin sayılarıyla; yüzde işareti ve "/ 100" yazılmaz ki
 *  dar sütuna sığsın: "9–10" · "90–100" · "A–A+". Beş yıldızda dilim yıldızın kendisidir ("5"). */
export function bucketRange(i: number, scale: ReviewScale, tag: string) {
  if (scale === 'stars') return String(i + 1);
  const one = (v: number) => (scale === 'letter' ? ratingText(v, scale, tag) : ratingValue(v, scale === 'percent' ? 'hundred' : scale).toLocaleString(tag));
  return `${one(i * 2 + 1)}–${one(i * 2 + 2)}`;
}
/** Puanın tam yazılışı: "4,5 / 5" · "%90" · "A". */
export const ratingLabel = (rating: number, scale: ReviewScale, tag: string, whole = false) => ratingText(rating, scale, tag, whole) + ratingSuffix(scale);
/** Yapısal veri (schema.org Rating): her zaman sayıdır; harf notu 10 üzerinden yazılır. */
export function schemaRating(rating: number, scale: ReviewScale, whole = false) {
  if (scale === 'stars') return { ratingValue: ratingValue(rating, scale, whole), bestRating: 5, worstRating: whole ? 1 : 0.5 };
  if (scale === 'hundred' || scale === 'percent') return { ratingValue: rating * 10, bestRating: 100, worstRating: 10 };
  return { ratingValue: rating, bestRating: 10, worstRating: 1 };
}
/** Puanın tonu (puana göre renk açıkken): 1–4 düşük, 5–7 orta, 8–10 yüksek. */
export const ratingTone = (rating: number): 'low' | 'mid' | 'high' => (rating <= 4 ? 'low' : rating <= 7 ? 'mid' : 'high');

/** Yazı düzenleyicisinin inceleme ayarları (Modüller → İncelemeler): ölçek, yarım yıldız, genel puanın kaynağı ve
 *  varsayılan dildeki rozetler ve düzey adları. */
export interface ReviewConfig { scale: ReviewScale; half: boolean; overall: 'both' | 'average' | 'manual'; badges: { min: number; label: string }[]; levels: string[] }

/** Puanın simgesi: yıldız, kalp, nokta, kare, dolan çubuk, seçilen bir emoji ya da yalnızca sayı. */
export type RatingIcon = 'star' | 'heart' | 'dot' | 'square' | 'bar' | 'emoji' | 'none';

export const validRating = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10;
/** Ölçüt puanlarının ortalaması (1–10, tam sayıya yuvarlanır); puan yoksa null. `weights`: ölçüt başına ağırlık (aynı
 *  sırayla); verilmezse hepsi eşittir. */
export function averageRating(scores: (number | null | undefined)[], weights?: (number | null | undefined)[]) {
  let total = 0;
  let sum = 0;
  scores.forEach((v, i) => {
    if (!validRating(v)) return;
    const w = Math.max(1, weights?.[i] ?? 1);
    total += w;
    sum += v * w;
  });
  return total ? Math.min(10, Math.max(1, Math.round(sum / total))) : null;
}

/** Hüküm rozetleri: her satır "en az puan (10 üzerinden): etiket" — "9: Başyapıt". Yüksekten düşüğe sıralanır. */
export function parseBadges(text: string | null | undefined) {
  const out: { min: number; label: string }[] = [];
  for (const line of (text ?? '').split('\n')) {
    const m = line.match(/^\s*(10|[1-9])(?:\s*[-–]\s*\d+)?\s*[:=.)\-–]?\s*(.+?)\s*$/);
    if (m && !out.some((b) => b.min === Number(m[1]))) out.push({ min: Number(m[1]), label: m[2]!.slice(0, 40) });
  }
  return out.sort((a, b) => b.min - a.min).slice(0, 10);
}
/** Puana göre rozet: en az puanı aşılan en yüksek satır. */
export const badgeFor = (rating: number | null, badges: { min: number; label: string }[]) => (rating ? badges.find((b) => rating >= b.min) ?? null : null);
/** Puan düzeylerinin adları: en kötüden en iyiye, satır satır (5 ya da 10 satır; her satır puanın bir dilimidir). */
export const parseLevels = (text: string | null | undefined) => (text ?? '').split('\n').map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 10);
export const levelFor = (rating: number | null, levels: string[]) => (rating && levels.length ? levels[Math.min(levels.length, Math.max(1, Math.ceil((rating * levels.length) / 10))) - 1]! : null);

/** Türe özel bilgiler: incelenen şeyin türüne göre (yıl, süre, sayfa, fiyat…). Değerler metin olarak saklanır ve her dilde
 *  aynıdır. `type`: alanın biçimi ve denetimi; `schema`: yapısal verideki karşılığı (bkz. server/seo → reviewNode). */
export type FactType = 'year' | 'number' | 'text' | 'date' | 'price' | 'currency' | 'priceRange';
export interface FactDef { key: string; type: FactType; label: string; unit?: string }
const fact = (key: string, type: FactType, label: () => string, unit?: () => string): FactDef => ({ key, type, get label() { return label(); }, get unit() { return unit?.(); } });
const YEAR = fact('year', 'year', () => pt('Year'));
const PRICE = fact('price', 'price', () => pt('Price'));
const CURRENCY = fact('currency', 'currency', () => pt('Currency'));
const PLATFORM = fact('platform', 'text', () => pt('Platform'));
export const REVIEW_FACTS: Record<ReviewKind, readonly FactDef[]> = {
  Thing: [YEAR, PRICE, CURRENCY],
  Movie: [YEAR, fact('runtime', 'number', () => pt('Running time'), () => pt('minutes')), fact('platform', 'text', () => pt('Where to watch'))],
  TVSeries: [YEAR, fact('seasons', 'number', () => pt('Seasons')), fact('platform', 'text', () => pt('Where to watch'))],
  Book: [YEAR, fact('pages', 'number', () => pt('Pages')), fact('publisher', 'text', () => pt('Publisher')), fact('isbn', 'text', () => pt('ISBN'))],
  MusicAlbum: [YEAR, fact('tracks', 'number', () => pt('Tracks')), fact('label', 'text', () => pt('Record label'))],
  VideoGame: [YEAR, PLATFORM, PRICE, CURRENCY],
  Product: [YEAR, fact('model', 'text', () => pt('Model')), PRICE, CURRENCY],
  SoftwareApplication: [PLATFORM, fact('version', 'text', () => pt('Version')), PRICE, CURRENCY],
  Restaurant: [fact('cuisine', 'text', () => pt('Cuisine')), fact('priceRange', 'priceRange', () => pt('Price range'))],
  LocalBusiness: [fact('priceRange', 'priceRange', () => pt('Price range')), fact('hours', 'text', () => pt('Opening hours'))],
  Event: [fact('date', 'date', () => pt('Date')), fact('venue', 'text', () => pt('Venue'))],
  Course: [fact('length', 'number', () => pt('Length'), () => pt('hours')), fact('level', 'text', () => pt('Level')), PRICE, CURRENCY],
};
export const REVIEW_CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'JPY', 'KRW', 'THB', 'CNY', 'SAR', 'AED', 'MXN', 'ARS'] as const;
/** Bir bilginin temizlenmiş değeri; geçersizse boş. */
export function cleanFact(def: FactDef, raw: unknown): string {
  const v = typeof raw === 'string' || typeof raw === 'number' ? String(raw).replace(/\s+/g, ' ').trim() : '';
  if (!v) return '';
  switch (def.type) {
    case 'year': return /^\d{4}$/.test(v) && Number(v) >= 1000 && Number(v) <= 2999 ? v : '';
    case 'number': return /^\d{1,5}$/.test(v) && Number(v) > 0 ? String(Number(v)) : '';
    case 'price': {
      // "1.299,90" · "1,299.90" · "1299.9" · "₺ 1.299": son ayraçtan sonra en çok iki rakam varsa ondalıktır, yoksa binlik.
      let p = v.replace(/[^\d.,]/g, '');
      const dec = Math.max(p.lastIndexOf('.'), p.lastIndexOf(','));
      p = dec >= 0 && p.length - dec - 1 <= 2 ? `${p.slice(0, dec).replace(/[.,]/g, '')}.${p.slice(dec + 1)}` : p.replace(/[.,]/g, '');
      const n = p ? Number(p) : NaN;
      return Number.isFinite(n) && n >= 0 && n < 1e9 ? String(Math.round(n * 100) / 100) : '';
    }
    case 'currency': return (REVIEW_CURRENCIES as readonly string[]).includes(v.toUpperCase()) ? v.toUpperCase() : '';
    // Takvimde olmayan gün (30 Şubat) geri döndürüldüğünde başka bir güne kayar.
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v) ? v : '';
    case 'priceRange': return /^[$€£₺¥₩฿]{1,4}$/u.test(v) ? v : '';
    default: return v.slice(0, REVIEW_LIMITS.fact);
  }
}
export function cleanFacts(kind: ReviewKind, raw: unknown): Record<string, string> {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const def of REVIEW_FACTS[kind] ?? []) {
    const v = cleanFact(def, input[def.key]);
    if (v) out[def.key] = v;
  }
  // Para birimi yalnızca fiyatla anlamlıdır.
  if (!out.price) delete out.currency;
  return out;
}

/** "Nerede izlenir / nereden alınır" bağlantıları: ad, adres ve sponsorlu mu. */
export interface ReviewLink { label: string; url: string; sponsored: boolean }
export function cleanLinks(raw: unknown): ReviewLink[] {
  const out: ReviewLink[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const label = typeof o.label === 'string' ? o.label.replace(/\s+/g, ' ').trim().slice(0, REVIEW_LIMITS.linkLabel) : '';
    const url = typeof o.url === 'string' ? o.url.trim().slice(0, REVIEW_LIMITS.url) : '';
    if (!url) continue;
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      out.push({ label: label || u.hostname.replace(/^www\./, ''), url: u.toString(), sponsored: o.sponsored === true });
    } catch {
      continue;
    }
    if (out.length === REVIEW_LIMITS.links) break;
  }
  return out;
}

export const REVIEW_LIMITS = { item: 160, verdict: 300, note: 160, notes: 8, creator: 120, url: 500, criteria: 8, criterion: 40, fact: 80, links: 6, linkLabel: 40, update: 500, updates: 6 } as const;
/** Artılar ve eksiler düzenleyicide satır satır yazılır: boş satırlar ve baştaki madde işaretleri atılır. */
export const noteLines = (text: string) =>
  text.split('\n').map((x) => x.replace(/^\s*[-–•*+]\s+/, '').trim().slice(0, REVIEW_LIMITS.note)).filter(Boolean).slice(0, REVIEW_LIMITS.notes);
