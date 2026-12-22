// Ziyaretçi araması: yazılar, panelden eklenen sayfalar ve etiketler. Kişisel bir site için veri küçük olduğundan arama bellekte yapılır;
// böylece Türkçe harfler (ı/İ, ş, ğ…) büyük-küçük ve aksan farkı gözetilmeden eşleşir.
import type { Locale } from '../i18n';
import { path } from '../i18n';
import { listPosts, listTags, type PostRow } from './content';
import { downloadDescription, downloadTitle, listingOn, publicListing } from './downloads';
import { plainExcerpt } from './markdown';
import { activePages, pageBody, pageListed, pagePath } from './pages';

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
  /** Panelden eklenen sayfalar; parolalı ve yayında olmayanlar aramada çıkmaz. */
  pages: { title: string; path: string; snippet: string }[];
  /** İndirilenler sayfasında listelenen dosyalar ve koleksiyonlar. */
  downloads: { href: string; title: string; text: string }[];
  /** Adıyla eşleşen etiketler. */
  tags: { slug: string; label: string; count: number }[];
  /** Gösterilenlerle sınırlı olmayan toplam eşleşme sayısı. */
  total: number;
};

// Yazı gövdesinin düz metni (Markdown → HTML → metin) pahalıdır; her aramada bütün yazılar için yeniden
// üretilmesin diye yazı değişene kadar saklanır. Yoksa peş peşe aramalar sunucuyu kilitleyebilir.
const plainCache = new Map<string, { stamp: number; body: string; folded: string }>();
const plainBody = (row: PostRow, locale: Locale) => plainText(`${row.post.id}:${locale}`, row.post.updatedAt, () => row.tr.body);
function plainText(key: string, updatedAt: Date, source: () => string) {
  const stamp = updatedAt.getTime();
  const hit = plainCache.get(key);
  if (hit && hit.stamp === stamp) return hit;
  const body = plainExcerpt(source(), 1_000_000);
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
  if (!terms.length) return { query, terms, posts: [], pages: [], downloads: [], tags: [], total: 0 };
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

  // Liste sayfası yayında değilse dosyalar yalnızca kendi bağlantılarıyla açılır: aramada da çıkmaz. Açık bir
  // koleksiyondaki dosya, koleksiyonu bulur.
  const listing = listingOn() ? publicListing() : null;
  const downloads = [
    ...(listing?.collections ?? []).map(({ collection, titles }) => ({ row: collection, more: titles.map((f) => downloadTitle(f, locale)).join(' ') })),
    ...(listing?.files ?? []).map(({ file, version }) => ({ row: file, more: version.fileName })),
  ].flatMap(({ row, more }) => {
    const title = downloadTitle(row, locale);
    const text = plainExcerpt(downloadDescription(row, locale), 180);
    return all(fold(`${title} ${text} ${more}`)) ? [{ href: path(locale, 'downloads', row.slug), title, text }] : [];
  });
  const pages = activePages()
    .flatMap((p) => {
      const text = pageListed(p) ? p.texts.find((x) => x.locale === locale) : null;
      if (!text) return [];
      const title = fold(text.title);
      const { body, folded } = plainText(`p${p.id}:${locale}`, p.updatedAt, () => pageBody(p.id, locale));
      if (!all(`${title} ${fold(text.excerpt ?? '')} ${folded}`)) return [];
      return [{ title: text.title, path: pagePath(p, locale), snippet: all(title) && text.excerpt ? text.excerpt : snippet(body, terms), score: (all(title) ? 100 : 0) + terms.filter((t) => title.includes(t)).length * 10 }];
    })
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, locale));

  const tags = listTags(locale).filter((g) => all(fold(g.label)));

  return {
    query, terms,
    posts: posts.slice(0, 30).map(({ row, snippet }) => ({ row, snippet })),
    pages: pages.slice(0, 12).map(({ score: _, ...p }) => p),
    downloads: downloads.slice(0, 20),
    tags: tags.slice(0, 24),
    total: posts.length + pages.length + downloads.length + tags.length,
  };
}
