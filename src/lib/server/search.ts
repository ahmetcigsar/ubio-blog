// Ziyaretçi araması: yazılar ve kayıtlar. Kişisel bir site için veri küçük olduğundan arama bellekte yapılır;
// böylece Türkçe harfler (ı/İ, ş, ğ…) büyük-küçük ve aksan farkı gözetilmeden eşleşir.
import type { Locale } from '../i18n';
import { listMedia, listPosts, listTags, type MediaRow, type PostRow } from './content';
import { listIntro, listLists, listTitle } from './lists';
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
  /** Başlığında ya da tanıtımında geçen yayındaki listeler ve adıyla eşleşen etiketler. */
  lists: { slug: string; title: string; intro: string; count: number }[];
  tags: { slug: string; label: string; count: number }[];
  /** Gösterilenlerle sınırlı olmayan toplam eşleşme sayısı. */
  total: number;
};

// Yazı gövdesinin düz metni (Markdown → HTML → metin) pahalıdır; her aramada bütün yazılar için yeniden
// üretilmesin diye yazı değişene kadar saklanır. Yoksa peş peşe aramalar sunucuyu kilitleyebilir.
const plainCache = new Map<string, { stamp: number; body: string; folded: string }>();
function plainBody(row: PostRow, locale: Locale) {
  const key = `${row.post.id}:${locale}`;
  const stamp = row.post.updatedAt.getTime();
  const hit = plainCache.get(key);
  if (hit && hit.stamp === stamp) return hit;
  const body = plainExcerpt(row.tr.body, 1_000_000);
  const entry = { stamp, body, folded: fold(body) };
  if (plainCache.size > 2000) plainCache.clear();
  plainCache.set(key, entry);
  return entry;
}

/** Metni, aranan kelimelerin geçtiği ve geçmediği parçalara böler (vurgulamak için). Eşleşme katlanmış
 *  metinde aranır; konumlar harf harf özgün metne geri eşlenir ("Işık" içinde "isik" bulunur). */
export function markTerms(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const origin: number[] = [];
  let folded = '';
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]!);
    for (let k = 0; k < f.length; k++) origin.push(i);
    folded += f;
  }
  const hit = new Array<boolean>(text.length).fill(false);
  for (const t of terms) {
    for (let at = folded.indexOf(t); at >= 0; at = folded.indexOf(t, at + t.length)) {
      for (let k = at; k < at + t.length; k++) hit[origin[k]!] = true;
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i];
    else out.push({ text: text[i]!, hit: hit[i]! });
  }
  return out;
}

/** Eşleşmenin geçtiği yerden kısa bir alıntı. */
export function snippet(text: string, terms: string[], width = 180) {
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
  if (!terms.length) return { query, terms, posts: [], media: [], lists: [], tags: [], total: 0 };
  const all = (hay: string) => terms.every((t) => hay.includes(t));

  const posts = listPosts(locale)
    .map((row) => {
      const title = fold(row.tr.title);
      const tags = fold(row.tr.tags.join(' '));
      const { body, folded } = plainBody(row, locale);
      const hay = `${title} ${tags} ${fold(row.tr.excerpt ?? '')} ${folded}`;
      if (!all(hay)) return null;
      // Başlıkta geçen en üstte, sonra etikette geçen, sonra metinde geçen.
      const score = (all(title) ? 100 : 0) + terms.filter((t) => title.includes(t)).length * 10 + terms.filter((t) => tags.includes(t)).length * 5;
      return { row, snippet: all(title) && row.tr.excerpt ? row.tr.excerpt : snippet(body, terms), score };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.score - a.score || b.row.post.publishedAt!.getTime() - a.row.post.publishedAt!.getTime());

  const media = listMedia('all')
    .map((row) => {
      // Kayıt hangi dilde aranırsa aransın bulunsun: bütün dillerdeki başlık, not ve türler taranır.
      const tx = Object.values(row.item.i18n ?? {});
      const title = fold([row.item.title, ...tx.map((x) => x.title ?? '')].join(' '));
      const creator = fold(row.item.creator ?? '');
      const notes = fold([row.item.note ?? '', ...tx.map((x) => x.note ?? '')].join(' '));
      const tags = fold([...Object.values(row.item.genres ?? {}).flat(), ...(row.item.extras ?? []).map((x) => x.value)].join(' '));
      const hay = `${title} ${creator} ${row.item.year ?? ''} ${notes} ${tags}`;
      if (!all(hay)) return null;
      return { row, score: (all(title) ? 100 : 0) + (all(creator) ? 50 : 0) + (row.item.favorite ? 1 : 0) };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.score - a.score || b.row.item.consumedAt.getTime() - a.row.item.consumedAt.getTime())
    .map((x) => x.row);

  const lists = listLists()
    .map(({ list, count }) => ({ slug: list.slug, title: listTitle(list, locale), intro: listIntro(list, locale) ?? '', count }))
    .filter((l) => all(fold(`${l.title} ${l.intro}`)));
  const tags = listTags(locale).filter((g) => all(fold(g.label)));

  return {
    query, terms,
    posts: posts.slice(0, 30).map(({ row, snippet }) => ({ row, snippet })),
    media: media.slice(0, 60),
    lists: lists.slice(0, 12),
    tags: tags.slice(0, 24),
    total: posts.length + media.length + lists.length + tags.length,
  };
}
