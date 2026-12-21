// Modüller: tanımların sözleşmesi (her modül için aynı denetimler; yeni modül eklenince kendiliğinden kapsanır),
// ayarların okunup yazılması ve durum satırları.
import { describe, expect, it } from 'vitest';
import { settingLinks } from '../src/components/admin/nav';
import { ROUTE_KEYS } from '../src/lib/i18n';
import { defaultSettings, MODULE_GROUPS, MODULES, moduleBySlug, normalizeSettings, type ModuleDef } from '../src/lib/modules';
import { getSettings, setSetting } from '../src/lib/server/content';
import { moduleViews } from '../src/lib/server/module-info';
import { moduleHiddenPages, moduleOn, modulePages, moduleRows, moduleState, saveModule } from '../src/lib/server/modules';
import { commentRules, siteMode } from '../src/lib/server/site-settings';
import { welcomeMail } from '../src/lib/server/newsletter';

const view = (key: string) => moduleViews().find((m) => m.key === key)!;

describe('modül tanımları', () => {
  it('anahtarlar ve adresler tektir; her modül bir bölümdedir', () => {
    expect(new Set(MODULES.map((m) => m.key)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.slug)).size).toBe(MODULES.length);
    const groups = MODULE_GROUPS.map((g) => g.key) as string[];
    expect(MODULES.filter((m) => !groups.includes(m.group))).toEqual([]);
    for (const m of MODULES) expect(moduleBySlug(m.slug)).toBe(m);
  });

  describe.each(MODULES.map((m) => [m.key, m as ModuleDef] as const))('%s', (_key, def) => {
    it('metinleri doludur', () => {
      for (const text of [def.title, def.short, def.summary, def.offNote]) expect(text.trim()).not.toBe('');
    });

    it('bağımlılıkları ve sayfaları gerçekten vardır', () => {
      for (const other of def.requires ?? []) expect(MODULES.some((m) => m.key === other && m.key !== def.key)).toBe(true);
      for (const p of def.pages ?? []) {
        expect(ROUTE_KEYS as readonly string[]).toContain(p.page);
        // Sayfayı açan ayar, modülün kendi aç/kapa ayarlarından biridir.
        if (p.when) expect(def.fields.find((f) => f.key === p.when)?.type).toBe('boolean');
      }
    });

    it('ayarları tutarlıdır', () => {
      expect(new Set(def.fields.map((f) => f.key)).size).toBe(def.fields.length);
      for (const f of def.fields) {
        expect(f.label.trim()).not.toBe('');
        if (f.when) expect(def.fields.some((x) => x.key === f.when!.field && x.key !== f.key)).toBe(true);
        if (f.type === 'select') expect(f.options.map((o) => o.value)).toContain(f.default);
        if (f.type === 'number') expect(f.min <= f.default && f.default <= f.max).toBe(true);
      }
      // Varsayılanlar kendi denetiminden geçer.
      const defaults = normalizeSettings(def, {});
      expect(normalizeSettings(def, defaults)).toEqual(defaults);
    });

    it('palette kısayolu vardır (ayarları kendi sayfasında olan hariç)', () => {
      const link = settingLinks().find((l) => l.href.endsWith(`/modules/${def.slug}`));
      if (def.settingsHref) return expect(link).toBeUndefined();
      expect(link?.label).toContain(def.title);
      expect(def.keywords.trim()).not.toBe('');
    });

    it('kapatılınca sayfaları yayından kalkar, açılınca geri gelir', () => {
      const before = moduleRows().find((r) => r.key === def.key)!;
      const gated = (def.pages ?? []).filter((p) => !p.stays);
      const on = Object.fromEntries(gated.filter((p) => p.when).map((p) => [p.when!, true]));
      saveModule(def.key, { enabled: true, settings: on });
      expect(moduleOn(def.key as never)).toBe(true);
      for (const p of gated) expect(moduleHiddenPages()).not.toContain(p.page);
      saveModule(def.key, { enabled: false });
      expect(moduleOn(def.key as never)).toBe(false);
      for (const p of gated) expect(moduleHiddenPages()).toContain(p.page);
      for (const p of (def.pages ?? []).filter((x) => x.stays)) expect(modulePages(def as never)).toContain(p.page);
      // Ayarlar kapatıp açınca kaybolmaz.
      expect(moduleRows().find((r) => r.key === def.key)!.settings).toMatchObject(on);
      saveModule(def.key, { enabled: before.enabled, settings: before.settings });
    });
  });

  it('kendi satırında duran ayarların anahtarları çakışmaz', () => {
    const keys = MODULES.flatMap((m) => m.fields.filter((f) => f.setting).map((f) => f.setting!));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('modül ayarları', () => {
  it('geçersiz değer önceki değeri korur; sayı aralığa çekilir; bilinmeyen alan atılır', () => {
    saveModule('comments', { settings: { maxLinks: 5, closeDays: 90 } });
    const after = saveModule('comments', { settings: { maxLinks: 'çok', closeDays: 99_999, trust: 'evet', uydurma: true } }).after.settings;
    expect(after).toMatchObject({ maxLinks: 5, closeDays: 3650, trust: false });
    expect(after).not.toHaveProperty('uydurma');
    expect(saveModule('newsletter', { settings: { frequency: 'yearly' } }).after.settings).toMatchObject({ frequency: 'each' });
    saveModule('comments', { settings: { maxLinks: 2, closeDays: 0 } });
  });

  it('yorum ayarları kendi satırlarına yazılır ve oradan okunur', () => {
    saveModule('comments', { settings: { trust: true, notify: false, open: false, holdWords: '  reklam,\r\nindirim ' } });
    expect(getSettings()).toMatchObject({ commentsTrust: 'on', notifyComments: 'off', commentsDefault: 'off', holdWords: 'reklam,\nindirim' });
    expect(commentRules()).toMatchObject({ trustApproved: true, notifyComments: false });
    // Satır başka bir yerden değişirse (kurulum sihirbazı, yedekten dönüş) modül de onu görür.
    setSetting('commentsTrust', 'off');
    setSetting('commentMaxLinks', '7');
    expect(moduleState('comments').settings).toMatchObject({ trust: false, maxLinks: 7 });
    // Modülün kendi satırında bu ayarlar tutulmaz.
    expect(JSON.parse(getSettings()['module:comments']!).settings).toEqual({});
    saveModule('comments', { settings: { notify: true, open: true, holdWords: '', maxLinks: 2 } });
  });

  it('dile göre metin her dilin kendi satırına yazılır; yalnızca gönderilen dil değişir', () => {
    saveModule('newsletter', { settings: { welcomeSubject: { tr: 'Selam' }, welcomeText: { tr: 'İyi ki **geldiniz**.' } } });
    expect(getSettings().welcomeSubject).toBe('Selam');
    expect(welcomeMail('tr', 'T0K').subject).toBe('Selam');
    saveModule('newsletter', { settings: { welcomeSubject: { zz: 'x' }, welcomeText: { tr: '' } } });
    expect(moduleState('newsletter').settings.welcomeSubject.tr).toBe('Selam');
    expect(Object.keys(getSettings()).filter((k) => k.startsWith('welcomeSubject.zz'))).toEqual([]);
    expect(getSettings().welcomeText).toBe('');
    saveModule('newsletter', { settings: { welcomeSubject: { tr: '' } } });
  });

  it('varsayılana dönünce anahtarlar ve sayılar döner, metinler kalır', () => {
    saveModule('comments', { settings: { trust: true, closeDays: 30, spamWords: 'kumar' } });
    const def = MODULES.find((m) => m.key === 'comments')!;
    expect(defaultSettings(def, moduleState('comments').settings)).toMatchObject({ trust: false, closeDays: 0, spamWords: 'kumar' });
    const { after } = saveModule('comments', { reset: true });
    expect(after.settings).toMatchObject({ trust: false, closeDays: 0, spamWords: 'kumar', open: true, notify: true, maxLinks: 2 });
    saveModule('comments', { settings: { spamWords: '' } });
  });

  it('son değişiklik yalnızca bir şey değişince yazılır', () => {
    const first = saveModule('downloads', { enabled: !moduleOn('downloads') }).after.changedAt;
    expect(first).toBeTypeOf('number');
    expect(saveModule('downloads', {}).after.changedAt).toBe(first);
    saveModule('downloads', { enabled: true });
  });

  it('iletişim formu ve bakım modu kendi ayarlarını açıp kapatır', () => {
    saveModule('contact', { enabled: false });
    expect(getSettings().contactForm).toBe('off');
    expect(commentRules().contactForm).toBe(false);
    setSetting('contactForm', 'on');
    expect(moduleOn('contact')).toBe(true);

    saveModule('maintenance', { enabled: true });
    expect(siteMode()).toBe('maintenance');
    expect(moduleOn('maintenance')).toBe(true);
    saveModule('maintenance', { enabled: false });
    expect(siteMode()).toBe('open');
  });
});

describe('modül durumu', () => {
  it('üç durum: kapalı, açık, açık ama eksiği var', () => {
    saveModule('downloads', { enabled: false });
    expect(view('downloads').status).toMatchObject({ state: 'off', text: MODULES.find((m) => m.key === 'downloads')!.short });
    saveModule('downloads', { enabled: true });
    expect(view('downloads').status.state).toBe('on');
    // Testlerde e-posta kurulu değildir: E-bülten açık olsa da çalışmaz.
    saveModule('newsletter', { enabled: true });
    expect(view('newsletter').status).toMatchObject({ state: 'attention', warn: { href: expect.stringContaining('/system') } });
  });

  it('bağımlı modül, gereken modül kapalıyken eksikli görünür', () => {
    saveModule('webmention', { enabled: true });
    saveModule('comments', { enabled: false });
    const off = view('webmention').status;
    expect(off.state).toBe('attention');
    expect(off.warn!.href).toMatch(/\/modules\/comments$/);
    saveModule('comments', { enabled: true });
    expect(view('webmention').status.state).toBe('on');
    saveModule('webmention', { enabled: false });
  });

  it('sitede yayımlanan sayfalar ayara göre listelenir', () => {
    saveModule('downloads', { enabled: true, settings: { listing: false } });
    expect(view('downloads').status.pages).toEqual([]);
    saveModule('downloads', { settings: { listing: true } });
    expect(view('downloads').status.pages).toHaveLength(1);
    saveModule('downloads', { settings: { listing: false } });
  });
});
