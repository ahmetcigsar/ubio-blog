// Panel adresi: dış adres ile sayfa dosyalarının yolu arasındaki çeviri, eski (/yonetim, Türkçe) adreslerin karşılıkları
// ve Güvenlik sayfasındaki ayarın kuralları.
import { afterEach, describe, expect, it } from 'vitest';
import { adm, adminBase, fromInternalAdmin, fromLegacyAdmin, isCustomAdmin, setAdminBase, toInternalAdmin } from '../src/lib/admin-path';

afterEach(() => setAdminBase('admin'));

describe('panel adresi çevirisi', () => {
  it('varsayılan adres /admin; sayfa dosyalarının yoluyla aynıdır', () => {
    expect(adminBase()).toBe('/admin');
    expect(isCustomAdmin()).toBe(false);
    expect(adm()).toBe('/admin');
    expect(adm('/posts/3?lang=en')).toBe('/admin/posts/3?lang=en');
    expect(toInternalAdmin('/admin')).toBe('/admin');
    expect(toInternalAdmin('/admin/posts/3')).toBe('/admin/posts/3');
  });

  it('adresle başlayan başka sözcükler panel sayılmaz', () => {
    expect(toInternalAdmin('/administrator')).toBeNull();
    expect(toInternalAdmin('/yazilar/admin')).toBeNull();
    expect(fromLegacyAdmin('/yonetimsel')).toBeNull();
  });

  it('değiştirilen adres hemen geçerlidir; /admin artık panelin adresi değildir', () => {
    setAdminBase('ofis');
    expect(isCustomAdmin()).toBe(true);
    expect(adm('/security')).toBe('/ofis/security');
    expect(toInternalAdmin('/ofis/site')).toBe('/admin/site');
    expect(toInternalAdmin('/admin/site')).toBeNull();
    expect(fromInternalAdmin('/admin/site')).toBe('/ofis/site');
  });
});

describe('eski panel adresleri', () => {
  it('sayfa adları ve alt adresler İngilizce karşılığına çevrilir', () => {
    const cases: Record<string, string> = {
      '/yonetim': '/admin',
      '/yonetim/yazilar': '/admin/posts',
      '/yonetim/yazilar/yeni': '/admin/posts/new',
      '/yonetim/yazilar/42': '/admin/posts/42',
      '/yonetim/yazilar/etiketler': '/admin/posts/tags',
      '/yonetim/medya': '/admin/entries',
      '/yonetim/medya/silinenler': '/admin/entries/trash',
      '/yonetim/gorseller': '/admin/media',
      '/yonetim/sayfalar/hakkimda': '/admin/pages/about',
      // Serbest sayfanın kendi adresi çevrilmez.
      '/yonetim/sayfalar/kullandiklarim': '/admin/pages/kullandiklarim',
      '/yonetim/moduller/bakim-modu': '/admin/modules/maintenance',
      '/yonetim/guvenlik': '/admin/security',
      '/yonetim/giris': '/admin/login',
      '/yonetim/seo': '/admin/seo',
    };
    for (const [old, now] of Object.entries(cases)) expect(fromLegacyAdmin(old), old).toBe(now);
  });

  it('sorgu sözcükleri ve bilinen değerler de çevrilir; bilinmeyen değer olduğu gibi kalır', () => {
    expect(fromLegacyAdmin('/yonetim/yazilar', '?durum=taslak')).toBe('/admin/posts?status=draft');
    expect(fromLegacyAdmin('/yonetim/site', '?bolum=yayin')).toBe('/admin/site?section=publishing');
    expect(fromLegacyAdmin('/yonetim/sistem', '?bolum=yedek')).toBe('/admin/system?section=backup');
    expect(fromLegacyAdmin('/yonetim/seo', '?bolum=dizin&kaydedildi=1')).toBe('/admin/seo?section=indexing&saved=1');
    expect(fromLegacyAdmin('/yonetim/gelen', '?durum=mesaj')).toBe('/admin/inbox?status=messages');
    expect(fromLegacyAdmin('/yonetim/medya/yeni', '?kategori=3')).toBe('/admin/entries/new?category=3');
    expect(fromLegacyAdmin('/yonetim/giris', '?kurulum=abc_-9')).toBe('/admin/login?setup=abc_-9');
    // Aynı sözcük başka sayfada başka anlama gelir: "durum" Sistem'de bir bölüm, Yazılar'da süzgeçtir.
    expect(fromLegacyAdmin('/yonetim/sistem', '?bolum=durum')).toBe('/admin/system?section=status');
    expect(fromLegacyAdmin('/yonetim/site', '?bolum=profil')).toBe('/admin/site?section=profil');
  });

  it('panelin adresi değiştirilmişse yeni adrese çevrilir', () => {
    setAdminBase('ofis');
    expect(fromLegacyAdmin('/yonetim/gelen')).toBe('/ofis/inbox');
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
