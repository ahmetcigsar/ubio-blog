// Yüklenen görselin üstverisini atar: konum (GPS), cihaz, tarih, küçük önizleme ve yazılım notları özgün dosyayla
// birlikte herkese açık adrese çıkmasın. Piksellere dokunulmaz (yeniden kodlama yok): yalnızca üstveri bölümleri
// çıkarılır. Renk profili (ICC) kalır; görselin yönü (EXIF Orientation) tek alanlık küçük bir EXIF ile korunur,
// yoksa telefon fotoğrafları yan dururdu. Çözülemeyen dosya olduğu gibi döner.
//
// Saf JavaScript'tir: iki hedefte de (Node, Cloudflare) aynı çalışır.

const ascii = (d: Uint8Array, at: number, n: number) => String.fromCharCode(...d.subarray(at, at + n));
const be16 = (d: Uint8Array, at: number) => (d[at]! << 8) | d[at + 1]!;
const be32 = (d: Uint8Array, at: number) => ((d[at]! << 24) | (d[at + 1]! << 16) | (d[at + 2]! << 8) | d[at + 3]!) >>> 0;
const le32 = (d: Uint8Array, at: number) => (d[at]! | (d[at + 1]! << 8) | (d[at + 2]! << 16) | (d[at + 3]! << 24)) >>> 0;

function join(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** TIFF verisindeki (EXIF'in gövdesi) yön: 1–8; okunamıyorsa 1. */
function tiffOrientation(t: Uint8Array) {
  if (t.length < 14) return 1;
  const little = t[0] === 0x49 && t[1] === 0x49;
  if (!little && !(t[0] === 0x4d && t[1] === 0x4d)) return 1;
  const u16 = (at: number) => (little ? t[at]! | (t[at + 1]! << 8) : (t[at]! << 8) | t[at + 1]!);
  const u32 = (at: number) => (little ? le32(t, at) : be32(t, at));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) break;
    if (u16(e) === 0x0112) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

/** Yalnızca yönü taşıyan TIFF verisi (26 bayt). */
const orientationTiff = (o: number) =>
  new Uint8Array([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);

// --- JPEG ---
// Bölümler: FF <işaret> <2 bayt uzunluk> <veri>. APP1 (EXIF, XMP), APP13 (IPTC), COM ve tanınmayan APPn atılır;
// APP0 (JFIF), APP2'deki ICC profili ve APP14 (Adobe renk dönüşümü) kalır. Görüntü bittikten (EOI) sonra gelen
// her şey de atılır: "hareketli fotoğraf"ın videosu ve üretici ekleri oradadır.
function stripJpeg(d: Uint8Array) {
  if (d[0] !== 0xff || d[1] !== 0xd8) return d;
  const kept: Uint8Array[] = [];
  let orientation = 1;
  let at = 2;
  let scan = -1;
  while (at + 4 <= d.length) {
    if (d[at] !== 0xff) return d;
    const marker = d[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const len = be16(d, at + 2);
    if (len < 2 || at + 2 + len > d.length) return d;
    if (marker === 0xda) {
      scan = at;
      break;
    }
    const body = at + 4;
    const isExif = marker === 0xe1 && ascii(d, body, 6) === 'Exif\0\0';
    if (isExif) orientation = tiffOrientation(d.subarray(body + 6, at + 2 + len));
    const keep =
      marker === 0xe0 || marker === 0xee || (marker === 0xe2 && ascii(d, body, 12) === 'ICC_PROFILE\0') || !((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe);
    if (keep) kept.push(d.subarray(at, at + 2 + len));
    at += 2 + len;
  }
  if (scan < 0) return d;
  // Tarama verisinde FF00 veridir, FFD0–D7 yeniden başlatma işaretidir; aşamalı JPEG'de taramalar arasında başka
  // bölümler bulunur. İlk gerçek EOI (FFD9) dosyanın sonudur.
  let end = d.length;
  let i = scan + 2 + be16(d, scan + 2);
  while (i + 1 < d.length) {
    if (d[i] !== 0xff) {
      i++;
      continue;
    }
    const m = d[i + 1]!;
    if (m === 0x00 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) i += m === 0xff ? 1 : 2;
    else if (m === 0xd9) {
      end = i + 2;
      break;
    } else {
      if (i + 4 > d.length) break;
      i += 2 + be16(d, i + 2);
    }
  }
  const head: Uint8Array[] = [d.subarray(0, 2)];
  if (orientation > 1) head.push(new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0]), orientationTiff(orientation));
  return join([...head, ...kept, d.subarray(scan, end)]);
}

// --- PNG ---
// Parçalar: <4 bayt uzunluk> <4 harf tür> <veri> <4 bayt CRC>. Metin (tEXt, zTXt, iTXt), EXIF ve tarih atılır.
let crcTable: Uint32Array | null = null;
function crc32(d: Uint8Array) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let c = 0xffffffff;
  for (const b of d) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32be = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

function stripPng(d: Uint8Array) {
  if (ascii(d, 1, 3) !== 'PNG') return d;
  const parts: Uint8Array[] = [d.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= d.length) {
    const len = be32(d, at);
    const type = ascii(d, at + 4, 4);
    const end = at + 12 + len;
    if (end > d.length) return d;
    if (type === 'eXIf') {
      const o = tiffOrientation(d.subarray(at + 8, at + 8 + len));
      if (o > 1) {
        const body = join([new Uint8Array([0x65, 0x58, 0x49, 0x66]), orientationTiff(o)]);
        parts.push(u32be(body.length - 4), body, u32be(crc32(body)));
      }
    } else if (!['tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) parts.push(d.subarray(at, end));
    at = end;
    if (type === 'IEND') break;
  }
  return join(parts);
}

// --- WebP ---
// RIFF kabı: "RIFF" <boyut> "WEBP", ardından <4 harf> <4 bayt boyut (küçük uçlu)> <veri, çift bayta tamamlanır>.
// EXIF ve XMP parçaları atılır; VP8X başlığındaki bayrakları da buna göre düzeltilir.
function stripWebp(d: Uint8Array) {
  if (ascii(d, 0, 4) !== 'RIFF' || ascii(d, 8, 4) !== 'WEBP') return d;
  const parts: Uint8Array[] = [];
  let orientation = 1;
  let vp8x: Uint8Array | null = null;
  let at = 12;
  while (at + 8 <= d.length) {
    const type = ascii(d, at, 4);
    const len = le32(d, at + 4);
    const end = at + 8 + len + (len & 1);
    if (at + 8 + len > d.length) return d;
    if (type === 'EXIF') {
      const body = d.subarray(at + 8, at + 8 + len);
      orientation = tiffOrientation(ascii(body, 0, 6) === 'Exif\0\0' ? body.subarray(6) : body);
    } else if (type !== 'XMP ') {
      const chunk = d.slice(at, Math.min(end, d.length));
      if (type === 'VP8X') vp8x = chunk;
      parts.push(chunk);
    }
    at = end;
  }
  if (vp8x) vp8x[8] = (vp8x[8]! & ~0x0c) | (orientation > 1 ? 0x08 : 0);
  if (orientation > 1 && vp8x) parts.push(new Uint8Array([0x45, 0x58, 0x49, 0x46, 26, 0, 0, 0]), orientationTiff(orientation));
  const body = join(parts);
  const size = body.length + 4;
  return join([new Uint8Array([0x52, 0x49, 0x46, 0x46, size & 255, (size >>> 8) & 255, (size >>> 16) & 255, size >>> 24, 0x57, 0x45, 0x42, 0x50]), body]);
}

// --- AVIF ---
// ISO BMFF kutuları. Kutuları çıkarmak dosyadaki bütün konum göstergelerini kaydırırdı; bunun yerine EXIF ve XMP
// öğelerinin (iinf → 'Exif' ve 'mime') verisi yerinde sıfırlanır: yapı aynı kalır, içerik boşalır. Görselin yönü
// AVIF'te EXIF'te değil kendi kutusunda (irot/imir) durduğundan etkilenmez.
interface Box { type: string; start: number; body: number; end: number }
function boxes(d: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = be32(d, at);
    let body = at + 8;
    if (size === 1) {
      // 64 bit boyut: üst 32 bit sıfır olmalı (dosya 4 GB'tan küçük).
      if (at + 16 > to || be32(d, at + 8) !== 0) break;
      size = be32(d, at + 12);
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to) break;
    out.push({ type: ascii(d, at + 4, 4), start: at, body, end: at + size });
    at += size;
  }
  return out;
}

function stripAvif(d: Uint8Array) {
  if (ascii(d, 4, 4) !== 'ftyp') return d;
  const meta = boxes(d, 0, d.length).find((b) => b.type === 'meta');
  if (!meta) return d;
  const inner = boxes(d, meta.body + 4, meta.end);
  const iinf = inner.find((b) => b.type === 'iinf');
  const iloc = inner.find((b) => b.type === 'iloc');
  const idat = inner.find((b) => b.type === 'idat');
  if (!iinf || !iloc) return d;

  const drop = new Set<number>();
  const listAt = iinf.body + 4 + (d[iinf.body] === 0 ? 2 : 4);
  for (const e of boxes(d, listAt, iinf.end)) {
    if (e.type !== 'infe') continue;
    const v = d[e.body]!;
    if (v < 2) continue;
    const id = v === 2 ? be16(d, e.body + 4) : be32(d, e.body + 4);
    const type = ascii(d, e.body + (v === 2 ? 8 : 10), 4);
    if (type === 'Exif' || type === 'mime') drop.add(id);
  }
  if (!drop.size) return d;

  const out = d.slice();
  const version = d[iloc.body]!;
  let at = iloc.body + 4;
  const offsetSize = d[at]! >> 4;
  const lengthSize = d[at]! & 15;
  const baseSize = d[at + 1]! >> 4;
  const indexSize = version > 0 ? d[at + 1]! & 15 : 0;
  at += 2;
  const num = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + d[at + i]!;
    at += n;
    return v;
  };
  const items = num(version < 2 ? 2 : 4);
  for (let i = 0; i < items && at < iloc.end; i++) {
    const id = num(version < 2 ? 2 : 4);
    const method = version > 0 ? num(2) & 15 : 0;
    num(2);
    const base = num(baseSize);
    const extents = num(2);
    for (let x = 0; x < extents && at < iloc.end; x++) {
      num(indexSize);
      const offset = num(offsetSize);
      const length = num(lengthSize);
      if (!drop.has(id)) continue;
      // 0: dosyadaki konum; 1: meta kutusundaki idat'ın içi. Başka yöntem (2: öğe) burada kullanılmaz.
      const start = method === 0 ? base + offset : method === 1 && idat ? idat.body + base + offset : -1;
      if (start >= 0 && start + length <= out.length) out.fill(0, start, start + length);
    }
  }
  return out;
}

/** Görselin üstverisi atılmış hâli. `ext`: jpg, png, webp, avif; başka türler (gif) olduğu gibi döner. */
export function stripMetadata(data: Uint8Array, ext: string): Uint8Array {
  try {
    if (ext === 'jpg') return stripJpeg(data);
    if (ext === 'png') return stripPng(data);
    if (ext === 'webp') return stripWebp(data);
    if (ext === 'avif') return stripAvif(data);
  } catch {
    // Bozuk ya da beklenmedik yapı: dosya olduğu gibi kalır, yükleme başarısız olmaz.
  }
  return data;
}

/** Dosyanın başındaki imza bildirilen türe uyuyor mu (yanlış uzantıyla yüklenen dosya saklanmasın). */
export function looksLike(data: Uint8Array, ext: string) {
  const head = ascii(data, 0, Math.min(16, data.length));
  switch (ext) {
    case 'jpg': return data[0] === 0xff && data[1] === 0xd8;
    case 'png': return head.startsWith('\x89PNG');
    case 'gif': return head.startsWith('GIF8');
    case 'webp': return head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP';
    case 'avif': case 'mp4': case 'm4a': return head.slice(4, 8) === 'ftyp';
    case 'pdf': return head.startsWith('%PDF-');
    case 'webm': return data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3;
    case 'ogg': return head.startsWith('OggS');
    case 'wav': return head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE';
    case 'mp3': return head.startsWith('ID3') || (data[0] === 0xff && (data[1]! & 0xe0) === 0xe0);
    case 'svg': return /<svg[\s>]/i.test(new TextDecoder().decode(data.subarray(0, 4096)));
    default: return false;
  }
}

/** SVG'nin ölçüleri: width/height öznitelikleri, yoksa viewBox. */
export function svgSize(data: Uint8Array): { width: number | null; height: number | null } {
  const tag = new TextDecoder().decode(data.subarray(0, 8192)).match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const px = (name: string) => {
    const v = tag.match(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`))?.[1];
    return v ? Math.round(Number(v)) || null : null;
  };
  const box = tag.match(/\sviewBox="[\d.\s,-]*?([\d.]+)[\s,]+([\d.]+)\s*"/);
  return { width: px('width') ?? (box ? Math.round(Number(box[1])) || null : null), height: px('height') ?? (box ? Math.round(Number(box[2])) || null : null) };
}
