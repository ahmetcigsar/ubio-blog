// Yazı alanının arkasındaki Markdown görünümü için parçalayıcı. Metin alanı olduğu gibi kalır (geri alma,
// yazım denetimi, kısayollar tarayıcınındır); arkasına aynı metin renklendirilmiş olarak çizilir.
// Bu yüzden parçalar yalnızca renk, kalınlık izlenimi (çizgi) ve zemin değiştirir: yazı tipi, boyut ya da
// boşluk değişirse satırlar kayar ve imleç yazının üstüne denk gelmez. Parçaların metni birleşince
// girdinin kendisini verir (testte denetlenir).

export type Kind = 'mark' | 'heading' | 'strong' | 'strike' | 'quote' | 'code' | 'codeblock' | 'link' | 'url' | 'list';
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

/** Markdown metnini renklendirilecek parçalara böler. */
export function highlight(src: string): Token[] {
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
