// Giriş sayfasının görünüm ayarı: bozuk kayıt sayfayı bozmaz, tanınmayan değerler varsayılana döner.
import { describe, expect, it } from 'vitest';
import { LOGIN_DEFAULTS, LOGIN_TITLE_MAX, normalizeLoginLook } from '@/lib/login-look';

describe('giriş sayfasının görünümü', () => {
  it('eksik, bozuk ve tanınmayan değerler varsayılanı alır', () => {
    for (const v of [null, undefined, 'x', 3, [], {}, { design: 'yok', tone: 7, scheme: {}, title: 1, motion: 'on', image: '../x"' }]) expect(normalizeLoginLook(v)).toEqual(LOGIN_DEFAULTS);
  });
  it('geçerli değerler korunur, başlık sadeleşir ve kısalır', () => {
    expect(normalizeLoginLook({ design: 'photo', tone: 'read', scheme: 'dark', title: '  Hoş \n geldin ', motion: false, image: 'abcDEF_-1234' })).toEqual({ design: 'photo', tone: 'read', scheme: 'dark', title: 'Hoş geldin', motion: false, image: 'abcDEF_-1234' });
    expect(normalizeLoginLook({ title: 'a'.repeat(200) }).title).toHaveLength(LOGIN_TITLE_MAX);
  });
  it('gelmeyen alan verilen temelden alınır', () => {
    expect(normalizeLoginLook({ tone: 'watch' }, { ...LOGIN_DEFAULTS, design: 'plain', image: 'abc' })).toMatchObject({ design: 'plain', tone: 'watch', image: 'abc' });
  });
});
