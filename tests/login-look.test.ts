// Giriş sayfasının görünüm ayarı: bozuk kayıt sayfayı bozmaz, tanınmayan değerler varsayılana döner.
import { describe, expect, it } from 'vitest';
import { LOGIN_DEFAULTS, LOGIN_DESIGNS, LOGIN_PHOTOS_MAX, LOGIN_TITLE_MAX, loginLookOf, normalizeLoginLook, photoOfDay } from '@/lib/login-look';
import { signature } from '@/lib/signature';

describe('giriş sayfasının görünümü', () => {
  it('eksik, bozuk ve tanınmayan değerler varsayılanı alır', () => {
    for (const v of [null, undefined, 'x', 3, [], {}, { design: 'yok', tone: 7, scheme: {}, title: 1, motion: 'on', image: '../x"' }, { color: 'red;}', brand: 'x', leaves: ['yok', 3], photos: [null, 'x', { id: '../x' }], dim: 'x', blur: NaN, greet: 'on', heading: 3, photoStyle: 'yok', side: 1, live: 'on' }]) expect(normalizeLoginLook(v)).toEqual(LOGIN_DEFAULTS);
  });
  it('varsayılan, Sade tasarımın ışıltılı ve açık hâlidir', () => {
    expect(LOGIN_DESIGNS[0]).toBe('plain');
    expect(LOGIN_DEFAULTS).toMatchObject({ design: 'plain', tone: 'sections', scheme: 'light', corners: 'round', ground: 'glow' });
  });
  it('geçerli değerler korunur, metinler sadeleşir ve kısalır', () => {
    expect(normalizeLoginLook({ design: 'photo', tone: 'custom', color: '#AABBCC', scheme: 'dark', heading: 'own', title: '  Hoş \n geldin ', motion: false, corners: 'soft', leaves: ['plant', 'yok', 'game', 'camera'], photoStyle: 'soft' })).toEqual({
      ...LOGIN_DEFAULTS, design: 'photo', tone: 'custom', color: '#aabbcc', scheme: 'dark', heading: 'own', title: 'Hoş geldin', motion: false, corners: 'soft', leaves: ['plant', 'film', 'game', 'camera'], photoStyle: 'soft',
    });
    expect(normalizeLoginLook({ title: 'a'.repeat(200) }).title).toHaveLength(LOGIN_TITLE_MAX);
  });
  it('gelmeyen alan verilen temelden alınır', () => {
    const photos = [{ id: 'abc', x: 10, y: 20 }];
    expect(normalizeLoginLook({ tone: 'accent' }, { ...LOGIN_DEFAULTS, design: 'plain', photos })).toMatchObject({ design: 'plain', tone: 'accent', photos });
  });
  it('eski kaydın ayrı ayarları bugünkü seçimlerin en yakınına taşınır', () => {
    expect(normalizeLoginLook({ tone: 'watch' })).toMatchObject({ tone: 'custom', color: '#d4175f' });
    expect(normalizeLoginLook({ title: 'Merhaba', greet: false })).toMatchObject({ heading: 'own', title: 'Merhaba' });
    expect(normalizeLoginLook({ title: 'Merhaba', greet: true }).heading).toBe('greet');
    expect(normalizeLoginLook({ title: '', greet: false }).heading).toBe('default');
    expect([{ glass: true, dim: 40 }, { dim: 30 }, { blur: 5 }, { dim: 5, blur: 0, glass: false }].map((x) => normalizeLoginLook(x).photoStyle)).toEqual(['frosted', 'soft', 'soft', 'clear']);
    // Formda gelmeyen seçim, taşınan değeri silmez.
    expect(normalizeLoginLook({ heading: undefined, title: 'Merhaba' }).heading).toBe('own');
    // Yeni kayıtta seçimin kendisi geçerlidir.
    expect(normalizeLoginLook({ heading: 'default', title: 'Merhaba' })).toMatchObject({ heading: 'default', title: 'Merhaba' });
  });
  it('eski kayıttaki tek görsel listeye taşınır; yinelenen ve fazla görsel alınmaz', () => {
    expect(normalizeLoginLook({ image: 'abcDEF_-1234' }).photos).toEqual([{ id: 'abcDEF_-1234', x: 50, y: 50 }]);
    expect(normalizeLoginLook({ image: 'eski', photos: [] }).photos).toEqual([]);
    expect(normalizeLoginLook({ photos: [{ id: 'a', x: 12.6, y: 500 }, { id: 'a', x: 1, y: 1 }] }).photos).toEqual([{ id: 'a', x: 13, y: 100 }]);
    expect(normalizeLoginLook({ photos: Array.from({ length: 20 }, (_, i) => ({ id: `g${i}` })) }).photos).toHaveLength(LOGIN_PHOTOS_MAX);
  });
  it('form okunur: işaretsiz kutu kapalıdır, formda olmayan alan kayıtlı değeri korur', () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ design: 'mosaic', leaf0: 'camera', photoStyle: 'frosted', heading: 'greet', photos: '[{"id":"a","x":1,"y":2}]' })) form.set(k, v);
    const base = { ...LOGIN_DEFAULTS, title: 'Merhaba', ground: 'dots' as const };
    expect(normalizeLoginLook(loginLookOf(form), base)).toEqual({ ...base, design: 'mosaic', leaves: ['camera', 'film', 'books', 'record'], photoStyle: 'frosted', heading: 'greet', motion: false, live: false, photos: [{ id: 'a', x: 1, y: 2 }] });
    form.set('photos', 'bozuk');
    expect(normalizeLoginLook(loginLookOf(form), { ...base, photos: [{ id: 'b', x: 0, y: 0 }] }).photos).toEqual([{ id: 'b', x: 0, y: 0 }]);
  });
  it('görseller gün gün sırayla gösterilir', () => {
    const days = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((d) => photoOfDay(3, d));
    expect(new Set(days.slice(0, 3)).size).toBe(3);
    expect(days[3]).toBe(days[0]);
    expect(photoOfDay(0, '2027-01-01')).toBe(0);
  });
});

describe('el yazısı', () => {
  it('Latin harfleri ve aksanlar tek çizgiyle yazılır', () => {
    for (const name of ['Agatha', 'Çiğdem', 'IŞIL', 'Öykü Ünal', 'José', 'Bjørn', 'Weiß', "O'Neil"]) expect(signature(name)?.line, name).toMatch(/^M[-\d. ]+C[-\d. C]+$/);
    // Noktasız ı'nın noktası yoktur, i'ninki vardır.
    expect(signature('ı')!.marks).toBe('');
    expect(signature('i')!.marks).not.toBe('');
    expect(signature('agatha')!.width).toBeGreaterThan(signature('ali')!.width);
  });
  it('yazılamayan ad null döner', () => {
    for (const name of ['', '  ', '太郎', 'Иван', 'محمد', 'a1', 'a<b']) expect(signature(name), name).toBeNull();
  });
});
