/** Yazarken işaretlenen yazım bulguları: uzun cümle, yinelenen kelime, çok uzun paragraf ve kırık bağlantı. */
import { splitWords } from '../../../lib/words';
import { splitBlocks } from './blocks';
import { longSentences } from './highlight';

export type FindingKind = 'long' | 'repeat' | 'paragraph' | 'link';
export interface Finding { kind: FindingKind; from: number; to: number }

export const LONG_PARAGRAPH = 150;
/** Bir kelime bu kadar kelimelik aralıkta üç kez geçerse yinelenmiş sayılır. */
const NEAR = 60;

// Çok geçmesi olağan kelimeler (uzun olanlar; beş harften kısalar zaten sayılmaz).
const COMMON = new Set(
  ('about after again because before being between could every first should their there these thing things think those through under where which while would other '
  + 'olarak olduğu oldukça sonra kadar değil çünkü ancak birlikte bunun bunu şekilde üzerinde içinde daha gibi').split(' '),
);
/** Türkçede ikileme olağandır (yavaş yavaş, tek tek); art arda yinelenmesi hata olan kelimeler yalnızca bunlardır. */
const TR_DOUBLE = new Set('ve veya ya ile ama fakat ancak çünkü ki da de bu şu o bir her çok daha en gibi için kadar olarak olan değil mi mı ne'.split(' ').filter((w) => !['bir', 'çok', 'ne', 'ya', 'şu', 'için'].includes(w)));
const EN_DOUBLE_OK = new Set(['had', 'that', 'very', 'so', 'no', 'bye']);

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;

/** Metnin okunan kısmı aynı uzunlukta kalacak biçimde: kod, adres ve HTML boşlukla örtülür (konumlar kaymaz). */
export function prose(src: string) {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  let out = src;
  for (const b of splitBlocks(src)) if (['code', 'table', 'image', 'button', 'html', 'uploading'].includes(b.kind)) out = out.slice(0, b.start) + blank(out.slice(b.start, b.end)) + out.slice(b.end);
  return out.replace(/`[^`\n]*`|!\[[^\]\n]*\]\([^)\n]*\)|\]\([^)\n]*\)|https?:\/\/\S+|<[^>\n]+>|\[\^[^\]\n]+\]/g, blank);
}

export function repeatedWords(src: string, locale: string): Finding[] {
  const out: Finding[] = [];
  const text = prose(src);
  const tr = locale.startsWith('tr');
  for (const b of splitBlocks(src)) {
    if (!['p', 'quote', 'note', 'tip', 'warning', 'details', 'ul', 'ol', 'task'].includes(b.kind)) continue;
    const words = [...text.slice(b.start, b.end).matchAll(WORD)].map((m) => ({ from: b.start + m.index, to: b.start + m.index + m[0].length, key: m[0].toLocaleLowerCase(locale) }));
    const marked = new Set<number>();
    words.forEach((w, i) => {
      const prev = words[i - 1];
      if (prev?.key !== w.key || !/^[ \t]+$|^[ \t]*\n[ \t]*$/.test(text.slice(prev.to, w.from)) || /^\d+$/.test(w.key)) return;
      if (tr ? TR_DOUBLE.has(w.key) : !EN_DOUBLE_OK.has(w.key)) {
        out.push({ kind: 'repeat', from: prev.from, to: w.to });
        marked.add(i - 1).add(i);
      }
    });
    const seen = new Map<string, number[]>();
    words.forEach((w, i) => {
      if (w.key.length < 5 || COMMON.has(w.key) || marked.has(i)) return;
      seen.set(w.key, [...(seen.get(w.key) ?? []), i]);
    });
    for (const at of seen.values()) {
      const close = at.filter((_, k) => [k - 2, k - 1, k].some((s) => s >= 0 && at[s + 2] !== undefined && at[s + 2]! - at[s]! <= NEAR));
      for (const i of close) out.push({ kind: 'repeat', from: words[i]!.from, to: words[i]!.to });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

export const longParagraphs = (src: string): Finding[] =>
  splitBlocks(src).filter((b) => b.kind === 'p' && splitWords(src.slice(b.start, b.end)).length > LONG_PARAGRAPH).map((b) => ({ kind: 'paragraph', from: b.start, to: b.end }));

/** Kırık bağlantıların metindeki yerleri. `paths` sunucunun bulamadığı site içi adreslerdir. */
export function brokenLinks(src: string, paths: string[], origin = ''): Finding[] {
  const out: Finding[] = [];
  for (const m of src.matchAll(/(?<!!)\[[^\]\n]*\]?\]\(\s*<?([^)\s>]+)[^)\n]*\)|^[ \t]*(https?:\/\/\S+)[ \t]*$/gm)) {
    const url = m[1] ?? m[2]!;
    const path = (origin && url.startsWith(origin) ? url.slice(origin.length) : url).split(/[?#]/)[0]!.replace(/(.)\/+$/, '$1');
    if (paths.includes(path)) out.push({ kind: 'link', from: m.index, to: m.index + m[0].length });
  }
  return out;
}

export const findings = (src: string, locale: string, sentence: number): Finding[] => [
  ...longSentences(src, sentence).map(([from, to]): Finding => ({ kind: 'long', from, to })),
  ...repeatedWords(src, locale),
  ...longParagraphs(src),
];
