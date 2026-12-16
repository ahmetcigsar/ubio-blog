// Küçük QR kodu üretici (ISO/IEC 18004): bayt kipi, M düzeyi hata düzeltme, sürüm 1–10 (en çok 213 bayt). Bir adres için
// yeterlidir; tarayıcıda da sunucuda da çalışır.
const EC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** GF(2^8) çarpımı (0x11D). */
function mul(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisor(degree: number) {
  const out = Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) out[j] = mul(out[j]!, root) ^ (out[j + 1] ?? 0);
    root = mul(root, 2);
  }
  return out;
}
function remainder(data: number[], div: number[]) {
  const out = div.map(() => 0);
  for (const b of data) {
    const factor = b ^ out.shift()!;
    out.push(0);
    div.forEach((c, i) => (out[i]! ^= mul(c, factor)));
  }
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Metnin QR kodu: satır satır koyu (true) ve açık kareler. Metin sığmıyorsa hata. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const dataSize = (v: number) => TOTAL[v - 1]! - EC_PER_BLOCK[v - 1]! * BLOCKS[v - 1]!;
  const lengthBits = (v: number) => (v < 10 ? 8 : 16);
  let version = 1;
  while (version <= 10 && 4 + lengthBits(version) + bytes.length * 8 > dataSize(version) * 8) version++;
  if (version > 10) throw new RangeError('Text is too long for a QR code.');

  // Veri: kip, uzunluk, baytlar, bitirici ve dolgu.
  const bits: number[] = [];
  const push = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(4, 4);
  push(bytes.length, lengthBits(version));
  for (const b of bytes) push(b, 8);
  const capacity = dataSize(version) * 8;
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));

  // Bloklara bölünür, her birine hata düzeltme eklenir ve baytlar sırayla karılır.
  const ecLen = EC_PER_BLOCK[version - 1]!;
  const count = BLOCKS[version - 1]!;
  const short = Math.floor(data.length / count);
  const longFrom = count - (data.length % count);
  const div = divisor(ecLen);
  let at = 0;
  const blocks = Array.from({ length: count }, (_, i) => {
    const d = data.slice(at, (at += short + (i >= longFrom ? 1 : 0)));
    return { d, ec: remainder(d, div) };
  });
  const stream: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.d.length) stream.push(b.d[i]!);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) stream.push(b.ec[i]!);

  const size = version * 4 + 17;
  const m = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    m[y]![x] = dark;
    fixed[y]![x] = true;
  };
  for (let i = 0; i < size; i++) (set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0));
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
    }
  }
  const al = ALIGN[version - 1]!;
  al.forEach((cx, i) => al.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask: number) => {
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const v = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      (set(a, b, ((v >>> i) & 1) === 1), set(b, a, ((v >>> i) & 1) === 1));
    }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = ((right + 1) & 2) === 0 ? size - 1 - n : n;
      if (!fixed[y]![x] && i < stream.length * 8) {
        m[y]![x] = ((stream[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }

  // Maske: okunması en kolay desen (en düşük ceza) seçilir.
  const apply = (mask: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && MASKS[mask]!(x, y)) m[y]![x] = !m[y]![x]; };
  let best = 0;
  let low = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    apply(mask);
    format(mask);
    const p = penalty(m);
    if (p < low) (low = p, best = mask);
    apply(mask);
  }
  apply(best);
  format(best);
  return m;
}

function penalty(m: boolean[][]) {
  const size = m.length;
  let score = 0;
  const lines = [...m, ...m.map((_, x) => m.map((row) => row[x]!))];
  for (const line of lines) {
    const s = line.map((b) => (b ? '1' : '0')).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    for (let i = 0; i + 11 <= size; i++) if (s.startsWith('10111010000', i) || s.startsWith('00001011101', i)) score += 40;
  }
  for (let y = 0; y + 1 < size; y++) for (let x = 0; x + 1 < size; x++) if (m[y]![x] === m[y]![x + 1] && m[y]![x] === m[y + 1]![x] && m[y]![x] === m[y + 1]![x + 1]) score += 3;
  const dark = m.flat().filter(Boolean).length;
  return score + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}

/** Kodun çevresinde bırakılması gereken açık kare sayısı. */
export const QR_MARGIN = 4;

/** Beyaz zeminde siyah SVG; her ölçüde keskin basılır. */
export function qrSvg(text: string) {
  const m = qrMatrix(text);
  const n = m.length + QR_MARGIN * 2;
  const d = m.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + QR_MARGIN} ${y + QR_MARGIN}h1v1h-1z`] : []))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
