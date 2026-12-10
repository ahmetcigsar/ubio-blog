/**
 * Markdown alanında biçimlendirme: seçimi sarar ya da satır başına işaret koyar.
 * Metin execCommand('insertText') ile yazılır ki tarayıcının geri al (⌘Z) geçmişi bozulmasın.
 */
export type Format = 'h2' | 'h3' | 'bold' | 'link' | 'quote' | 'ul' | 'ol' | 'code';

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

export function applyFormat(el: HTMLTextAreaElement, format: Format) {
  const { value, selectionStart: s, selectionEnd: e } = el;
  const sel = value.slice(s, e);

  if (format === 'bold') {
    const inner = sel || 'kalın yazı';
    return insertText(el, s, e, `**${inner}**`, [2, 2 + inner.length]);
  }
  if (format === 'link') {
    const label = sel || 'bağlantı';
    return insertText(el, s, e, `[${label}](https://)`, [label.length + 3, label.length + 11]);
  }
  if (format === 'code') {
    if (sel.includes('\n') || !sel) {
      const block = `\n\`\`\`\n${sel}\n\`\`\`\n`;
      return insertText(el, s, e, block, [5, 5 + sel.length]);
    }
    return insertText(el, s, e, `\`${sel}\``, [1, 1 + sel.length]);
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

export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));
