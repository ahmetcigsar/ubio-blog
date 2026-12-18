// Gelen kutusu: ziyaretçi yorumları ve iletişim mesajları tek listede.
import { pt } from '../pt';
import { UserError } from './http';
import { and, desc, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path } from '../i18n';
import { getSettings, siteName } from './content';
import { sendEmail } from './email';
import { env, siteHost } from './env';
import { notifyApproved } from './forms';
import { audit } from './audit';
import { blockedSources, setBlocked } from './spam';

const { comments, lists, messages, postTranslations } = schema;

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
  /** Yorumun yazıldığı yazı ya da liste. */
  page?: { kind: 'post' | 'list'; title: string; url: string } | null;
  notify?: boolean;
  repliedAt?: string | null;
  /** Yorumun kaynağı (IP özeti): aynı kaynaktan gelenleri bulmak ve engellemek için. */
  source?: string | null;
  /** Aynı kaynaktan gelen diğer yorumların sayısı. */
  sameSource?: number;
  /** Kaynak engelli: bundan sonraki yorumları doğrudan spam olur. */
  blocked?: boolean;
  /** Webmention: yazıdan bahseden sayfanın adresi. */
  mention?: string | null;
}

export const isOpen = (i: Pick<InboxItem, 'status'>) => i.status === 'pending' || i.status === 'unread';

export function listInbox(limit = 500): InboxItem[] {
  const blocked = new Set(blockedSources());
  const bySource = new Map<string, number>();
  for (const r of db.select({ h: comments.ipHash }).from(comments).where(eq(comments.isAuthor, false)).all()) {
    if (r.h) bySource.set(r.h, (bySource.get(r.h) ?? 0) + 1);
  }
  const cs = db
    .select({ c: comments, tr: postTranslations, list: lists })
    .from(comments)
    .leftJoin(postTranslations, and(eq(postTranslations.postId, comments.postId), eq(postTranslations.locale, comments.locale)))
    .leftJoin(lists, eq(lists.id, comments.listId))
    // Yazarın kendi yanıtları gelen kutusunda gürültü olur.
    .where(eq(comments.isAuthor, false))
    .orderBy(desc(comments.createdAt))
    .limit(limit)
    .all()
    .map(({ c, tr, list }): InboxItem => ({
      key: `yorum-${c.id}`,
      type: 'comment',
      id: c.id,
      name: c.name,
      email: c.email,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
      status: c.status,
      locale: c.locale,
      page: tr
        ? { kind: 'post', title: tr.title, url: `${path(c.locale, 'posts', tr.slug)}#yorum-${c.id}` }
        : list ? { kind: 'list', title: list.title, url: `${path(c.locale, 'lists', list.slug)}#yorum-${c.id}` } : null,
      notify: c.notify,
      source: c.ipHash,
      sameSource: c.ipHash ? (bySource.get(c.ipHash) ?? 1) - 1 : 0,
      blocked: c.ipHash ? blocked.has(c.ipHash) : false,
      mention: c.source,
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

export class InboxError extends UserError {}
export type InboxAction = 'approve' | 'pending' | 'spam' | 'delete' | 'read' | 'unread' | 'reply' | 'block' | 'unblock' | 'empty-spam';

/** Bir öğe üzerinde işlem. Yanıt: yoruma yazar olarak yorumla, mesaja e-postayla. */
export async function actOnInbox(type: InboxItem['type'], id: number, action: InboxAction, reply = '') {
  if (type === 'comment') {
    if (action === 'empty-spam') {
      const n = db.delete(comments).where(eq(comments.status, 'spam')).returning({ id: comments.id }).all().length;
      if (n) audit('yorum-sil', pt('{n} spam {n|comment|comments}', { n }));
      return;
    }
    const c = db.select().from(comments).where(eq(comments.id, id)).get();
    if (!c) throw new InboxError(pt('Comment not found.'));
    if (action === 'block' || action === 'unblock') {
      if (!c.ipHash) throw new InboxError(pt('The source of this comment is not recorded.'));
      setBlocked(c.ipHash, action === 'block');
      // Engellenen kaynağın onay bekleyen yorumları da spam'e alınır (yayımlanmış olanlara dokunulmaz).
      if (action === 'block') db.update(comments).set({ status: 'spam' }).where(and(eq(comments.ipHash, c.ipHash), eq(comments.status, 'pending'))).run();
      return;
    }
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
      if (body.length < 2) throw new InboxError(pt('Write a reply.'));
      // Yanıt, yanıtlanan yorumun altında yazar rozetiyle görünür; yanıtlanan yorum da onaylanır.
      if (c.status !== 'approved') {
        db.update(comments).set({ status: 'approved' }).where(eq(comments.id, id)).run();
        await notifyApproved(id);
      }
      db.insert(comments).values({ postId: c.postId, listId: c.listId, parentId: c.parentId ?? c.id, name: siteName(), body, locale: c.locale, status: 'approved', isAuthor: true }).run();
      return;
    }
    throw new InboxError(pt('This action does not apply to comments.'));
  }

  const m = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!m) throw new InboxError(pt('Message not found.'));
  if (action === 'delete') {
    db.delete(messages).where(eq(messages.id, id)).run();
    return audit('mesaj-sil', m.name);
  }
  if (action === 'read' || action === 'unread') return void db.update(messages).set({ read: action === 'read' }).where(eq(messages.id, id)).run();
  if (action === 'reply') {
    const body = reply.trim().slice(0, 10_000);
    if (body.length < 2) throw new InboxError(pt('Write a reply.'));
    const quoted = m.body.split('\n').map((l) => `> ${l}`).join('\n');
    await sendEmail({
      to: m.email,
      subject: pt('Re: {siteName} · contact form', { siteName: siteName() }),
      text: pt('{body}\n\n{name} wrote:\n{quoted}', { body, name: m.name, quoted }),
      replyTo: env.adminEmail,
    }).catch((err) => {
      console.error('[email] message reply could not be sent:', err);
      throw new InboxError(pt('The email could not be sent. Check the email settings.'));
    });
    db.update(messages).set({ read: true, repliedAt: new Date() }).where(eq(messages.id, id)).run();
    return;
  }
  throw new InboxError(pt('This action does not apply to messages.'));
}
