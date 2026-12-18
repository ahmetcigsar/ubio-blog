// Panelden seçilen ayarların etkisi: yorum modülü, saklama süreleri, oturum süresi, bağlantı günleri, istatistik, gizlilik metni
// ve hoş geldin e-postası.
import './setup';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { saveLink } from '../src/lib/server/admin';
import { approvedComments, commentsOpenFor, getSettings, linkWindow, listLinks, setSetting } from '../src/lib/server/content';
import { saveModule } from '../src/lib/server/modules';
import { welcomeMail } from '../src/lib/server/newsletter';
import { defaultPrivacy } from '../src/lib/server/privacy';
import { keepDays, saveKeepDays } from '../src/lib/server/site-settings';
import { sessionLimits } from '../src/lib/server/auth';
import { recordReferrer, recordSearch, referrerHost, topReferrers, topSearches } from '../src/lib/server/traffic';
import { webmentionOn } from '../src/lib/server/webmention';

describe('yorum modülü', () => {
  it('kapalıyken yorum görünmez, alınmaz ve gizlilik metninden çıkar; açılınca geri gelir', () => {
    const post = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date(), commentsOpen: true }).returning().get();
    db.insert(schema.comments).values({ postId: post.id, name: 'Biri', body: 'Merhaba', locale: 'tr', status: 'approved' }).run();
    saveModule('webmention', { enabled: true });
    expect([commentsOpenFor(post), approvedComments({ postId: post.id }).length, webmentionOn()]).toEqual([true, 1, true]);
    expect(defaultPrivacy('tr')).toContain('**Yorumlar:**');
    saveModule('comments', { enabled: false });
    expect([commentsOpenFor(post), approvedComments({ postId: post.id }).length, webmentionOn()]).toEqual([false, 0, false]);
    for (const l of ['tr', 'en']) expect(defaultPrivacy(l)).not.toMatch(/\*\*(Yorumlar|Comments):\*\*|undefined/);
    saveModule('comments', { enabled: true });
    expect(approvedComments({ postId: post.id })).toHaveLength(1);
  });
});

describe('saklama ve oturum süreleri', () => {
  it('sınırlar içinde kaydedilir ve gizlilik metnine yansır', () => {
    expect(keepDays('counters')).toBe(400);
    saveKeepDays({ spam: '14', counters: 5, audit: 'x' });
    expect([keepDays('spam'), keepDays('counters'), keepDays('audit')]).toEqual([14, 30, 180]);
    expect(defaultPrivacy('en')).toContain('after 14 days');
    expect(defaultPrivacy('tr')).toContain('Günlük sayılar 30 gün sonra silinir.');
  });
  it('yalnızca sunulan oturum süreleri geçerlidir', () => {
    expect(sessionLimits()).toEqual({ days: 30, idle: 7 });
    setSetting('sessionDays', '90');
    setSetting('sessionIdleDays', '5000');
    expect(sessionLimits()).toEqual({ days: 90, idle: 7 });
  });
});

describe('bağlantı günleri', () => {
  it('ilk ve son gün dahildir; süresi dolan sitede görünmez', () => {
    const l = { startsOn: '2026-01-10', endsOn: '2026-01-12' };
    expect(['2026-01-09', '2026-01-10', '2026-01-12', '2026-01-13'].map((d) => linkWindow(l, d))).toEqual(['soon', 'open', 'open', 'over']);
    const save = (label: string, startsOn: string, endsOn: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ label, url: 'https://a.example', startsOn, endsOn })) f.set(k, v);
      saveLink(f);
    };
    save('Bitti', '', '2020-01-01');
    save('Sürekli', '', '');
    save('Gelecek', '2999-01-01', '');
    expect(listLinks().map((x) => x.label)).toEqual(['Sürekli']);
    expect(() => save('Ters', '2026-02-02', '2026-02-01')).toThrow();
  });
});

describe('istatistik', () => {
  it('yönlendirenden yalnızca alan adı kalır', () => {
    expect(['www.Example.com', 'https://l.facebook.com/l.php?u=gizli', 'news.ycombinator.com', 'newsletter', '10.0.0.1', 'a b.com', 'x'.repeat(120) + '.com', 5].map(referrerHost)).toEqual(['example.com', 'facebook.com', 'news.ycombinator.com', null, null, null, null, null]);
    recordReferrer('a.example.com');
    recordReferrer('www.a.example.com');
    recordReferrer('utm');
    expect(topReferrers()).toEqual([{ label: 'a.example.com', n: 2 }]);
  });
  it('arama sözcüğü sonuç sayısıyla sayılır; kişisel bilgi olabilecek sorgu saklanmaz', () => {
    for (const q of ['  Işık ', 'ışık', 'biri@ornek.com', '0532 123 45 67', 'a']) recordSearch(q, 'tr');
    expect(topSearches()).toEqual([{ label: 'ışık', n: 2, results: 0 }]);
    const { id } = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date(Date.now() - 60_000) }).returning({ id: schema.posts.id }).get();
    db.insert(schema.postTranslations).values({ postId: id, locale: 'tr', title: 'Işık üzerine', slug: 'isik', body: 'Metin' }).run();
    recordSearch('ışık', 'tr');
    expect(topSearches()[0]).toMatchObject({ n: 3, results: 1 });
  });
});

describe('hoş geldin e-postası', () => {
  it('panelde yazılmadıysa hazır metin, yazıldıysa o gider; çıkış bağlantısı hep vardır', () => {
    expect(welcomeMail('tr', 'T0K').subject).toBe('Aboneliğiniz başladı');
    setSetting('welcomeSubject', 'Selam');
    setSetting('welcomeText', 'İyi ki **geldiniz**.');
    const mail = welcomeMail('tr', 'T0K');
    expect(mail.subject).toBe('Selam');
    expect(mail.html).toContain('<strong');
    expect(mail.text).toContain('T0K');
    expect(getSettings().welcomeSubject).toBe('Selam');
  });
});
