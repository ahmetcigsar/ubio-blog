// Latin dışı yazılı paylaşım kartları: hangi yazı tipinin gerektiği, satır bölme ve yazı tipi indirilemeyince ne olduğu.
// Google Fonts'a istek atılmaz: fetch testte kapalıdır.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptsOf } from '../src/lib/server/og-fonts';
import { breakLines } from '../src/lib/server/og-text';

const fetched = vi.fn(() => Promise.reject(new Error('ağ kapalı')));
beforeEach(() => void vi.stubGlobal('fetch', fetched));
afterEach(() => void (vi.unstubAllGlobals(), fetched.mockClear()));

describe('yazı tipi seçimi', () => {
  it('Latin metin sitenin kendi yazı tipiyle yazılır', () => {
    expect(scriptsOf('Işıklar sönmeden — Café & 2026', 'tr')).toEqual([]);
  });
  it('Çin kökenli harflerin tipi dile göre seçilir', () => {
    expect(scriptsOf('映画', 'ja')).toEqual(['jp']);
    expect(scriptsOf('电影', 'zh-Hans')).toEqual(['sc']);
    // Dili bilinmeyen bir sayfada kana varsa metin Japoncadır.
    expect(scriptsOf('観たもの', 'en')).toEqual(['jp']);
    expect(scriptsOf('한국어 ไทย العربية', 'en')).toEqual(['arabic', 'thai', 'kr']);
  });
});

describe('satır bölme', () => {
  it('boşluksuz yazılar kelime sınırından bölünür, noktalama satır başında kalmaz', () => {
    const { lines, fits } = breakLines('明かりが消える、その直前に映画館で考えていること', 80, 900, 3, 'ja');
    expect(fits).toBe(true);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('明かりが消える、その直前に映画館で考えていること');
    for (const l of lines) expect(l).not.toMatch(/^[、。」）]/);
  });
  it('sığmayan metin üç nokta ile kesilir', () => {
    const { lines, fits } = breakLines('كلمة '.repeat(80), 80, 900, 3, 'ar');
    expect(fits).toBe(false);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(/…$/);
  });
});

describe('kart', () => {
  const png = (b: Uint8Array) => Buffer.from(b.subarray(1, 4)).toString() === 'PNG';
  it('yazı tipi indirilemezse kart o yazı olmadan üretilir ve eksik sayılır', async () => {
    const { renderOg } = await import('../src/lib/server/og');
    const card = { color: '#7089ff', kicker: '記事', title: '灯りが消える前に', subtitle: '2026', site: 'Ada' };
    const first = await renderOg(card, 'ja');
    expect(png(first.png)).toBe(true);
    expect(first.complete).toBe(false);
    expect(fetched).toHaveBeenCalledTimes(1);
    // Hemen ardından gelen istek indirmeyi yeniden denemez.
    await renderOg(card, 'ja');
    expect(fetched).toHaveBeenCalledTimes(1);
  });
  it('Latin kart için indirme yapılmaz', async () => {
    const { renderOg } = await import('../src/lib/server/og');
    const r = await renderOg({ color: '#7089ff', kicker: 'Writing', title: 'Hello', site: 'Ada' }, 'en');
    expect(r.complete && png(r.png)).toBe(true);
    expect(fetched).not.toHaveBeenCalled();
  });
});
