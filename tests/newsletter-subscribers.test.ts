// E-bülten aboneleri: onay kuyruğu, geri dönen adresler, gönderilmeyecekler listesi, tercihler, süzgeçler, büyüme, hoş geldin dizisi ve API.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const sent: { to: string; subject: string; html?: string; text: string }[] = [];
const failWith = new Map<string, Error>();
vi.mock('../src/lib/server/email', () => ({
  fromAddress: (v: string) => v.match(/<([^>]+)>/)?.[1] ?? v,
  sendEmail: vi.fn(async (m: { to: string; subject: string; html?: string; text: string }) => {
    const err = failWith.get(m.to) ?? failWith.get('*');
    if (err) throw err;
    sent.push(m);
  }),
}));

const { db, schema } = await import('../src/db');
const nl = await import('../src/lib/server/newsletter');
const steps = await import('../src/lib/server/newsletter-steps');
const { saveModule } = await import('../src/lib/server/modules');
const { createApiKey } = await import('../src/lib/server/api-keys');
const api = await import('../src/lib/server/api-subscribers');

const DAY = 86_400_000;
const gone = () => Object.assign(new Error('550 5.1.1 User unknown'), { responseCode: 550, response: '550 5.1.1 User unknown' });
const down = () => new Error('connect ECONNREFUSED');
const get = (email: string) => nl.subscriberByEmail(email);
function add(email: string, extra: Partial<typeof schema.subscribers.$inferInsert> = {}) {
  return db.insert(schema.subscribers).values({ email, locale: 'tr', token: `t-${email}`, confirmedAt: new Date(), confirmSentAt: new Date(), ...extra }).returning().get();
}

beforeEach(() => {
  sent.length = 0;
  failWith.clear();
  for (const t of [schema.newsletterIssues, schema.subscribers, schema.newsletterSuppressions, schema.newsletterStats, schema.newsletterSteps]) db.delete(t).run();
  saveModule('newsletter', { enabled: true, settings: { frequency: 'each', digestDay: '1', welcome: false } });
});

describe('onay e-postaları', () => {
  it('ilk denemede gidemeyen onay kaybolmaz: kuyrukta kalır ve sonraki turda gider', async () => {
    failWith.set('a@ornek.com', down());
    await expect(nl.subscribe('a@ornek.com', 'tr', { source: 'post' })).rejects.toThrow('ECONNREFUSED');
    expect(get('a@ornek.com')).toMatchObject({ confirmSentAt: null, confirmTries: 1, source: 'post' });
    failWith.clear();
    // Kişi bir saat beklemeden yeniden de isteyebilir; burada kuyruk gönderir.
    expect(await nl.sendPendingConfirmations()).toBe(1);
    expect(sent.map((m) => m.to)).toEqual(['a@ornek.com']);
    expect(await nl.sendPendingConfirmations()).toBe(0);
  });
  it('olmayan adrese onay yeniden denenmez; sağlayıcı kapalıysa tur üç hatada durur', async () => {
    for (const n of ['yok', 'b', 'c', 'd', 'e']) add(`${n}@ornek.com`, { confirmedAt: null, confirmSentAt: null });
    failWith.set('*', down());
    await nl.sendPendingConfirmations();
    expect(db.select().from(schema.subscribers).all().filter((s) => s.confirmTries > 0)).toHaveLength(3);
    failWith.clear();
    failWith.set('yok@ornek.com', gone());
    await nl.sendPendingConfirmations();
    expect(sent.map((m) => m.to).sort()).toEqual(['b@ornek.com', 'c@ornek.com', 'd@ornek.com', 'e@ornek.com']);
    sent.length = 0;
    failWith.clear();
    expect(await nl.sendPendingConfirmations()).toBe(0);
  });
  it('panelden yeniden gönderme yalnızca onay bekleyenleri sıraya alır', () => {
    const a = add('onayli@ornek.com');
    const b = add('bekleyen@ornek.com', { confirmedAt: null, confirmSentAt: new Date(Date.now() - 2 * 3600_000) });
    expect(nl.resendConfirmations([a.id, b.id])).toBe(1);
    expect(get('bekleyen@ornek.com')!.confirmSentAt).toBeNull();
  });
});

describe('gönderilmeyecek adresler', () => {
  it('çıkan kişi içe aktarmayla geri eklenemez; kendisi yeniden abone olabilir', async () => {
    const s = add('ciktim@ornek.com');
    expect(nl.unsubscribe(s.token)).toBe(true);
    expect(get('ciktim@ornek.com')).toBeNull();
    // Adresin kendisi saklanmaz, yalnızca özeti.
    expect(JSON.stringify(db.select().from(schema.newsletterSuppressions).all())).not.toContain('ciktim');
    expect(nl.importSubscribers('CIKTIM@ornek.com', { consent: true, locale: 'tr' })).toMatchObject({ added: 0, suppressed: 1 });
    await nl.subscribe('ciktim@ornek.com', 'tr');
    nl.confirmSubscription(get('ciktim@ornek.com')!.token);
    expect(nl.isActive(get('ciktim@ornek.com')!)).toBe(true);
    expect(nl.suppressionCount()).toBe(0);
  });
  it('yedekten dönen eski listeden çıkmış kişi ayıklanır', () => {
    nl.suppress('eski@ornek.com');
    add('eski@ornek.com');
    add('duran@ornek.com');
    expect(nl.dropSuppressedSubscribers()).toBe(1);
    expect(get('eski@ornek.com')).toBeNull();
    expect(get('duran@ornek.com')).not.toBeNull();
  });
  it('iki ayrı gönderimi reddeden adres durur, geçici hata saymaz; panelden sürdürülebilir', async () => {
    const s = add('dolu@ornek.com');
    for (const title of ['Bir', 'İki']) {
      failWith.set('dolu@ornek.com', gone());
      nl.sendIssueNow(nl.saveLetter(null, { subject: title, body: 'Metin' }));
      await nl.processQueue();
    }
    expect(get('dolu@ornek.com')).toMatchObject({ stopReason: 'bounced' });
    expect(nl.audienceCount()).toBe(0);
    expect(nl.resumeSubscribers([s.id])).toBe(1);
    expect(nl.audienceCount()).toBe(1);
  });
  it('hata türü: yalnızca adresin kendisiyle ilgili kalıcı hata sayılır', () => {
    expect(nl.sendErrorKind(gone())).toBe('address');
    expect(nl.sendErrorKind(new Error('550 5.7.1 Message rejected as spam'))).toBe('other');
    expect(nl.sendErrorKind(new Error('452 4.2.2 Mailbox full'))).toBe('other');
    expect(nl.sendErrorKind(new Error('535 Authentication failed'))).toBe('other');
    expect(nl.sendErrorKind(null)).toBe('other');
  });
});

describe('içe aktarma', () => {
  const csv = 'Email Address,First Name,Language,Status\na@ornek.com,Ada,en,subscribed\nb@ornek.com,Bo,tr,unsubscribed\nc@ornek.com,Cy,,cleaned\n';
  it('durum sütunu okunur: çıkmış ve geri dönmüş kişiler eklenmez', () => {
    expect(nl.importSubscribers(csv, { consent: true, locale: 'tr' })).toMatchObject({ added: 1, unsubscribed: 2, invalid: 0 });
    expect(get('a@ornek.com')).toMatchObject({ locale: 'en', source: 'import' });
    expect(nl.importSubscribers('b@ornek.com', { consent: true, locale: 'tr' })).toMatchObject({ added: 0, suppressed: 1 });
  });
  it('önizleme aynı sayıları verir ama hiçbir şey yazmaz', () => {
    expect(nl.importSubscribers(csv, { consent: true, locale: 'tr', preview: true })).toMatchObject({ added: 1, unsubscribed: 2 });
    expect(db.select().from(schema.subscribers).all()).toHaveLength(0);
    expect(nl.suppressionCount()).toBe(0);
  });
  it('sınırı aşan satırlar sessizce atlanmaz, sayılır', () => {
    const list = Array.from({ length: 50_010 }, (_, i) => `k${i}@ornek.com`).join('\n');
    expect(nl.importSubscribers(list, { consent: true, locale: 'tr', preview: true })).toMatchObject({ added: 50_000, skipped: 10 });
  });
});

describe('tercihler', () => {
  it('sıklık ve dil kaydedilir; sitenin düzenini seçen "varsayılan" kalır', () => {
    const s = add('t@ornek.com');
    expect(nl.savePreferences(s.token, { frequency: 'monthly', categories: [], locale: 'en' })).toMatchObject({ frequency: 'monthly', locale: 'en' });
    expect(nl.savePreferences(s.token, { frequency: 'each', categories: [], locale: 'yok' })).toMatchObject({ frequency: 'default', locale: 'en' });
    expect(nl.savePreferences('olmayan', { frequency: 'each', categories: [], locale: 'tr' })).toBeNull();
  });
  it('adres değişikliği yeni adresten onaylanır; o adres zaten aboneyse kayıtlar birleşir', async () => {
    const s = add('eski@ornek.com');
    add('yeni@ornek.com');
    expect(await nl.requestEmailChange(s.token, 'bozuk')).toBe('invalid');
    expect(await nl.requestEmailChange(s.token, 'eski@ornek.com')).toBe('same');
    expect(await nl.requestEmailChange(s.token, 'Yeni@ornek.com')).toBe('sent');
    expect(sent.at(-1)!.to).toBe('yeni@ornek.com');
    expect(get('eski@ornek.com')).not.toBeNull();
    const token = get('eski@ornek.com')!.emailToken!;
    expect(nl.confirmEmailChange(token)).toBe(true);
    expect(get('eski@ornek.com')).toBeNull();
    expect(get('yeni@ornek.com')!.id).toBe(s.id);
    expect(nl.confirmEmailChange(token)).toBe(false);
  });
  it('yönetim bağlantısı yalnızca gerçek belirteçle tanınır', () => {
    const s = add('k@ornek.com');
    expect(nl.isManageLink(new URLSearchParams({ cik: s.token }))).toBe(true);
    expect(nl.isManageLink(new URLSearchParams({ tercih: 'uydurma' }))).toBe(false);
    expect(nl.isManageLink(new URLSearchParams())).toBe(false);
  });
});

describe('liste ve büyüme', () => {
  it('süzgeçler, sayfalar ve sayılar', () => {
    for (let i = 0; i < 60; i++) add(`s${i}@ornek.com`, { locale: i % 2 ? 'en' : 'tr', source: i < 5 ? 'footer' : 'page' });
    add('bekleyen@ornek.com', { confirmedAt: null });
    add('duran@ornek.com', { stoppedAt: new Date(), stopReason: 'bounced' });
    expect(nl.subscriberCounts()).toEqual({ all: 62, confirmed: 60, pending: 1, stopped: 1 });
    const first = nl.findSubscribers({}, 1);
    expect(first.rows).toHaveLength(50);
    expect(nl.findSubscribers({}, 2).rows).toHaveLength(12);
    const f = (q: string) => nl.findSubscribers(nl.filterOf(new URLSearchParams(q))).total;
    expect(f('state=pending')).toBe(1);
    expect(f('state=stopped')).toBe(1);
    expect(f('source=footer')).toBe(5);
    expect(f('lang=en&state=confirmed')).toBe(30);
    expect(f('q=s59')).toBe(1);
    expect(f('until=2020-01-01')).toBe(0);
    expect(nl.subscribersCsv({ status: 'pending' }).trim().split('\n')).toHaveLength(2);
    expect(nl.deleteSubscribers(first.rows.map((r) => r.id))).toHaveLength(50);
  });
  it('yeni, ayrılan ve onay oranı günlük toplamlardan hesaplanır', async () => {
    for (const n of ['1', '2', '3', '4']) await nl.subscribe(`${n}@ornek.com`, 'tr', { source: n === '1' ? 'post' : 'footer' });
    for (const n of ['1', '2', '3']) nl.confirmSubscription(get(`${n}@ornek.com`)!.token);
    nl.unsubscribe(get('3@ornek.com')!.token);
    const g = nl.growth();
    expect(g).toMatchObject({ added: 3, left: 1, stopped: 0, signups: 4, confirmRate: 75 });
    expect(g.sources).toEqual([{ source: 'footer', n: 2 }, { source: 'post', n: 1 }]);
    expect(g.bars.at(-1)).toMatchObject({ added: 3, left: 1 });
  });
});

describe('hoş geldin dizisi', () => {
  it('yalnızca açıldıktan sonra onaylayan ve kendisi abone olan kişilere, bir kez gider', async () => {
    const step = steps.saveStep(null, { delayDays: 3, subject: 'Üçüncü gün', body: 'Merhaba', i18n: { en: { subject: 'Day three', body: 'Hello' } }, enabled: true });
    db.update(schema.newsletterSteps).set({ activeSince: new Date(Date.now() - 10 * DAY) }).where(eq(schema.newsletterSteps.id, step.id)).run();
    const at = (d: number) => new Date(Date.now() - d * DAY);
    add('uygun@ornek.com', { confirmedAt: at(4) });
    add('ingilizce@ornek.com', { confirmedAt: at(4), locale: 'en' });
    add('erken@ornek.com', { confirmedAt: at(1) });
    add('onceki@ornek.com', { confirmedAt: at(12) });
    add('aktarilan@ornek.com', { confirmedAt: at(4), source: 'import' });
    expect(await steps.runWelcomeSteps()).toBe(2);
    expect(sent.map((m) => [m.to, m.subject]).sort()).toEqual([['ingilizce@ornek.com', 'Day three'], ['uygun@ornek.com', 'Üçüncü gün']]);
    expect(await steps.runWelcomeSteps()).toBe(0);
    expect(steps.stepSentCounts().get(step.id)).toBe(2);
  });
  it('metni olmayan e-posta açılamaz', () => {
    expect(() => steps.saveStep(null, { delayDays: 1, subject: '', body: '', enabled: true })).toThrow();
  });
});

describe('abone API’si', () => {
  const call = async (fn: Parameters<typeof api.subscriberEndpoint>[0], method: string, token: string, body?: object, query = '') => {
    const url = new URL(`https://ornek.com/api/v1/subscribers${query}`);
    const request = new Request(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const res = (await api.subscriberEndpoint(fn)({ request, url, locals: { ip: '203.0.113.9' } } as never)) as Response;
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const tokenOf = (r: unknown) => (typeof r === 'string' ? r : ((r as { token?: string; key?: string }).token ?? (r as { key: string }).key));

  it('izinsiz anahtar abonelere erişemez', async () => {
    const plain = tokenOf(createApiKey('Yalnızca yazı'));
    expect((await call(api.readSubscriber, 'GET', plain)).status).toBe(403);
    expect((await call(api.addSubscriber, 'POST', plain, { email: 'x@ornek.com' })).status).toBe(403);
    expect((await call(api.readSubscriber, 'GET', 'uydurma')).status).toBe(401);
    expect(get('x@ornek.com')).toBeNull();
  });
  it('ekler, sorar, durdurur ve çıkarır; çıkan kişi onaylı eklenemez', async () => {
    const key = tokenOf(createApiKey('Form', { subscribers: true }));
    expect(await call(api.addSubscriber, 'POST', key, { email: 'form@ornek.com', language: 'en' })).toMatchObject({ status: 201, body: { status: 'pending', language: 'en' } });
    expect(sent).toHaveLength(1);
    expect(await call(api.addSubscriber, 'POST', key, { email: 'izinli@ornek.com', confirmed: true })).toMatchObject({ status: 201, body: { status: 'confirmed' } });
    expect(sent).toHaveLength(1);
    expect((await call(api.addSubscriber, 'POST', key, { email: 'bozuk' })).status).toBe(400);
    expect((await call(api.readSubscriber, 'GET', key)).body).toEqual({ confirmed: 1, pending: 1, stopped: 0 });
    expect((await call(api.readSubscriber, 'GET', key, undefined, '?email=izinli@ornek.com')).body).toMatchObject({ status: 'confirmed' });
    expect((await call(api.readSubscriber, 'GET', key, undefined, '?email=yok@ornek.com')).status).toBe(404);
    expect((await call(api.reportBounce, 'POST', key, { email: 'form@ornek.com', type: 'x' })).status).toBe(400);
    expect((await call(api.reportBounce, 'POST', key, { email: 'form@ornek.com', type: 'complaint' })).body).toMatchObject({ status: 'stopped' });
    expect((await call(api.removeSubscriber, 'DELETE', key, { email: 'izinli@ornek.com' })).status).toBe(200);
    expect((await call(api.addSubscriber, 'POST', key, { email: 'izinli@ornek.com', confirmed: true })).status).toBe(409);
    const log = JSON.stringify(db.select().from(schema.auditLog).all());
    expect(log).toContain('…@ornek.com');
    expect(log).not.toContain('izinli@');
  });
});
