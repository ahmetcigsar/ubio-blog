// Taslak notları: gizli önizleme bağlantısını açan kişinin yazıya ya da sayfaya bıraktığı notlar. Notları yalnızca
// bağlantıyı bilenler bırakabilir ve görür; yazar onları düzenleyicide okur, çözüldü sayar ya da siler.
import { and, count, desc, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { pt } from '../pt';
import type { Locale } from '../i18n';
import { UserError } from './http';

const { draftNotes } = schema;
export type NoteTarget = { postId: number } | { pageId: number };
/** Bir taslakta en çok bu kadar not durur: bağlantı yayılırsa tablo şişirilemez. */
const NOTES_MAX = 300;

const of = (t: NoteTarget) => ('postId' in t ? eq(draftNotes.postId, t.postId) : eq(draftNotes.pageId, t.pageId));

export function addDraftNote(t: NoteTarget, note: { locale: Locale; name: string; body: string; quote: string | null }) {
  if ((db.select({ n: count() }).from(draftNotes).where(of(t)).get()?.n ?? 0) >= NOTES_MAX) return null;
  return db.insert(draftNotes).values({ ...t, ...note }).returning({ id: draftNotes.id }).get().id;
}
/** Önizlemede gösterilen açık notlar (o dildekiler). */
export const openDraftNotes = (t: NoteTarget, locale: Locale) =>
  db.select().from(draftNotes).where(and(of(t), eq(draftNotes.locale, locale), eq(draftNotes.resolved, false))).orderBy(draftNotes.id).all();

export interface DraftNoteItem { id: number; locale: Locale; quote: string | null; body: string; name: string; resolved: boolean; createdAt: string }
export const listDraftNotes = (t: NoteTarget): DraftNoteItem[] =>
  db.select().from(draftNotes).where(of(t)).orderBy(desc(draftNotes.id)).all()
    .map((n) => ({ id: n.id, locale: n.locale, quote: n.quote, body: n.body, name: n.name, resolved: n.resolved, createdAt: n.createdAt.toISOString() }));

export function resolveDraftNote(id: number, resolved: boolean) {
  if (!db.update(draftNotes).set({ resolved }).where(eq(draftNotes.id, id)).returning({ id: draftNotes.id }).get()) throw new UserError(pt('Note not found.'), 404);
}
export const deleteDraftNote = (id: number) => void db.delete(draftNotes).where(eq(draftNotes.id, id)).run();
