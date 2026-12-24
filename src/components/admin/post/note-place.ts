/** Taslak notundaki alıntının Markdown metnindeki yeri. Alıntı sitede okunan metinden seçilir: işaretler, bağlantı
 *  adresleri ve satır sonları onda yoktur; aranırken metinde de atlanır. */
export function findQuote(src: string, quote: string): [number, number] | null {
  const text: string[] = [];
  const at: number[] = [];
  const put = (ch: string, i: number) => {
    if (/\s/.test(ch)) {
      if (text.at(-1) === ' ') return;
      ch = ' ';
    }
    text.push(ch);
    at.push(i);
  };
  // Satır başındaki işaretler ve satır içi işaretler okunan metinde görünmez.
  const skip = /^(?:[ \t]*(?:>[ \t]?)*(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)?(?:\[![^\]\n]+\][ \t]*)?)/;
  let i = 0;
  while (i < src.length) {
    if (i === 0 || src[i - 1] === '\n') {
      const m = skip.exec(src.slice(i, i + 200))![0];
      if (m) {
        i += m.length;
        continue;
      }
    }
    const rest = src.slice(i, i + 600);
    const jump = /^(?:!\[[^\]\n]*\]\([^)\n]*\)|\]\([^)\n]*\)|\[\^[^\]\n]+\]|\*\*|~~|`+|[*_[\]|])/.exec(rest)?.[0].length ?? 0;
    if (jump) {
      i += jump;
      continue;
    }
    put(src[i]!, i);
    i++;
  }
  const hay = text.join('');
  const flat = quote.replace(/[*_`~[\]|]/g, '').replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  // Metin sonradan değişmiş olabilir: bütünü bulunamazsa alıntının başı, sonra sonu aranır.
  for (const part of [flat, flat.slice(0, 60).trim(), flat.slice(0, 25).trim(), flat.slice(-25).trim()]) {
    if (part.length < 3) continue;
    const k = hay.indexOf(part);
    if (k >= 0) return [at[k]!, at[k + part.length - 1]! + 1];
  }
  return null;
}
