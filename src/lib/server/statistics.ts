// İstatistik sayfası: arşivin sayılarla özeti. Yalnızca biten kayıtlar ve yayımlanmış yazılar sayılır.
import type { Locale } from '../i18n';
import { listMedia, listPosts, yearOf } from './content';
import { sectionOf, type Section } from './media';

export function archiveStats(locale: Locale) {
  const media = listMedia(['film', 'series', 'book', 'music']);
  const posts = listPosts(locale);
  const totals = { posts: posts.length, watched: 0, read: 0, listened: 0 };
  const years = new Map<number, { posts: number; watched: number; read: number; listened: number }>();
  const year = (y: number) => years.get(y) ?? years.set(y, { posts: 0, watched: 0, read: 0, listened: 0 }).get(y)!;
  // Puan dağılımı: 0,5 – 5 arası on basamak (dizin = puan - 1).
  const ratings = Array.from({ length: 10 }, () => 0);
  const creators: Record<Section, Map<string, number>> = { watched: new Map(), read: new Map(), listened: new Map() };
  const genres = new Map<string, number>();
  let ratingSum = 0;
  let rated = 0;
  let favorites = 0;
  let minutes = 0;

  for (const p of posts) year(yearOf(p.post.publishedAt!)).posts++;
  for (const { item } of media) {
    const s = sectionOf(item.kind);
    totals[s]++;
    year(yearOf(item.consumedAt))[s]++;
    if (item.rating) {
      ratings[item.rating - 1]!++;
      ratingSum += item.rating / 2;
      rated++;
    }
    if (item.favorite) favorites++;
    if (item.runtime && item.kind === 'film') minutes += item.runtime * item.times;
    for (const name of (item.creator ?? '').split(',').map((x) => x.trim()).filter(Boolean)) creators[s].set(name, (creators[s].get(name) ?? 0) + 1);
    if (s === 'watched') for (const g of item.genres?.[locale] ?? []) genres.set(g, (genres.get(g) ?? 0) + 1);
  }

  const top = (m: Map<string, number>, limit: number, min = 2) =>
    [...m].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale)).slice(0, limit).map(([name, n]) => ({ name, n }));
  const byYear = [...years].sort((a, b) => b[0] - a[0]).map(([y, c]) => ({ year: y, ...c, total: c.posts + c.watched + c.read + c.listened }));
  return {
    totals,
    byYear,
    busiest: byYear.reduce<(typeof byYear)[number] | null>((a, y) => (!a || y.total > a.total ? y : a), null),
    ratings,
    rated,
    average: rated ? ratingSum / rated : null,
    favorites,
    /** İzlenen filmlerin toplam süresi (dakika); süre bilgisi olan kayıtlardan. */
    minutes,
    creators: { watched: top(creators.watched, 6), read: top(creators.read, 6), listened: top(creators.listened, 6) },
    genres: top(genres, 8, 1),
  };
}
