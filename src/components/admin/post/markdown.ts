/**
 * Markdown alanında biçimlendirme: seçimi sarar ya da satır başına işaret koyar.
 * Metin execCommand('insertText') ile yazılır ki tarayıcının geri al (⌘Z) geçmişi bozulmasın.
 */
import { pt } from '@/lib/pt';
import { countWords } from '../../../lib/words';
import { nextFootnote } from './editing';

export type Format = 'h2' | 'h3' | 'bold' | 'strike' | 'link' | 'quote' | 'ul' | 'ol' | 'code' | 'hr' | 'table' | 'footnote' | 'note' | 'tip' | 'warning';

export function insertText(el: HTMLTextAreaElement, start: number, end: number, text: string, select?: [number, number]) {
  el.focus();
  el.setSelectionRange(start, end);
  const ok = document.execCommand?.('insertText', false, text);
  if (!ok) {
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (select) el.setSelectionRange(start + select[0], start + select[1]);
}

const LINE_PREFIX: Partial<Record<Format, string>> = { h2: '## ', h3: '### ', quote: '> ', ul: '- ' };
/** Not kutuları GitHub'ın yazımıyla: > [!NOTE] … (sitede renkli bir kutu olur). */
export const CALLOUT_MARK: Partial<Record<Format, string>> = { note: 'NOTE', tip: 'TIP', warning: 'WARNING' };

/** İmlecin bulunduğu yere, önünde ve ardında boş satır olacak biçimde bir blok yazar. */
export function insertBlock(el: HTMLTextAreaElement, block: string, select?: [number, number]) {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const before = value.slice(0, s);
  const after = value.slice(e);
  const pre = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const post = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const text = pre + block + post;
  insertText(el, s, e, text, select ? [pre.length + select[0], pre.length + select[1]] : [pre.length + block.length, pre.length + block.length]);
}

export function applyFormat(el: HTMLTextAreaElement, format: Format) {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const sel = value.slice(s, e);

  if (format === 'bold' || format === 'strike') {
    const mark = format === 'bold' ? '**' : '~~';
    const inner = sel || (format === 'bold' ? pt('bold text') : pt('strikethrough'));
    return insertText(el, s, e, `${mark}${inner}${mark}`, [2, 2 + inner.length]);
  }
  if (format === 'link') {
    const label = sel || pt('link text');
    return insertText(el, s, e, `[${label}](https://)`, [label.length + 3, label.length + 11]);
  }
  if (format === 'code') {
    if (sel.includes('\n') || !sel) {
      const block = `\n\`\`\`\n${sel}\n\`\`\`\n`;
      return insertText(el, s, e, block, [5, 5 + sel.length]);
    }
    return insertText(el, s, e, `\`${sel}\``, [1, 1 + sel.length]);
  }
  if (format === 'hr') return insertBlock(el, '---');
  if (format === 'table') {
    const t = pt('| Heading | Heading |\n| --- | --- |\n| Cell | Cell |');
    return insertBlock(el, t, [2, 8]);
  }
  if (format === 'footnote') {
    // Gönderme imlecin yerine, açıklama metnin sonuna yazılır; imleç açıklamaya geçer.
    const n = nextFootnote(value);
    const ref = `[^${n}]`;
    insertText(el, e, e, ref);
    const end = el.value.length;
    const tail = `${el.value.endsWith('\n\n') ? '' : el.value.endsWith('\n') ? '\n' : '\n\n'}[^${n}]: `;
    insertText(el, end, end, tail, [tail.length, tail.length]);
    return;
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
  const strip = (l: string) => l.replace(/^(#{1,6} |> |- |\d+\. )/, '');
  const prefix = (i: number) => (format === 'ol' ? `${i + 1}. ` : LINE_PREFIX[format]!);
  const already = lines.every((l, i) => l.startsWith(prefix(i)) || (format === 'ol' && /^\d+\. /.test(l)));
  const next = lines.map((l, i) => (already ? strip(l) : prefix(i) + strip(l))).join('\n');
  insertText(el, lineStart, lineEnd, next, [next.length, next.length]);
}

/** Bir `Edit`i (bkz. editing.ts) geri al geçmişini koruyarak uygular. */
export function applyEdit(el: HTMLTextAreaElement, edit: { start: number; end: number; text: string; cursor: number }) {
  insertText(el, edit.start, edit.end, edit.text);
  el.setSelectionRange(edit.cursor, edit.cursor);
}

export const wordCount = countWords;
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));
