// Panelden eklenen sayfalar: kayıt, adresler, yönlendirmeler, çöp kutusu, sürümler, alt sayfa, parola ve görünürlük.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import * as pages from '../src/lib/server/pages';
import * as admin from '../src/lib/server/page-admin';
import { faqItems } from '../src/lib/faq';
import { resolveRedirect, saveRedirect } from '../src/lib/server/redirects';
import { setSetting, getSettings } from '../src/lib/server/content';
import { search } from '../src/lib/server/search';
import { sitemapEntries } from '../src/lib/server/sitemap';
import { llmsTxt } from '../src/lib/server/llms';
import { pagePath as countedPath, recordView } from '../src/lib/server/traffic';
import { resolveExtraOg } from '../src/lib/server/og-pages';

const pinged: string[][] = [];
vi.mock('../src/lib/server/indexnow', async (original) => ({ ...(await original<object>()), pingIndexNow: async (paths: string[]) => (pinged.push(paths), []) }));

const live = (texts: admin.PageInput['texts'], more: Partial<admin.PageInput> = {}) => admin.savePage({ status: 'published', texts, ...more }, null);
const at = (id: number, l = 'tr') => pages.pagePath(pages.pageById(id)!, l);
const inMap = (p: string) => sitemapEntries().some((e) => Object.values(e.loc).includes(p));

beforeEach(() => {
  db.delete(schema.sitePages).run();
  db.delete(schema.redirects).run();
  setSetting('menuLinks', '[]');
  pinged.length = 0;
});

describe('kayıt', () => {
  it('adres her dilde kendi başlığından üretilir; metni olmayan dil yedek dilin adresini kullanır', async () => {
    const { id } = await live({ tr: { title: 'Özgeçmiş', body: 'Merhaba' }, en: { title: 'Résumé', body: 'Hello' } });
    expect([at(id), at(id, 'en')]).toEqual(['/ozgecmis', '/en/resume']);
    const one = (await live({ tr: { title: 'Kullandıklarım', body: 'x' } })).id;
    expect(at(one, 'en')).toBe('/en/kullandiklarim');
    expect(pages.findPage('en', ['kullandiklarim'])).toMatchObject({ exact: true });
    // Başka dildeki adresle gelen ziyaretçi asıl adrese yönlenir.
    expect(pages.findPage('en', ['ozgecmis'])).toMatchObject({ exact: false, page: { id } });
  });
  it('yalnızca metni değişen dilin tarihi ilerler; formda olmayan dil korunur', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'bir' }, en: { title: 'B', body: 'one' } });
    const old = new Date(1_700_000_000_000);
    db.update(schema.sitePageTranslations).set({ contentUpdatedAt: old }).run();
    await admin.savePage({ texts: { tr: { title: 'A', body: 'iki' }, en: { title: 'B', body: 'one' } } }, id);
    const date = (l: string) => pages.pageById(id)!.texts.find((x) => x.locale === l)!.contentUpdatedAt.getTime();
    expect(date('en')).toBe(old.getTime());
    expect(date('tr')).toBeGreaterThan(old.getTime());
    await admin.savePage({ texts: { tr: { title: 'A', body: 'üç' } } }, id);
    expect(pages.pageBody(id, 'en')).toBe('one');
    // Formda boşaltılan dil silinir.
    await admin.savePage({ texts: { en: { title: '', body: '', excerpt: '' } } }, id);
    expect(pages.pageById(id)!.texts.map((x) => x.locale)).toEqual(['tr']);
  });
  it('sitenin kendi adresi ve başka sayfanın adresi elle yazılırsa reddedilir, başlıktan üretilirse numaralanır', async () => {
    const { id } = await live({ tr: { title: 'Araçlar', body: 'x' } });
    await expect(live({ tr: { title: 'X', slug: 'yazilar' } })).rejects.toThrow(admin.PageError);
    await expect(live({ tr: { title: 'X', slug: 'araclar' } })).rejects.toThrow(/araclar/);
    // Yedek dille açılan adres de doludur: /en/araclar
    await expect(live({ en: { title: 'X', slug: 'araclar' } })).rejects.toThrow(/araclar/);
    expect(at((await live({ tr: { title: 'Araçlar' } })).id)).toBe('/araclar-2');
    expect(at(id)).toBe('/araclar');
  });
  it('arada kaydedilen sayfanın üzerine yazılmaz', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'x' } });
    await expect(admin.savePage({ base: '2020-01-01T00:00:00.000Z', texts: { tr: { title: 'B' } } }, id)).rejects.toMatchObject({ status: 409 });
  });
  it('başlıksız taslak kaydedilir ama yayımlanmaz; başlık yazılınca adresi ondan üretilir', async () => {
    const { id } = await admin.savePage({ texts: { tr: { body: 'metin' } } }, null);
    await expect(admin.savePage({ status: 'published', texts: {} }, id).then(() => admin.savePage({ status: 'published', texts: { tr: { body: 'metin' } } }, id))).rejects.toThrow(admin.PageError);
    await admin.savePage({ texts: { tr: { title: 'Şu sıralar' } } }, id);
    expect(at(id)).toBe('/su-siralar');
  });
});

describe('adres değişince', () => {
  it('eski adresler, alt sayfalar ve menü yeni adrese geçer', async () => {
    const parent = (await live({ tr: { title: 'Projeler', body: 'x' } })).id;
    const child = (await live({ tr: { title: 'Ubio', body: 'x' } }, { parentId: parent })).id;
    expect(at(child)).toBe('/projeler/ubio');
    admin.addToMenu(parent);
    await admin.savePage({ texts: { tr: { slug: 'isler' } } }, parent);
    expect(resolveRedirect('/projeler')?.to).toBe('/isler');
    expect(resolveRedirect('/projeler/ubio')?.to).toBe('/isler/ubio');
    expect(getSettings().menuLinks).toContain('"/isler"');
    expect(admin.pagesInMenu().has(parent)).toBe(true);
    // Eski adrese yeni bir sayfa açılınca oradan çıkan yönlendirme kalkar.
    await live({ tr: { title: 'Projeler', body: 'y' } });
    expect(resolveRedirect('/projeler')).toBeNull();
  });
  it('taslağın adresi yönlendirme bırakmaz; elle eklenmiş yönlendirme uyarı verir', async () => {
    const { id } = await admin.savePage({ texts: { tr: { title: 'A', slug: 'bir' } } }, null);
    await admin.savePage({ texts: { tr: { slug: 'iki' } } }, id);
    expect(resolveRedirect('/bir')).toBeNull();
    saveRedirect({ from: '/uc', to: '/yazilar', code: 301 });
    expect((await admin.savePage({ status: 'published', texts: { tr: { title: 'A', slug: 'uc' } } }, id)).warnings).toHaveLength(1);
  });
});

describe('IndexNow', () => {
  it('yalnızca değişen ve dizine açık sayfa bildirilir', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'x' } });
    expect(pinged).toHaveLength(1);
    await admin.savePage({ texts: { tr: { title: 'A', body: 'x' } } }, id);
    expect(pinged).toHaveLength(1);
    // Gizlenince bir kez bildirilir (yeniden taranıp çıksın), sonra susar.
    await admin.savePage({ seoNoindex: true, texts: {} }, id);
    expect(pinged).toHaveLength(2);
    await admin.savePage({ texts: { tr: { body: 'yeni' } } }, id);
    expect(pinged).toHaveLength(2);
    await live({ tr: { title: 'Gizli' } }, { seoNoindex: true });
    await admin.savePage({ texts: { tr: { title: 'Taslak' } } }, null);
    expect(pinged).toHaveLength(2);
  });
});

describe('görünürlük', () => {
  it('taslak, zamanlanmış, gizli ve parolalı sayfa listelere girmez', async () => {
    const open = (await live({ tr: { title: 'Mercimek', body: 'çorba tarifi' } })).id;
    const hidden = (await live({ tr: { title: 'Mercimek gizli', body: 'çorba' } }, { seoNoindex: true })).id;
    const locked = (await live({ tr: { title: 'Mercimek parolalı', excerpt: 'sır', body: 'çorba' } }, { password: 'gizli-soz' })).id;
    const later = (await live({ tr: { title: 'Mercimek yarın', body: 'çorba' } }, { publishedAt: '2099-01-01T09:00' })).id;
    const draft = (await admin.savePage({ texts: { tr: { title: 'Mercimek taslak', body: 'çorba' } } }, null)).id;
    expect([open, hidden, locked, later, draft].map((id) => inMap(at(id)))).toEqual([true, false, false, false, false]);
    expect(search('tr', 'mercimek').pages.map((p) => p.path).sort()).toEqual([at(open), at(hidden)].sort());
    expect(llmsTxt()).toContain('/mercimek)');
    expect(llmsTxt()).not.toContain('/mercimek-');
    // Parolalı sayfanın metni paylaşım kartına yazılmaz; taslağın kartını yalnızca yönetici görür.
    expect(resolveExtraOg(at(locked), 'x')!.card.subtitle).toBeNull();
    expect(resolveExtraOg(at(draft), 'x')).toBeNull();
    expect(resolveExtraOg(at(draft), 'x', true)).toMatchObject({ draft: true });
  });
  it('parola özeti saklanır; değişince verilmiş izin geçersiz olur', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'x' } }, { password: 'gizli-soz' });
    const jar = new Map<string, string>();
    const cookies = { get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), set: (k: string, v: string) => void jar.set(k, v) } as never;
    const page = () => pages.pageById(id)!;
    expect(page().passwordHash).not.toContain('gizli-soz');
    expect(pages.pageUnlocked(page(), cookies)).toBe(false);
    expect(pages.unlockPage(page(), 'yanlis', cookies)).toBe(false);
    expect(pages.unlockPage(page(), 'gizli-soz', cookies)).toBe(true);
    expect(pages.pageUnlocked(page(), cookies)).toBe(true);
    await admin.savePage({ password: 'baska-soz', texts: {} }, id);
    expect(pages.pageUnlocked(page(), cookies)).toBe(false);
    await admin.savePage({ password: null, texts: {} }, id);
    expect(page().passwordHash).toBeNull();
  });
  it('görüntülemeler sayılır: varsayılan dilde, alt sayfada ve Latin dışı adreste', async () => {
    const id = (await live({ tr: { title: 'Projeler', body: 'x' }, ja: { title: '作品', body: 'x' } })).id;
    await live({ tr: { title: 'Ubio', body: 'x' } }, { parentId: id });
    expect(recordView('/projeler')).toBe(true);
    expect(recordView('/projeler/ubio')).toBe(true);
    expect(recordView('/boyle-sayfa-yok')).toBe(false);
    expect(countedPath('/projeler/')).toBe('/projeler');
    await admin.savePage({ texts: { tr: { slug: '作品' } } }, id);
    expect(recordView('/%E4%BD%9C%E5%93%81')).toBe(true);
  });
});

describe('alt sayfa', () => {
  it('tek düzeydir; alt sayfası olan sayfa çöpe taşınmaz', async () => {
    const a = (await live({ tr: { title: 'A' } })).id;
    const b = (await live({ tr: { title: 'B' } }, { parentId: a })).id;
    await expect(live({ tr: { title: 'C' } }, { parentId: b })).rejects.toThrow(admin.PageError);
    const c = (await live({ tr: { title: 'C' } })).id;
    await expect(admin.savePage({ parentId: c, texts: {} }, a)).rejects.toThrow(admin.PageError);
    await expect(admin.savePage({ parentId: a, texts: {} }, a)).rejects.toThrow(admin.PageError);
    expect(() => admin.trashPage(a)).toThrow(/A/);
    // Üst sayfa ve alt sayfası birlikte seçilirse ikisi de gider ve ikisi de yerine döner.
    expect(await admin.bulkPages([a, b], 'trash', null)).toBe(2);
    expect(await admin.bulkPages([a, b], 'undoTrash', [a, b])).toBe(2);
    expect(at(b)).toBe('/a/b');
    expect(pages.pageLive(pages.pageById(b)!)).toBe(true);
  });
  it('aynı ad farklı üst sayfalarda kullanılabilir', async () => {
    const a = (await live({ tr: { title: 'A' } })).id;
    await live({ tr: { title: 'Notlar' } });
    expect(at((await live({ tr: { title: 'Notlar', slug: 'notlar' } }, { parentId: a })).id)).toBe('/a/notlar');
  });
});

describe('çöp kutusu ve sürümler', () => {
  it('geri alınan sayfanın adresi dolmuşsa numaralanır; süresi dolan silinir', async () => {
    const id = (await live({ tr: { title: 'Araçlar', body: 'x' } })).id;
    admin.trashPage(id);
    expect(pages.findPage('tr', ['araclar'])).toBeNull();
    await live({ tr: { title: 'Araçlar', body: 'y' } });
    admin.restorePage(id);
    expect(at(id)).toBe('/araclar-2');
    expect(pages.pageState(pages.pageById(id)!)).toBe('draft');
    admin.trashPage(id);
    expect(await admin.purgePageTrash(30)).toBe(0);
    db.update(schema.sitePages).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(schema.sitePages.id, id)).run();
    expect(await admin.purgePageTrash(30)).toBe(1);
    expect(pages.pageById(id)).toBeNull();
  });
  it('yalnızca çöptekiler kalıcı silinir', async () => {
    const id = (await live({ tr: { title: 'A' } })).id;
    expect(await admin.bulkPages([id], 'delete', null)).toBe(0);
    expect(pages.pageById(id)).not.toBeNull();
  });
  it('yayımlanan ve değişen metin sürüm olarak saklanır; otomatik kayıt kaydedince silinir', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'bir' } });
    expect(admin.listPageRevisions(id)).toMatchObject([{ published: true, title: 'A' }]);
    admin.savePageAutosave(id, { x: 1 });
    expect(admin.pageAutosave(id)).not.toBeNull();
    await admin.savePage({ texts: { tr: { body: 'iki' } } }, id);
    expect(admin.pageAutosave(id)).toBeNull();
    admin.snapshotPage(id, 'tr');
    expect(admin.listPageRevisions(id)).toHaveLength(2);
  });
  it('kopya taslaktır, kendi adresini alır', async () => {
    const { id } = await live({ tr: { title: 'A', body: 'bir' } }, { toc: true, password: 'gizli-soz' });
    const copy = pages.pageById(await admin.duplicatePage(id))!;
    expect(copy).toMatchObject({ status: 'draft', toc: true, passwordHash: null });
    expect(pages.pageSlug(copy, 'tr')).toBe('a-kopya');
  });
});

describe('sorular', () => {
  it('soru işaretiyle biten başlıklar soru sayılır, yoksa altında metin olan başlıklar', () => {
    expect(faqItems('Giriş\n\n## Genel\n\n### Nedir?\n\nBir **site**.\n\n### Boş?\n\n## Son\n\nMetin')).toEqual([{ question: 'Nedir?', answer: 'Bir **site**.' }]);
    expect(faqItems('## Ücret\n\nYok.\n\n```\n# kod\n```\n').map((x) => x.question)).toEqual(['Ücret']);
  });
});
