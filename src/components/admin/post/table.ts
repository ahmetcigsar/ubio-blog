/** Markdown tablosu ↔ hücreler. Hücreler tek satırdır; içlerindeki dikey çizgi kaçırılır. */
export type Align = 'left' | 'center' | 'right' | null;
export interface TableData { rows: string[][]; align: Align[] }

const cells = (line: string) =>
  line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

export function parseTable(src: string): TableData | null {
  const lines = src.split('\n').filter((l) => l.trim());
  if (lines.length < 2) return null;
  const align = cells(lines[1]!).map<Align>((c) => (/^:-*:$/.test(c) ? 'center' : /^:/.test(c) ? 'left' : /:$/.test(c) ? 'right' : null));
  const width = Math.max(cells(lines[0]!).length, 1);
  const fit = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '');
  return { rows: [lines[0]!, ...lines.slice(2)].map((l) => fit(cells(l))), align: Array.from({ length: width }, (_, i) => align[i] ?? null) };
}

export function tableMarkdown({ rows, align }: TableData): string {
  const row = (r: string[]) => `| ${r.map((c) => c.replace(/\s*\n\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|').trim()).join(' | ')} |`;
  const rule = align.map((a) => (a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---'));
  return [row(rows[0]!), `| ${rule.join(' | ')} |`, ...rows.slice(1).map(row)].join('\n');
}

const at = <T,>(list: T[], i: number, item: T) => [...list.slice(0, i), item, ...list.slice(i)];
const without = <T,>(list: T[], i: number) => list.filter((_, k) => k !== i);
const swap = <T,>(list: T[], a: number, b: number) => list.map((x, i) => (i === a ? list[b]! : i === b ? list[a]! : x));

export const setCell = (t: TableData, r: number, c: number, text: string): TableData => ({ ...t, rows: t.rows.map((row, i) => (i === r ? row.map((x, k) => (k === c ? text : x)) : row)) });
/** Satır ekler; başlık satırının üstüne eklenmez. */
export const addRow = (t: TableData, i: number): TableData => ({ ...t, rows: at(t.rows, Math.max(1, i), t.align.map(() => '')) });
export const addColumn = (t: TableData, i: number): TableData => ({ rows: t.rows.map((r) => at(r, i, '')), align: at(t.align, i, null) });
/** Başlık satırı ve son sütun silinmez. */
export const removeRow = (t: TableData, i: number): TableData => (i > 0 ? { ...t, rows: without(t.rows, i) } : t);
export const removeColumn = (t: TableData, i: number): TableData => (t.align.length > 1 ? { rows: t.rows.map((r) => without(r, i)), align: without(t.align, i) } : t);
export const moveRow = (t: TableData, i: number, by: 1 | -1): TableData => (i > 0 && i + by > 0 && i + by < t.rows.length ? { ...t, rows: swap(t.rows, i, i + by) } : t);
export const moveColumn = (t: TableData, i: number, by: 1 | -1): TableData => (i + by >= 0 && i + by < t.align.length ? { rows: t.rows.map((r) => swap(r, i, i + by)), align: swap(t.align, i, i + by) } : t);
export const setAlign = (t: TableData, i: number, a: Align): TableData => ({ ...t, align: t.align.map((x, k) => (k === i ? a : x)) });
