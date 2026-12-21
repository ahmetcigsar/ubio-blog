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

/** Puanın gösterimi: beş yıldız (yarım adımlı) ya da 10 üzerinden. Puan her iki durumda 1–10 saklanır. */
export type ReviewScale = 'stars' | 'ten';
export const ratingMax = (scale: ReviewScale) => (scale === 'ten' ? 10 : 5);
/** Puanın ölçekteki değeri: 9 → 9 (10 üzerinden) ya da 4,5 (beş yıldız). */
export const ratingValue = (rating: number, scale: ReviewScale) => (scale === 'ten' ? rating : rating / 2);
/** Puan metin olarak, dilin sayı biçimiyle: "4,5" · "9". */
export const ratingText = (rating: number, scale: ReviewScale, tag: string) => ratingValue(rating, scale).toLocaleString(tag, { maximumFractionDigits: 1 });

export const validRating = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10;
/** Ölçüt puanlarının ortalaması (1–10, tam sayıya yuvarlanır); puan yoksa null. */
export function averageRating(scores: (number | null | undefined)[]) {
  const given = scores.filter(validRating);
  return given.length ? Math.min(10, Math.max(1, Math.round(given.reduce((a, b) => a + b, 0) / given.length))) : null;
}

export const REVIEW_LIMITS = { item: 160, verdict: 300, note: 160, notes: 8, creator: 120, url: 500, criteria: 8, criterion: 40 } as const;
/** Artılar ve eksiler düzenleyicide satır satır yazılır: boş satırlar ve baştaki madde işaretleri atılır. */
export const noteLines = (text: string) =>
  text.split('\n').map((x) => x.replace(/^\s*[-–•*+]\s+/, '').trim().slice(0, REVIEW_LIMITS.note)).filter(Boolean).slice(0, REVIEW_LIMITS.notes);
