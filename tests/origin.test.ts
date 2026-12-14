// Köken denetimi: başka siteden gönderilen form reddedilir; denetim çalışma anındaki site adresine göredir.
import { describe, expect, it } from 'vitest';
import { isCrossSiteForm, siteOrigins } from '../src/lib/server/origin';

const SITE = 'https://ornek.com';
const req = (headers: Record<string, string>, method = 'POST') => new Request('http://localhost:4321/iletisim', { method, headers });
const form = { 'content-type': 'application/x-www-form-urlencoded' };

describe('köken denetimi', () => {
  it('sitenin kendi kökeni ve www eşi kabul edilir', () => {
    expect(siteOrigins(SITE)).toEqual(['https://ornek.com', 'https://www.ornek.com']);
    expect(siteOrigins('https://www.ornek.com')).toEqual(['https://www.ornek.com', 'https://ornek.com']);
    expect(siteOrigins('http://127.0.0.1:4399')[0]).toBe('http://127.0.0.1:4399');
    expect(isCrossSiteForm(req({ ...form, origin: 'https://ornek.com' }), SITE)).toBe(false);
    expect(isCrossSiteForm(req({ ...form, origin: 'https://www.ornek.com' }), SITE)).toBe(false);
  });

  it('başka sitenin formu reddedilir', () => {
    expect(isCrossSiteForm(req({ ...form, origin: 'https://kotu.example' }), SITE)).toBe(true);
    expect(isCrossSiteForm(req({ 'content-type': 'multipart/form-data; boundary=x', origin: 'https://kotu.example' }), SITE)).toBe(true);
    // Derleme anındaki ya da isteğin göründüğü adres (localhost) köken sayılmaz.
    expect(isCrossSiteForm(req({ ...form, origin: 'http://localhost:4321' }), SITE)).toBe(true);
    // Gövde türü yazılmamış istek de form sayılır.
    expect(isCrossSiteForm(req({ origin: 'https://kotu.example' }), SITE)).toBe(true);
    // Alt alan adı ya da benzer ad aynı köken değildir.
    expect(isCrossSiteForm(req({ ...form, origin: 'https://ornek.com.kotu.example' }), SITE)).toBe(true);
    expect(isCrossSiteForm(req({ ...form, origin: 'http://ornek.com' }), SITE)).toBe(true);
  });

  it('tarayıcının Sec-Fetch-Site başlığı varsa ona bakılır', () => {
    expect(isCrossSiteForm(req({ ...form, 'sec-fetch-site': 'same-origin' }), SITE)).toBe(false);
    expect(isCrossSiteForm(req({ ...form, 'sec-fetch-site': 'cross-site', origin: 'https://ornek.com' }), SITE)).toBe(true);
    expect(isCrossSiteForm(req({ ...form, 'sec-fetch-site': 'same-site' }), SITE)).toBe(true);
  });

  it('okuma istekleri, JSON gövdeler ve tarayıcı dışı istekler denetlenmez', () => {
    expect(isCrossSiteForm(req({ origin: 'https://kotu.example' }, 'GET'), SITE)).toBe(false);
    expect(isCrossSiteForm(req({ 'content-type': 'application/json', origin: 'https://kotu.example' }), SITE)).toBe(false);
    // Webmention ve tek tıkla abonelikten çıkış: Origin de Sec-Fetch-Site da yok.
    expect(isCrossSiteForm(req(form), SITE)).toBe(false);
  });

  it('geliştirmede isteğin kendi adresi de kabul edilir', () => {
    expect(isCrossSiteForm(req({ ...form, origin: 'http://192.168.1.5:4321' }), 'http://localhost:4321')).toBe(true);
    expect(isCrossSiteForm(req({ ...form, origin: 'http://192.168.1.5:4321' }), 'http://localhost:4321', ['http://192.168.1.5:4321'])).toBe(false);
  });
});
