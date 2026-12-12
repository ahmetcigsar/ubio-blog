// İstatistik sayfası: arşivin sayılarla özeti. Yalnızca review kategorilerindeki biten kayıtlar ve yayımlanmış yazılar sayılır.
import { fallbacks, path, t, type Locale } from '../i18n';
import { listMedia, listPosts, yearOf } from './content';
import { categoryPath, categoryTitle, creatorLabel, reviewCategories } from './categories';

export function archiveStats(locale: Locale) {
  const d = t(locale);
  const cats = reviewCategories();
  const media = listMedia(cats.map((c) => c.id));
  const posts = listPosts(locale);
  // Dizi: yazılar ve her review kategorisi. Grafikler ve toplamlar bu sırayla çizilir.
  const series = [
    { key: 'posts', tone: 'write', label: d.nav.posts, href: path(locale, 'posts'), total: posts.length },
    ...cats.map((c) => ({ key: `k${c.id}`, tone: c.tone as string, label: categoryTitle(c, locale), href: categoryPath(locale, c), total: 0 })),
  ];
  const byKey = new Map(series.map((s) => [s.key, s]));
  const years = new Map<number, Record<string, number>>();
  const bump = (y: number, key: string) => {
    const row = years.get(y) ?? years.set(y, {}).get(y)!;
    row[key] = (row[key] ?? 0) + 1;
  };
  // Puan dağılımı: 0,5 – 5 arası on basamak (dizin = puan - 1).
  const ratings = Array.from({ length: 10 }, () => 0);
  const creators = new Map<number, Map<string, number>>(cats.map((c) => [c.id, new Map()]));
  const genres = new Map<string, number>();
  // Puan ortalaması kategori başına tutulur: film ve kitap puanları aynı ortalamada karışmasın.
  const scores = new Map<number, { sum: number; n: number }>(cats.map((c) => [c.id, { sum: 0, n: 0 }]));
  let rated = 0;
  let favorites = 0;
  let minutes = 0;
  // Türler dile göre tutulur. Bu dilde hiç tür girilmemişse (yeni eklenen bir dil) yedek dilin türleri sayılır;
  // kayıt kayıt değil arşiv genelinde düşülür ki iki dil aynı listede karışmasın.
  const genreLocale = fallbacks(locale).find((l) => media.some(({ item }) => item.genres?.[l]?.length)) ?? locale;

  for (const p of posts) bump(yearOf(p.post.publishedAt!), 'posts');
  for (const { item } of media) {
    const key = `k${item.categoryId}`;
    byKey.get(key)!.total++;
    bump(yearOf(item.consumedAt), key);
    if (item.rating) {
      ratings[item.rating - 1]!++;
      const score = scores.get(item.categoryId!)!;
      score.sum += item.rating / 2;
      score.n++;
      rated++;
    }
    if (item.favorite) favorites++;
    if (item.runtime && item.kind === 'film') minutes += item.runtime * item.times;
    const names = creators.get(item.categoryId!)!;
    for (const name of (item.creator ?? '').split(',').map((x) => x.trim()).filter(Boolean)) names.set(name, (names.get(name) ?? 0) + 1);
    for (const g of item.genres?.[genreLocale] ?? []) genres.set(g, (genres.get(g) ?? 0) + 1);
  }

  const top = (m: Map<string, number>, limit: number, min = 2) =>
    [...m].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale)).slice(0, limit).map(([name, n]) => ({ name, n }));
  const byYear = [...years].sort((a, b) => b[0] - a[0]).map(([y, counts]) => ({ year: y, counts, total: Object.values(counts).reduce((a, n) => a + n, 0) }));
  return {
    series,
    total: series.reduce((a, s) => a + s.total, 0),
    byYear,
    busiest: byYear.reduce<(typeof byYear)[number] | null>((a, y) => (!a || y.total > a.total ? y : a), null),
    ratings,
    rated,
    /** Kategori başına ortalama puan (5 üzerinden); yalnızca puanlı kaydı olan kategoriler. */
    averages: cats
      .map((c) => ({ id: c.id, tone: c.tone, title: categoryTitle(c, locale), rated: scores.get(c.id)!.n, average: scores.get(c.id)!.sum / (scores.get(c.id)!.n || 1) }))
      .filter((x) => x.rated > 0),
    favorites,
    /** İzlenen filmlerin toplam süresi (dakika); süre bilgisi olan kayıtlardan. */
    minutes,
    /** Kategori başına en sık geçen adlar; yalnızca "kim" alanı kullanılan kategoriler. */
    creators: cats
      .map((c) => ({ id: c.id, tone: c.tone, title: categoryTitle(c, locale), label: creatorLabel(c, locale), rows: top(creators.get(c.id)!, 6) }))
      .filter((x) => x.label && x.rows.length > 0),
    genres: top(genres, 8, 1),
  };
}
