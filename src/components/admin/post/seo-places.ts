/** SEO denetiminin metinde baktığı yerler: bulguya basınca düzenleyici oraya gider, yeniden basınca sıradakine. */
import { foldText } from '../../../lib/seo-analysis';
import { splitWords } from '../../../lib/words';
import { IMAGE, splitBlocks } from './blocks';
import { longSentences } from './highlight';
import { longParagraphs, prose } from './quality';

export type Place = [from: number, to: number];

/** Dönen dizi boşsa gidilecek yer yoktur; 'title' yazının başlık alanıdır. */
export function placesOf(check: string, src: string, keyword: string, locale: string, sentence: number): Place[] | 'title' {
  const blocks = splitBlocks(src);
  const of = (...kinds: string[]): Place[] => blocks.filter((b) => kinds.includes(b.kind)).map((b) => [b.start, b.end]);
  const intro = () => of('p').slice(0, 1);
  switch (check) {
    case 'kw-title': case 'kw-title-start': case 'title-length': case 'title-number': return 'title';
    case 'sentences': return longSentences(src, sentence);
    case 'atesman': return longSentences(src, sentence).sort((a, b) => splitWords(src.slice(...b)).length - splitWords(src.slice(...a)).length);
    case 'paragraphs': return longParagraphs(src).map((f) => [f.from, f.to]);
    case 'kw-headings': case 'geo-questions': return of('h2', 'h3');
    case 'kw-start': case 'geo-intro': return intro();
    case 'kw-alt': return blocks.filter((b) => b.kind === 'image').flatMap((b) => [...src.slice(b.start, b.end).matchAll(IMAGE)].map((m): Place => [b.start + m.index, b.start + m.index + m[0].length]));
    case 'density': {
      const kw = foldText(keyword.split(',')[0] ?? '', locale);
      // Katlama harf sayısını değiştirmediği sürece konumlar özgün metindekiyle aynıdır.
      const text = prose(src).toLocaleLowerCase(locale);
      if (!kw || text.length !== src.length) return [];
      const out: Place[] = [];
      for (let i = text.indexOf(kw); i >= 0; i = text.indexOf(kw, i + kw.length)) out.push([i, i + kw.length]);
      return out;
    }
    default: return [];
  }
}
