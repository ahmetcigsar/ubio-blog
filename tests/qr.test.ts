import { describe, expect, it } from 'vitest';
import { qrMatrix, qrSvg } from '../src/lib/qr';

const show = (m: boolean[][]) => m.map((r) => r.map((b) => (b ? '#' : '.')).join(''));

describe('QR kodu', () => {
  it('metnin uzunluğuna göre boyut seçer; sığmayan metinde hata verir', () => {
    expect(qrMatrix('https://a.bio')).toHaveLength(21);
    expect(qrMatrix(`https://example.com/${'a'.repeat(60)}`)).toHaveLength(37);
    expect(qrMatrix('a'.repeat(213))).toHaveLength(57);
    expect(() => qrMatrix('a'.repeat(214))).toThrow(RangeError);
  });

  it('üç köşede konum deseni ve aralarında zamanlama çizgisi vardır', () => {
    const m = show(qrMatrix('https://example.com/links'));
    const eye = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######'];
    expect(m.slice(0, 7).map((r) => r.slice(0, 7))).toEqual(eye);
    expect(m.slice(0, 7).map((r) => r.slice(-7))).toEqual(eye);
    expect(m.slice(-7).map((r) => r.slice(0, 7))).toEqual(eye);
    expect(m[6]!.slice(8, -8)).toMatch(/^(#\.)*#$/);
  });

  it('SVG kodun çevresinde dört karelik boşluk bırakır', () => {
    expect(qrSvg('https://a.bio')).toContain('viewBox="0 0 29 29"');
  });
});
