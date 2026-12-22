// Başka sitelerden okunan HTML'in etiketleri (gelen ve giden webmention). Sayfayı yabancılar yazdığı için düzenli ifadeyle
// taranmaz: `/<a\b[^>]*href=…/g` gibi bir kalıp kapanmayan etiketlerle dolu bir sayfada karesel sürede çalışır ve tek
// süreçli sunucuyu dakikalarca kilitler. Burada metin baştan sona bir kez okunur; kapanmayan yorum, etiket ya da tırnakta durulur.

export interface HtmlTag {
  /** Küçük harfle. */
  name: string;
  close: boolean;
  /** Küçük harfli adlarla; değerler sayfada yazıldığı gibidir (`&amp;` çözülmez). */
  attrs: Map<string, string>;
  /** Etiketin metindeki yeri: `<` ve `>` işaretinin sonrası. */
  start: number;
  end: number;
}

// Yapışkan (y) ifadeler yalnızca verilen yerden eşleşir, ileriyi aramaz.
const NAME = /<(\/?)([a-z][^\s/>]*)/iy;
const GAP = /[\s/]*/y;
const SPACE = /\s*/y;
const ATTR = /[^\s/>][^\s/>=]*/y;
const BARE = /[^\s>]*/y;
const take = (re: RegExp, html: string, at: number) => {
  re.lastIndex = at;
  return re.exec(html);
};
/** İçinde etiket aranmayan öğeler. */
const RAW: Record<string, RegExp> = { script: /<\/script/gi, style: /<\/style/gi, textarea: /<\/textarea/gi };

export function* htmlTags(html: string): Generator<HtmlTag> {
  let at = 0;
  while ((at = html.indexOf('<', at)) !== -1) {
    const start = at;
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', start + 2);
      if (end === -1) return;
      at = end + 3;
      continue;
    }
    const head = take(NAME, html, start);
    if (!head) {
      at++;
      continue;
    }
    const name = head[2]!.toLowerCase();
    const attrs = new Map<string, string>();
    at += head[0].length;
    for (;;) {
      at += take(GAP, html, at)![0].length;
      if (at >= html.length) return;
      if (html[at] === '>') break;
      const key = take(ATTR, html, at)![0];
      at += key.length;
      at += take(SPACE, html, at)![0].length;
      let value = '';
      if (html[at] === '=') {
        at++;
        at += take(SPACE, html, at)![0].length;
        const quote = html[at];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, at + 1);
          if (end === -1) return;
          value = html.slice(at + 1, end);
          at = end + 1;
        } else {
          value = take(BARE, html, at)![0];
          at += value.length;
        }
      }
      // Yinelenen öznitelikte ilki geçerlidir (tarayıcılardaki gibi).
      const k = key.toLowerCase();
      if (!attrs.has(k)) attrs.set(k, value);
    }
    at++;
    const close = head[1] === '/';
    yield { name, close, attrs, start, end: at };
    const raw = close ? undefined : Object.hasOwn(RAW, name) ? RAW[name] : undefined;
    if (raw) {
      raw.lastIndex = at;
      const end = raw.exec(html);
      if (!end) return;
      at = end.index;
    }
  }
}
