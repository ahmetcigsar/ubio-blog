/**
 * Metnin blokları: paragraf, başlık, liste maddesi, not kutusu, tablo, görsel… Taşıma, çoğaltma, silme ve türünü
 * değiştirme düz metin üzerinde çalışır; böylece yazı alanından bağımsız denenebilir. Satır satır okunur, kod bloğunun
 * içine bakılmaz.
 */
import type { Edit } from './editing';

export type BlockKind = 'p' | 'h2' | 'h3' | 'ul' | 'ol' | 'task' | 'quote' | 'note' | 'tip' | 'warning' | 'details' | 'code' | 'table' | 'hr' | 'image' | 'button' | 'html' | 'uploading';
/** Metnin [start, end) aralığı; sondaki satır sonu dahil değildir. Liste maddeleri ayrı birer bloktur. */
export interface Block { start: number; end: number; kind: BlockKind }

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HR = /^\s{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^(\s{0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+)(\[[ xX]\][ \t]+)?/;
const HEADING = /^\s{0,3}#{1,6}(?:[ \t]|$)/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
export const IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"\n]*)")?\s*\)/g;
export const BUTTON = /^[ \t]*\[\[([^\]\n]{1,80})\]\]\((\S*?)\)[ \t]*$/;
/** Kutuların işaretleri; sitedeki karşılıkları lib/server/markdown.ts içindedir. */
const CALLOUT: Record<string, BlockKind> = {
  NOT: 'note', NOTE: 'note', BILGI: 'note', INFO: 'note', IMPORTANT: 'note', ONEMLI: 'note',
  IPUCU: 'tip', TIP: 'tip',
  UYARI: 'warning', WARNING: 'warning', DIKKAT: 'warning', CAUTION: 'warning',
  DETAILS: 'details', DETAY: 'details', AYRINTI: 'details',
};
const MARK: Partial<Record<BlockKind, string>> = { note: 'NOTE', tip: 'TIP', warning: 'WARNING', details: 'DETAILS' };
export const calloutOf = (line: string): BlockKind | null => {
  const m = /^\s*>\s*\[!([^\]\s]{2,12})\]/.exec(line);
  return m ? (CALLOUT[m[1]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0131/g, 'i').toUpperCase()] ?? null) : null;
};

const isTable = (lines: string[], i: number) => lines[i]!.includes('|') && lines[i + 1] !== undefined && lines[i + 1]!.includes('-') && (lines[i + 1]!.includes('|') || lines[i]!.trim().startsWith('|')) && DELIMITER.test(lines[i + 1]!);
/** Bu satır yeni bir blok başlatır mı (bir önceki paragraf ya da madde sürerken). */
const interrupts = (lines: string[], i: number) => {
  const l = lines[i]!;
  return HEADING.test(l) || FENCE.test(l) || HR.test(l) || /^\s{0,3}>/.test(l) || ITEM.test(l) || isTable(lines, i);
};

function paragraphKind(text: string): BlockKind {
  if (BUTTON.test(text)) return 'button';
  if (/!\[[^\]\n]*\]\(yukleniyor-/.test(text)) return 'uploading';
  if (text.includes('![') && !text.replace(IMAGE, '').trim()) return 'image';
  return 'p';
}

export function splitBlocks(value: string): Block[] {
  const lines = value.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  const out: Block[] = [];
  const add = (from: number, to: number, kind: BlockKind) => out.push({ start: starts[from]!, end: starts[to]! + lines[to]!.length, kind });
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const from = i;
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      i++;
      while (i < lines.length && !(FENCE.exec(lines[i]!)?.[1] ?? '').startsWith(fence)) i++;
      add(from, Math.min(i, lines.length - 1), 'code');
      i++;
      continue;
    }
    if (HEADING.test(line)) {
      add(from, from, /^\s*#{3,}/.test(line) ? 'h3' : 'h2');
      i++;
      continue;
    }
    if (HR.test(line)) {
      add(from, from, 'hr');
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      while (i + 1 < lines.length && /^\s{0,3}>/.test(lines[i + 1]!)) i++;
      add(from, i, calloutOf(line) ?? 'quote');
      i++;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      const width = item[1]!.length;
      const indent = /^\s*/.exec(line)![0].length;
      let last = i;
      i++;
      while (i < lines.length) {
        const l = lines[i]!;
        if (!l.trim()) {
          // Boş satırdan sonra girintili bir satır geliyorsa madde sürer.
          const next = lines.findIndex((x, k) => k > i && x.trim() !== '');
          if (next < 0 || /^\s*/.exec(lines[next]!)![0].length < Math.max(2, Math.min(width, 4))) break;
          i = next;
          last = next;
          i++;
          continue;
        }
        const own = /^\s*/.exec(l)![0].length;
        if (own <= indent + 1 && interrupts(lines, i)) break;
        last = i;
        i++;
      }
      add(from, last, item[2] ? 'task' : /\d/.test(item[1]!) ? 'ol' : 'ul');
      continue;
    }
    if (isTable(lines, i)) {
      while (i + 1 < lines.length && lines[i + 1]!.trim() && !(i > from && interrupts(lines, i + 1) && !lines[i + 1]!.includes('|'))) i++;
      add(from, i, 'table');
      i++;
      continue;
    }
    if (/^\s{0,3}<(?:[a-z!/])/i.test(line) && !/^\s*<https?:/i.test(line)) {
      while (i + 1 < lines.length && lines[i + 1]!.trim()) i++;
      add(from, i, 'html');
      i++;
      continue;
    }
    while (i + 1 < lines.length && lines[i + 1]!.trim() && !interrupts(lines, i + 1)) i++;
    add(from, i, paragraphKind(value.slice(starts[from]!, starts[i]! + lines[i]!.length)));
    i++;
  }
  return out;
}

/** Konumun üstünde olduğu blok; boş satırdaysa hiçbiri. */
export const blockAt = (blocks: Block[], pos: number) => blocks.findIndex((b) => pos >= b.start && pos <= b.end);

/** İki metin arasındaki en küçük değişiklik: geri alma ve imleç yalnızca değişen yere dokunur. */
export function minimalEdit(before: string, after: string, cursor: number): Edit | null {
  if (before === after) return null;
  let s = 0;
  const max = Math.min(before.length, after.length);
  while (s < max && before[s] === after[s]) s++;
  let e = 0;
  while (e < max - s && before[before.length - 1 - e] === after[after.length - 1 - e]) e++;
  return { start: s, end: before.length - e, text: after.slice(s, after.length - e), cursor };
}

const LISTS = new Set<BlockKind>(['ul', 'ol', 'task']);
const list = (k: BlockKind) => (k === 'task' ? 'ul' : k);
const together = (a: BlockKind, b: BlockKind) => LISTS.has(a) && LISTS.has(b) && list(a) === list(b);

interface Part { text: string; kind: BlockKind; from: number }
/** Blokları yeniden dizer: komşuluğu bozulmayanların arasındaki boşluk aynı kalır, numaralı listeler yeniden sayılır. */
function assemble(value: string, blocks: Block[], parts: Part[]) {
  let out = blocks.length ? value.slice(0, blocks[0]!.start) : value;
  const at: number[] = [];
  let number = 0;
  parts.forEach((p, i) => {
    const prev = parts[i - 1];
    if (prev) out += prev.from >= 0 && p.from === prev.from + 1 ? value.slice(blocks[prev.from]!.end, blocks[p.from]!.start) : together(prev.kind, p.kind) ? '\n' : '\n\n';
    let text = p.text;
    if (p.kind === 'ol') {
      const own = Number(/\d+/.exec(text)?.[0] ?? 1);
      number = prev?.kind === 'ol' ? number + 1 : p.from === 0 || blocks[p.from - 1]?.kind !== 'ol' ? own : 1;
      text = text.replace(/^(\s*)\d+/, `$1${number}`);
    }
    at.push(out.length);
    out += text;
  });
  const last = blocks[blocks.length - 1];
  if (last) out += value.slice(last.end);
  return { text: out, at };
}
const partsOf = (value: string, blocks: Block[]): Part[] => blocks.map((b, from) => ({ text: value.slice(b.start, b.end), kind: b.kind, from }));

/** `index` numaralı bloğu, `to` numaralı bloğun önüne taşır (`to` blok sayısıysa sona). */
export function moveBlock(value: string, index: number, to: number): Edit | null {
  const blocks = splitBlocks(value);
  if (!blocks[index] || to < 0 || to > blocks.length || to === index || to === index + 1) return null;
  const parts = partsOf(value, blocks);
  const [it] = parts.splice(index, 1);
  const target = to > index ? to - 1 : to;
  parts.splice(target, 0, it!);
  const r = assemble(value, blocks, parts);
  return minimalEdit(value, r.text, r.at[target]!);
}

export function duplicateBlock(value: string, index: number): Edit | null {
  const blocks = splitBlocks(value);
  if (!blocks[index]) return null;
  const parts = partsOf(value, blocks);
  parts.splice(index + 1, 0, { ...parts[index]!, from: -1 });
  const r = assemble(value, blocks, parts);
  return minimalEdit(value, r.text, r.at[index + 1]!);
}

export function removeBlock(value: string, index: number): Edit | null {
  const blocks = splitBlocks(value);
  if (!blocks[index]) return null;
  const parts = partsOf(value, blocks);
  parts.splice(index, 1);
  if (!parts.length) return { start: 0, end: value.length, text: '', cursor: 0 };
  const r = assemble(value, blocks, parts);
  // Son blok silinince metnin sonundaki boşluk olduğu gibi kalır; imleç bir önceki bloğun sonuna gelir.
  return minimalEdit(value, r.text, r.at[index] ?? r.at[index - 1]! + parts[index - 1]!.text.length);
}

/** Bloğun işaretsiz satırları. */
function plainLines(text: string, kind: BlockKind): string[] {
  const lines = text.split('\n');
  if (kind === 'h2' || kind === 'h3') return [text.replace(/^\s*#{1,6}[ \t]*/, '').replace(/[ \t]+#+[ \t]*$/, '')];
  if (LISTS.has(kind)) {
    const width = ITEM.exec(lines[0]!)?.[1]!.length ?? 2;
    return lines.map((l, i) => (i ? l.slice(Math.min(width, /^\s*/.exec(l)![0].length)) : l.replace(ITEM, '')));
  }
  if (kind === 'code') return lines.slice(1, lines.length > 1 && FENCE.test(lines[lines.length - 1]!) ? -1 : undefined);
  if (['quote', 'note', 'tip', 'warning', 'details'].includes(kind)) {
    const inner = lines.map((l) => l.replace(/^\s{0,3}>[ \t]?/, ''));
    inner[0] = inner[0]!.replace(/^\[![^\]]+\][+-]?[ \t]*/, '');
    return inner[0] ? inner : inner.slice(1);
  }
  return lines;
}

export const CONVERTIBLE: BlockKind[] = ['p', 'h2', 'h3', 'ul', 'ol', 'task', 'quote', 'note', 'tip', 'warning', 'details', 'code'];

function build(lines: string[], kind: BlockKind): string {
  const full = lines.length ? lines : [''];
  const items = full.filter((l) => l.trim());
  const quote = (l: string) => (l ? `> ${l}` : '>');
  if (kind === 'h2' || kind === 'h3') return `${kind === 'h2' ? '##' : '###'} ${items.map((l) => l.trim()).join(' ')}`;
  if (kind === 'ul' || kind === 'task' || kind === 'ol') return (items.length ? items : ['']).map((l, i) => `${kind === 'ol' ? `${i + 1}.` : kind === 'task' ? '- [ ]' : '-'} ${l.trim()}`).join('\n');
  if (kind === 'quote') return full.map(quote).join('\n');
  if (kind === 'details') return `> [!DETAILS] ${(items[0] ?? '').trim()}\n${(items.length > 1 ? full.slice(full.indexOf(items[0]!) + 1) : ['']).map(quote).join('\n')}`;
  if (MARK[kind]) return `> [!${MARK[kind]}]\n${full.map(quote).join('\n')}`;
  if (kind === 'code') return `\`\`\`\n${full.join('\n')}\n\`\`\``;
  return full.join('\n');
}

/** Bloğu başka bir türe çevirir. Bir liste başka bir liste türüne çevrilirken bütün maddeleri birlikte değişir. */
export function convertBlock(value: string, index: number, kind: BlockKind): Edit | null {
  const blocks = splitBlocks(value);
  const b = blocks[index];
  if (!b || b.kind === kind || !CONVERTIBLE.includes(b.kind) || !CONVERTIBLE.includes(kind)) return null;
  const parts = partsOf(value, blocks);
  let [from, to] = [index, index];
  if (LISTS.has(b.kind) && LISTS.has(kind)) {
    while (from > 0 && together(blocks[from - 1]!.kind, b.kind) && !value.slice(blocks[from - 1]!.end, blocks[from]!.start).includes('\n\n')) from--;
    while (to < blocks.length - 1 && together(blocks[to + 1]!.kind, b.kind) && !value.slice(blocks[to]!.end, blocks[to + 1]!.start).includes('\n\n')) to++;
    for (let i = from; i <= to; i++) {
      const [first, ...rest] = parts[i]!.text.split('\n');
      const mark = kind === 'ol' ? `${i - from + 1}. ` : kind === 'task' ? '- [ ] ' : '- ';
      parts[i] = { ...parts[i]!, kind, text: [first!.replace(ITEM, mark), ...rest].join('\n') };
    }
  } else {
    parts[index] = { text: build(plainLines(value.slice(b.start, b.end), b.kind), kind), kind, from: LISTS.has(b.kind) ? -1 : index };
  }
  const r = assemble(value, blocks, parts);
  return minimalEdit(value, r.text, r.at[index]! + parts[index]!.text.length);
}

// --- Bölümler (ara başlıklar) ---

export interface Section { level: 2 | 3; text: string; start: number; end: number }
/** Başlıklar ve altlarındaki metin: bölüm, kendi düzeyindeki ya da daha üst düzeydeki bir sonraki başlığa kadar sürer. */
export function sections(value: string): Section[] {
  const heads = splitBlocks(value).filter((b) => (b.kind === 'h2' || b.kind === 'h3') && value.slice(b.start, b.end).replace(/[#\s]/g, ''));
  return heads.map((h, i) => {
    const level = h.kind === 'h3' ? 3 : 2;
    const next = heads.slice(i + 1).find((x) => (x.kind === 'h3' ? 3 : 2) <= level);
    return { level, text: value.slice(h.start, h.end).replace(/^\s*#+\s*/, '').replace(/\s+#+\s*$/, '').replace(/[*_`~]/g, ''), start: h.start, end: next?.start ?? value.length };
  });
}

/** Bölümü (alt başlıklarıyla) `to` numaralı başlığın önüne taşır; `to` başlık sayısıysa metnin sonuna. */
export function moveSection(value: string, index: number, to: number): Edit | null {
  const all = sections(value);
  const s = all[index];
  if (!s || to < 0 || to > all.length) return null;
  const target = to === all.length ? value.length : all[to]!.start;
  if (target >= s.start && target <= s.end) return null;
  const text = value.slice(s.start, s.end).trimEnd();
  const without = [value.slice(0, s.start), value.slice(s.end)];
  const at = target > s.start ? target - (s.end - s.start) : target;
  const rest = without.join('');
  const head = rest.slice(0, at).trimEnd();
  const tail = rest.slice(at).replace(/^\n+/, '');
  const next = [head, text, tail].map((x) => x.trimEnd()).filter(Boolean).join('\n\n') + /\s*$/.exec(value)![0];
  return minimalEdit(value, next, head ? head.length + 2 : 0);
}

/** Metnin başlıktan başlığa parçaları; ilk parça başlıksız giriştir (varsa). Alt başlıklar kendi parçasıdır. */
export interface TextPart { level: 0 | 2 | 3; title: string; start: number; end: number; text: string }
export function parts(value: string): TextPart[] {
  const heads = sections(value);
  const cut = (level: TextPart['level'], title: string, start: number, end: number): TextPart => ({ level, title, start, end, text: value.slice(start, end).trim() });
  const first = heads[0]?.start ?? value.length;
  return [
    ...(value.slice(0, first).trim() ? [cut(0, '', 0, first)] : []),
    ...heads.map((h, i) => cut(h.level, h.text, h.start, heads[i + 1]?.start ?? value.length)),
  ];
}
/** Eski parçanın bugünkü metindeki karşılığı: aynı başlığın aynı sıradaki tekrarı. */
function sameParts(old: TextPart[], now: TextPart[]): (TextPart | undefined)[] {
  const key = (p: TextPart) => (p.level ? p.title.trim() : '');
  const seen = new Map<string, number>();
  return old.map((p) => {
    const n = seen.get(key(p)) ?? 0;
    seen.set(key(p), n + 1);
    return now.filter((x) => key(x) === key(p) && Boolean(x.level) === Boolean(p.level))[n];
  });
}
export interface PartChange { index: number; old: TextPart; /** Bugünkü metindeki hâli; yoksa bölüm sonradan silinmiştir. */ now?: TextPart }
/** Eski metnin bugünkünden farklı olan ya da bugünkünde bulunmayan parçaları. */
export function changedParts(value: string, old: string): PartChange[] {
  const before = parts(old);
  const same = sameParts(before, parts(value));
  return before.flatMap((p, index) => (same[index]?.text === p.text ? [] : [{ index, old: p, now: same[index] }]));
}
/** Eski metnin tek parçasını bugünküne koyar: aynı başlık varsa onun yerine, yoksa eskiden önünde duran bölümün ardına. */
export function restorePart(value: string, old: string, index: number): Edit | null {
  const before = parts(old);
  const p = before[index];
  if (!p) return null;
  const now = parts(value);
  const same = sameParts(before, now);
  const hit = same[index];
  let at = 0;
  if (hit) at = hit.start;
  else for (let i = index - 1; i >= 0; i--) if (same[i]) { at = same[i]!.end; break; }
  const head = value.slice(0, at).trimEnd();
  const tail = value.slice(hit ? hit.end : at).trim();
  const next = [head, p.text, tail].filter(Boolean).join('\n\n') + /\s*$/.exec(value)![0];
  return next === value ? null : minimalEdit(value, next, head ? head.length + 2 : 0);
}
