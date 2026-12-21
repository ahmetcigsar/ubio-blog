import { countWords } from '../../../lib/words';
/**
 * Markdown alanının yazma yardımcıları: akıllı listeler, girinti, yapıştırma dönüşümleri ve imleç konumu.
 * Saf işlevler (metin + seçim → değişiklik) test edilebilsin diye textarea'dan ayrıdır.
 */

/** Metnin [start, end) aralığı `text` ile değişir; ardından imleç `cursor`a gelir. */
export interface Edit { start: number; end: number; text: string; cursor: number }

const LIST = /^(\s*)([-*+]|(\d+)([.)]))(\s+)/;
const QUOTE = /^(\s*(?:>\s?)+)/;

const lineBounds = (value: string, s: number, e = s) => {
  const start = value.lastIndexOf('\n', s - 1) + 1;
  const nl = value.indexOf('\n', e);
  return { start, end: nl === -1 ? value.length : nl };
};

/** Enter: liste ya da alıntı satırında yeni satırı aynı işaretle başlatır; boş maddede listeyi bitirir. */
export function smartEnter(value: string, s: number, e: number): Edit | null {
  if (s !== e) return null;
  const { start, end } = lineBounds(value, s);
  const line = value.slice(start, end);
  const list = line.match(LIST);
  if (list) {
    const marker = list[0];
    if (s - start < marker.length) return null;
    // İşaretten sonrası boşsa: madde silinir, liste biter.
    if (!line.slice(marker.length).trim()) return { start, end, text: '', cursor: start };
    const [, indent, bullet, num, sep] = list;
    const next = num ? `${Number(num) + 1}${sep}` : bullet;
    const text = `\n${indent}${next} `;
    return { start: s, end: s, text, cursor: s + text.length };
  }
  const quote = line.match(QUOTE);
  if (quote) {
    const marker = quote[1]!;
    if (s - start < marker.length) return null;
    if (!line.slice(marker.length).trim()) return { start, end, text: '', cursor: start };
    const text = `\n${marker.trimEnd()} `;
    return { start: s, end: s, text, cursor: s + text.length };
  }
  return null;
}

/** Tab / ⇧Tab: seçimin dokunduğu liste satırlarını içeri ya da dışarı alır. Liste dışında null (odak gezinmesi bozulmasın). */
export function indentList(value: string, s: number, e: number, outdent: boolean): Edit | null {
  const { start, end } = lineBounds(value, s, e > s && value[e - 1] === '\n' ? e - 1 : e);
  const lines = value.slice(start, end).split('\n');
  if (!lines.every((l) => LIST.test(l) || !l.trim())) return null;
  let first = 0;
  const next = lines.map((l, i) => {
    if (!l.trim()) return l;
    // Alt madde, üst maddenin metninin başladığı yere kadar girintilenir: "- " için 2, "1. " için 3 boşluk.
    const width = l.match(LIST)![3] ? 3 : 2;
    if (outdent) {
      const cut = Math.min(width, l.match(/^ */)![0].length);
      if (i === 0) first = -cut;
      return l.slice(cut);
    }
    if (i === 0) first = width;
    return ' '.repeat(width) + l;
  });
  const text = next.join('\n');
  if (text === lines.join('\n')) return null;
  return { start, end, text, cursor: lines.length === 1 ? Math.max(start, s + first) : start + text.length };
}

const URL_ONLY = /^(https?:\/\/|mailto:)\S+$/i;
/** Seçili metnin üstüne adres yapıştırılınca bağlantı olur: [seçim](adres). */
export function linkOnPaste(value: string, s: number, e: number, pasted: string): Edit | null {
  const url = pasted.trim();
  const sel = value.slice(s, e);
  if (s === e || !URL_ONLY.test(url) || sel.includes('\n') || URL_ONLY.test(sel.trim())) return null;
  const text = `[${sel}](${url})`;
  return { start: s, end: e, text, cursor: s + text.length };
}

/** Sıradaki dipnot numarası: metindeki en büyük sayısal [^n] + 1. */
export function nextFootnote(value: string) {
  let n = 0;
  for (const m of value.matchAll(/\[\^(\d+)\]/g)) n = Math.max(n, Number(m[1]));
  return n + 1;
}

/** Metindeki ara başlıklar (kod blokları dışında): anahat ve "başlığa git" için. */
export function outline(value: string): { level: 2 | 3; text: string; offset: number }[] {
  const out: { level: 2 | 3; text: string; offset: number }[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const line of value.split('\n')) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/)?.[1]?.[0];
    if (f && (!fence || f === fence)) fence = fence ? null : f;
    else if (!fence) {
      const h = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
      if (h) out.push({ level: h[1]!.length === 3 ? 3 : 2, text: h[2]!.replace(/[*_`~]/g, ''), offset });
    }
    offset += line.length + 1;
  }
  return out;
}

/** Yazı istatistikleri (Gutenberg'in "Ayrıntılar" bilgisi gibi). */
export function stats(value: string) {
  const text = value.trim();
  return {
    words: countWords(text),
    characters: value.replace(/\s/g, '').length,
    paragraphs: text ? text.split(/\n\s*\n/).filter((p) => p.trim() && !/^\s*(#|```|~~~|\||---)/.test(p)).length : 0,
    headings: outline(value).length,
    images: (value.match(/!\[[^\]]*\]\([^)]+\)/g) ?? []).length,
    links: (value.match(/(?<!!)\[[^\]]+\]\([^)]+\)/g) ?? []).length,
  };
}

// --- Zengin metin → Markdown ---
// Google Docs, Notion, web sayfası ya da Word'den yapıştırılan HTML'deki başlık, kalın, bağlantı, liste,
// alıntı, tablo ve kod korunur. Eğik yazı sitenin tasarımında kullanılmadığından düz metne iner.

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'FIGURE', 'MAIN', 'ASIDE']);
const BLOCK_SELECTOR = [...BLOCK].map((t) => t.toLowerCase()).join(',');
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'BUTTON', 'INPUT']);
/** Bu etiketlerden biri yoksa HTML biçim taşımıyordur (ör. kod düzenleyicinin satır satır div'leri): düz metin yapıştırılır. */
const RICH = /<(a\s|strong|b[\s>]|h[1-6]|ul|ol|li|blockquote|table|img|em|del|s>|strike)/i;

export const isRichHtml = (html: string) => RICH.test(html);
/** Yapıştırılan HTML'de eğik yazı var mı: düz metne indiği yazara bir kez söylenir (yoksa sessizce kaybolurdu). */
export const hasItalic = (html: string) => /<(em|i|cite|var|dfn)[\s>]|font-style:\s*italic/i.test(html);

const escapeText = (s: string) => s.replace(/([*`\\])/g, '\\$1');
const bold = (el: HTMLElement) => {
  const w = el.style?.fontWeight;
  if (el.tagName === 'B' || el.tagName === 'STRONG') return w !== 'normal' && w !== '400';
  return w === 'bold' || Number(w) >= 600;
};
const strike = (el: HTMLElement) => ['DEL', 'S', 'STRIKE'].includes(el.tagName) || /line-through/.test(el.style?.textDecoration ?? '');
const safeHref = (href: string | null) => (href && /^(https?:|mailto:|\/|#)/i.test(href) ? href.replace(/\s/g, '%20').replace(/\)/g, '%29') : null);

function inline(node: Node): string {
  if (node.nodeType === 3) return escapeText((node.textContent ?? '').replace(/\s+/g, ' '));
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  if (SKIP.has(el.tagName)) return '';
  if (el.tagName === 'BR') return '  \n';
  if (el.tagName === 'IMG') {
    const src = safeHref(el.getAttribute('src'));
    return src && !src.startsWith('data:') ? `![${(el.getAttribute('alt') ?? '').replace(/[[\]]/g, '')}](${src})` : '';
  }
  const inner = [...el.childNodes].map(inline).join('');
  if (el.tagName === 'CODE') return inner.trim() ? `\`${(el.textContent ?? '').replace(/`/g, '')}\`` : '';
  if (el.tagName === 'A') {
    const href = safeHref(el.getAttribute('href'));
    const label = inner.trim();
    return href && label ? `[${label.replace(/[[\]]/g, '')}](${href})` : inner;
  }
  // Boşluk işaretin dışında kalır: "** kalın **" Markdown'da kalın olmaz.
  const wrap = (mark: string) => {
    const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
  };
  if (strike(el)) return wrap('~~');
  if (bold(el) && !/^\*\*[\s\S]*\*\*$/.test(inner.trim())) return wrap('**');
  return inner;
}

const clean = (s: string) => s.replace(/[ \t]+\n/g, (m) => (m.startsWith('  ') ? '  \n' : '\n')).replace(/\n{3,}/g, '\n\n').trim();

function list(el: HTMLElement, depth: number): string {
  const ordered = el.tagName === 'OL';
  let n = Number(el.getAttribute('start')) || 1;
  const items: string[] = [];
  for (const li of el.children) {
    if (li.tagName !== 'LI') continue;
    const marker = ordered ? `${n++}. ` : '- ';
    const pad = ' '.repeat(marker.length);
    const parts: string[] = [];
    const nested: string[] = [];
    for (const c of li.childNodes) {
      if (c.nodeType === 1 && ['UL', 'OL'].includes((c as HTMLElement).tagName)) nested.push(list(c as HTMLElement, depth + 1));
      else parts.push(c.nodeType === 1 && BLOCK.has((c as HTMLElement).tagName) ? blocks(c).replace(/\n\n/g, ' ') : inline(c));
    }
    const text = clean(parts.join('')).replace(/\n/g, `\n${pad}`);
    items.push(`${marker}${text}${nested.length ? `\n${nested.map((x) => x.replace(/^/gm, pad)).join('\n')}` : ''}`);
  }
  return items.join('\n');
}

function table(el: HTMLElement): string {
  const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => clean(inline(c)).replace(/\n/g, ' ').replace(/\|/g, '\\|')));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')];
  const [head, ...body] = rows;
  return [pad(head!), Array(width).fill('---'), ...body.map(pad)].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

function blocks(node: Node): string {
  const out: string[] = [];
  let run = '';
  const flush = () => {
    if (run.trim()) out.push(clean(run));
    run = '';
  };
  for (const c of node.childNodes) {
    // Satır içi bir öğe blok taşıyorsa (Google Docs her şeyi <b id="docs-internal-guid…"> içine koyar) kap gibi işlenir.
    if (c.nodeType === 1 && !BLOCK.has((c as HTMLElement).tagName) && (c as HTMLElement).querySelector(BLOCK_SELECTOR)) {
      flush();
      const inner = blocks(c);
      if (inner) out.push(inner);
      continue;
    }
    if (c.nodeType !== 1 || !BLOCK.has((c as HTMLElement).tagName)) {
      run += inline(c);
      continue;
    }
    flush();
    const el = c as HTMLElement;
    const t = el.tagName;
    if (/^H[1-6]$/.test(t)) {
      const text = clean(inline(el)).replace(/\n/g, ' ').replace(/^\*\*(.*)\*\*$/, '$1');
      if (text) out.push(`${Number(t[1]) <= 2 ? '##' : '###'} ${text}`);
    } else if (t === 'UL' || t === 'OL') out.push(list(el, 0));
    else if (t === 'BLOCKQUOTE') {
      const inner = blocks(el);
      if (inner) out.push(inner.replace(/^/gm, '> '));
    } else if (t === 'PRE') out.push(`\`\`\`\n${(el.textContent ?? '').replace(/\n$/, '')}\n\`\`\``);
    else if (t === 'TABLE') out.push(table(el));
    else if (t === 'HR') out.push('---');
    else {
      const inner = blocks(el);
      if (inner) out.push(inner);
    }
  }
  flush();
  return out.filter(Boolean).join('\n\n');
}

/** Panodaki HTML'i Markdown'a çevirir (tarayıcıda; DOMParser gerekir). */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return blocks(doc.body).replace(/ /g, ' ').trim();
}

// --- İmleç konumu ---
const MIRROR = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStretch', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize', 'direction'] as const;

/** Textarea'da bir karakterin sayfadaki konumu (açılır menüyü imlecin altına koymak ve kaydırmak için). */
export function caretRect(el: HTMLTextAreaElement, pos: number): { top: number; left: number; height: number } {
  const style = getComputedStyle(el);
  const div = document.createElement('div');
  for (const p of MIRROR) div.style[p] = style[p];
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0', left: '-9999px' });
  div.textContent = el.value.slice(0, pos);
  const span = document.createElement('span');
  span.textContent = el.value.slice(pos, pos + 1) || '.';
  div.append(span);
  document.body.append(div);
  const box = el.getBoundingClientRect();
  const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
  const r = { top: box.top + window.scrollY + span.offsetTop - el.scrollTop, left: box.left + window.scrollX + span.offsetLeft - el.scrollLeft, height: lh };
  div.remove();
  return r;
}

/** İmleç ekranın dışındaysa (ya da `center` ile her zaman) görünür yere kaydırır. */
export function revealCaret(el: HTMLTextAreaElement, pos: number, center = false) {
  const r = caretRect(el, pos);
  const top = r.top - window.scrollY;
  const margin = 120;
  if (center) window.scrollTo({ top: r.top - window.innerHeight / 2 });
  else if (top < margin || top > window.innerHeight - margin) window.scrollTo({ top: r.top - window.innerHeight / 3, behavior: 'smooth' });
}

// --- Markdown dosyası içe aktarma ---
/** Baştaki YAML önbilgisini (--- … ---) basitçe okur: title, description/excerpt, tags, date, slug, series.
 *  Tam bir YAML ayrıştırıcısı değildir; tek satırlık değerler ve [a, b] ya da "- a" biçimli listeler. */
export function parseFrontmatter(src: string): { data: Record<string, string | string[]>; body: string } {
  const text = src.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { data: {}, body: text };
  const data: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  // Çift tırnakta \" ve \\, tek tırnakta '' kaçışları çözülür.
  const unquote = (v: string) => v.trim().replace(/^"([\s\S]*)"$/, (_, x: string) => x.replace(/\\(["\\])/g, '$1')).replace(/^'([\s\S]*)'$/, (_, x: string) => x.replace(/''/g, "'"));
  for (const line of m[1]!.split('\n')) {
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1]!));
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    const raw = kv[2]!.trim();
    if (!raw) {
      data[key] = [];
      listKey = key;
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      data[key] = (raw.slice(1, -1).match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)/g) ?? []).map(unquote).filter(Boolean);
      listKey = null;
    } else {
      data[key] = unquote(raw);
      listKey = null;
    }
  }
  return { data, body: text.slice(m[0].length).replace(/^\n+/, '') };
}

/** İçe aktarılan Markdown'dan düzenleyici alanları. Gövdedeki ilk "# Başlık" önbilgide başlık yoksa başlık olur. */
export function importMarkdown(src: string) {
  const { data, body } = parseFrontmatter(src);
  const str = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : '');
  const list = (k: string) => (Array.isArray(data[k]) ? (data[k] as string[]) : str(k) ? str(k).split(',').map((x) => x.trim()) : []);
  let title = str('title');
  let rest = body;
  const h1 = rest.match(/^#\s+(.+)\n+/);
  if (h1 && !title) {
    title = h1[1]!.trim();
    rest = rest.slice(h1[0].length);
  }
  return {
    title: title.slice(0, 200),
    body: rest.trim(),
    excerpt: (str('excerpt') || str('description') || str('summary')).slice(0, 400),
    tags: [...list('tags'), ...list('categories')].filter(Boolean).slice(0, 8).join(', '),
    slug: str('slug'),
    series: str('series'),
    date: str('date'),
  };
}

// --- Yayımlamadan önce metin denetimleri ---

/** Alt metni boş görsellerin metindeki yerleri; yüklenmekte olanların yer tutucusu sayılmaz. */
export function emptyAltImages(value: string): number[] {
  const out: number[] = [];
  for (const m of value.matchAll(/!\[\s*\]\(\s*<?([^)\s>]+)[^)]*\)/g)) if (!m[1]!.startsWith('yukleniyor-')) out.push(m.index!);
  return out;
}

/** İçi boş ara başlıklar ("## " tek başına): sitede boş bir başlık ve içindekiler satırı olur. */
export function emptyHeadings(value: string): number[] {
  return [...value.matchAll(/^#{1,6}[ \t]*$/gm)].map((m) => m.index!);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Bağlantı hedefini değiştirir: [metin](eski) bağlantıları ve kendi satırındaki (kart olarak gömülen) tam adres. */
export function replaceLinkTarget(value: string, from: string, to: string, origin = '') {
  const o = origin ? `(?:${escapeRe(origin)})?` : '';
  let out = value.replace(new RegExp(`(\\]\\(\\s*<?)(${o})${escapeRe(from)}(?=[)#?\\s>])`, 'g'), (_, head: string, host: string) => `${head}${host}${to}`);
  if (origin) out = out.replace(new RegExp(`^([ \\t]*)${escapeRe(origin)}${escapeRe(from)}([ \\t]*)$`, 'gm'), `$1${origin}${to}$2`);
  return out;
}

/** İmlecin bulunduğu paragrafın aralığı [başlangıç, bitiş): boş satırlar arası. */
export function paragraphAt(value: string, pos: number): [number, number] {
  const before = value.lastIndexOf('\n\n', Math.max(0, pos - 1));
  const start = before < 0 ? 0 : before + 2;
  const after = value.indexOf('\n\n', pos);
  return [start, after < 0 ? value.length : after];
}

/** İmlecin üzerinde bulunduğu Markdown görseli: ![alt](adres "altyazı"). Yüklenmekte olanların yer tutucusu sayılmaz. */
export function imageAt(value: string, pos: number): { start: number; end: number; alt: string; url: string; caption: string } | null {
  const ls = value.lastIndexOf('\n', pos - 1) + 1;
  const le = value.indexOf('\n', pos);
  const line = value.slice(ls, le < 0 ? value.length : le);
  for (const m of line.matchAll(/!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g)) {
    const start = ls + m.index!;
    const end = start + m[0].length;
    if (pos >= start && pos <= end && !m[2]!.startsWith('yukleniyor-')) return { start, end, alt: m[1]!, url: m[2]!, caption: m[3] ?? '' };
  }
  return null;
}

/** Görselin Markdown'ı; alt metinde köşeli parantez, altyazıda çift tırnak kullanılamaz. */
export const imageMarkdown = (alt: string, url: string, caption: string) =>
  `![${alt.replace(/[[\]\n]/g, '').trim()}](${url}${caption.trim() ? ` "${caption.replace(/"/g, "'").replace(/\n/g, ' ').trim()}"` : ''})`;
