// Panel adresi: dış adres ile sayfa dosyalarının yolu arasındaki çeviri ve Güvenlik sayfasındaki ayarın kuralları.
import { afterEach, describe, expect, it } from 'vitest';
import { adm, adminBase, fromInternalAdmin, isCustomAdmin, setAdminBase, toInternalAdmin } from '../src/lib/admin-path';

afterEach(() => setAdminBase('admin'));

describe('panel adresi çevirisi', () => {
  it('varsayılan adres /admin; sayfa dosyalarının yoluna çevrilir', () => {
    expect(adminBase()).toBe('/admin');
    expect(isCustomAdmin()).toBe(false);
    expect(adm()).toBe('/admin');
    expect(adm('/yazilar/3?dil=en')).toBe('/admin/yazilar/3?dil=en');
    expect(toInternalAdmin('/admin')).toBe('/yonetim');
    expect(toInternalAdmin('/admin/yazilar/3')).toBe('/yonetim/yazilar/3');
    expect(fromInternalAdmin('/yonetim/giris')).toBe('/admin/giris');
  });

  it('adresle başlayan başka sözcükler panel sayılmaz', () => {
    expect(toInternalAdmin('/administrator')).toBeNull();
    expect(toInternalAdmin('/yazilar/admin')).toBeNull();
    expect(fromInternalAdmin('/yonetimsel')).toBeNull();
  });

  it('değiştirilen adres hemen geçerlidir; varsayılan adres artık panel değildir', () => {
    setAdminBase('ofis');
    expect(isCustomAdmin()).toBe(true);
    expect(adm('/guvenlik')).toBe('/ofis/guvenlik');
    expect(toInternalAdmin('/ofis/site')).toBe('/yonetim/site');
    expect(toInternalAdmin('/admin/site')).toBeNull();
    expect(fromInternalAdmin('/yonetim')).toBe('/ofis');
  });
});

describe('panel adresi ayarı', () => {
  it('kaydedilen adres okunur; varsayılana dönünce ayar boşalır', async () => {
    const { adminSegment, saveAdminSegment, syncAdminBase } = await import('../src/lib/server/panel-path');
    const { getSetting } = await import('../src/lib/server/site-settings');
    expect(adminSegment()).toBe('admin');
    expect(saveAdminSegment(' /Ofis-2/ ')).toBe(true);
    expect(adminSegment()).toBe('ofis-2');
    expect(adm()).toBe('/ofis-2');
    // Aynı adres yeniden kaydedilince değişiklik sayılmaz.
    expect(saveAdminSegment('ofis-2')).toBe(false);
    // Bellekteki değer kaybolsa da (yeniden başlatma) ayardan geri gelir.
    setAdminBase('admin');
    expect(syncAdminBase()).toBe('/ofis-2');
    expect(saveAdminSegment('admin')).toBe(true);
    expect(getSetting('adminPath')).toBe('');
    expect(adm()).toBe('/admin');
  });

  it('biçime uymayan, ayrılmış ya da kullanımdaki adres reddedilir', async () => {
    const { saveAdminSegment, PanelPathError } = await import('../src/lib/server/panel-path');
    const { listCategories } = await import('../src/lib/server/categories');
    for (const bad of ['', 'ab', '-ofis', 'ofis-', 'o fis', 'ofis/panel', 'ofis.html', 'çalışma', 'a'.repeat(41)]) expect(() => saveAdminSegment(bad), bad).toThrow(PanelPathError);
    // Sitenin kendi adresleri (her dilde), dil kodları ve panelin eski adresi.
    for (const taken of ['yazilar', 'posts', 'api', 'media', 'yonetim']) expect(() => saveAdminSegment(taken), taken).toThrow(PanelPathError);
    // Var olan bir kategorinin adresi.
    const slug = listCategories()[0]?.slug;
    expect(slug).toBeTruthy();
    expect(() => saveAdminSegment(slug!)).toThrow(/kategorisinde/);
    expect(adm()).toBe('/admin');
  });

  it('panelin adresi kategori ve sayfa adresi olarak alınamaz', async () => {
    const { reservedSegments } = await import('../src/lib/i18n');
    const { saveAdminSegment } = await import('../src/lib/server/panel-path');
    expect(reservedSegments('tr').has('admin')).toBe(true);
    saveAdminSegment('ofis');
    expect(reservedSegments('tr').has('ofis')).toBe(true);
    // Varsayılan adres, panel başka yerdeyken de ayrılmış kalır: geri dönüş her zaman mümkün olmalı.
    expect(reservedSegments('tr').has('admin')).toBe(true);
    saveAdminSegment('admin');
  });
});
