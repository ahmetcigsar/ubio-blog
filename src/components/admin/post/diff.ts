/** Satır satır fark (en uzun ortak alt dizi). Değişen satır çiftlerinde kelime düzeyinde fark da çıkarılır. */
export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string; parts?: { text: string; changed: boolean }[] };

function lcs<T>(a: T[], b: T[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  // Çok büyük metinlerde tablo bellek yemesin: kaba fark yeterli.
  if (n * m > 4_000_000) return [];
  const t = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i * (m + 1) + j] = a[i] === b[j] ? t[(i + 1) * (m + 1) + j + 1]! + 1 : Math.max(t[(i + 1) * (m + 1) + j]!, t[i * (m + 1) + j + 1]!);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) (pairs.push([i, j]), i++, j++);
    else if (t[(i + 1) * (m + 1) + j]! >= t[i * (m + 1) + j + 1]!) i++;
    else j++;
  }
  return pairs;
}

function words(a: string, b: string, side: 'del' | 'add') {
  const wa = a.split(/(\s+)/);
  const wb = b.split(/(\s+)/);
  const pairs = lcs(wa, wb);
  const keep = new Set(pairs.map(([i, j]) => (side === 'del' ? i : j)));
  const src = side === 'del' ? wa : wb;
  const out: { text: string; changed: boolean }[] = [];
  src.forEach((w, i) => {
    const changed = !keep.has(i) && w.trim() !== '';
    const last = out[out.length - 1];
    if (last && last.changed === changed) last.text += w;
    else out.push({ text: w, changed });
  });
  return out;
}

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const pairs = lcs(a, b);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  const flush = (ti: number, tj: number) => {
    const dels = a.slice(i, ti);
    const adds = b.slice(j, tj);
    // Karşılıklı değişen satırlarda hangi kelimelerin değiştiği vurgulanır.
    dels.forEach((d, k) => out.push({ kind: 'del', text: d, parts: adds[k] !== undefined ? words(d, adds[k]!, 'del') : undefined }));
    adds.forEach((d, k) => out.push({ kind: 'add', text: d, parts: dels[k] !== undefined ? words(dels[k]!, d, 'add') : undefined }));
  };
  if (!pairs.length && (a.length > 1 || b.length > 1) && a.join('\n') !== b.join('\n')) {
    flush(a.length, b.length);
    return out;
  }
  for (const [pi, pj] of pairs) {
    flush(pi, pj);
    out.push({ kind: 'same', text: a[pi]! });
    i = pi + 1;
    j = pj + 1;
  }
  flush(a.length, b.length);
  return out;
}

/** Yan yana görünüm: silinen satırlar solda, yazılanlar sağda, karşılıklı değişenler aynı sırada. */
export type SideRow = { left?: DiffLine; right?: DiffLine } | { kind: 'fold'; count: number };
export function sideBySide(lines: (DiffLine | { kind: 'fold'; count: number })[]): SideRow[] {
  const out: SideRow[] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) out.push({ left: dels[i], right: adds[i] });
    dels = [];
    adds = [];
  };
  for (const l of lines) {
    if (l.kind === 'del') {
      if (adds.length) flush();
      dels.push(l);
    } else if (l.kind === 'add') adds.push(l);
    else {
      flush();
      out.push(l.kind === 'fold' ? l : { left: l, right: l });
    }
  }
  flush();
  return out;
}

/** Değişmeyen uzun bölümleri katlar: değişikliklerin çevresinde `context` satır kalır. */
export function foldSame(lines: DiffLine[], context = 2): (DiffLine | { kind: 'fold'; count: number })[] {
  const near = new Set<number>();
  lines.forEach((l, i) => {
    if (l.kind !== 'same') for (let k = i - context; k <= i + context; k++) near.add(k);
  });
  const out: (DiffLine | { kind: 'fold'; count: number })[] = [];
  let run = 0;
  lines.forEach((l, i) => {
    if (l.kind === 'same' && !near.has(i)) {
      run++;
      return;
    }
    if (run) out.push({ kind: 'fold', count: run });
    run = 0;
    out.push(l);
  });
  if (run) out.push({ kind: 'fold', count: run });
  return out;
}

/** Metnin değişmeyen parçası ya da tek başına kabul edilebilen bir değişiklik (`before` → `after`). */
export type Change = { same: string } | { before: string; after: string };

/** Kelime kelime değişiklikler: birbirine boşlukla bağlı değişiklikler tek parçadır. Parçaların `before`leri birleşince ilk
 *  metni, `after`leri birleşince ikincisini verir. */
export function changes(before: string, after: string): Change[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  const pairs = lcs(a, b);
  const out: Change[] = [];
  const change = (x: string, y: string) => {
    if (!x && !y) return;
    const last = out[out.length - 1];
    if (last && 'before' in last) out[out.length - 1] = { before: last.before + x, after: last.after + y };
    else out.push({ before: x, after: y });
  };
  let i = 0;
  let j = 0;
  pairs.forEach(([pi, pj], k) => {
    change(a.slice(i, pi).join(''), b.slice(j, pj).join(''));
    const word = a[pi]!;
    const last = out[out.length - 1];
    const next = pairs[k + 1];
    const changedNext = next ? next[0] !== pi + 1 || next[1] !== pj + 1 : pi + 1 < a.length || pj + 1 < b.length;
    // İki değişikliğin arasındaki tek boşluk ayrı bir parça sayılmaz; satır sonu ise ayırır.
    if (last && 'before' in last && changedNext && /^[ \t]+$/.test(word)) change(word, word);
    else if (last && 'same' in last) last.same += word;
    else out.push({ same: word });
    i = pi + 1;
    j = pj + 1;
  });
  change(a.slice(i).join(''), b.slice(j).join(''));
  return out;
}
/** Reddedilen değişikliklerde eski, ötekilerde yeni metin kalır. */
export const applyChanges = (list: Change[], rejected: ReadonlySet<number>) => list.map((c, i) => ('same' in c ? c.same : rejected.has(i) ? c.before : c.after)).join('');
