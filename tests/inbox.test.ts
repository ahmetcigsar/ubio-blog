// Gelen kutusu: sayfalama ve açık işler, arama, görülmemiş yorum, mesajlarda spam ve yazışma, toplu işlem, düzenleme,
// konuşma, kişi kartı ve KVKK talepleri, hazır yanıtlar, saklama süresi; anlık bildirim şifrelemesi.
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { db, schema } from '../src/db';

const sent: { to: string; subject: string; text: string }[] = [];
const mail = { ready: true, down: false };
vi.mock('../src/lib/server/email', () => ({
  emailReady: () => mail.ready,
  sendEmail: vi.fn(async (m: { to: string; subject: string; text: string }) => {
    if (mail.down) throw new Error('bağlanılamadı');
    sent.push(m);
  }),
}));

const { submitComment, submitMessage } = await import('../src/lib/server/forms');
const inbox = await import('../src/lib/server/inbox');
const { setSetting } = await import('../src/lib/server/content');
const { outboxTick } = await import('../src/lib/server/outbox');
const { applyRetention } = await import('../src/lib/server/retention');
const { listWebhooks } = await import('../src/lib/server/webhooks');

process.env.TURNSTILE_OFF = '1';
let ip = 0;
const locals = () => ({ ip: `10.1.0.${++ip}`, admin: false, locale: 'tr' }) as App.Locals;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return new Request('http://localhost/', { method: 'POST', body: f });
};
let post = 0;
const comment = (body: string, extra: Record<string, string> = {}, l = locals()) =>
  submitComment({ request: form({ name: 'Okur', body, ...extra }), locals: l }, { postId: post }, { title: 'Yazı', url: 'http://localhost/yazilar/yazi' });
const message = (body: string, email = 'yazan@ornek.com', l = locals()) => submitMessage({ request: form({ name: 'Yazan', email, body }), locals: l });
const messageRow = (id: number) => db.select().from(schema.messages).where(eq(schema.messages.id, id)).get()!;
const find = (body: string) => inbox.listInbox({ limit: 500 }).items.find((i) => i.body === body)!;

beforeAll(() => {
  post = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date() }).returning({ id: schema.posts.id }).get().id;
  db.insert(schema.postTranslations).values({ postId: post, locale: 'tr', title: 'Yazı', slug: 'yazi' }).run();
});

describe('gelen kutusu', () => {
  it('güvenilen yorumcunun yorumu yayımlanır ama görülene kadar açık sayılır', async () => {
    setSetting('commentsTrust', 'on');
    await comment('İlk yorumum.', { email: 'dost@ornek.com' });
    await inbox.actOnInbox('comment', find('İlk yorumum.').id, 'approve');
    await comment('İkinci yorumum.', { email: 'dost@ornek.com' });
    const second = find('İkinci yorumum.');
    expect(second).toMatchObject({ status: 'approved', unseen: true });
    expect(inbox.isOpen(second)).toBe(true);
    expect(inbox.inboxCounts()).toMatchObject({ unseen: 1, open: 1 });
    await inbox.actOnInbox('comment', second.id, 'seen');
    expect(find('İkinci yorumum.').unseen).toBe(false);
    expect(inbox.inboxCounts().open).toBe(0);
  });

  it('spam kelimesi geçen mesaj Spam süzgecine düşer, nedeni kaydedilir ve sayılmaz', async () => {
    setSetting('spamWords', 'kumarhane');
    await message('Bedava kumarhane bonusu!');
    const m = find('Bedava kumarhane bonusu!');
    expect(m).toMatchObject({ type: 'message', status: 'spam', spamReason: 'word' });
    expect(inbox.inboxCounts()).toMatchObject({ unread: 0, spam: 1 });
    // "Spam değil": okundu yapılınca spam olmaktan çıkar.
    await inbox.actOnInbox('message', m.id, 'read');
    expect(find('Bedava kumarhane bonusu!')).toMatchObject({ status: 'read', spamReason: null });
    await inbox.actOnInbox('message', m.id, 'spam');
    expect(find('Bedava kumarhane bonusu!')).toMatchObject({ status: 'spam', spamReason: 'manual' });
  });

  it('mesaja verilen yanıt yazışmada saklanır; yanıt gerekmeyen mesaj yanıt bekleyenlerden düşer', async () => {
    await message('Bir sorum var.');
    await message('Teşekkürler, o kadar.', 'baska@ornek.com');
    const q = find('Bir sorum var.');
    expect(q.unanswered).toBe(true);
    const before = inbox.inboxCounts().unanswered;
    await inbox.actOnInbox('message', q.id, 'reply', { text: 'Buyurun, sorun.' });
    await inbox.actOnInbox('message', q.id, 'reply', { text: 'Bir de şunu ekleyeyim.' });
    // Yanıt kuyruktan gider; o ana kadar "gönderiliyor" görünür.
    expect(find('Bir sorum var.').replies?.map((r) => [r.body, r.status])).toEqual([['Buyurun, sorun.', 'sending'], ['Bir de şunu ekleyeyim.', 'sending']]);
    await outboxTick();
    const answered = find('Bir sorum var.');
    expect(answered.replies?.map((r) => r.status)).toEqual(['sent', 'sent']);
    expect(answered).toMatchObject({ status: 'read', unanswered: false });
    expect(sent.at(-1)).toMatchObject({ to: 'yazan@ornek.com' });
    const other = find('Teşekkürler, o kadar.').id;
    await inbox.actOnInbox('message', other, 'close');
    expect(inbox.inboxCounts().unanswered).toBe(before - 2);
    await inbox.actOnInbox('message', other, 'reopen');
    expect(inbox.inboxCounts().unanswered).toBe(before - 1);
  });

  it('yoruma yanıt isteğe bağlı olarak yorumcuya yorumun dilinde e-postayla gider', async () => {
    await comment('E-postam var.', { email: 'okur@ornek.com' });
    const c = find('E-postam var.');
    sent.length = 0;
    await inbox.actOnInbox('comment', c.id, 'reply', { text: 'Sağ ol!', email: false });
    await outboxTick();
    expect(sent).toEqual([]);
    await inbox.actOnInbox('comment', c.id, 'reply', { text: 'Bir daha sağ ol!', email: true });
    await outboxTick();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('okur@ornek.com');
    expect(sent[0]!.text).toContain('Bir daha sağ ol!');
    expect(sent[0]!.text).toMatch(/\/yazilar\/yazi#yorum-\d+/);
    expect(find('E-postam var.')).toMatchObject({ status: 'approved', authorReplied: true });
  });

  it('konuşma: yanıtlanan yorum ve altındaki yanıtlar', async () => {
    const root = find('E-postam var.');
    const t = inbox.inboxThread(root.id)!;
    expect(t.root.body).toBe('E-postam var.');
    expect(t.replies.map((r) => [r.body, r.isAuthor])).toEqual([['Sağ ol!', true], ['Bir daha sağ ol!', true]]);
    // Yanıttan bakınca da aynı konuşma gelir.
    expect(inbox.inboxThread(t.replies[0]!.id)!.root.id).toBe(root.id);
  });

  it('yorum düzenlenir, boş bırakılamaz', async () => {
    await comment('Yazım hatsı var.');
    const c = find('Yazım hatsı var.');
    await inbox.actOnInbox('comment', c.id, 'edit', { text: 'Yazım hatası var.' });
    const edited = inbox.listInbox({ limit: 500 }).items.find((i) => i.id === c.id && i.type === 'comment')!;
    expect(edited.body).toBe('Yazım hatası var.');
    expect(edited.editedAt).toBeTruthy();
    await expect(inbox.actOnInbox('comment', c.id, 'edit', { text: ' ' })).rejects.toThrow();
  });

  it('toplu işlem uymayan öğeleri atlar', async () => {
    await comment('Toplu bir.');
    await comment('Toplu iki.');
    await message('Toplu mesaj.');
    const items = ['Toplu bir.', 'Toplu iki.', 'Toplu mesaj.'].map(find).map((i) => ({ type: i.type, id: i.id }));
    expect(await inbox.actOnMany(items, 'approve')).toBe(2);
    expect(find('Toplu mesaj.').status).toBe('unread');
    expect(await inbox.actOnMany(items, 'read')).toBe(1);
    expect(await inbox.actOnMany(items, 'delete')).toBe(3);
    await expect(inbox.actOnMany(items, 'reply')).rejects.toThrow();
  });

  it('arama ad, e-posta ve metinde; kaynağa göre de listelenir', async () => {
    const l = locals();
    await comment('Kaynaktan bir.', { email: 'kaynak@ornek.com' }, l);
    await message('Kaynaktan iki.', 'kaynak@ornek.com', { ...l });
    expect(inbox.searchInbox('kaynak@').map((i) => i.body).sort()).toEqual(['Kaynaktan bir.', 'Kaynaktan iki.']);
    expect(inbox.searchInbox('Kaynaktan iki').map((i) => i.body)).toEqual(['Kaynaktan iki.']);
    const c = find('Kaynaktan bir.');
    expect(c.sameSource).toBe(1);
    expect(inbox.inboxBySource(c.source!).map((i) => i.body).sort()).toEqual(['Kaynaktan bir.', 'Kaynaktan iki.']);
    // Kaynak engellenince okunmamış mesajı da spam'e düşer.
    await inbox.actOnInbox('comment', c.id, 'block');
    expect(find('Kaynaktan iki.')).toMatchObject({ status: 'spam', spamReason: 'blocked', blocked: true });
    await inbox.actOnInbox('comment', c.id, 'unblock');
  });

  it('sayfalama: her öğe bir kez gelir; eski açık iş Yapılacak görünümündedir', async () => {
    const old = new Date(Date.now() - 400 * 86_400_000);
    db.insert(schema.messages).values({ name: 'Eski', email: 'eski@ornek.com', body: 'Çok eski ve okunmamış.', createdAt: old }).run();
    for (let n = 0; n < 5; n++) db.insert(schema.messages).values({ name: 'Dolgu', email: `dolgu${n}@ornek.com`, body: `Dolgu ${n}`, read: true, closed: true }).run();
    expect(inbox.listInbox({ view: 'todo', limit: 500 }).items.some((i) => i.body === 'Çok eski ve okunmamış.')).toBe(true);
    // Aynı saniyede yazılmış öğeler de atlanmadan ve yinelenmeden sayfa sayfa gelir.
    for (const view of [undefined, 'todo', 'all'] as const) {
      const all = inbox.listInbox({ view, limit: 500 }).items.map((i) => i.key);
      let page = inbox.listInbox({ view, limit: 2 });
      expect(page.more).toBe(true);
      const seen = page.items.map((i) => i.key);
      for (let n = 0; page.more && n < 100; n++) {
        page = inbox.listInbox({ view, limit: 2, before: page.cursor });
        seen.push(...page.items.map((i) => i.key));
      }
      expect(seen).toEqual(all);
    }
  });

  it('kişi kartı, KVKK dışa aktarımı ve silme', async () => {
    await message('Verilerimi silin.', 'sil@ornek.com');
    await comment('Benim yorumum.', { email: 'sil@ornek.com' });
    db.insert(schema.subscribers).values({ email: 'sil@ornek.com', token: 'sil-belirteci', confirmedAt: new Date() }).run();
    const person = inbox.inboxPerson('SIL@ornek.com ')!;
    expect(person).toMatchObject({ email: 'sil@ornek.com', messages: 1, subscriber: 'confirmed', comments: { pending: 1 } });
    const data = inbox.exportPerson('sil@ornek.com');
    expect([data.messages.length, data.comments.length, Boolean(data.subscription)]).toEqual([1, 1, true]);
    expect(inbox.forgetPerson('sil@ornek.com')).toEqual({ comments: 1, messages: 1, subscriber: true });
    expect(inbox.inboxPerson('sil@ornek.com')).toMatchObject({ messages: 0, subscriber: null, recent: [] });
  });

  it('hazır yanıtlar kaydedilir, güncellenir ve silinir', () => {
    const a = inbox.saveReplyTemplate({ title: 'Teşekkür', body: 'Teşekkürler {name}!' });
    inbox.saveReplyTemplate({ id: a.id, title: 'Teşekkür', body: 'Çok teşekkürler {name}!' });
    expect(inbox.replyTemplates()).toEqual([{ id: a.id, title: 'Teşekkür', body: 'Çok teşekkürler {name}!' }]);
    expect(() => inbox.saveReplyTemplate({ title: '', body: 'x' })).toThrow();
    inbox.deleteReplyTemplate(a.id);
    expect(inbox.replyTemplates()).toEqual([]);
  });

  it('spam mesajlar süre dolunca silinir; mesaj olayı webhook listesinde', () => {
    const old = new Date(Date.now() - 40 * 86_400_000);
    db.insert(schema.messages).values({ name: 'X', email: 'x@ornek.com', body: 'Eski spam', spam: true, createdAt: old }).run();
    // Eski ama bugün spam'e alınan mesajın süresi bugünden sayılır.
    db.insert(schema.messages).values({ name: 'X', email: 'x@ornek.com', body: 'Yeni spam', spam: true, spamAt: new Date(), createdAt: old }).run();
    applyRetention();
    expect(db.select().from(schema.messages).where(eq(schema.messages.body, 'Eski spam')).get()).toBeUndefined();
    expect(db.select().from(schema.messages).where(eq(schema.messages.body, 'Yeni spam')).get()).toBeDefined();
    expect(Array.isArray(listWebhooks())).toBe(true);
  });

  it('boşaltma yorum ve mesaj spam\'ini birlikte siler', async () => {
    await message('Yine kumarhane.');
    await inbox.actOnInbox('comment', 0, 'empty-spam');
    expect(inbox.inboxCounts().spam).toBe(0);
  });
});

describe('gelen kutusu: görünümler, yazışma, erteleme ve kuyruk', () => {
  const day = 86_400_000;
  const keys = (f: Parameters<typeof inbox.listInbox>[0]) => inbox.listInbox({ limit: 500, ...f }).items.map((i) => i.body);

  it('süzgeçler sunucuda: spam sayısı ile listesi aynıdır, tür ve yazı süzülür', async () => {
    for (let n = 0; n < 4; n++) await message(`Kumarhane ilanı ${n}`, 'ilan@ornek.com');
    const spam = inbox.listInbox({ view: 'spam' });
    expect(spam.items).toHaveLength(inbox.inboxCounts().spam);
    expect(spam.items.every((i) => i.status === 'spam')).toBe(true);
    expect(inbox.listInbox({ view: 'all' }).items.some((i) => i.status === 'spam')).toBe(false);
    expect(inbox.listInbox({ view: 'all', type: 'comment' }).items.every((i) => i.type === 'comment')).toBe(true);
    expect(inbox.listInbox({ view: 'all', post }).items.every((i) => i.page?.id === post)).toBe(true);
    expect(inbox.listInbox({ view: 'todo', limit: 500 }).items).toHaveLength(inbox.inboxCounts().open);
    expect(inbox.inboxFacets()).toMatchObject({ posts: [{ id: post, title: 'Yazı' }], locales: ['tr'] });
  });

  it('adresteki süzgeç: eski bağlantılar çalışır, geçersiz değer atlanır', async () => {
    const { readInboxFilter, writeInboxFilter } = await import('../src/lib/inbox-filter');
    const read = (q: string) => readInboxFilter(new URLSearchParams(q));
    expect(read('status=messages')).toEqual({ view: 'all', type: 'message' });
    expect(read('view=spam&type=x&post=-1&starred=1&q=a')).toEqual({ view: 'spam', starred: true });
    const f = { view: 'todo' as const, type: 'comment' as const, post: 3, unanswered: true, locale: 'en' };
    expect(readInboxFilter(writeInboxFilter(f))).toEqual(f);
  });

  it('soru soran yorum onaylandıktan sonra yanıtlanana kadar yapılacaklarda kalır', async () => {
    await comment('Bu filmin devamı var mı?');
    await comment('Bağlantı: https://ornek.com/?a=1 güzel.');
    const q = find('Bu filmin devamı var mı?');
    expect(q).toMatchObject({ status: 'pending', asks: true, unanswered: false });
    expect(find('Bağlantı: https://ornek.com/?a=1 güzel.').asks).toBe(false);
    await inbox.actOnInbox('comment', q.id, 'approve');
    expect(find(q.body).unanswered).toBe(true);
    expect(keys({ view: 'todo', unanswered: true })).toContain(q.body);
    await inbox.actOnInbox('comment', q.id, 'reply', { text: 'Var, seneye.' });
    expect(find(q.body)).toMatchObject({ unanswered: false, authorReplied: true });
    expect(keys({ view: 'todo' })).not.toContain(q.body);
  });

  it('aynı kişinin mesajları tek satır ve tek yazışmadır; yanıt hepsini yanıtlar', async () => {
    await message('Birinci mesajım.', 'kisi@ornek.com');
    await message('İkinci mesajım.', 'kisi@ornek.com');
    const rows = inbox.listInbox({ view: 'todo', limit: 500 }).items.filter((i) => i.email === 'kisi@ornek.com');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: 'İkinci mesajım.', status: 'unread', unanswered: true });
    expect(rows[0]!.group).toHaveLength(2);
    expect(inbox.inboxConversation(rows[0]!.id)!.map((m) => m.body)).toEqual(['Birinci mesajım.', 'İkinci mesajım.']);
    // Eski mesajın bağlantısı da bulunur ve aynı yazışmayı taşır.
    expect(inbox.inboxItem(`mesaj-${rows[0]!.group![0]!.id}`)!.group).toHaveLength(2);
    expect(inbox.inboxItem('mesaj-999999')).toBeNull();
    await inbox.actOnInbox('message', rows[0]!.id, 'reply', { text: 'İkisine birden yanıt.' });
    expect(rows[0]!.group!.every((g) => messageRow(g.id).repliedAt)).toBe(true);
    expect(keys({ view: 'todo' })).not.toContain('İkinci mesajım.');
    await outboxTick();
  });

  it('erteleme: zamanı gelene kadar yapılacaklarda görünmez, dönünce en üste gelir', async () => {
    await message('Sonra bakarım.', 'sonra@ornek.com');
    const m = find('Sonra bakarım.');
    const open = inbox.inboxCounts().open;
    await expect(inbox.actOnInbox('message', m.id, 'snooze', { until: new Date(Date.now() - 1000).toISOString() })).rejects.toThrow();
    await expect(inbox.actOnInbox('message', m.id, 'snooze', { until: new Date(Date.now() + 800 * day).toISOString() })).rejects.toThrow();
    await inbox.actOnInbox('message', m.id, 'snooze', { until: new Date(Date.now() + day).toISOString() });
    expect(inbox.inboxCounts()).toMatchObject({ open: open - 1, snoozed: 1 });
    expect(keys({ view: 'snoozed' })).toEqual(['Sonra bakarım.']);
    expect(keys({ view: 'todo' })).not.toContain('Sonra bakarım.');
    // Zamanı geldi: yazıldığı tarih eski olsa da listenin başındadır ve canlı güncellemede gelir.
    db.update(schema.messages).set({ createdAt: new Date(Date.now() - 30 * day), snoozedUntil: new Date(Date.now() - 1000) }).where(eq(schema.messages.id, m.id)).run();
    const due = inbox.listInbox({ view: 'todo', limit: 500 }).items.find((i) => i.id === m.id && i.type === 'message')!;
    expect(new Date(due.sortAt).getTime()).toBeGreaterThan(Date.now() - 10_000);
    expect(inbox.inboxSince(new Date(Date.now() - 10_000).toISOString(), { view: 'todo' }).map((i) => i.body)).toContain('Sonra bakarım.');
    await inbox.actOnInbox('message', m.id, 'snooze', { until: new Date(Date.now() + day).toISOString() });
    await inbox.actOnInbox('message', m.id, 'unsnooze');
    expect(inbox.inboxCounts()).toMatchObject({ open, snoozed: 0 });
  });

  it('yıldız ve özel not: süzülür, aranır, KVKK dışa aktarımına girer', async () => {
    const m = find('Sonra bakarım.');
    await inbox.actOnInbox('message', m.id, 'star');
    await inbox.actOnInbox('message', m.id, 'note', { text: '  14 Ocak’a kadar yanıtla ' });
    expect(keys({ view: 'all', starred: true })).toEqual(['Sonra bakarım.']);
    expect(find('Sonra bakarım.').note).toBe('14 Ocak’a kadar yanıtla');
    expect(inbox.searchInbox('14 Ocak').map((i) => i.body)).toEqual(['Sonra bakarım.']);
    expect(inbox.exportPerson('sonra@ornek.com').messages[0]!.note).toBe('14 Ocak’a kadar yanıtla');
    await inbox.actOnInbox('message', m.id, 'unstar');
    await inbox.actOnInbox('message', m.id, 'note', { text: '' });
    expect(find('Sonra bakarım.')).toMatchObject({ starred: false, note: null });
  });

  it('"yorumunuz yayımlandı" e-postası bekler; onay geri alınırsa gitmez', async () => {
    const due = () => db.update(schema.outbox).set({ dueAt: new Date() }).where(eq(schema.outbox.kind, 'email')).run();
    await comment('Haber verin lütfen.', { email: 'haber@ornek.com', notify: 'on' });
    const c = find('Haber verin lütfen.');
    expect(c.notify).toBe(true);
    sent.length = 0;
    await inbox.actOnInbox('comment', c.id, 'approve');
    await outboxTick();
    expect(sent).toEqual([]);
    await inbox.actOnInbox('comment', c.id, 'pending');
    due();
    await outboxTick();
    expect(sent).toEqual([]);
    await inbox.actOnInbox('comment', c.id, 'approve');
    due();
    await outboxTick();
    expect(sent.map((x) => x.to)).toEqual(['haber@ornek.com']);
  });

  it('gönderilemeyen yanıt yeniden denenir; hakkı bitince mesaj yapılacaklara döner ve elle gönderilir', async () => {
    await message('Yanıtım gidecek mi?', 'kuyruk@ornek.com');
    const m = find('Yanıtım gidecek mi?');
    mail.ready = false;
    await expect(inbox.actOnInbox('message', m.id, 'reply', { text: 'Gidecek.' })).rejects.toThrow();
    mail.ready = true;
    mail.down = true;
    const done = (await inbox.actOnInbox('message', m.id, 'reply', { text: 'Gidecek.' })) as { reply: { id: number } };
    await outboxTick();
    expect(find(m.body).replies![0]).toMatchObject({ status: 'sending', error: 'bağlanılamadı' });
    for (let n = 0; n < 12 && find(m.body).replies![0]!.status === 'sending'; n++) {
      db.update(schema.outbox).set({ dueAt: new Date() }).where(eq(schema.outbox.status, 'pending')).run();
      await outboxTick();
    }
    expect(find(m.body)).toMatchObject({ unanswered: true, replies: [{ status: 'failed' }] });
    mail.down = false;
    sent.length = 0;
    await inbox.actOnInbox('message', m.id, 'retry', { replyId: done.reply.id });
    await outboxTick();
    expect(sent.map((x) => x.to)).toEqual(['kuyruk@ornek.com']);
    expect(find(m.body)).toMatchObject({ unanswered: false, replies: [{ status: 'sent', error: null }] });
    await expect(inbox.actOnInbox('message', m.id, 'retry', { replyId: done.reply.id })).rejects.toThrow();
  });

  it('konu: yalnızca tanımlı konu kaydedilir, süzülür', async () => {
    setSetting('contactTopics', 'İş birliği\nHata bildirimi');
    const send = (body: string, topic: string) => submitMessage({ request: form({ name: 'Yazan', email: `${topic.length}@ornek.com`, body, topic }), locals: locals() });
    await send('Konulu mesaj.', 'İş birliği');
    await send('Uydurma konulu mesaj.', 'Uydurma');
    expect(find('Konulu mesaj.').topic).toBe('İş birliği');
    expect(find('Uydurma konulu mesaj.').topic).toBeNull();
    expect(keys({ view: 'all', topic: 'İş birliği' })).toEqual(['Konulu mesaj.']);
    expect(inbox.inboxFacets().topics).toEqual(['İş birliği', 'Hata bildirimi']);
  });

  it('kendi yanıtı düzeltilir ve silinir', async () => {
    const root = find('Bu filmin devamı var mı?');
    const own = inbox.inboxThread(root.id)!.replies[0]!;
    await inbox.actOnInbox('comment', own.id, 'edit', { text: 'Var, bahara.' });
    expect(inbox.inboxThread(root.id)!.replies.map((r) => r.body)).toEqual(['Var, bahara.']);
    await inbox.actOnInbox('comment', own.id, 'delete');
    expect(inbox.inboxThread(root.id)!.replies).toEqual([]);
  });

  it('günlük özet: seçilen saatte tek e-posta, yeni bir şey yoksa yok', async () => {
    const digest = await import('../src/lib/server/inbox-digest');
    const { env } = await import('../src/lib/server/env');
    const { zoned } = await import('../src/lib/time');
    const admin = vi.spyOn(env, 'adminEmail', 'get').mockReturnValue('yonetici@ornek.com');
    const at = (h: string, plus = 0) => zoned(new Date(Date.now() + plus * day).toISOString().slice(0, 10) + `T${h}`).getTime();
    expect(digest.lastSlot(at('10:00'), 9)).toBe(at('09:00'));
    expect(digest.lastSlot(at('08:00'), 9)).toBe(at('09:00', -1));
    digest.saveInboxNotices({ digest: true, hour: 9 }, at('00:01'));
    sent.length = 0;
    await message('Özete girecek.', 'ozet@ornek.com');
    await outboxTick();
    expect(sent).toEqual([]);
    // Gelenler yarının özetindedir; aynı gün ikinci kez gitmez.
    setSetting('inboxDigestAt', String(Date.now() - 5000));
    expect(digest.digestTick(at('09:05', 1))).toBe(true);
    expect(digest.digestTick(at('09:10', 1))).toBe(false);
    await outboxTick();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'yonetici@ornek.com' });
    expect(sent[0]!.text).toMatch(/Özete girecek\.[\s\S]*\/inbox\?selected=mesaj-\d+/);
    expect(digest.digestTick(at('09:05', 2))).toBe(false);
    digest.saveInboxNotices({ digest: false, hour: 9 });
    admin.mockRestore();
  });
});

describe('anlık bildirim', async () => {
  const push = await import('../src/lib/server/push');
  const subtle = globalThis.crypto.subtle;

  /** RFC 8291'e göre çözer (tarayıcının yaptığı): şifrelemenin doğru olduğunu gösterir. */
  async function decrypt(body: Uint8Array, ua: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>) {
    const hmac = async (key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) =>
      new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
    const cat = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]));
    const salt = body.slice(0, 16);
    const idlen = body[20]!;
    const asPublic = body.slice(21, 21 + idlen);
    const cipher = body.slice(21 + idlen);
    const uaPublic = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
    const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const secret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
    const enc = new TextEncoder();
    const ikm = await hmac(await hmac(auth, secret), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, Uint8Array.of(1)));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), Uint8Array.of(1)))).slice(0, 16);
    const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), Uint8Array.of(1)))).slice(0, 12);
    const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  }

  it('içerik aboneliğin anahtarıyla çözülebilir biçimde şifrelenir', async () => {
    const ua = (await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const auth = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const sub = { p256dh: push.b64url(new Uint8Array(await subtle.exportKey('raw', ua.publicKey))), auth: push.b64url(auth) };
    const body = await push.encryptPush(new TextEncoder().encode('{"title":"Yeni yorum"}'), sub);
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(await decrypt(body, ua, auth)).toBe('{"title":"Yeni yorum"}');
  });

  it('yalnızca tarayıcıların bildirim hizmetlerine abone olunur', async () => {
    const keys = { p256dh: push.b64url(new Uint8Array(65).fill(4)), auth: push.b64url(new Uint8Array(16)) };
    expect(() => push.addPushSubscription({ endpoint: 'https://169.254.169.254/latest', keys })).toThrow();
    expect(() => push.addPushSubscription({ endpoint: 'http://fcm.googleapis.com/fcm/send/x', keys })).toThrow();
    const s = push.addPushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys, label: 'Mac · Chrome' });
    expect(push.pushSubscriptions().map((x) => x.label)).toEqual(['Mac · Chrome']);
    expect((await push.pushPublicKey()).length).toBeGreaterThan(80);
    push.removePushSubscription(s.id);
    expect(push.pushSubscriptions()).toEqual([]);
  });
});
