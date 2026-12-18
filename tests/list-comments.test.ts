// Listelere yorum: göç var olan yorumları ve yanıtları korur; liste ve yazı yorumları karışmaz; panel, bildirim ve silme.
import { readdirSync, readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

describe('göç 0037', () => {
  it('yorumlar, yanıtları ve numaraları yabancı anahtarlar açıkken korunur', () => {
    const sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    const files = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
    const apply = (list: string[]) =>
      sqlite.transaction(() => list.forEach((f) => readFileSync(`drizzle/${f}`, 'utf8').split('--> statement-breakpoint').forEach((s) => s.trim() && sqlite.exec(s))))();
    apply(files.filter((f) => f < '0037'));
    const post = sqlite.prepare("insert into posts (status) values ('published')").run().lastInsertRowid;
    const add = sqlite.prepare("insert into comments (id, post_id, parent_id, name, email, body, status, ip_hash) values (?, ?, ?, ?, 'a@ornek.com', 'Metin', 'approved', 'oz')");
    // Yanıtın numarası asıl yorumdan küçük olsa da taşınır.
    add.run(7, post, null, 'Asıl');
    add.run(3, post, 7, 'Yanıt');
    const before = sqlite.prepare('select * from comments order by id').all() as object[];
    apply(files.filter((f) => f.startsWith('0037')));
    expect(sqlite.prepare('select * from comments order by id').all()).toEqual(before.map((r) => ({ ...r, list_id: null })));
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
    expect((sqlite.pragma('foreign_key_list(comments)') as { table: string }[]).map((f) => f.table).sort()).toEqual(['comments', 'lists', 'posts']);
    // Asıl yorum silinince yanıtı da silinir; yazı silinince yorumları.
    sqlite.prepare('delete from comments where id = 7').run();
    expect(sqlite.prepare('select count(*) as n from comments').get()).toEqual({ n: 0 });
  });
});

describe('listelere yorum', async () => {
  const { approvedComments } = await import('../src/lib/server/content');
  const { submitComment } = await import('../src/lib/server/forms');
  const { actOnInbox, listInbox } = await import('../src/lib/server/inbox');
  const { deleteList, getList, listCommentsOpen, listPrompt, saveList } = await import('../src/lib/server/lists');
  const { saveModule } = await import('../src/lib/server/modules');

  const list = saveList({ title: 'En iyiler', items: [], published: true, commentsOpen: true, prompt: ' Senin listende ne olurdu? ', i18n: { en: { title: 'Best', prompt: 'What would be on yours?' } } }, null);
  const post = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date() }).returning({ id: schema.posts.id }).get().id;
  db.insert(schema.postTranslations).values({ postId: post, locale: 'tr', title: 'Yazı', slug: 'yazi-yorum' }).run();
  const send = (body: string, at: { listId: number } | { postId: number }, extra: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: 'Okur', body, ...extra })) form.append(k, v);
    return submitComment({ request: new Request('http://localhost/', { method: 'POST', body: form }), locals: { ip: `10.0.0.${Math.random()}`, admin: false, locale: 'tr' } as App.Locals }, at, { title: 'En iyiler', url: 'http://localhost/listeler/en-iyiler' });
  };
  process.env.TURNSTILE_OFF = '1';

  it('soru ve yoruma açıklık kaydedilir; verilmezse korunur', () => {
    saveList({ title: 'En iyiler', items: [], published: true, i18n: { en: { title: 'Best', prompt: 'What would be on yours?' } } }, list);
    const row = getList(list)!.list;
    expect([row.commentsOpen, listPrompt(row, 'tr'), listPrompt(row, 'en')]).toEqual([true, 'Senin listende ne olurdu?', 'What would be on yours?']);
    saveModule('comments', { enabled: false });
    expect(listCommentsOpen(row)).toBe(false);
    saveModule('comments', { enabled: true });
    expect(listCommentsOpen(row)).toBe(true);
  });

  it('yorum onay bekler, gelen kutusunda listesiyle görünür; yanıt aynı listede yayımlanır', async () => {
    expect((await send('Stalker eksik!', { listId: list })).result).toBe('ok');
    expect(approvedComments({ listId: list })).toEqual([]);
    const item = listInbox().items.find((i) => i.body === 'Stalker eksik!')!;
    expect(item).toMatchObject({ status: 'pending', page: { kind: 'list', title: 'En iyiler', url: `/listeler/en-iyiler#yorum-${item.id}` } });
    await actOnInbox('comment', item.id, 'reply', { text: 'Haklısın.' });
    expect(approvedComments({ listId: list }).map((c) => [c.body, c.parentId, c.postId])).toEqual([['Stalker eksik!', null, null], ['Haklısın.', item.id, null]]);
    expect(approvedComments({ postId: post })).toEqual([]);
    // Başka bir sayfanın yorumuna yanıt, asıl yorum olarak kaydedilir.
    await send('Yazıya yorum', { postId: post }, { parent: String(item.id) });
    expect(db.select().from(schema.comments).where(eq(schema.comments.body, 'Yazıya yorum')).get()).toMatchObject({ postId: post, listId: null, parentId: null });
  });

  it('liste silinince yalnızca onun yorumları silinir', () => {
    deleteList(list);
    expect(db.select().from(schema.comments).all().map((c) => c.body)).toEqual(['Yazıya yorum']);
  });
});
