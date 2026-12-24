// HTML yazı metnini Markdown'a çevirir (WordPress ve Ghost içe aktarma). Yazılarda karşılığı olan etiketler dönüşür;
// karşılığı olmayanların içi metin olarak kalır, betik ve stil atılır.

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°', euro: '€', middot: '·', bull: '•', times: '×', shy: '' };
export const decodeEntities = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

interface Node { tag: string; attrs: Record<string, string>; children: (Node | string)[] }
const VOID = new Set(['br', 'hr', 'img', 'input', 'source', 'meta', 'link', 'wbr', 'col', 'embed', 'track']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr', 'iframe', 'video', 'audio', 'details', 'summary', 'dl', 'dt', 'dd']);
const DROP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'form', 'button']);

function parse(html: string): Node {
  const root: Node = { tag: '', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?|\s|\/)*)>/gi;
  let last = 0;
  const text = (to: number) => { if (to > last) stack.at(-1)!.children.push(decodeEntities(html.slice(last, to))); };
  for (let m = re.exec(html); m; m = re.exec(html)) {
    text(m.index);
    last = re.lastIndex;
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const i = stack.findLastIndex((n) => n.tag === tag);
      if (i > 0) stack.length = i;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[3]!.matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1]!.toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
    // Kapatılmamış <p> ve <li> yenisiyle kapanır.
    const top = stack.at(-1)!;
    if (stack.length > 1 && ((top.tag === 'p' && BLOCK.has(tag)) || (top.tag === 'li' && tag === 'li'))) stack.pop();
    const node: Node = { tag, attrs, children: [] };
    stack.at(-1)!.children.push(node);
    if (!VOID.has(tag)) stack.push(node);
    // Ham metinli etiketlerin içi ayrıştırılmaz.
    if (tag === 'script' || tag === 'style') {
      const close = html.toLowerCase().indexOf(`</${tag}`, last);
      last = re.lastIndex = close < 0 ? html.length : close;
    }
  }
  text(html.length);
  return root;
}

const plain = (n: Node | string): string => (typeof n === 'string' ? n : n.tag === 'br' ? '\n' : n.children.map(plain).join(''));
const find = (n: Node, tag: string): Node | null => {
  for (const c of n.children) {
    if (typeof c === 'string') continue;
    const hit = c.tag === tag ? c : find(c, tag);
    if (hit) return hit;
  }
  return null;
};
const escapeText = (s: string) => s.replace(/([\\`*_[\]])/g, '\\$1').replace(/<(?=[a-z/!])/gi, '\\<');
const link = (url: string) => (/[\s()]/.test(url) ? `<${url}>` : url);
const image = (n: Node, caption = '') => {
  const src = n.attrs['data-src'] || n.attrs.src || '';
  if (!src || src.startsWith('data:')) return '';
  return `![${(n.attrs.alt ?? '').replace(/[[\]\n]/g, ' ').trim()}](${link(src)}${caption ? ` "${caption.replace(/"/g, '”').replace(/\s+/g, ' ').trim()}"` : ''})`;
};
/** Biçim işaretleri sözcüğe bitişik olmalıdır: baştaki ve sondaki boşluk dışarı alınır. */
const wrap = (s: string, mark: string) => {
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : s;
};

function inline(nodes: (Node | string)[]): string {
  return nodes.map((n): string => {
    if (typeof n === 'string') return escapeText(n.replace(/\s+/g, ' '));
    if (DROP.has(n.tag)) return '';
    const inner = () => inline(n.children);
    switch (n.tag) {
      case 'br': return '  \n';
      case 'strong': case 'b': return wrap(inner(), '**');
      case 'em': case 'i': return wrap(inner(), '*');
      case 'del': case 's': case 'strike': return wrap(inner(), '~~');
      case 'code': { const t = plain(n); return t.includes('`') ? `\`\` ${t} \`\`` : t ? `\`${t}\`` : ''; }
      case 'img': return image(n);
      case 'input': return n.attrs.type === 'checkbox' ? ('checked' in n.attrs ? '[x]' : '[ ]') : '';
      case 'a': {
        const href = n.attrs.href ?? '';
        const t = inner();
        if (!href || /^javascript:/i.test(href)) return t;
        // Görseli kendisinin büyük hâline bağlayan sarmalayıcı gereksizdir.
        if (/^\s*!\[[^\n]*\)\s*$/.test(t) && /\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i.test(href)) return t;
        return t.trim() ? `[${t.trim()}](${link(href)})` : '';
      }
      default: return inner();
    }
  }).join('');
}

const tidy = (s: string) => s.replace(/[ \t]+\n/g, (m) => (m.startsWith('  ') ? '  \n' : '\n')).replace(/^\s+|\s+$/g, '');
const indent = (s: string, by: string) => s.split('\n').map((l) => (l ? by + l : l)).join('\n');

function list(n: Node): string {
  let i = Number(n.attrs.start) || 1;
  return n.children.filter((c): c is Node => typeof c !== 'string' && c.tag === 'li').map((li) => {
    const mark = n.tag === 'ol' ? `${i++}. ` : '- ';
    return mark + indent(blocks(li.children, true), ' '.repeat(mark.length)).trimStart();
  }).join('\n');
}

function table(n: Node): string {
  const rows: string[][] = [];
  const walk = (x: Node) => {
    for (const c of x.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'tr') rows.push(c.children.filter((d): d is Node => typeof d !== 'string' && (d.tag === 'td' || d.tag === 'th')).map((d) => inline(d.children).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()));
      else walk(c);
    }
  };
  walk(n);
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return '';
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(rows[0]!), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n');
}

/** Gömülü oynatıcının herkese açık adresi: yazıda kendi satırında duran adres oynatıcıya dönüşür. */
const embedUrl = (src: string) => {
  const s = src.replace(/^\/\//, 'https://');
  const yt = s.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/)?.[1];
  if (yt) return `https://www.youtube.com/watch?v=${yt}`;
  const vimeo = s.match(/player\.vimeo\.com\/video\/(\d+)/)?.[1];
  if (vimeo) return `https://vimeo.com/${vimeo}`;
  return s.replace('open.spotify.com/embed/', 'open.spotify.com/').split('?')[0]!;
};

function blocks(nodes: (Node | string)[], tight = false): string {
  const out: string[] = [];
  let run: (Node | string)[] = [];
  const flush = () => {
    const t = tidy(inline(run));
    if (t) out.push(t);
    run = [];
  };
  for (const n of nodes) {
    if (typeof n === 'string' || !(BLOCK.has(n.tag) || DROP.has(n.tag) || n.children.some((c) => typeof c !== 'string' && BLOCK.has(c.tag)))) {
      run.push(n);
      continue;
    }
    flush();
    if (DROP.has(n.tag)) continue;
    const h = n.tag.match(/^h([1-6])$/);
    let t: string;
    if (h) { const v = tidy(inline(n.children)).replace(/\s*\n\s*/g, ' '); t = v && `${'#'.repeat(Math.max(2, Number(h[1])))} ${v}`; }
    else if (n.tag === 'ul' || n.tag === 'ol') t = list(n);
    else if (n.tag === 'blockquote') t = blocks(n.children).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
    else if (n.tag === 'pre') {
      const code = find(n, 'code');
      const lang = `${code?.attrs.class ?? ''} ${n.attrs.class ?? ''}`.match(/lang(?:uage)?-([\w+#-]+)/)?.[1] ?? '';
      t = `\`\`\`${lang}\n${plain(n).replace(/^\n|\n+$/g, '')}\n\`\`\``;
    } else if (n.tag === 'hr') t = '---';
    else if (n.tag === 'table') t = table(n);
    else if (n.tag === 'iframe' || n.tag === 'video' || n.tag === 'audio') { const src = n.attrs.src || find(n, 'source')?.attrs.src || ''; t = src && embedUrl(src); }
    else if (n.tag === 'figure' && find(n, 'img') && !find(n, 'figure')) { const cap = find(n, 'figcaption'); t = image(find(n, 'img')!, cap ? plain(cap) : ''); }
    else if (n.tag === 'details') {
      const s = n.children.find((c): c is Node => typeof c !== 'string' && c.tag === 'summary');
      const inner = blocks(n.children.filter((c) => c !== s));
      t = [`[!DETAILS] ${s ? tidy(inline(s.children)).replace(/\s*\n\s*/g, ' ') : ''}`.trim(), inner].filter(Boolean).join('\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
    } else t = blocks(n.children);
    if (t && t !== '>') out.push(t);
  }
  flush();
  return out.join(tight && !out.slice(1).some((o) => !/^\s*(?:- |\d+\. )/.test(o)) ? '\n' : '\n\n');
}

export const htmlToMarkdown = (html: string) => blocks(parse(html).children).replace(/\n{3,}/g, '\n\n').trim();
