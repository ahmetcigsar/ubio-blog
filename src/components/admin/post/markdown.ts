/**
 * Markdown alanında biçimlendirme: seçimi sarar (yeniden basınca kaldırır) ya da satır başına işaret koyar.
 */
import { pt } from '@/lib/pt';
import { countWords } from '../../../lib/words';
import type { EditorHandle } from './cm/handle';
import { type Edit, nextFootnote } from './editing';

export type Format = 'h2' | 'h3' | 'bold' | 'strike' | 'link' | 'quote' | 'ul' | 'ol' | 'task' | 'code' | 'hr' | 'table' | 'footnote' | 'note' | 'tip' | 'warning' | 'details' | 'button';
type Area = Pick<EditorHandle, 'value' | 'selectionStart' | 'selectionEnd' | 'replace'>;

const LINE_PREFIX: Partial<Record<Format, string>> = { h2: '## ', h3: '### ', quote: '> ', ul: '- ', task: '- [ ] ' };
/** Not kutuları GitHub'ın yazımıyla: > [!NOTE] … (sitede renkli bir kutu olur). */
export const CALLOUT_MARK: Partial<Record<Format, string>> = { note: 'NOTE', tip: 'TIP', warning: 'WARNING' };
const LINE_MARK = /^(#{1,6} |> |[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/;

/** İmlecin bulunduğu yere, önünde ve ardında boş satır olacak biçimde bir blok yazar. */
export function insertBlock(el: Area, block: string, select?: [number, number]) {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const before = value.slice(0, s);
  const after = value.slice(e);
  const pre = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const post = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const text = pre + block + post;
  el.replace(s, e, text, { select: select ? [pre.length + select[0], pre.length + select[1]] : [pre.length + block.length, pre.length + block.length] });
}

/** Seçimi işaretler arasına alır; zaten öyleyse işaretleri kaldırır. Seçim yoksa imlecin üstündeki kelimeye uygulanır. */
function wrap(el: Area, mark: string, empty: string) {
  const { value } = el;
  let [s, e] = [el.selectionStart, el.selectionEnd];
  if (s === e) {
    while (s > 0 && /[\p{L}\p{N}'’]/u.test(value[s - 1]!)) s--;
    while (e < value.length && /[\p{L}\p{N}'’]/u.test(value[e]!)) e++;
  } else {
    // Seçimin ucundaki boşluk işaretin dışında kalır: "** kalın **" Markdown'da kalın olmaz.
    while (s < e && /\s/.test(value[s]!)) s++;
    while (e > s && /\s/.test(value[e - 1]!)) e--;
  }
  const n = mark.length;
  const sel = value.slice(s, e);
  if (sel.length > 2 * n && sel.startsWith(mark) && sel.endsWith(mark)) return el.replace(s, e, sel.slice(n, -n), { select: [0, sel.length - 2 * n] });
  if (sel && value.slice(s - n, s) === mark && value.slice(e, e + n) === mark) return el.replace(s - n, e + n, sel, { select: [0, sel.length] });
  if (!sel) return el.replace(s, e, `${mark}${empty}${mark}`, { select: [n, n + empty.length] });
  if (!sel.includes('\n')) return el.replace(s, e, `${mark}${sel}${mark}`, { select: [n, n + sel.length] });
  // Birden çok satır: işaret satır atlayamaz, her satır kendi içinde sarılır.
  const text = sel.split('\n').map((l) => {
    const lead = LINE_MARK.exec(l)?.[0] ?? /^\s*/.exec(l)![0];
    const rest = l.slice(lead.length).trimEnd();
    return rest ? `${lead}${mark}${rest}${mark}` : l;
  }).join('\n');
  return el.replace(s, e, text, { select: [0, text.length] });
}

export function applyFormat(el: Area, format: Format) {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const sel = value.slice(s, e);

  if (format === 'bold') return wrap(el, '**', pt('bold text'));
  if (format === 'strike') return wrap(el, '~~', pt('strikethrough'));
  if (format === 'link') {
    const label = sel || pt('link text');
    return el.replace(s, e, `[${label}](https://)`, { select: [label.length + 3, label.length + 11] });
  }
  if (format === 'code') return sel && !sel.includes('\n') ? wrap(el, '`', '') : insertBlock(el, `\`\`\`\n${sel}\n\`\`\``, [4, 4 + sel.length]);
  if (format === 'hr') return insertBlock(el, '---');
  if (format === 'table') return insertBlock(el, pt('| Heading | Heading |\n| --- | --- |\n| Cell | Cell |'));
  if (format === 'button') {
    const label = sel.replace(/[[\]\n]/g, ' ').trim() || pt('Button text');
    return insertBlock(el, `[[${label}]](https://)`, [label.length + 5, label.length + 13]);
  }
  if (format === 'footnote') {
    // Gönderme imlecin yerine, açıklama metnin sonuna yazılır; imleç açıklamaya geçer. Tek adımda geri alınır.
    const n = nextFootnote(value);
    const rest = value.slice(e);
    const tail = `${(rest || value.slice(0, e)).endsWith('\n\n') ? '' : (rest || value.slice(0, e)).endsWith('\n') ? '\n' : '\n\n'}[^${n}]: `;
    const text = `[^${n}]${rest}${tail}`;
    return el.replace(e, value.length, text, { select: [text.length, text.length] });
  }
  if (format === 'details') {
    const title = pt('Title of the section');
    const body = sel ? sel.split('\n').map((l) => `> ${l}`).join('\n') : '> ';
    return insertBlock(el, `> [!DETAILS] ${title}\n${body}`, [13, 13 + title.length]);
  }
  if (CALLOUT_MARK[format]) {
    const inner = sel ? sel.split('\n').map((l) => `> ${l}`).join('\n') : '> ';
    const block = `> [!${CALLOUT_MARK[format]}]\n${inner}`;
    return insertBlock(el, block, [block.length, block.length]);
  }

  // Satır biçimleri: seçimin dokunduğu bütün satırlar.
  const lineStart = value.lastIndexOf('\n', s - 1) + 1;
  const nl = value.indexOf('\n', e > s && value[e - 1] === '\n' ? e - 1 : e);
  const lineEnd = nl === -1 ? value.length : nl;
  const lines = value.slice(lineStart, lineEnd).split('\n');
  const strip = (l: string) => l.replace(LINE_MARK, '');
  const prefix = (i: number) => (format === 'ol' ? `${i + 1}. ` : LINE_PREFIX[format]!);
  const has = (l: string, i: number) => (format === 'ol' ? /^\d+[.)] /.test(l) : format === 'ul' ? /^[-*+] (?!\[[ xX]\] )/.test(l) : format === 'task' ? /^[-*+] \[[ xX]\] /.test(l) : l.startsWith(prefix(i)));
  const already = lines.every(has);
  const next = lines.map((l, i) => (already ? strip(l) : prefix(i) + strip(l))).join('\n');
  el.replace(lineStart, lineEnd, next, { select: [next.length, next.length] });
}

/** İmlecin bulunduğu yerde geçerli olan biçimler: araç çubuğundaki düğmeler basılı görünür. */
export function formatsAt(value: string, s: number, e: number): Set<Format> {
  const out = new Set<Format>();
  const from = value.lastIndexOf('\n', s - 1) + 1;
  const nl = value.indexOf('\n', s);
  const line = value.slice(from, nl < 0 ? value.length : nl);
  if (/^#{1,2} /.test(line)) out.add('h2');
  else if (/^#{3,6} /.test(line)) out.add('h3');
  else if (/^\s*[-*+] \[[ xX]\] /.test(line)) out.add('task');
  else if (/^\s*[-*+] /.test(line)) out.add('ul');
  else if (/^\s*\d+[.)] /.test(line)) out.add('ol');
  else if (/^\s*> ?(?!\[!)/.test(line)) out.add('quote');
  const inside = (re: RegExp) => [...line.matchAll(re)].some((m) => s >= from + m.index && e <= from + m.index + m[0].length);
  if (inside(/\*\*(?=\S).+?(?<=\S)\*\*/g)) out.add('bold');
  if (inside(/~~(?=\S).+?(?<=\S)~~/g)) out.add('strike');
  if (inside(/`[^`]+`/g)) out.add('code');
  if (inside(/(?<!!)\[[^\]\n]+\]\([^)\n]*\)/g)) out.add('link');
  return out;
}

/** Bir `Edit`i (bkz. editing.ts) tek adımda geri alınacak biçimde uygular. */
export const applyEdit = (el: Area, edit: Edit) => el.replace(edit.start, edit.end, edit.text, { select: [edit.cursor - edit.start, edit.cursor - edit.start] });

export const wordCount = countWords;
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));
