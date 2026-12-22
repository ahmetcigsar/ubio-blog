// Benzer görseller: aynı fotoğrafın yeniden boyutlandırılmış ya da yeniden kaydedilmiş kopyaları. Her görselden küçük bir
// "görünüş izi" çıkarılır: 9×9 piksele indirilen görselde komşu piksellerin aydınlık farkları (128 bit) ve dört
// köşenin ortalama rengi. İki iz birbirine yakınsa ve en-boy oranları aynıysa görseller aynı fotoğraf sayılır.
import { tinyPixels } from '@platform/resize';

const SIDE = 9;
/** Bundan küçük aydınlık farkı "fark yok" sayılır: düz alanlardaki sıkıştırma kırıntısı izi değiştirmesin. */
const STEP = 4;
/** Aynı fotoğrafın kopyalarında 128 bitten en çok bu kadarı farklı çıkar. */
const MAX_BITS = 8;
/** Köşe renklerinde (0–255) kabul edilen en büyük fark. */
const MAX_COLOR = 16;

/** Görselin görünüş izi (56 onaltılık basamak: 32 iz, 24 renk); çıkarılamazsa '-'. */
export async function lookOf(data: Uint8Array): Promise<string> {
  const px = await tinyPixels(data, SIDE, SIDE).catch(() => null);
  if (!px) return '-';
  const light = Array.from({ length: SIDE * SIDE }, (_, i) => 0.299 * px[i * 3]! + 0.587 * px[i * 3 + 1]! + 0.114 * px[i * 3 + 2]!);
  const bits: number[] = [];
  for (let y = 0; y < SIDE - 1; y++)
    for (let x = 0; x < SIDE - 1; x++) {
      const at = light[y * SIDE + x]!;
      bits.push(at > light[y * SIDE + x + 1]! + STEP ? 1 : 0, at > light[(y + 1) * SIDE + x]! + STEP ? 1 : 0);
    }
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) hex += ((bits[i]! << 3) | (bits[i + 1]! << 2) | (bits[i + 2]! << 1) | bits[i + 3]!).toString(16);
  const half = Math.floor(SIDE / 2);
  for (const [fromX, fromY] of [[0, 0], [half, 0], [0, half], [half, half]] as const)
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let y = fromY; y < fromY + half; y++) for (let x = fromX; x < fromX + half; x++) sum += px[(y * SIDE + x) * 3 + c]!;
      hex += Math.round(sum / (half * half)).toString(16).padStart(2, '0');
    }
  return hex;
}

interface Look { id: string; bits: number[]; colors: number[]; ratio: number | null }
const LOOK = /^[0-9a-f]{56}$/;
const popcount = (n: number) => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

const near = (a: Look, b: Look) => {
  let bits = 0;
  for (let i = 0; i < 4; i++) if ((bits += popcount(a.bits[i]! ^ b.bits[i]!)) > MAX_BITS) return false;
  for (let i = 0; i < 12; i++) if (Math.abs(a.colors[i]! - b.colors[i]!) > MAX_COLOR) return false;
  return a.ratio === null || b.ratio === null || Math.abs(a.ratio / b.ratio - 1) < 0.03;
};

type Row = { id: string; hash: string | null; look: string | null; width: number | null; height: number | null };
let last: { key: string; groups: Map<string, string[]> } | null = null;
/** Birbirinin aynısı ya da benzeri olan görsellerin kümeleri: görsel kimliğinden kümesindeki bütün kimliklere (kendisi
 *  dahil). Tek başına duran görsel haritada yoktur. Her görsel ötekilerle karşılaştırıldığı için sonuç, görseller
 *  değişene kadar saklanır: alt metin ya da etiket değişince yeniden hesaplanmaz. */
export function likeGroups(rows: Row[]) {
  const key = rows.map((r) => `${r.id}${r.hash}${r.look}${r.width}x${r.height}`).join();
  if (last?.key !== key) last = { key, groups: group(rows) };
  return last.groups;
}
function group(rows: Row[]) {
  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const root = (id: string): string => {
    let at = id;
    while (parent.get(at) !== at) at = parent.get(at)!;
    parent.set(id, at);
    return at;
  };
  const join = (a: string, b: string) => void parent.set(root(a), root(b));
  const byHash = new Map<string, string>();
  const looks: Look[] = [];
  for (const r of rows) {
    if (r.hash && r.hash !== '-') {
      const same = byHash.get(r.hash);
      if (same) join(r.id, same);
      else byHash.set(r.hash, r.id);
    }
    if (r.look && LOOK.test(r.look)) {
      looks.push({
        id: r.id,
        bits: [0, 8, 16, 24].map((i) => parseInt(r.look!.slice(i, i + 8), 16) | 0),
        colors: Array.from({ length: 12 }, (_, i) => parseInt(r.look!.slice(32 + i * 2, 34 + i * 2), 16)),
        ratio: r.width && r.height ? r.width / r.height : null,
      });
    }
  }
  for (let i = 0; i < looks.length; i++) for (let j = i + 1; j < looks.length; j++) if (near(looks[i]!, looks[j]!)) join(looks[i]!.id, looks[j]!.id);
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const at = root(r.id);
    const list = groups.get(at);
    if (list) list.push(r.id);
    else groups.set(at, [r.id]);
  }
  return new Map([...groups.values()].filter((g) => g.length > 1).flatMap((g) => g.map((id) => [id, g] as const)));
}
