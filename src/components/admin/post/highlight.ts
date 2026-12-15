// Yazı alanının arkasındaki Markdown görünümü için parçalayıcı. Metin alanı olduğu gibi kalır (geri alma,
// yazım denetimi, kısayollar tarayıcınındır); arkasına aynı metin renklendirilmiş olarak çizilir.
// Bu yüzden parçalar yalnızca renk, kalınlık izlenimi (çizgi) ve zemin değiştirir: yazı tipi, boyut ya da
// boşluk değişirse satırlar kayar ve imleç yazının üstüne denk gelmez. Parçaların metni birleşince
// girdinin kendisini verir (testte denetlenir).

import { splitWords } from '../../../lib/words';
export type Kind = 'mark' | 'heading' | 'strong' | 'strike' | 'quote' | 'code' | 'codeblock' | 'link' | 'url' | 'list' | 'long';
export interface Token { text: string; kinds: Kind[] }

const push = (out: Token[], text: string, kinds: Kind[]) => {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kinds.join() === kinds.join()) last.text += text;
  else out.push({ text, kinds });
};

// Satır içi: kod, görsel, bağlantı, dipnot, kalın, üstü çizili, çıplak adres (sırası önemli).
const INLINE = /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\n]*\))|(\[)([^\]\n]+)(\]\([^)\n]*\))|(\[\^[^\]\n]+\])|(\*\*|__)(?=\S)(.+?)(?<=\S)\7|(~~)(?=\S)(.+?)(?<=\S)~~|(https?:\/\/[^\s<>)]+)/g;

function inline(out: Token[], text: string, base: Kind[]) {
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    push(out, text.slice(at, m.index), base);
    if (m[1]) {
      push(out, '`', [...base, 'mark']);
      push(out, m[1].slice(1, -1), [...base, 'code']);
      push(out, '`', [...base, 'mark']);
    } else if (m[2]) push(out, m[2], [...base, 'url']);
    else if (m[3]) {
      push(out, m[3], [...base, 'mark']);
      push(out, m[4]!, [...base, 'link']);
      push(out, m[5]!, [...base, 'url']);
    } else if (m[6]) push(out, m[6], [...base, 'link']);
    else if (m[7]) {
      push(out, m[7], [...base, 'mark']);
      push(out, m[8]!, [...base, 'strong']);
      push(out, m[7], [...base, 'mark']);
    } else if (m[9]) {
      push(out, '~~', [...base, 'mark']);
      push(out, m[10]!, [...base, 'strike']);
      push(out, '~~', [...base, 'mark']);
    } else if (m[11]) push(out, m[11], [...base, 'link']);
    at = m.index + m[0].length;
  }
  push(out, text.slice(at), base);
}

/** Markdown metnini renklendirilecek parçalara böler. `long` verilirse o kadar kelimeden uzun cümleler de işaretlenir. */
export function highlight(src: string, opts: { long?: number } = {}): Token[] {
  const tokens = base(src);
  return opts.long ? withRanges(tokens, longSentences(src, opts.long), 'long') : tokens;
}

function base(src: string): Token[] {
  const out: Token[] = [];
  let fence: string | null = null;
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const nl = i < lines.length - 1 ? '\n' : '';
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1]!.startsWith(fence)) {
        fence = null;
        push(out, line, ['mark']);
      } else push(out, line, ['codeblock']);
      return push(out, nl, []);
    }
    if (f) {
      fence = f[1]!;
      push(out, line, ['mark']);
      return push(out, nl, []);
    }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,6}[ \t]+)(.*)$/.exec(line))) {
      push(out, m[1]!, ['heading', 'mark']);
      inline(out, m[2]!, ['heading']);
    } else if (/^\s{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/.test(line)) {
      push(out, line, ['mark']);
    } else if ((m = /^(\s*(?:>[ \t]?)+)(\[![A-Za-zÇĞİÖŞÜçğıöşü]+\][+-]?)?(.*)$/.exec(line))) {
      push(out, m[1]!, ['mark']);
      push(out, m[2] ?? '', ['mark']);
      inline(out, m[3]!, ['quote']);
    } else if ((m = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t])?(.*)$/.exec(line))) {
      push(out, m[1]!, []);
      push(out, m[2]!, ['list']);
      push(out, m[3]!, []);
      push(out, m[4] ?? '', ['mark']);
      inline(out, m[5]!, []);
    } else if (/^\s*\|/.test(line)) {
      // Tablo satırı: ayraçlar soluk, hücreler olağan.
      for (const part of line.split(/(\|)/)) part === '|' ? push(out, part, ['mark']) : /^[\s:-]+$/.test(part) && part.includes('-') ? push(out, part, ['mark']) : inline(out, part, []);
    } else {
      inline(out, line, []);
    }
    push(out, nl, []);
  });
  return out;
}

/** Uzun cümlelerin metindeki aralıkları [başlangıç, bitiş): düz paragraf, liste ve alıntı satırlarında, `limit` kelimeden
 *  uzun cümleler. Başlık, kod, tablo, görsel, tek başına adres ve dipnot tanımı satırları sayılmaz. Her satır ayrı
 *  bir paragraf gibi ele alınır; bağlantı adresleri kelime sayılmaz. Ölçü SEO analizindeki okunabilirlik denetimiyle aynıdır. */
export function longSentences(src: string, limit: number): [number, number][] {
  const out: [number, number][] = [];
  let fence: string | null = null;
  let at = 0;
  for (const line of src.split('\n')) {
    const start = at;
    at += line.length + 1;
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1]!.startsWith(fence)) fence = null;
      continue;
    }
    if (f) {
      fence = f[1]!;
      continue;
    }
    if (!line.trim() || /^\s*(#{1,6}[ \t]|\||!\[|<|\[\^[^\]]+\]:)|^\s*https?:\/\/\S+\s*$/.test(line)) continue;
    // Satır başındaki alıntı, not kutusu ve liste işaretleri cümleye dahil değildir.
    const lead = /^\s*(?:>[ \t]?)*(?:\[![^\]]+\][+-]?)?\s*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?/.exec(line)![0].length;
    const text = line.slice(lead);
    const ends = [...text.matchAll(/(?:[.!?…]+["'”’)\]*_]*(?=\s|$)|[。！？]+[」』）]*)/g)].map((m) => m.index! + m[0].length);
    if (!ends.length || ends[ends.length - 1]! < text.length) ends.push(text.length);
    let from = 0;
    for (const end of ends) {
      const seg = text.slice(from, end);
      const words = seg.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '').trim();
      const count = splitWords(words).filter((w) => /\p{L}/u.test(w)).length;
      const skip = seg.length - seg.trimStart().length;
      if (count > limit) out.push([start + lead + from + skip, start + lead + end]);
      from = end;
    }
  }
  return out;
}

/** Parçaları verilen aralıklarda böler ve o kısımlara `kind` ekler (metin aynı kalır). */
function withRanges(tokens: Token[], ranges: [number, number][], kind: Kind): Token[] {
  if (!ranges.length) return tokens;
  const out: Token[] = [];
  let pos = 0;
  let r = 0;
  for (const t of tokens) {
    let text = t.text;
    let p = pos;
    pos += t.text.length;
    while (text) {
      while (r < ranges.length && ranges[r]![1] <= p) r++;
      const range = ranges[r];
      if (!range || range[0] >= p + text.length) {
        push(out, text, t.kinds);
        break;
      }
      const n = range[0] > p ? range[0] - p : Math.min(range[1], p + text.length) - p;
      push(out, text.slice(0, n), range[0] > p ? t.kinds : [...t.kinds, kind]);
      text = text.slice(n);
      p += n;
    }
  }
  return out;
}
