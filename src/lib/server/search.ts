// Ziyaretçi araması: yazılar ve kayıtlar. Kişisel bir site için veri küçük olduğundan arama bellekte yapılır;
// böylece Türkçe harfler (ı/İ, ş, ğ…) büyük-küçük ve aksan farkı gözetilmeden eşleşir.
import type { Locale } from '../i18n';
import { listMedia, listPosts, type MediaRow, type PostRow } from './content';
import { plainExcerpt } from './markdown';

const MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
/** "Işıklar Sönmeden" → "isiklar sonmeden" */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => MAP[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');

export type SearchResult = {
  query: string;
  terms: string[];
  posts: { row: PostRow; snippet: string }[];
  media: MediaRow[];
};

/** Eşleşmenin geçtiği yerden kısa bir alıntı. */
function snippet(text: string, terms: string[], width = 180) {
  const flat = fold(text);
  const at = terms.map((t) => flat.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  if (at === undefined) return text.slice(0, width) + (text.length > width ? '…' : '');
  const start = Math.max(0, at - 60);
  const cut = text.slice(start, start + width).replace(/^\S*\s/, start ? '' : '$&').replace(/\s\S*$/, '');
  return `${start ? '…' : ''}${cut}${start + width < text.length ? '…' : ''}`;
}

export function search(locale: Locale, raw: string): SearchResult {
  const query = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  const terms = [...new Set(fold(query).split(' ').filter((t) => t.length >= 2))].slice(0, 6);
  if (!terms.length) return { query, terms, posts: [], media: [] };
  const all = (hay: string) => terms.every((t) => hay.includes(t));

  const posts = listPosts(locale)
    .map((row) => {
      const title = fold(row.tr.title);
      const tags = fold(row.tr.tags.join(' '));
      const body = plainExcerpt(row.tr.body, 1_000_000);
      const hay = `${title} ${tags} ${fold(row.tr.excerpt ?? '')} ${fold(body)}`;
      if (!all(hay)) return null;
      // Başlıkta geçen en üstte, sonra etikette geçen, sonra metinde geçen.
      const score = (all(title) ? 100 : 0) + terms.filter((t) => title.includes(t)).length * 10 + terms.filter((t) => tags.includes(t)).length * 5;
      return { row, snippet: all(title) && row.tr.excerpt ? row.tr.excerpt : snippet(body, terms), score };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.score - a.score || b.row.post.publishedAt!.getTime() - a.row.post.publishedAt!.getTime())
    .slice(0, 30);

  const media = listMedia(['film', 'series', 'book', 'music'])
    .map((row) => {
      const title = fold(`${row.item.title} ${row.item.titleEn ?? ''}`);
      const creator = fold(row.item.creator ?? '');
      const hay = `${title} ${creator} ${row.item.year ?? ''} ${fold(row.item.noteTr ?? '')} ${fold(row.item.noteEn ?? '')} ${fold([...(row.item.genres?.tr ?? []), ...(row.item.genres?.en ?? [])].join(' '))}`;
      if (!all(hay)) return null;
      return { row, score: (all(title) ? 100 : 0) + (all(creator) ? 50 : 0) + (row.item.favorite ? 1 : 0) };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.score - a.score || b.row.item.consumedAt.getTime() - a.row.item.consumedAt.getTime())
    .slice(0, 60)
    .map((x) => x.row);

  return { query, terms, posts: posts.map(({ row, snippet }) => ({ row, snippet })), media };
}
