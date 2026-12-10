// Gelen kutusu: ziyaretçi yorumları ve iletişim mesajları tek listede.
import { and, desc, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path } from '../i18n';
import { getSettings } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { notifyApproved } from './forms';
import { audit } from './audit';

const { comments, messages, postTranslations } = schema;

export interface InboxItem {
  key: string;
  type: 'comment' | 'message';
  id: number;
  name: string;
  email: string | null;
  body: string;
  createdAt: string;
  /** Yorum: pending | approved | spam. Mesaj: unread | read. */
  status: 'pending' | 'approved' | 'spam' | 'unread' | 'read';
  locale?: string;
  post?: { id: number; title: string; url: string } | null;
  notify?: boolean;
  repliedAt?: string | null;
}

export const isOpen = (i: Pick<InboxItem, 'status'>) => i.status === 'pending' || i.status === 'unread';

export function listInbox(limit = 500): InboxItem[] {
  const cs = db
    .select({ c: comments, tr: postTranslations })
    .from(comments)
    .leftJoin(postTranslations, and(eq(postTranslations.postId, comments.postId), eq(postTranslations.locale, comments.locale)))
    // Yazarın kendi yanıtları gelen kutusunda gürültü olur.
    .where(eq(comments.isAuthor, false))
    .orderBy(desc(comments.createdAt))
    .limit(limit)
    .all()
    .map(({ c, tr }): InboxItem => ({
      key: `yorum-${c.id}`,
      type: 'comment',
      id: c.id,
      name: c.name,
      email: c.email,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
      status: c.status,
      locale: c.locale,
      post: tr ? { id: c.postId, title: tr.title, url: `${path(c.locale, 'posts', tr.slug)}#yorum-${c.id}` } : null,
      notify: c.notify,
    }));
  const ms = db
    .select()
    .from(messages)
    .orderBy(desc(messages.createdAt))
    .limit(limit)
    .all()
    .map((m): InboxItem => ({
      key: `mesaj-${m.id}`,
      type: 'message',
      id: m.id,
      name: m.name,
      email: m.email,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      status: m.read ? 'read' : 'unread',
      repliedAt: m.repliedAt?.toISOString() ?? null,
    }));
  return [...cs, ...ms].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export class InboxError extends Error {}
export type InboxAction = 'approve' | 'pending' | 'spam' | 'delete' | 'read' | 'unread' | 'reply';

/** Bir öğe üzerinde işlem. Yanıt: yoruma yazar olarak yorumla, mesaja e-postayla. */
export async function actOnInbox(type: InboxItem['type'], id: number, action: InboxAction, reply = '') {
  if (type === 'comment') {
    const c = db.select().from(comments).where(eq(comments.id, id)).get();
    if (!c) throw new InboxError('Yorum bulunamadı.');
    if (action === 'delete') {
      db.delete(comments).where(eq(comments.id, id)).run();
      return audit('yorum-sil', c.name);
    }
    if (action === 'approve' || action === 'pending' || action === 'spam') {
      const status = action === 'approve' ? 'approved' : action;
      db.update(comments).set({ status }).where(eq(comments.id, id)).run();
      if (action === 'approve') await notifyApproved(id);
      return;
    }
    if (action === 'reply') {
      const body = reply.trim().slice(0, 4000);
      if (body.length < 2) throw new InboxError('Yanıt yazın.');
      // Yanıt, yanıtlanan yorumun altında yazar rozetiyle görünür; yanıtlanan yorum da onaylanır.
      if (c.status !== 'approved') {
        db.update(comments).set({ status: 'approved' }).where(eq(comments.id, id)).run();
        await notifyApproved(id);
      }
      db.insert(comments).values({ postId: c.postId, parentId: c.parentId ?? c.id, name: getSettings().name || 'Ahmet', body, locale: c.locale, status: 'approved', isAuthor: true }).run();
      return;
    }
    throw new InboxError('Bu işlem yorumlar için geçerli değil.');
  }

  const m = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!m) throw new InboxError('Mesaj bulunamadı.');
  if (action === 'delete') {
    db.delete(messages).where(eq(messages.id, id)).run();
    return audit('mesaj-sil', m.name);
  }
  if (action === 'read' || action === 'unread') return void db.update(messages).set({ read: action === 'read' }).where(eq(messages.id, id)).run();
  if (action === 'reply') {
    const body = reply.trim().slice(0, 10_000);
    if (body.length < 2) throw new InboxError('Yanıt yazın.');
    const quoted = m.body.split('\n').map((l) => `> ${l}`).join('\n');
    await sendEmail({
      to: m.email,
      subject: `Re: ${getSettings().name || 'ahmet.bio'} · iletişim formu`,
      text: `${body}\n\n${m.name} yazdı:\n${quoted}`,
      replyTo: env.adminEmail,
    }).catch((err) => {
      console.error('[e-posta] mesaj yanıtı gönderilemedi:', err);
      throw new InboxError('E-posta gönderilemedi. E-posta ayarlarını kontrol edin.');
    });
    db.update(messages).set({ read: true, repliedAt: new Date() }).where(eq(messages.id, id)).run();
    return;
  }
  throw new InboxError('Bu işlem mesajlar için geçerli değil.');
}
