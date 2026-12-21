// Bağlantılar: adresin tanınması, kabul edilen adres biçimleri, tıklama sayımı ve panel satırları.
import './setup';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { saveLink, shortAddressProblem } from '../src/lib/server/admin';
import { isLinkRow, linkWindow, listAllLinks, listLinkPage, listLinks, setSetting, shortLink } from '../src/lib/server/content';
import { followerTrends } from '../src/lib/server/followers';
import { importLinks, linktreeName, parseLinkList, parseLinktree } from '../src/lib/server/link-import';
import { linkPageStats, linkRows } from '../src/lib/server/links';
import { clickSource, clicksByLink, clicksByLinkDay, clicksBySource, dayOf, daysAgo, recordClick, recordVisitClick } from '../src/lib/server/traffic';
import { describeLink, isInternal, isNewLink, isSocial, linkAttrs, linkUrl, validLinkUrl } from '../src/lib/social';

const of = (url: string, label = 'Ad') => describeLink({ id: 1, label, url, followers: null }, 'tr');
const save = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  const { id } = saveLink(f);
  return db.select().from(schema.links).where(eq(schema.links.id, id)).get()!;
};

describe('adresin tanınması', () => {
  it('platform ve kullanıcı adı adresten çıkar', () => {
    const rows = [
      ['https://www.instagram.com/ada/', 'instagram', '@ada'],
      ['https://mastodon.social/@ada', 'mastodon', '@ada@mastodon.social'],
      ['https://gitlab.com/ada', 'gitlab', '@ada'],
      ['https://stackoverflow.com/users/12345/ada-lovelace', 'stackoverflow', '@ada-lovelace'],
      ['https://www.strava.com/athletes/987', 'strava', '@987'],
      ['https://ada.bandcamp.com/', 'bandcamp', 'ada'],
      ['https://trakt.tv/users/ada', 'trakt', '@ada'],
      ['https://steamcommunity.com/id/ada', 'steam', '@ada'],
      ['https://www.patreon.com/ada', 'patreon', '@ada'],
      ['https://ko-fi.com/ada', 'kofi', '@ada'],
      ['https://orcid.org/0000-0002-1825-0097', 'orcid', null],
    ] as const;
    expect(rows.map(([url]) => [of(url).platform, of(url).handle])).toEqual(rows.map(([, platform, handle]) => [platform, handle]));
  });

  it('telefon ve kısa mesaj simgeyle, site içi sayfa düz bağlantı olarak gösterilir', () => {
    expect([of('tel:+905550001122', 'Telefon').platform, of('tel:+905550001122', 'Telefon').name, of('tel:+905550001122').handle]).toEqual(['phone', 'Telefon', '+905550001122']);
    expect(of('sms:+905550001122').platform).toBe('sms');
    expect(isSocial(of('tel:+905550001122'))).toBe(true);
    const page = of('/ozgecmis', 'Özgeçmiş');
    expect([page.platform, page.name, page.handle, isSocial(page)]).toEqual(['link', 'Özgeçmiş', '/ozgecmis', false]);
    expect(of('mailto:ben@ornek.com?subject=Selam').handle).toBe('ben@ornek.com');
  });

  it('yalnızca başka siteye giden bağlantı yeni sekmede açılır ve rel=me taşır', () => {
    expect(linkAttrs('https://github.com/ada')).toEqual({ rel: 'me noopener', target: '_blank' });
    for (const url of ['/ozgecmis', 'mailto:ben@ornek.com', 'tel:+905550001122']) expect(linkAttrs(url)).toEqual({});
  });
});

describe('kabul edilen adresler', () => {
  it('web adresi, e-posta, telefon, kısa mesaj ve site içi yol geçer', () => {
    for (const url of ['https://a.example', 'http://a.example/x', 'mailto:ben@ornek.com', 'tel:+90 555 000 11 22', 'sms:+905550001122', '/ozgecmis', '/yazilar/ilk-yazi']) expect([url, validLinkUrl(url)]).toEqual([url, true]);
  });
  it('betik, başka sitenin kısa yazımı ve boşluklu yol geçmez', () => {
    for (const url of ['javascript:alert(1)', '//baska.example', '/\\baska.example', 'ozgecmis', '/iki sozcuk', 'tel:abc', 'mailto:', 'https://', 'data:text/html,x', 'https://a.example/x\nLocation: https://kotu.example', 'https://a.example/iki sozcuk', 'mailto:ben@ornek.com\nbcc:x@y.z']) expect([url, validLinkUrl(url)]).toEqual([url, false]);
    expect([isInternal('/a'), isInternal('//a'), isInternal('https://a')]).toEqual([true, false, false]);
  });
  it('kaydederken telefon numarasındaki boşluklar atılır; geçersiz adres kaydedilmez', () => {
    expect(save({ label: 'Telefon', url: 'tel:+90 555 000 11 22' }).url).toBe('tel:+905550001122');
    expect(save({ label: 'Özgeçmiş', url: '/ozgecmis' }).url).toBe('/ozgecmis');
    expect(() => save({ label: 'Kötü', url: 'javascript:alert(1)' })).toThrow();
    expect(() => save({ label: '', url: 'https://a.example' })).toThrow();
  });
});

describe('tıklama sayımı', () => {
  it('aynı ziyaretçinin yinelediği tıklama bir kez sayılır; başka ziyaretçi ve başka bağlantı ayrı sayılır', () => {
    const a = save({ label: 'A', url: 'https://a.example' });
    const b = save({ label: 'B', url: 'https://b.example' });
    const ada = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Firefox' };
    for (let i = 0; i < 3; i++) recordVisitClick(a.id, ada);
    recordVisitClick(b.id, ada);
    recordVisitClick(a.id, { ...ada, userAgent: 'Mozilla/5.0 Safari' });
    recordVisitClick(a.id, { ...ada, ip: '203.0.113.8' });
    recordVisitClick(999_999, ada);
    recordVisitClick(Number.NaN, ada);
    const total = (id: number) => db.select().from(schema.links).where(eq(schema.links.id, id)).get()!.clicks;
    expect([total(a.id), total(b.id)]).toEqual([3, 1]);
    expect([clicksByLink(30).get(a.id), clicksByLink(30).get(b.id)]).toEqual([3, 1]);
  });
});

describe('panel satırları', () => {
  it('site taramasında açılmayan adres işaretlenir', () => {
    const gone = save({ label: 'Ölü', url: 'https://olu.example/sayfa' });
    const flaky = save({ label: 'Kararsız', url: 'https://kararsiz.example' });
    const fine = save({ label: 'Sağlam', url: 'https://saglam.example' });
    setSetting('seoExternal', JSON.stringify({ [gone.url]: { s: 404, at: Date.now(), f: 1 }, [flaky.url]: { s: 0, at: Date.now(), f: 1 }, [fine.url]: { s: 403, at: Date.now(), f: 0 } }));
    const broken = (id: number) => linkRows().find((l) => l.id === id)!.broken;
    expect([broken(gone.id), broken(flaky.id), broken(fine.id)]).toEqual([true, false, false]);
    // İki taramada üst üste ulaşılamayan adres de kırık sayılır.
    setSetting('seoExternal', JSON.stringify({ [flaky.url]: { s: 0, at: Date.now(), f: 2 } }));
    expect(broken(flaky.id)).toBe(true);
  });
});

describe('tür, simge ve dile özel adres', () => {
  it('sahibinin seçimi adresten çıkan türü ezer', () => {
    const video = { id: 1, label: 'Video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', followers: null };
    expect(isSocial(describeLink(video, 'tr'))).toBe(true);
    expect(isSocial(describeLink({ ...video, kind: 'button' }, 'tr'))).toBe(false);
    const own = { id: 2, label: 'Fediverse', url: 'https://sosyal.ornek.com/@ada', followers: null };
    expect(isSocial(describeLink(own, 'tr'))).toBe(false);
    expect(isSocial(describeLink({ ...own, kind: 'social' }, 'tr'))).toBe(true);
    const picked = describeLink({ ...own, icon: 'mastodon' }, 'tr');
    expect([picked.platform, picked.name, picked.handle, isSocial(picked)]).toEqual(['mastodon', 'Mastodon', '@ada@sosyal.ornek.com', true]);
  });
  it('dile özel adres yalnızca o dilde kullanılır; açıklama çevrilir', () => {
    const row = { id: 3, label: 'Mağaza', note: 'Baskılar', url: 'https://magaza.example/tr', followers: null, i18n: { en: { label: 'Shop', note: 'Prints', url: 'https://magaza.example/en' } } };
    expect([linkUrl(row, 'tr'), linkUrl(row, 'en'), linkUrl(row, 'ja')]).toEqual(['https://magaza.example/tr', 'https://magaza.example/en', 'https://magaza.example/tr']);
    const en = describeLink(row, 'en');
    expect([en.label, en.note, en.url]).toEqual(['Shop', 'Prints', 'https://magaza.example/en']);
    expect(isNewLink({ badgeUntil: '2026-01-10' }, '2026-01-10')).toBe(true);
    expect(isNewLink({ badgeUntil: '2026-01-10' }, '2026-01-11')).toBe(false);
  });
});

describe('sayfa satırları ve yerler', () => {
  it('göç eski düzeni blok olarak kurar: en yeni yazı üstte, iletişim altta', () => {
    const kinds = listAllLinks().map((l) => l.kind);
    expect(kinds[0]).toBe('latest');
    expect(kinds).not.toContain('sections');
    expect(kinds).toContain('contact');
    expect(listLinks().every(isLinkRow)).toBe(true);
  });
  it('bir yerde gizlenen bağlantı orada çıkmaz; ara başlık ve oynatıcı yalnızca Bağlantılar sayfasındadır', () => {
    const shop = save({ label: 'Yalnız sayfada', url: 'https://yalniz.example', hideOn: JSON.stringify(['home', 'footer', 'bilinmeyen']) });
    expect(shop.hideOn).toEqual(['home', 'footer']);
    const heading = save({ kind: 'heading', label: 'Projeler' });
    const player = save({ kind: 'embed', label: 'Son video', url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect([heading.url, heading.kind, player.kind]).toEqual(['', 'heading', 'embed']);
    const has = (rows: { id: number }[], id: number) => rows.some((r) => r.id === id);
    expect([has(listLinks('home'), shop.id), has(listLinks('contact'), shop.id), has(listLinks(), shop.id)]).toEqual([false, true, true]);
    expect([has(listLinks(), heading.id), has(listLinks(), player.id), has(listLinkPage(), heading.id), has(listLinkPage(), player.id)]).toEqual([false, false, true, true]);
    expect(() => save({ kind: 'embed', label: 'Oynatılamaz', url: 'https://ornek.com/video' })).toThrow();
    expect(() => save({ kind: 'heading', label: '' })).toThrow();
    // Hazır bloğun düzenlenecek alanı yoktur.
    const block = listAllLinks().find((l) => l.kind === 'latest')!;
    expect(() => save({ id: String(block.id), label: 'x', url: 'https://x.example' })).toThrow();
  });
  it('zaman sınırı gün ya da saatli an olabilir', () => {
    const l = { startsOn: '2026-01-10T18:30', endsOn: '2026-01-12' };
    expect(['2026-01-10T18:29', '2026-01-10T18:30', '2026-01-12T23:59', '2026-01-13T00:00'].map((now) => linkWindow(l, now))).toEqual(['soon', 'open', 'open', 'over']);
    expect(linkWindow({ startsOn: null, endsOn: '2026-01-12T09:00' }, '2026-01-12T09:01')).toBe('over');
    const timed = save({ label: 'Saatli', url: 'https://saatli.example', startsOn: '2999-01-01T10:00', endsOn: '' });
    expect([timed.startsOn, listLinks().some((x) => x.id === timed.id)]).toEqual(['2999-01-01T10:00', false]);
    expect(() => save({ label: 'Ters', url: 'https://ters.example', startsOn: '2026-01-10T12:00', endsOn: '2026-01-10T11:00' })).toThrow();
    expect(save({ label: 'Bozuk saat', url: 'https://bozuk.example', startsOn: '2026-01-10T25:00' }).startsOn).toBeNull();
  });
  it('"Yeni" rozeti iki hafta sürer; yeniden kaydedince uzamaz, işaret kalkınca silinir', () => {
    const row = save({ label: 'Rozetli', url: 'https://rozet.example', badge: '1' });
    expect(row.badgeUntil! > dayOf()).toBe(true);
    const again = save({ id: String(row.id), label: 'Rozetli', url: 'https://rozet.example', badge: '1' });
    expect(again.id).toBe(row.id);
    expect(db.select().from(schema.links).where(eq(schema.links.id, row.id)).get()!.badgeUntil).toBe(row.badgeUntil);
    save({ id: String(row.id), label: 'Rozetli', url: 'https://rozet.example', badge: '' });
    expect(db.select().from(schema.links).where(eq(schema.links.id, row.id)).get()!.badgeUntil).toBeNull();
  });
});

describe('kısa adres', () => {
  it('biçimi, sitenin adresleri ve yinelenen adres denetlenir', () => {
    expect(shortAddressProblem('git')).toBeNull();
    for (const bad of ['Git', 'a b', '-a', 'a-', 'admin', 'api', 'baglantilar', 'en', 'media']) expect([bad, shortAddressProblem(bad) !== null]).toEqual([bad, true]);
    const row = save({ label: 'Kod', url: 'https://github.com/ada', slug: 'git' });
    expect(row.slug).toBe('git');
    expect(shortAddressProblem('git')).not.toBeNull();
    expect(shortAddressProblem('git', row.id)).toBeNull();
    expect(() => save({ label: 'Başka', url: 'https://gitlab.com/ada', slug: 'git' })).toThrow();
  });
  it('görünen bağlantıya çözülür; gizlenince çözülmez', () => {
    const row = db.select().from(schema.links).where(eq(schema.links.slug, 'git')).get()!;
    expect(shortLink('/git', 'tr')).toEqual({ id: row.id, url: 'https://github.com/ada' });
    expect([shortLink('/git/x', 'tr'), shortLink('/yok', 'tr'), shortLink('/GIT', 'tr')]).toEqual([null, null, null]);
    db.update(schema.links).set({ hidden: true }).where(eq(schema.links.id, row.id)).run();
    expect(shortLink('/git', 'tr')).toBeNull();
  });
});

describe('tıklamanın geldiği yer', () => {
  it('yerlere göre ayrı sayılır; tanınmayan kaynak "other" olur', () => {
    const row = save({ label: 'Kaynaklı', url: 'https://kaynak.example' });
    recordClick(row.id, 'links');
    recordClick(row.id, 'links');
    recordClick(row.id, 'footer');
    recordClick(row.id, clickSource('uydurma'));
    recordClick(row.id, clickSource(undefined));
    expect(clicksBySource(30).get(row.id)).toEqual({ links: 2, footer: 1, other: 2 });
    expect(clicksByLinkDay(30).get(row.id)!.at(-1)).toBe(5);
    expect(linkRows().find((l) => l.id === row.id)!.sources).toEqual({ links: 2, footer: 1, other: 2 });
    expect(linkPageStats().clicks).toBeGreaterThanOrEqual(2);
  });
});

describe('takipçi geçmişi', () => {
  it('sayı değişince günün değeri yazılır; büyüme dönem başındaki değere göre hesaplanır', () => {
    const row = save({ label: 'Instagram', url: 'https://instagram.com/ada', followers: '1200' });
    expect(db.select().from(schema.followerHistory).where(eq(schema.followerHistory.linkId, row.id)).all().map((h) => h.n)).toEqual([1200]);
    // 40 gün önce 1000, 10 gün önce 1100: 30 günlük dönemin tabanı 1000'dir.
    db.insert(schema.followerHistory).values([{ linkId: row.id, day: daysAgo(40), n: 1000 }, { linkId: row.id, day: daysAgo(10), n: 1100 }]).run();
    const trend = followerTrends(30).get(row.id)!;
    expect([trend.base, trend.since, trend.points.map((p) => p.n)]).toEqual([1000, daysAgo(40), [1100, 1200]]);
    expect(linkRows().find((l) => l.id === row.id)!.growth).toEqual({ delta: 200, since: daysAgo(40) });
    // Düğmede takipçi sayısı tutulmaz.
    expect(save({ label: 'Düğme', url: 'https://dugme.example', followers: '50' }).followers).toBeNull();
  });
  it('elle girilen sayı uzun süredir güncellenmediyse panel hatırlatır', () => {
    const row = save({ label: 'X', url: 'https://x.com/ada', followers: '10' });
    db.update(schema.links).set({ followersUpdatedAt: new Date(Date.now() - 100 * 86_400_000) }).where(eq(schema.links.id, row.id)).run();
    expect(linkRows().find((l) => l.id === row.id)!.stale).toBe(100);
  });
});

describe('toplu içe aktarma', () => {
  it('yapıştırılan liste satır satır çözülür', () => {
    const items = parseLinkList(['Podcast | https://podcast.example/ada', '- [Mağaza](https://magaza.example)', 'https://github.com/ada', 'E-posta: mailto:ben@ornek.com', 'boş satır', 'https://github.com/ada'].join('\n'));
    expect(items).toEqual([
      { label: 'Podcast', url: 'https://podcast.example/ada' },
      { label: 'Mağaza', url: 'https://magaza.example' },
      { label: 'GitHub', url: 'https://github.com/ada' },
      { label: 'E-posta', url: 'mailto:ben@ornek.com' },
    ]);
    expect(parseLinkList('[{"title":"Blog","url":"https://blog.example"},{"url":"javascript:alert(1)"}]')).toEqual([{ label: 'Blog', url: 'https://blog.example' }]);
  });
  it('Linktree sayfasının gömülü verisi okunur; adres tanınır', () => {
    const data = { props: { pageProps: { socialLinks: [{ type: 'INSTAGRAM', url: 'https://instagram.com/ada' }], links: [{ title: 'Kitabım', url: 'https://kitap.example', type: 'CLASSIC' }, { title: 'Başlık', url: null, type: 'HEADER' }] } } };
    const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`;
    expect(parseLinktree(html)).toEqual([{ label: 'Instagram', url: 'https://instagram.com/ada' }, { label: 'Kitabım', url: 'https://kitap.example' }]);
    expect(parseLinktree('<html></html>')).toBeNull();
    expect([linktreeName('https://linktr.ee/ada.l'), linktreeName('linktr.ee/ada'), linktreeName('https://ornek.com/ada'), linktreeName('https://linktr.ee/ada\nhttps://x.com')]).toEqual(['ada.l', 'ada', null, null]);
  });
  it('seçilenler sona eklenir; sitede bulunan adres atlanır', () => {
    const before = listAllLinks().length;
    const added = importLinks([{ label: 'Yeni', url: 'https://yeni-ice-aktarma.example' }, { label: 'Var', url: 'https://github.com/ada' }, { label: 'Kötü', url: 'javascript:alert(1)' }, null]);
    expect([added, listAllLinks().length - before, listAllLinks().at(-1)!.label]).toEqual([1, 1, 'Yeni']);
  });
});
