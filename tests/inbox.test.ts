// Gelen kutusu: sayfalama ve açık işler, arama, görülmemiş yorum, mesajlarda spam ve yazışma, toplu işlem, düzenleme,
// konuşma, kişi kartı ve KVKK talepleri, hazır yanıtlar, saklama süresi; anlık bildirim şifrelemesi.
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { db, schema } from '../src/db';

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock('../src/lib/server/email', () => ({
  sendEmail: vi.fn(async (m: { to: string; subject: string; text: string }) => {
    sent.push(m);
  }),
}));

const { submitComment, submitMessage } = await import('../src/lib/server/forms');
const inbox = await import('../src/lib/server/inbox');
const { setSetting } = await import('../src/lib/server/content');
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

  it('mesaja verilen yanıt yazışmada saklanır; yanıt gerekmeyen mesaj Yanıtlanmamış süzgecinden düşer', async () => {
    await message('Bir sorum var.');
    await message('Teşekkürler, o kadar.');
    const q = find('Bir sorum var.');
    expect(inbox.isUnanswered(q)).toBe(true);
    const before = inbox.inboxCounts().unanswered;
    await inbox.actOnInbox('message', q.id, 'reply', { text: 'Buyurun, sorun.' });
    await inbox.actOnInbox('message', q.id, 'reply', { text: 'Bir de şunu ekleyeyim.' });
    const answered = find('Bir sorum var.');
    expect(answered.replies?.map((r) => r.body)).toEqual(['Buyurun, sorun.', 'Bir de şunu ekleyeyim.']);
    expect(answered).toMatchObject({ status: 'read' });
    expect(sent.at(-1)).toMatchObject({ to: 'yazan@ornek.com' });
    await inbox.actOnInbox('message', find('Teşekkürler, o kadar.').id, 'close');
    expect(inbox.inboxCounts().unanswered).toBe(before - 2);
    await inbox.actOnInbox('message', find('Teşekkürler, o kadar.').id, 'reopen');
    expect(inbox.inboxCounts().unanswered).toBe(before - 1);
  });

  it('yoruma yanıt isteğe bağlı olarak yorumcuya yorumun dilinde e-postayla gider', async () => {
    await comment('E-postam var.', { email: 'okur@ornek.com' });
    const c = find('E-postam var.');
    sent.length = 0;
    await inbox.actOnInbox('comment', c.id, 'reply', { text: 'Sağ ol!', email: false });
    expect(sent).toEqual([]);
    await inbox.actOnInbox('comment', c.id, 'reply', { text: 'Bir daha sağ ol!', email: true });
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

  it('sayfalama: açık işler ilk sayfada kalır, sonraki sayfa imleçten başlar', async () => {
    const old = new Date(Date.now() - 400 * 86_400_000);
    db.insert(schema.messages).values({ name: 'Eski', email: 'eski@ornek.com', body: 'Çok eski ve okunmamış.', createdAt: old }).run();
    for (let n = 0; n < 5; n++) db.insert(schema.messages).values({ name: 'Dolgu', email: 'dolgu@ornek.com', body: `Dolgu ${n}`, read: true, closed: true }).run();
    const first = inbox.listInbox({ limit: 3 });
    expect(first.more).toBe(true);
    expect(first.items.some((i) => i.body === 'Çok eski ve okunmamış.')).toBe(true);
    // Aynı saniyede yazılmış öğeler de atlanmadan ve yinelenmeden sayfa sayfa gelir.
    const all = inbox.listInbox({ limit: 500 }).items.map((i) => i.key);
    const seen = new Set(first.items.map((i) => i.key));
    let page = first;
    for (let n = 0; page.more && n < 100; n++) {
      page = inbox.listInbox({ limit: 3, before: page.cursor });
      for (const i of page.items) {
        // İlk sayfaya önden eklenen açık işler kendi sırasında yeniden gelebilir (istemci anahtarla birleştirir).
        if (seen.has(i.key)) expect(inbox.isOpen(i) || inbox.isUnanswered(i)).toBe(true);
        seen.add(i.key);
      }
    }
    expect([...seen].sort()).toEqual([...all].sort());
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
    applyRetention();
    expect(db.select().from(schema.messages).where(eq(schema.messages.body, 'Eski spam')).get()).toBeUndefined();
    expect(Array.isArray(listWebhooks())).toBe(true);
  });

  it('boşaltma yorum ve mesaj spam\'ini birlikte siler', async () => {
    await message('Yine kumarhane.');
    await inbox.actOnInbox('comment', 0, 'empty-spam');
    expect(inbox.inboxCounts().spam).toBe(0);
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
