// E-bülten gönderimleri: duraklatma ve iptal, sağlayıcı hatasında kendiliğinden durma, kişiye göre sıklık, aylık özet, çok dilli
// bülten, hazır bloklar, tarayıcıda görüntüleme, arşiv akışı ve gönderim öncesi denetimler.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const sent: { to: string; subject: string; html?: string; text: string }[] = [];
let failure: Error | null = null;
vi.mock('../src/lib/server/email', () => ({
  fromAddress: (v: string) => v.match(/<([^>]+)>/)?.[1] ?? v,
  sendEmail: vi.fn(async (m: { to: string; subject: string; html?: string; text: string }) => {
    if (failure) throw failure;
    sent.push(m);
  }),
}));
const mail = { config: { host: 'smtp.ornek.com', from: 'Ada <bulten@ornek.com>' } as unknown, ready: true };
vi.mock('../src/lib/server/providers', async (original) => ({ ...(await original<object>()), mailConfig: () => mail, mailReady: () => true }));

const { db, schema } = await import('../src/db');
const nl = await import('../src/lib/server/newsletter');
const { letterChecks, setupChecks } = await import('../src/lib/server/newsletter-setup');
const { newsletterRssResponse } = await import('../src/lib/server/rss');
const { saveModule } = await import('../src/lib/server/modules');
const { savePost } = await import('../src/lib/server/admin');

const DAY = 86_400_000;
const issue = (id: number) => db.select().from(schema.newsletterIssues).where(eq(schema.newsletterIssues.id, id)).get()!;
const add = (email: string, extra: Partial<typeof schema.subscribers.$inferInsert> = {}) =>
  db.insert(schema.subscribers).values({ email, locale: 'tr', token: `t-${email}`, confirmedAt: new Date(), confirmSentAt: new Date(), ...extra }).returning().get();
async function publishedPost(title: string, status = 'published') {
  const d = new FormData();
  for (const [k, v] of Object.entries({ status, title_tr: title, body_tr: `${title} metni.`, announce: 'on' })) d.append(k, v);
  const id = await savePost(d, null);
  db.update(schema.posts).set({ updatedAt: new Date(Date.now() - 20 * 60_000) }).where(eq(schema.posts.id, id)).run();
  return id;
}
const letter = (over: Record<string, unknown> = {}) => nl.saveLetter(null, { subject: 'Merhaba', body: 'Metin', ...over });

beforeEach(() => {
  sent.length = 0;
  failure = null;
  db.delete(schema.newsletterIssues).run();
  db.delete(schema.subscribers).run();
  db.update(schema.posts).set({ notifiedAt: new Date() }).run();
  saveModule('newsletter', { enabled: true, settings: { frequency: 'each', digestDay: '1', digestMonthDay: '1', digestHour: '9', announceDefault: false, archive: true, replyTo: '' } });
});

describe('gönderimi yönetme', () => {
  it('duraklatılan gönderim bekler, sürdürülünce gider; iptal edilen kalanlara gitmez', async () => {
    add('a@ornek.com');
    const one = letter();
    nl.sendIssueNow(one);
    nl.pauseIssue(one);
    await nl.processQueue();
    // sendIssueNow kuyruğu kendisi başlatır: duraklatma ondan önce ya da sonra gelmiş olabilir, iki kez gitmez.
    expect(sent.length).toBeLessThanOrEqual(1);
    if (issue(one).status === 'paused') nl.resumeIssue(one);
    await nl.processQueue();
    expect(sent).toHaveLength(1);

    const two = db.insert(schema.newsletterIssues).values({ kind: 'letter', status: 'sending', subject: 'İkinci', body: 'x', recipients: 1, startedAt: new Date() }).returning().get().id;
    db.insert(schema.newsletterDeliveries).values({ issueId: two, subscriberId: nl.subscriberByEmail('a@ornek.com')!.id }).run();
    nl.cancelIssue(two);
    await nl.processQueue();
    expect(sent).toHaveLength(1);
    expect(issue(two).status).toBe('cancelled');
    expect(() => nl.resumeIssue(two)).toThrow();
  });
  it('sağlayıcı art arda hata verince gönderim durur, abonelerin deneme hakkı yanmaz', async () => {
    for (let i = 0; i < 12; i++) add(`${i}@ornek.com`);
    failure = new Error('connect ECONNREFUSED');
    const id = letter();
    nl.sendIssueNow(id);
    await nl.processQueue();
    expect(issue(id)).toMatchObject({ status: 'paused', failedCount: 0 });
    expect(issue(id).pauseReason).toContain('ECONNREFUSED');
    expect(nl.brokenIssues()).toHaveLength(1);
    failure = null;
    nl.resumeIssue(id);
    await nl.processQueue();
    expect(new Set(sent.map((m) => m.to)).size).toBe(12);
    expect(issue(id)).toMatchObject({ status: 'sent', sentCount: 12 });
  });
  it('gönderimdeki bağlantıdan çıkan kişi o gönderimde sayılır; kopya yeni taslaktır', async () => {
    const s = add('a@ornek.com');
    const id = letter({ preheader: 'Önizleme' });
    nl.sendIssueNow(id);
    await nl.processQueue();
    nl.unsubscribe(s.token, id);
    expect(issue(id).leftCount).toBe(1);
    const copy = nl.duplicateLetter(id);
    expect(issue(copy)).toMatchObject({ status: 'draft', subject: 'Merhaba', preheader: 'Önizleme', sentCount: 0 });
  });
  it('kayıt sayfalıdır: 30’dan eski gönderimlere ulaşılır', () => {
    for (let i = 0; i < 35; i++) db.insert(schema.newsletterIssues).values({ kind: 'letter', status: 'sent', subject: `Bülten ${i}`, body: 'x', startedAt: new Date(Date.now() - i * DAY), finishedAt: new Date(Date.now() - i * DAY) }).run();
    const last = nl.sendLogPage(2);
    expect(last).toMatchObject({ total: expect.any(Number), page: 2 });
    expect(last.rows.map((r) => r.title)).toContain('Bülten 34');
  });
});

describe('sıklık ve özetler', () => {
  it('yazı, her yazıyı isteyene hemen; haftalık ve aylık isteyene kendi özetiyle gider; yalnızca bülten isteyene gitmez', async () => {
    add('hemen@ornek.com');
    add('haftalik@ornek.com', { frequency: 'weekly' });
    add('aylik@ornek.com', { frequency: 'monthly' });
    add('bulten@ornek.com', { frequency: 'letters' });
    await publishedPost('Sıklık yazısı');
    await nl.newsletterTick();
    expect(sent.map((m) => m.to)).toEqual(['hemen@ornek.com']);
    const drafts = db.select().from(schema.newsletterIssues).where(eq(schema.newsletterIssues.status, 'draft')).all();
    expect(drafts.map((d) => d.cadence).sort()).toEqual(['monthly', 'weekly']);
    for (const d of drafts) expect(nl.digestAudience(d.id)).toBe(1);
    nl.saveDigestNote(drafts.find((d) => d.cadence === 'weekly')!.id, { tr: 'Bu hafta kısa.' });
    sent.length = 0;
    db.update(schema.newsletterIssues).set({ createdAt: new Date(Date.now() - 40 * DAY) }).where(eq(schema.newsletterIssues.status, 'draft')).run();
    await nl.newsletterTick();
    expect(sent.map((m) => m.to).sort()).toEqual(['aylik@ornek.com', 'haftalik@ornek.com']);
    expect(sent.find((m) => m.to === 'haftalik@ornek.com')!.text).toContain('Bu hafta kısa.');
    // Bülten ise herkese gider.
    sent.length = 0;
    nl.sendIssueNow(letter());
    await nl.processQueue();
    expect(sent).toHaveLength(4);
  });
  it('aylık özetin günü ve saati (İstanbul); 31 seçiliyse kısa ayda son gün', () => {
    expect(nl.nextMonthlyAt(new Date('2026-12-14T05:00:00Z'), '1' as never, 9).toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(nl.nextDigestAt(new Date('2026-12-14T05:00:00Z'), 1, 18).toISOString()).toBe('2026-12-14T15:00:00.000Z');
  });
});

describe('bülten metni', () => {
  it('her abone kendi dilindeki metni alır; metni olmayan dil İngilizceyi, o da yoksa ana dildekini', async () => {
    add('tr@ornek.com');
    add('en@ornek.com', { locale: 'en' });
    add('de@ornek.com', { locale: 'de' });
    nl.sendIssueNow(letter({ locale: 'tr', translations: { en: { subject: 'Hello', body: 'Text' } } }));
    await nl.processQueue();
    expect(Object.fromEntries(sent.map((m) => [m.to, m.subject]))).toEqual({ 'tr@ornek.com': 'Merhaba', 'en@ornek.com': 'Hello', 'de@ornek.com': 'Hello' });
    sent.length = 0;
    nl.sendIssueNow(letter({ locale: 'tr' }));
    await nl.processQueue();
    expect(new Set(sent.map((m) => m.subject))).toEqual(new Set(['Merhaba']));
  });
  it('kendi satırındaki yazı adresi kart, [[Yazı]](adres) düğme olur; koddaki örnek olduğu gibi kalır', async () => {
    await publishedPost('Kart yazısı');
    const row = db.select().from(schema.postTranslations).where(eq(schema.postTranslations.title, 'Kart yazısı')).get()!;
    const { env } = await import('../src/lib/server/env');
    const html = nl.letterHtml(`Giriş\n\n${env.siteUrl}/yazilar/${row.slug}\n\n[[Aç]](https://ornek.com/x)\n\n\`\`\`\n[[Kod]](https://ornek.com/y)\n\`\`\``, undefined, 'tr');
    expect(html).toContain('Kart yazısı');
    expect(html).toMatch(/<a[^>]+href="https:\/\/ornek\.com\/x"[^>]*>\s*Aç/);
    expect(html).toContain('[[Kod]]');
    expect(html).not.toContain('font-style:italic');
  });
  it('tarayıcıdaki hâli imzalı adresle açılır ve kişisel bağlantı taşımaz', async () => {
    const s = add('a@ornek.com');
    const id = letter();
    expect(nl.onlineView(nl.viewUrl(id, 'tr').split('/view/')[1]!)).toBeNull();
    nl.sendIssueNow(id);
    await nl.processQueue();
    const url = sent[0]!.html!.match(/\/api\/eb\/view\/([^"?]+)/)![1]!;
    const html = nl.onlineView(url)!;
    expect(html).toContain('Metin');
    expect(html).not.toContain(s.token);
    expect(nl.onlineView(url.slice(0, -1) + (url.endsWith('0') ? '1' : '0'))).toBeNull();
    expect(sent[0]!.html).toContain(`cik=${s.token}`);
  });
  it('arşiv akışı gönderilen bültenleri verir; arşiv kapalıysa yoktur', async () => {
    add('a@ornek.com');
    nl.sendIssueNow(letter({ subject: 'Akıştaki bülten' }));
    await nl.processQueue();
    expect(await newsletterRssResponse('tr')!.text()).toContain('Akıştaki bülten');
    saveModule('newsletter', { settings: { archive: false } });
    expect(newsletterRssResponse('tr')).toBeNull();
  });
});

describe('denetimler', () => {
  it('gönderim öncesi: eksik konu, boş bağlantı, açıklamasız görsel, yayında olmayan sayfa', async () => {
    add('a@ornek.com');
    await publishedPost('Taslak yazı', 'draft');
    const slug = db.select().from(schema.postTranslations).where(eq(schema.postTranslations.title, 'Taslak yazı')).get()!.slug;
    const bad = await letterChecks({ subject: '', body: `![](https://ornek.com/a.png)\n\n[bağlantı]()\n\n[[Oku]](/yazilar/${slug})`, locale: 'tr', audience: 'all' });
    expect(bad.filter((c) => c.tone === 'error').length).toBeGreaterThanOrEqual(3);
    expect(bad.some((c) => c.tone === 'warn')).toBe(true);
    const good = await letterChecks({ subject: 'Kısa konu', preheader: 'Önizleme', body: 'Temiz metin.', locale: 'tr', audience: 'all' });
    expect(good).toHaveLength(1);
    expect(good[0]!.tone).toBe('ok');
  });
  it('kurulum: SPF, DKIM ve DMARC okunur; ulaşılamayan sunucu "kayıt yok" sayılmaz', async () => {
    const records: Record<string, string[]> = { 'ornek.com': ['v=spf1 include:x.com ~all'], 'ozel._domainkey.ornek.com': ['v=DKIM1; p=MIGf'], '_dmarc.ornek.com': ['v=DMARC1; p=none'] };
    const read = async (n: string) => records[n] ?? Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' }));
    const tones = async (sel: string, r = read) => Object.fromEntries((await setupChecks(sel, r)).checks.filter((c) => /^(SPF|DKIM|DMARC)$/.test(c.title)).map((c) => [c.title, c.tone]));
    expect(await tones('ozel')).toEqual({ SPF: 'ok', DKIM: 'ok', DMARC: 'ok' });
    expect(await tones('')).toMatchObject({ DKIM: 'warn' });
    records['ornek.com'] = ['v=spf1 +all'];
    expect(await tones('ozel')).toMatchObject({ SPF: 'error' });
    const down = await setupChecks('', async () => Promise.reject(Object.assign(new Error('x'), { code: 'ETIMEOUT' })));
    expect(down.checks.filter((c) => c.record)).toHaveLength(0);
    (mail.config as { from: string }).from = 'ada@gmail.com';
    expect((await setupChecks('', read)).checks.at(-1)!.tone).toBe('error');
    (mail.config as { from: string }).from = 'Ada <bulten@ornek.com>';
  });
});
