// Yüklenen görselin üstverisi (konum, cihaz) saklanmadan önce atılır; pikseller, renk profili ve görselin yönü kalır.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { looksLike, stripMetadata, svgSize } from '../src/lib/server/image-meta';

const EXIF = { IFD0: { Make: 'Gizli Kamera', Copyright: 'Gizli Sahip' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 0/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '29/1 0/1 0/1' } };
const photo = () => sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 30 } } });
const pixels = async (data: Uint8Array) => (await sharp(data).raw().toBuffer()).toString('base64');
const text = (data: Uint8Array) => Buffer.from(data).toString('latin1');

describe('üstveri temizliği', () => {
  it('JPEG: konum ve cihaz bilgisi gider, pikseller ve yön kalır', async () => {
    const original = new Uint8Array(await photo().jpeg().withExif(EXIF).withMetadata({ orientation: 6 }).toBuffer());
    expect(text(original)).toContain('Gizli Kamera');
    const clean = stripMetadata(original, 'jpg');
    expect(clean.byteLength).toBeLessThan(original.byteLength);
    expect(text(clean)).not.toContain('Gizli Kamera');
    expect(text(clean)).not.toContain('Gizli Sahip');
    const meta = await sharp(clean).metadata();
    expect(meta.orientation).toBe(6);
    expect(await pixels(clean)).toBe(await pixels(original));
    // İkinci kez temizlemek bir şey değiştirmez (aynı dosya aynı özeti verir: yinelenen yükleme tanınır).
    expect(Buffer.from(stripMetadata(clean, 'jpg')).equals(Buffer.from(clean))).toBe(true);
  });

  it('JPEG: yönü olmayan görselde EXIF hiç kalmaz; renk profili korunur', async () => {
    const original = new Uint8Array(await photo().jpeg().withExif(EXIF).withIccProfile('p3').toBuffer());
    const clean = stripMetadata(original, 'jpg');
    const meta = await sharp(clean).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeDefined();
    expect(await pixels(clean)).toBe(await pixels(original));
  });

  it('JPEG: görüntü bittikten sonra eklenen veri (hareketli fotoğrafın videosu) atılır', async () => {
    const jpeg = new Uint8Array(await photo().jpeg().toBuffer());
    const withTail = new Uint8Array([...jpeg, ...Buffer.from('ftypmp4 gizli video ve konum')]);
    const clean = stripMetadata(withTail, 'jpg');
    expect(text(clean)).not.toContain('gizli video');
    expect(clean.at(-2)).toBe(0xff);
    expect(clean.at(-1)).toBe(0xd9);
    expect(await pixels(clean)).toBe(await pixels(jpeg));
  });

  it('aşamalı (progressive) JPEG bozulmaz', async () => {
    const original = new Uint8Array(await photo().jpeg({ progressive: true }).withExif(EXIF).toBuffer());
    const clean = stripMetadata(original, 'jpg');
    expect(text(clean)).not.toContain('Gizli Kamera');
    expect(await pixels(clean)).toBe(await pixels(original));
  });

  it.each([['png', 'png'], ['webp', 'webp'], ['avif', 'avif']] as const)('%s: EXIF gider, görsel açılır', async (format, ext) => {
    const original = new Uint8Array(await photo()[format]().withExif(EXIF).toBuffer());
    expect(text(original)).toContain('Gizli Kamera');
    const clean = stripMetadata(original, ext);
    expect(text(clean)).not.toContain('Gizli Kamera');
    expect(text(clean)).not.toContain('Gizli Sahip');
    const meta = await sharp(clean).metadata();
    expect([meta.width, meta.height]).toEqual([64, 48]);
    expect(await pixels(clean)).toBe(await pixels(original));
  });

  it('bozuk ya da tanınmayan dosya olduğu gibi döner', () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const ext of ['jpg', 'png', 'webp', 'avif', 'gif']) expect(stripMetadata(junk, ext)).toBe(junk);
  });
});

describe('dosya imzası', () => {
  it('içerik bildirilen türe uymalıdır', async () => {
    const png = new Uint8Array(await photo().png().toBuffer());
    expect(looksLike(png, 'png')).toBe(true);
    expect(looksLike(png, 'jpg')).toBe(false);
    expect(looksLike(new TextEncoder().encode('%PDF-1.7\n'), 'pdf')).toBe(true);
    expect(looksLike(new TextEncoder().encode('<html><script>alert(1)</script>'), 'pdf')).toBe(false);
    expect(looksLike(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'svg')).toBe(true);
  });

  it('SVG ölçüsü özniteliklerden ya da viewBox’tan okunur', () => {
    const svg = (attrs: string) => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}></svg>`);
    expect(svgSize(svg('width="120" height="80"'))).toEqual({ width: 120, height: 80 });
    expect(svgSize(svg('viewBox="0 0 300 150"'))).toEqual({ width: 300, height: 150 });
    expect(svgSize(svg(''))).toEqual({ width: null, height: null });
  });
});
