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
