// Satır içi Markdown'ı parçalara ayırır (tablo hücrelerinin görünümü) ve uzun cümleleri bulur (yazım denetimi).
// Parçaların metni birleşince girdinin kendisini verir (testte denetlenir).
import { splitWords } from '../../../lib/words';
export type Kind = 'mark' | 'strong' | 'strike' | 'code' | 'link' | 'url';
export interface Token { text: string; kinds: Kind[] }

const push = (out: Token[], text: string, kinds: Kind[]) => {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kinds.join() === kinds.join()) last.text += text;
  else out.push({ text, kinds });
};

// Satır içi: kod, görsel, bağlantı, dipnot, kalın, üstü çizili, çıplak adres (sırası önemli).
const INLINE = /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\n]*\))|(\[)([^\]\n]+)(\]\([^)\n]*\))|(\[\^[^\]\n]+\])|(\*\*|__)(?=\S)(.+?)(?<=\S)\7|(~~)(?=\S)(.+?)(?<=\S)~~|(https?:\/\/[^\s<>)]+)/g;

export function inline(out: Token[], text: string, base: Kind[]) {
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
