// E-bülten: özet takvimi, gönderim kuyruğu (kaldığı yerden sürme, yeniden deneme), tıklama sayımı, bülten metni ve içe aktarma.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

// Gönderilen e-postalar bellekte toplanır; `failFor` içindeki adreslere gönderim hata verir.
const sent: { to: string; subject: string; html?: string; text: string }[] = [];
const failFor = new Set<string>();
vi.mock('../src/lib/server/email', () => ({
  sendEmail: vi.fn(async (m: { to: string; subject: string; html?: string; text: string }) => {
    if (failFor.has(m.to)) throw new Error('SMTP reddetti');
    sent.push(m);
  }),
}));

const { db, schema } = await import('../src/db');
const nl = await import('../src/lib/server/newsletter');
const { saveModule } = await import('../src/lib/server/modules');
const { savePost } = await import('../src/lib/server/admin');

const form = (f: Record<string, string>) => {
  const d = new FormData();
  for (const [k, v] of Object.entries(f)) d.append(k, v);
  return d;
};
/** Yayımlanmış ve duyurusu açık bir yazı; bekleme süresi dolmuş sayılsın diye kayıt zamanı geriye alınır. */
async function publishedPost(title: string, extra: Record<string, string> = {}) {
  const id = await savePost(form({ status: 'published', title_tr: title, body_tr: `${title} metni.`, announce: 'on', ...extra }), null);
  db.update(schema.posts).set({ updatedAt: new Date(Date.now() - 20 * 60_000) }).where(eq(schema.posts.id, id)).run();
  return id;
}
function addSubscriber(email: string, locale = 'tr', confirmed = true) {
  db.insert(schema.subscribers).values({ email, locale, token: `t-${email}`, confirmedAt: confirmed ? new Date() : null, confirmSentAt: new Date() }).run();
}
const issue = (id: number) => db.select().from(schema.newsletterIssues).where(eq(schema.newsletterIssues.id, id)).get()!;

beforeEach(() => {
  sent.length = 0;
  failFor.clear();
  db.delete(schema.newsletterIssues).run();
  db.delete(schema.subscribers).run();
  db.update(schema.posts).set({ notifiedAt: new Date() }).run();
  saveModule('newsletter', { enabled: true, settings: { frequency: 'each', digestDay: '1', announceDefault: false } });
});

describe('haftalık özet takvimi', () => {
  it('seçili günün 09.00’u (İstanbul) bulunur; o an geçtiyse bir sonraki hafta', () => {
    // 2026-12-14 Pazartesi. 08.00 İstanbul = 05.00 UTC.
    expect(nl.nextDigestAt(new Date('2026-12-14T05:00:00Z'), 1).toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(nl.nextDigestAt(new Date('2026-12-14T06:00:00Z'), 1).toISOString()).toBe('2026-12-21T06:00:00.000Z');
    // Salı gece yarısından sonra (İstanbul) → Pazar 09.00
    expect(nl.nextDigestAt(new Date('2026-12-15T22:30:00Z'), 0).toISOString()).toBe('2026-12-20T06:00:00.000Z');
  });
});

describe('gönderim kuyruğu', () => {
  it('yeni yazı her aboneye bir kez gider; bağlantılar sayaçtan geçer ve tıklama sayılır', async () => {
    addSubscriber('a@ornek.com');
    addSubscriber('b@ornek.com', 'en');
    addSubscriber('bekleyen@ornek.com', 'tr', false);
    const post = await publishedPost('Duyurulacak yazı', { newsletterNote_tr: 'Kısa bir not.' });
    await nl.newsletterTick();
    expect(sent.map((m) => m.to).sort()).toEqual(['a@ornek.com', 'b@ornek.com']);
    const mail = sent.find((m) => m.to === 'a@ornek.com')!;
    expect(mail.subject).toBe('Duyurulacak yazı');
    expect(mail.text).toContain('Kısa bir not.');
    const tracked = mail.html!.match(/\/api\/eb\/(\d+)/);
    expect(tracked).toBeTruthy();
    expect(nl.followLink(Number(tracked![1]))).toMatch(/\/yazilar\/duyurulacak-yazi$/);
    // Aynı ağdan (IPv6'da /64) ikinci tıklama yönlendirilir ama sayılmaz.
    const clicks = () => db.select().from(schema.newsletterLinks).where(eq(schema.newsletterLinks.id, Number(tracked![1]))).get()!.clicks;
    const counted = clicks();
    for (let i = 1; i <= 5; i++) expect(nl.followLink(Number(tracked![1]), `2001:db8:1:2::${i}`)).toMatch(/duyurulacak-yazi$/);
    expect(clicks()).toBe(counted + 1);
    const row = db.select().from(schema.posts).where(eq(schema.posts.id, post)).get()!;
    expect(row.notifiedCount).toBe(2);
    const log = nl.sendLog();
    expect(log[0]).toMatchObject({ kind: 'post', status: 'sent', sent: 2, clicks: 2 });
    // İkinci tur aynı yazıyı yeniden göndermez.
    sent.length = 0;
    await nl.newsletterTick();
    expect(sent).toHaveLength(0);
  });

  it('yarıda kalan gönderim kaldığı yerden sürer; başarısız teslim üç kez denenir', async () => {
    for (const e of ['1@ornek.com', '2@ornek.com', '3@ornek.com']) addSubscriber(e);
    await publishedPost('Yarım kalan');
    nl.queueDuePosts();
    const id = nl.sendLog()[0]!.id!;
    // Sunucu ilk teslimden sonra kapanmış gibi: biri gönderilmiş, ikisi sırada.
    const first = db.select().from(schema.subscribers).where(eq(schema.subscribers.email, '1@ornek.com')).get()!;
    db.update(schema.newsletterDeliveries).set({ status: 'sent', attempts: 1 }).where(eq(schema.newsletterDeliveries.subscriberId, first.id)).run();
    db.update(schema.newsletterIssues).set({ sentCount: 1 }).where(eq(schema.newsletterIssues.id, id)).run();
    failFor.add('3@ornek.com');
    await nl.processQueue();
    expect(sent.map((m) => m.to)).toEqual(['2@ornek.com']);
    expect(issue(id).status).toBe('sending');
    await nl.processQueue();
    await nl.processQueue();
    expect(issue(id)).toMatchObject({ status: 'sent', sentCount: 2, failedCount: 1 });
    expect(nl.issueDetail(id)!.errors[0]).toMatchObject({ error: 'SMTP reddetti', n: 1 });
    // Elle yeniden deneme: bu kez gider.
    failFor.clear();
    expect(nl.retryFailed(id)).toBe(1);
    await nl.processQueue();
    expect(issue(id)).toMatchObject({ status: 'sent', sentCount: 3, failedCount: 0 });
  });

  it('modül pasifken gönderim durur, açılınca sürer', async () => {
    addSubscriber('a@ornek.com');
    const id = nl.saveLetter(null, { subject: 'Merhaba', body: 'Metin' });
    // Gönderim başlamış, modül ilk teslimden önce kapatılmış gibi.
    const sub = db.select().from(schema.subscribers).get()!;
    db.insert(schema.newsletterDeliveries).values({ issueId: id, subscriberId: sub.id }).run();
    db.update(schema.newsletterIssues).set({ status: 'sending', recipients: 1 }).where(eq(schema.newsletterIssues.id, id)).run();
    saveModule('newsletter', { enabled: false });
    await nl.processQueue();
    expect(sent).toHaveLength(0);
    saveModule('newsletter', { enabled: true });
    await nl.processQueue();
    expect(sent).toHaveLength(1);
  });
});

describe('haftalık özet', () => {
  it('yazılar özette birikir, günü gelince tek e-postayla gider; iptal edilen özetten çıkar', async () => {
    saveModule('newsletter', { settings: { frequency: 'weekly' } });
    addSubscriber('a@ornek.com');
    const one = await publishedPost('Birinci');
    const two = await publishedPost('İkinci');
    const three = await publishedPost('Üçüncü');
    nl.queueDuePosts();
    expect(sent).toHaveLength(0);
    const draft = nl.pendingDigest()!;
    expect(draft.postIds).toEqual([one, two, three]);
    expect(nl.queuedPostIds().has(one)).toBe(true);
    const { cancelAnnouncement } = await import('../src/lib/server/posts');
    cancelAnnouncement(three);
    expect(nl.pendingDigest()!.postIds).toEqual([one, two]);
    // Günü gelmiş gibi: özet bir hafta önce açılmış olsun.
    db.update(schema.newsletterIssues).set({ createdAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(schema.newsletterIssues.id, draft.id)).run();
    await nl.newsletterTick();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toContain('Bu haftanın yazıları');
    expect(sent[0]!.text).toContain('Birinci');
    expect(sent[0]!.text).toContain('İkinci');
    expect(sent[0]!.text).not.toContain('Üçüncü');
    expect(nl.pendingDigest()).toBeNull();
  });
});

describe('bülten metni', () => {
  it('Markdown satır içi stillerle güvenli HTML olur; eğik yazı kullanılmaz', () => {
    const html = nl.letterHtml('## Başlık\n\nBir *vurgu* ve [bağlantı](https://ornek.com).\n\n<script>alert(1)</script>', (u) => `${u}#izle`);
    expect(html).toContain('<h2 style=');
    expect(html).toContain('href="https://ornek.com/#izle"');
    expect(html).toContain('font-style:normal');
    expect(html).not.toContain('<script');
  });
  it('boş konu ya da metinle gönderilmez', () => {
    addSubscriber('a@ornek.com');
    const id = nl.saveLetter(null, { subject: '', body: 'x' });
    expect(() => nl.sendIssueNow(id)).toThrow(/konusunu/);
  });
  it('alıcılar yalnızca bir dilin aboneleri olabilir', async () => {
    addSubscriber('tr@ornek.com', 'tr');
    addSubscriber('en@ornek.com', 'en');
    const id = nl.saveLetter(null, { subject: 'Hello', body: 'Hi', audience: 'en', locale: 'en' });
    expect(nl.sendIssueNow(id)).toBe(1);
    await nl.processQueue();
    expect(sent.map((m) => m.to)).toEqual(['en@ornek.com']);
    expect(sent[0]!.text).toContain('newsletter');
  });
});

describe('aboneleri içe ve dışa aktarma', () => {
  it('izinli adresler onaylı eklenir; kayıtlı, yinelenen ve geçersiz satırlar ayrılır', () => {
    addSubscriber('var@ornek.com');
    const r = nl.importSubscribers('email,dil\nyeni@ornek.com,en\nVAR@ornek.com\nyeni@ornek.com\nbozuk-adres\n"ikinci@ornek.com";tr', { consent: true, locale: 'tr' });
    expect(r).toEqual({ added: 2, existing: 1, invalid: 1, duplicate: 1, confirmations: 0, unsubscribed: 0, suppressed: 0, skipped: 0 });
    const yeni = db.select().from(schema.subscribers).where(eq(schema.subscribers.email, 'yeni@ornek.com')).get()!;
    expect(yeni.locale).toBe('en');
    expect(yeni.confirmedAt).not.toBeNull();
    expect(nl.listSubscribers('ikinci')).toHaveLength(1);
    expect(nl.subscribersCsv().split('\n')[0]).toBe('email,language,status,requested,confirmed,source,frequency');
  });
  it('izin işaretlenmezse adresler onay bekler', () => {
    const r = nl.importSubscribers('onaysiz@ornek.com', { consent: false, locale: 'tr' });
    expect(r.confirmations).toBe(1);
    expect(db.select().from(schema.subscribers).where(eq(schema.subscribers.email, 'onaysiz@ornek.com')).get()!.confirmedAt).toBeNull();
  });
});

describe('zamanlanmış bülten ve güvenli teslim', () => {
  it('vakti gelen bülten kendiliğinden gider; vakti gelmeyen bekler', async () => {
    addSubscriber('z@ornek.com');
    const id = nl.saveLetter(null, { subject: 'Zamanlı', body: 'Merhaba.' });
    expect(() => nl.scheduleLetter(id, new Date(Date.now() + 1000))).toThrow();
    nl.scheduleLetter(id, new Date(Date.now() + 3600_000));
    expect(nl.sendScheduled()).toBe(0);
    expect(nl.sendScheduled(new Date(Date.now() + 2 * 3600_000))).toBe(1);
    await nl.processQueue();
    expect(sent.map((m) => m.to)).toEqual(['z@ornek.com']);
    expect(issue(id).status).toBe('sent');
    expect(issue(id).sendAt).toBeNull();
  });

  it('yarıda kalan teslim (gönderiliyor durumunda kalan) yeniden gönderilmez, başarısız sayılır', async () => {
    addSubscriber('yarim@ornek.com');
    const sub = db.select().from(schema.subscribers).where(eq(schema.subscribers.email, 'yarim@ornek.com')).get()!;
    // Önceki süreç sahiplenip durmuş gibi: gönderim sürüyor, teslim 20 dakikadır "gönderiliyor".
    const id = db.insert(schema.newsletterIssues).values({ kind: 'letter', status: 'sending', subject: 'Yarım', body: 'Metin.', recipients: 1, startedAt: new Date() }).returning({ id: schema.newsletterIssues.id }).get().id;
    db.insert(schema.newsletterDeliveries).values({ issueId: id, subscriberId: sub.id, status: 'sending', claimedAt: new Date(Date.now() - 20 * 60_000) }).run();
    await nl.processQueue();
    expect(sent).toHaveLength(0);
    const d = db.select().from(schema.newsletterDeliveries).where(eq(schema.newsletterDeliveries.issueId, id)).get()!;
    expect(d.status).toBe('failed');
    expect(issue(id).failedCount).toBe(1);
    expect(issue(id).status).toBe('sent');
  });
});
