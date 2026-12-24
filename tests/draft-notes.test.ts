// Adlı sürümler, taslak notları ve kelime hedefi.
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { labelRevision, listRevisions, nameVersion, postSnapshot, savePost, setPreviewLink } from '../src/lib/server/admin';
import { deleteDraftNote, listDraftNotes, openDraftNotes, resolveDraftNote } from '../src/lib/server/draft-notes';
import { submitDraftNote } from '../src/lib/server/forms';
import { labelPageRevision, listPageRevisions, namePageVersion, savePage } from '../src/lib/server/page-admin';

const form = (body: string, more: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ title_tr: 'Deneme', body_tr: body, status: 'draft', ...more })) f.set(k, v);
  return f;
};
const send = (postId: number, v: Record<string, string>, ip = '10.0.0.1') =>
  submitDraftNote({ request: new Request('http://x/', { method: 'POST', body: new URLSearchParams(v) }), locals: { ip, admin: false, locale: 'tr' } } as never, { postId }, { title: 'Deneme', locale: 'tr' });

beforeEach(() => void db.delete(schema.posts).run());

describe('adlı sürümler', () => {
  it('düzenleyicideki metin adıyla saklanır; aynı metin ikinci kez yazılmaz, adı değişir', async () => {
    const id = await savePost(form('bir'), null);
    nameVersion(id, 'tr', ' İlk taslak ', { title: 'Deneme', body: 'kaydedilmemiş' });
    expect(listRevisions(id).map((r) => r.label)).toEqual(['İlk taslak']);
    nameVersion(id, 'tr', 'Yeni ad', { title: 'Deneme', body: 'kaydedilmemiş' });
    expect(listRevisions(id).map((r) => r.label)).toEqual(['Yeni ad']);
    expect(() => nameVersion(id, 'tr', '  ', { title: 'x', body: 'y' })).toThrow();
    expect(labelRevision(listRevisions(id)[0]!.id, '')).toBeNull();
    expect(() => labelRevision(999_999, 'x')).toThrow();
  });
  it('son otuz kuralı adı olan sürümü silmez', async () => {
    const id = await savePost(form('bir'), null);
    nameVersion(id, 'tr', 'Sakla', { title: 'Deneme', body: 'en eski' });
    db.insert(schema.postRevisions).values(Array.from({ length: 35 }, (_, i) => ({ postId: id, locale: 'tr', title: 'Deneme', body: `sürüm ${i}`, createdAt: new Date(Date.now() + (i + 1) * 60_000) }))).run();
    nameVersion(id, 'tr', 'Son', { title: 'Deneme', body: 'en yeni' });
    const all = listRevisions(id);
    expect(all.filter((r) => !r.label)).toHaveLength(30);
    expect(all.filter((r) => r.label).map((r) => r.label).sort()).toEqual(['Sakla', 'Son']);
  });
  it('sayfalarda da çalışır', async () => {
    const { id } = await savePage({ texts: { tr: { title: 'Sayfa', body: 'metin' } } }, null);
    namePageVersion(id, 'tr', 'Ad', { title: 'Sayfa', body: 'metin' });
    const [r] = listPageRevisions(id);
    expect(r!.label).toBe('Ad');
    expect(labelPageRevision(r!.id, 'Öteki')).toBe('Öteki');
  });
});

describe('taslak notları', () => {
  it('not kaydolur, çözülünce önizlemeden kalkar, yazıyla birlikte silinir', async () => {
    const id = await savePost(form('metin'), null);
    setPreviewLink(id, true);
    expect((await send(id, { name: 'Ayşe', body: 'Burası uzun.', quote: ' iki\n satır ' })).result).toBe('ok');
    const [n] = openDraftNotes({ postId: id }, 'tr');
    expect(n).toMatchObject({ name: 'Ayşe', body: 'Burası uzun.', quote: 'iki satır', resolved: false });
    expect(openDraftNotes({ postId: id }, 'en')).toHaveLength(0);
    resolveDraftNote(n!.id, true);
    expect(openDraftNotes({ postId: id }, 'tr')).toHaveLength(0);
    expect(listDraftNotes({ postId: id })).toHaveLength(1);
    db.delete(schema.posts).where(eq(schema.posts.id, id)).run();
    expect(db.select().from(schema.draftNotes).all()).toHaveLength(0);
    expect(() => resolveDraftNote(n!.id, true)).toThrow();
    deleteDraftNote(n!.id);
  });
  it('eksik alan söylenir, bot sessizce geçilir, sık gönderim sınırlanır', async () => {
    const id = await savePost(form('metin'), null);
    expect(await send(id, { name: '', body: 'x' })).toMatchObject({ result: 'invalid', fields: ['name', 'body'] });
    expect((await send(id, { name: 'Bot', body: 'reklam', website: 'x' })).result).toBe('ok');
    expect(listDraftNotes({ postId: id })).toHaveLength(0);
    let last = '';
    for (let i = 0; i < 31; i++) last = String((await send(id, { name: 'A', body: `not ${i}` }, '10.0.0.9')).result);
    expect(last).toBe('limited');
  });
});

describe('kelime hedefi', () => {
  it('kaydedilir, sınırlanır, boşaltılınca kalkar; alan gelmezse korunur', async () => {
    const id = await savePost(form('metin', { wordGoal: '800' }), null);
    expect(postSnapshot(id)!.wordGoal).toBe(800);
    await savePost(form('metin iki'), id);
    expect(postSnapshot(id)!.wordGoal).toBe(800);
    await savePost(form('metin iki', { wordGoal: '7' }), id);
    expect(postSnapshot(id)!.wordGoal).toBe(50);
    await savePost(form('metin iki', { wordGoal: '' }), id);
    expect(postSnapshot(id)!.wordGoal).toBeNull();
  });
});
