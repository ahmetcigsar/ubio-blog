// Gelen kutusu, gerçek sunucuda (Node ve Cloudflare): iletişim formundan gelen mesaj ve spam, liste ve arama, toplu
// işlem, konuşma, kişi kartı, hazır yanıtlar, anlık bildirimin anahtarı ve service worker'ı, KVKK dışa aktarımı.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const origin = url;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin, ...ua, ...init.headers } });
const json = <T = Record<string, unknown>>(p: string, body: unknown, method = 'POST') =>
  admin(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: (await r.json()) as T }));
const get = async <T = Record<string, unknown>>(p: string) => (await (await admin(p)).json()) as T;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const contact = (body: string, ip: string) =>
  fetch(`${url}/iletisim`, { method: 'POST', redirect: 'manual', body: form({ name: 'Yazan', email: 'yazan@ornek.com', body }), headers: { origin, ...ua, 'x-forwarded-for': ip } });

interface Item { key: string; type: 'comment' | 'message'; id: number; body: string; status: string; replies?: unknown[]; closed?: boolean; spamReason?: string | null }
interface List { items: Item[]; counts: Record<string, number>; more?: boolean; cursor?: string | null }

describe('gelen kutusu', () => {
  it('iletişim formundan gelen mesaj listede ve aramada; spam kelimesi geçen Spam süzgecinde', async () => {
    await json('/api/admin/module', { key: 'comments', settings: { spamWords: 'kumarhane' } });
    expect([200, 303]).toContain((await contact('Merhaba, bir sorum olacak.', '198.51.100.40')).status);
    expect([200, 303]).toContain((await contact('Bedava kumarhane bonusu', '198.51.100.41')).status);
    const list = await get<List>('/api/admin/inbox');
    const hello = list.items.find((i) => i.body === 'Merhaba, bir sorum olacak.');
    expect(hello).toMatchObject({ type: 'message', status: 'unread' });
    expect(list.counts.unanswered).toBeGreaterThan(0);
    const found = await get<List>(`/api/admin/inbox?q=${encodeURIComponent('bir sorum')}`);
    expect(found.items.map((i) => i.body)).toContain('Merhaba, bir sorum olacak.');
    const spam = list.items.find((i) => i.body === 'Bedava kumarhane bonusu');
    expect(spam).toMatchObject({ status: 'spam', spamReason: 'word' });
  });

  it('zildeki son gelenler: spam dışında en yeni öğeler, istenen sayıda', async () => {
    const all = await get<List>('/api/admin/inbox?view=all');
    const latest = await get<List>('/api/admin/inbox?view=all&limit=1');
    expect(latest.items.map((i) => i.key)).toEqual([all.items[0]!.key]);
    expect(latest.items[0]!.status).not.toBe('spam');
    expect((await get<List>('/api/admin/inbox?view=all&limit=x')).items).toHaveLength(all.items.length);
  });

  it('toplu işlem ve "yanıt gerekmez"', async () => {
    const list = await get<List>('/api/admin/inbox');
    const msg = list.items.find((i) => i.body === 'Merhaba, bir sorum olacak.')!;
    const res = await json<{ done: number; counts: Record<string, number> }>('/api/admin/inbox', { items: [{ type: 'message', id: msg.id }], action: 'close' });
    expect(res.status).toBe(200);
    expect(res.body.done).toBe(1);
    const after = await get<List>('/api/admin/inbox');
    expect(after.items.find((i) => i.id === msg.id && i.type === 'message')).toMatchObject({ closed: true, status: 'read' });
    expect((await json('/api/admin/inbox', { items: [{ type: 'message', id: msg.id }], action: 'reply' })).status).toBe(400);
  });

  it('süzgeç, erteleme, yıldız ve tek öğe sunucuda', async () => {
    const spam = await get<List>('/api/admin/inbox?view=spam');
    expect(spam.items).toHaveLength(spam.counts.spam!);
    expect(spam.items.every((i) => i.status === 'spam')).toBe(true);
    await contact('Bunu sonra okuyun.', '198.51.100.42');
    const todo = await get<List & { now: string }>('/api/admin/inbox?view=todo&type=message');
    const m = todo.items.find((i) => i.body === 'Bunu sonra okuyun.')!;
    expect(Date.parse(todo.now)).toBeGreaterThan(0);
    const act = (action: string, extra = {}) => json('/api/admin/inbox', { type: 'message', id: m.id, action, ...extra });
    expect((await act('snooze', { until: 'x' })).status).toBe(400);
    expect((await act('snooze', { until: new Date(Date.now() + 86_400_000).toISOString() })).status).toBe(200);
    await act('star');
    await act('note', { text: 'Önemli' });
    expect((await get<List>('/api/admin/inbox?view=todo')).items.some((i) => i.key === m.key)).toBe(false);
    expect((await get<List>('/api/admin/inbox?view=snoozed&starred=1')).items.map((i) => i.key)).toEqual([m.key]);
    expect((await get<{ item: { note: string } }>(`/api/admin/inbox?item=${m.key}`)).item.note).toBe('Önemli');
    expect((await get<{ messages: { body: string }[] }>(`/api/admin/inbox?conversation=${m.id}`)).messages.map((x) => x.body)).toContain('Bunu sonra okuyun.');
    expect((await admin('/api/admin/inbox?item=mesaj-999999')).status).toBe(404);
    await act('unsnooze');
    const page = await (await admin(`/admin/inbox?selected=${m.key}`)).text();
    expect(page).toContain('Bunu sonra okuyun.');
  });

  it('konu alanı formda; özet ayarı kaydedilir', async () => {
    const saved = await json('/api/admin/inbox-notices', { digest: true, hour: 8 });
    expect(saved.body).toMatchObject({ digest: true, hour: 8 });
    expect(await get('/api/admin/inbox-notices')).toMatchObject({ digest: true, hour: 8 });
    await json('/api/admin/inbox-notices', { digest: false, hour: 8 });
    expect(await (await fetch(`${url}/iletisim`, { headers: ua })).text()).not.toContain('name="topic"');
  });

  it('konuşma ve kişi kartı', async () => {
    const list = await get<List>('/api/admin/inbox');
    const comment = list.items.find((i) => i.type === 'comment');
    if (comment) {
      const thread = await get<{ root: { id: number }; replies: unknown[] }>(`/api/admin/inbox?thread=${comment.id}`);
      expect(thread.root.id).toBeGreaterThan(0);
    }
    const person = await get<{ email: string; messages: number }>(`/api/admin/inbox?person=${encodeURIComponent('yazan@ornek.com')}`);
    expect(person).toMatchObject({ email: 'yazan@ornek.com' });
    expect(person.messages).toBeGreaterThan(0);
    // Kişinin bütün verisi iner: kimliğin yeni doğrulanmış olması gerekir.
    const verify = (at: number | null) => {
      const d = new Database(inject('dbPath'));
      d.prepare('update sessions set verified_at = ?').run(at);
      d.close();
    };
    const download = () => admin(`/api/admin/inbox?export=${encodeURIComponent('yazan@ornek.com')}`);
    verify(null);
    expect((await download()).status).toBe(403);
    verify(Math.floor(Date.now() / 1000));
    const exported = await download();
    expect(exported.headers.get('content-disposition')).toContain('attachment');
    expect(((await exported.json()) as { messages: unknown[] }).messages.length).toBeGreaterThan(0);
  });

  it('hazır yanıtlar', async () => {
    const saved = await json<{ item: { id: string }; templates: unknown[] }>('/api/admin/inbox-templates', { title: 'Teşekkür', body: 'Teşekkürler {name}!' });
    expect(saved.status).toBe(200);
    expect(saved.body.templates).toHaveLength(1);
    const gone = await admin(`/api/admin/inbox-templates?id=${saved.body.item.id}`, { method: 'DELETE' });
    expect(((await gone.json()) as { templates: unknown[] }).templates).toEqual([]);
  });

  it('anlık bildirim: ortak anahtar üretilir, service worker sunulur, yabancı adres reddedilir', async () => {
    const key = await get<{ publicKey: string; devices: unknown[] }>('/api/admin/push');
    expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{86,88}$/);
    expect((await get<{ publicKey: string }>('/api/admin/push')).publicKey).toBe(key.publicKey);
    const sw = await admin('/api/admin/push/sw.js');
    expect(sw.headers.get('content-type')).toContain('javascript');
    expect(await sw.text()).toContain('showNotification');
    const bad = await json('/api/admin/push', { subscription: { endpoint: 'https://ornek.com/push', keys: { p256dh: 'x', auth: 'y' } } });
    expect(bad.status).toBe(400);
    expect((await fetch(`${url}/api/admin/push`)).status).toBe(401);
  });
});
