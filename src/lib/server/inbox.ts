// Gelen kutusu: ziyaretçi yorumları ve iletişim mesajları tek listede.
// Liste sayfalanır: açık işler (onay bekleyen, okunmamış, görülmemiş, yanıtlanmamış) her zaman gelir, geri kalanı
// en yeniden eskiye parça parça. Arama sunucuda yapılır (bkz. db/contains). Durable Object'te bir sorguya en çok
// 100 değer bağlanabildiği için kimlik listeleri parçalara bölünür.
import { pt } from '../pt';
import { UserError } from './http';
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import { path, t } from '../i18n';
import { getSettings, setSetting, siteName } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { commentPage, notifyApproved } from './forms';
import { audit } from './audit';
import { blockedSources, setBlocked, type SpamReason } from './spam';

const { comments, lists, messages, messageReplies, postTranslations, subscribers } = schema;

export interface InboxItem {
  key: string;
  type: 'comment' | 'message';
  id: number;
  name: string;
  email: string | null;
  body: string;
  createdAt: string;
  /** Yorum: pending | approved | spam. Mesaj: unread | read | spam. */
  status: 'pending' | 'approved' | 'spam' | 'unread' | 'read';
  /** Beklemeden yayımlanan yorum henüz görülmedi. */
  unseen?: boolean;
  locale?: string;
  /** Yorumun yazıldığı yazı ya da liste. */
  page?: { kind: 'post' | 'list'; title: string; url: string } | null;
  notify?: boolean;
  /** Yorum bir yanıtsa yanıtlanan yorum. */
  parentId?: number | null;
  /** Yorumun altında (ya da konuşmasında, bundan sonra) yazarın yanıtı var. */
  authorReplied?: boolean;
  editedAt?: string | null;
  repliedAt?: string | null;
  /** Mesaj: yanıt gerekmiyor. */
  closed?: boolean;
  /** Mesaj: panelden gönderilen yanıtlar, eskiden yeniye. */
  replies?: { body: string; createdAt: string }[];
  /** Kaynak (IP özeti): aynı kaynaktan gelenleri bulmak ve engellemek için. */
  source?: string | null;
  /** Aynı kaynaktan gelen diğer yorum ve mesajların sayısı. */
  sameSource?: number;
  /** Kaynak engelli: bundan sonraki yorum ve mesajları doğrudan spam olur. */
  blocked?: boolean;
  spamReason?: SpamReason | null;
  /** Webmention: yazıdan bahseden sayfanın adresi. */
  mention?: string | null;
}

export const isOpen = (i: Pick<InboxItem, 'status' | 'unseen'>) => i.status === 'pending' || i.status === 'unread' || Boolean(i.unseen);
export const isUnanswered = (i: Pick<InboxItem, 'type' | 'status' | 'repliedAt' | 'closed'>) => i.type === 'message' && i.status !== 'spam' && !i.repliedAt && !i.closed;

/** Bir sorguya bağlanan değerler 100'ü geçmesin (Durable Object sınırı). */
const PARAMS = 90;
function inChunks<T, R>(values: T[], run: (part: T[]) => R[]): R[] {
  const out: R[] = [];
  for (let i = 0; i < values.length; i += PARAMS) out.push(...run(values.slice(i, i + PARAMS)));
  return out;
}

// --- Sorgular ---

const visitorComment = eq(comments.isAuthor, false);
const unseenComment = and(visitorComment, eq(comments.status, 'approved'), eq(comments.seen, false));
const unansweredMessage = and(eq(messages.spam, false), isNull(messages.repliedAt), eq(messages.closed, false));

function commentRows(where: SQL | undefined, limit: number) {
  return db
    .select({ c: comments, tr: postTranslations, list: lists })
    .from(comments)
    .leftJoin(postTranslations, and(eq(postTranslations.postId, comments.postId), eq(postTranslations.locale, comments.locale)))
    .leftJoin(lists, eq(lists.id, comments.listId))
    // Yazarın kendi yanıtları gelen kutusunda gürültü olur.
    .where(and(visitorComment, where))
    .orderBy(desc(comments.createdAt), desc(comments.id))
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
      unseen: c.status === 'approved' && !c.seen,
      locale: c.locale,
      page: tr
        ? { kind: 'post', title: tr.title, url: `${path(c.locale, 'posts', tr.slug)}#yorum-${c.id}` }
        : list ? { kind: 'list', title: list.title, url: `${path(c.locale, 'lists', list.slug)}#yorum-${c.id}` } : null,
      notify: c.notify,
      parentId: c.parentId,
      editedAt: c.editedAt?.toISOString() ?? null,
      source: c.ipHash,
      spamReason: (c.spamReason as SpamReason | null) ?? null,
      mention: c.source,
    }));
}

function messageRows(where: SQL | undefined, limit: number) {
  return db
    .select()
    .from(messages)
    .where(where)
    .orderBy(desc(messages.createdAt), desc(messages.id))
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
      status: m.spam ? 'spam' : m.read ? 'read' : 'unread',
      repliedAt: m.repliedAt?.toISOString() ?? null,
      closed: m.closed,
      source: m.ipHash,
      spamReason: (m.spamReason as SpamReason | null) ?? null,
    }));
}

/** Kaynak sayıları, engeller, yazar yanıtları ve mesaj yazışmaları: yalnızca listedeki öğeler için. */
function decorate(items: InboxItem[]): InboxItem[] {
  if (!items.length) return items;
  const blocked = new Set(blockedSources());
  const hashes = [...new Set(items.map((i) => i.source).filter((h): h is string => Boolean(h)))];
  const bySource = new Map<string, number>();
  const add = (h: string | null, n: number) => h && bySource.set(h, (bySource.get(h) ?? 0) + n);
  inChunks(hashes, (part) => db.select({ h: comments.ipHash, n: count() }).from(comments).where(and(visitorComment, inArray(comments.ipHash, part))).groupBy(comments.ipHash).all()).forEach((r) => add(r.h, r.n));
  inChunks(hashes, (part) => db.select({ h: messages.ipHash, n: count() }).from(messages).where(inArray(messages.ipHash, part)).groupBy(messages.ipHash).all()).forEach((r) => add(r.h, r.n));

  // Yazarın yanıtı: yorumun konuşmasında (asıl yorum ya da onun yanıtları) yorumdan sonra yazılmış bir yazar yorumu.
  const cs = items.filter((i) => i.type === 'comment');
  const roots = [...new Set(cs.map((i) => i.parentId ?? i.id))];
  const authorAt = new Map<number, number>();
  inChunks(roots, (part) => db.select({ p: comments.parentId, at: comments.createdAt }).from(comments).where(and(eq(comments.isAuthor, true), inArray(comments.parentId, part))).all()).forEach((r) => {
    if (r.p !== null) authorAt.set(r.p, Math.max(authorAt.get(r.p) ?? 0, r.at.getTime()));
  });

  const ms = items.filter((i) => i.type === 'message').map((i) => i.id);
  const replies = new Map<number, { body: string; createdAt: string }[]>();
  inChunks(ms, (part) => db.select().from(messageReplies).where(inArray(messageReplies.messageId, part)).orderBy(asc(messageReplies.createdAt), asc(messageReplies.id)).all()).forEach((r) => {
    replies.set(r.messageId, [...(replies.get(r.messageId) ?? []), { body: r.body, createdAt: r.createdAt.toISOString() }]);
  });

  return items.map((i) => ({
    ...i,
    sameSource: i.source ? Math.max(0, (bySource.get(i.source) ?? 1) - 1) : 0,
    blocked: i.source ? blocked.has(i.source) : false,
    ...(i.type === 'comment'
      ? { authorReplied: (authorAt.get(i.parentId ?? i.id) ?? 0) >= new Date(i.createdAt).getTime() }
      : { replies: replies.get(i.id) ?? [] }),
  }));
}

/** Sıra: yeniden eskiye; aynı saniyede önce yorumlar, sonra mesajlar, numarası büyük olan önce. */
const rank = (t: InboxItem['type']) => (t === 'comment' ? 0 : 1);
const byDate = (a: InboxItem, b: InboxItem) => b.createdAt.localeCompare(a.createdAt) || rank(a.type) - rank(b.type) || b.id - a.id;

/** Sayfa imleci: son öğenin tarihi, türü ve numarası (aynı saniyede yazılmış öğeler atlanmasın, yinelenmesin). */
const cursorOf = (i: InboxItem) => `${i.createdAt}~${i.type}~${i.id}`;
function parseCursor(raw: string) {
  const [iso, type, id] = raw.split('~');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime())) return null;
  // Yalnızca tarih verilmişse (eski biçim) o saniyeden eskiler.
  if (type !== 'comment' && type !== 'message') return { at, type: 'message' as const, id: 0 };
  return { at, type, id: Number(id) || 0 };
}

export const PAGE = 100;

export interface InboxPage {
  items: InboxItem[];
  /** Daha eski öğe var: sonraki sayfa `cursor`dan sonra başlar. */
  more: boolean;
  cursor: string | null;
}

/** İlk sayfa: bütün açık işler ve en yeni öğeler. `before` (imleç) verilince ondan sonrakiler. */
export function listInbox(opts: { before?: string | null; limit?: number } = {}): InboxPage {
  const limit = Math.min(500, Math.max(1, opts.limit ?? PAGE));
  const before = opts.before ? parseCursor(opts.before) : null;
  const cOld = before ? or(lt(comments.createdAt, before.at), and(eq(comments.createdAt, before.at), before.type === 'comment' ? lt(comments.id, before.id) : sql`0`)) : undefined;
  const mOld = before ? or(lt(messages.createdAt, before.at), and(eq(messages.createdAt, before.at), before.type === 'comment' ? sql`1` : lt(messages.id, before.id))) : undefined;
  const page = [...commentRows(cOld, limit + 1), ...messageRows(mOld, limit + 1)].sort(byDate);
  const more = page.length > limit;
  const items = page.slice(0, limit);
  const last = items.at(-1);
  const cursor = last ? cursorOf(last) : null;
  if (!before) {
    // Açık işler sayfanın dışında kalmasın (en çok 500).
    const seen = new Set(items.map((i) => i.key));
    const open = [
      ...commentRows(or(eq(comments.status, 'pending'), unseenComment), 500),
      ...messageRows(or(and(eq(messages.read, false), eq(messages.spam, false)), unansweredMessage), 500),
    ].filter((i) => !seen.has(i.key));
    items.push(...open);
    items.sort(byDate);
  }
  return { items: decorate(items), more, cursor };
}

/** Ad, e-posta ve metinde arama (yorum ve mesaj, en yeni 100'er). */
export function searchInbox(q: string): InboxItem[] {
  const text = q.trim().slice(0, 100);
  if (text.length < 2) return [];
  const cs = commentRows(or(contains(comments.name, text), contains(comments.email, text), contains(comments.body, text), contains(comments.source, text)), 100);
  const ms = messageRows(or(contains(messages.name, text), contains(messages.email, text), contains(messages.body, text)), 100);
  return decorate([...cs, ...ms].sort(byDate));
}

/** Aynı kaynaktan (IP özeti) gelen yorum ve mesajlar, en yeni 100'er. */
export function inboxBySource(hash: string): InboxItem[] {
  const h = hash.trim().slice(0, 128);
  if (!h) return [];
  return decorate([...commentRows(eq(comments.ipHash, h), 100), ...messageRows(eq(messages.ipHash, h), 100)].sort(byDate));
}

/** Sayfa açıkken gelenler: verilen andan sonra yazılanlar. */
export function inboxSince(since: string): InboxItem[] {
  const at = new Date(since);
  if (Number.isNaN(at.getTime())) return [];
  return decorate([...commentRows(gt(comments.createdAt, at), 100), ...messageRows(gt(messages.createdAt, at), 100)].sort(byDate));
}

export interface InboxCounts { pending: number; unread: number; unseen: number; unanswered: number; spam: number; open: number }

/** Menüdeki rozet ve süzgeçlerin sayıları. */
export function inboxCounts(): InboxCounts {
  const n = (q: { n: number } | undefined) => q?.n ?? 0;
  const pending = n(db.select({ n: count() }).from(comments).where(eq(comments.status, 'pending')).get());
  const unseen = n(db.select({ n: count() }).from(comments).where(unseenComment).get());
  const unread = n(db.select({ n: count() }).from(messages).where(and(eq(messages.read, false), eq(messages.spam, false))).get());
  const unanswered = n(db.select({ n: count() }).from(messages).where(unansweredMessage).get());
  const spam = n(db.select({ n: count() }).from(comments).where(eq(comments.status, 'spam')).get()) + n(db.select({ n: count() }).from(messages).where(eq(messages.spam, true)).get());
  return { pending, unread, unseen, unanswered, spam, open: pending + unread + unseen };
}

// --- Konuşma ve kişi ---

export interface ThreadComment { id: number; name: string; body: string; createdAt: string; status: InboxItem['status']; isAuthor: boolean }

/** Yorumun konuşması: asıl yorum ve altındaki bütün yanıtlar (yazarınkiler dahil, spam hariç). */
export function inboxThread(commentId: number): { root: ThreadComment; replies: ThreadComment[] } | null {
  const c = db.select().from(comments).where(eq(comments.id, commentId)).get();
  if (!c) return null;
  const rootId = c.parentId ?? c.id;
  const rows = db.select().from(comments).where(and(or(eq(comments.id, rootId), eq(comments.parentId, rootId)), ne(comments.status, 'spam'))).orderBy(asc(comments.createdAt), asc(comments.id)).all();
  const lite = (r: (typeof rows)[number]): ThreadComment => ({ id: r.id, name: r.name, body: r.body, createdAt: r.createdAt.toISOString(), status: r.status, isAuthor: r.isAuthor });
  const root = rows.find((r) => r.id === rootId) ?? c;
  return { root: lite(root), replies: rows.filter((r) => r.id !== root.id).map(lite) };
}

export interface InboxPerson {
  email: string;
  comments: { approved: number; pending: number; spam: number };
  messages: number;
  /** Aynı e-postayla onaylanmış yorumu var: güvenilen yorumcu (kural açıksa yorumları beklemeden yayımlanır). */
  trusted: boolean;
  subscriber: 'confirmed' | 'pending' | null;
  firstAt: string | null;
  recent: InboxItem[];
}

const norm = (email: string) => email.trim().toLowerCase().slice(0, 200);

/** Aynı e-postadan gelen her şey: yorum ve mesaj sayıları, abonelik, son on öğe. */
export function inboxPerson(raw: string): InboxPerson | null {
  const email = norm(raw);
  if (!email.includes('@')) return null;
  const byStatus = new Map(db.select({ s: comments.status, n: count() }).from(comments).where(and(visitorComment, eq(comments.email, email))).groupBy(comments.status).all().map((r) => [r.s, r.n]));
  const msgs = db.select({ n: count() }).from(messages).where(eq(messages.email, email)).get()?.n ?? 0;
  const sub = db.select().from(subscribers).where(eq(subscribers.email, email)).get();
  const recent = [...commentRows(eq(comments.email, email), 10), ...messageRows(eq(messages.email, email), 10)].sort(byDate);
  return {
    email,
    comments: { approved: byStatus.get('approved') ?? 0, pending: byStatus.get('pending') ?? 0, spam: byStatus.get('spam') ?? 0 },
    messages: msgs,
    trusted: (byStatus.get('approved') ?? 0) > 0,
    subscriber: sub ? (sub.confirmedAt ? 'confirmed' : 'pending') : null,
    firstAt: recent.at(-1)?.createdAt ?? null,
    recent: recent.slice(0, 10),
  };
}

/** KVKK erişim talebi: bir e-postaya ait yorum, mesaj, yanıt ve abonelik kayıtları. */
export function exportPerson(raw: string) {
  const email = norm(raw);
  const cs = db.select().from(comments).where(eq(comments.email, email)).orderBy(asc(comments.createdAt)).all();
  const ms = db.select().from(messages).where(eq(messages.email, email)).orderBy(asc(messages.createdAt)).all();
  const replies = inChunks(ms.map((m) => m.id), (part) => db.select().from(messageReplies).where(inArray(messageReplies.messageId, part)).all());
  const sub = db.select().from(subscribers).where(eq(subscribers.email, email)).get();
  audit('kisi-disa-aktar', email);
  return {
    email,
    exportedAt: new Date().toISOString(),
    site: env.siteUrl,
    comments: cs.map((c) => ({ id: c.id, name: c.name, body: c.body, locale: c.locale, status: c.status, createdAt: c.createdAt.toISOString(), postId: c.postId, listId: c.listId })),
    messages: ms.map((m) => ({ id: m.id, name: m.name, body: m.body, createdAt: m.createdAt.toISOString(), replies: replies.filter((r) => r.messageId === m.id).map((r) => ({ body: r.body, createdAt: r.createdAt.toISOString() })) })),
    subscription: sub ? { locale: sub.locale, createdAt: sub.createdAt.toISOString(), confirmedAt: sub.confirmedAt?.toISOString() ?? null } : null,
  };
}

/** KVKK silme talebi: bir e-postaya ait yorumlar (yanıtlarıyla), mesajlar ve abonelik silinir. */
export function forgetPerson(raw: string) {
  const email = norm(raw);
  if (!email.includes('@')) throw new InboxError(pt('Enter an email address.'));
  const c = db.delete(comments).where(and(visitorComment, eq(comments.email, email))).returning({ id: comments.id }).all().length;
  const m = db.delete(messages).where(eq(messages.email, email)).returning({ id: messages.id }).all().length;
  const s = db.delete(subscribers).where(eq(subscribers.email, email)).returning({ id: subscribers.id }).all().length;
  audit('kisi-sil', pt('{email}: {c} {c|comment|comments}, {m} {m|message|messages}, subscription: {s}', { email, c, m, s: s ? pt('yes') : pt('no') }));
  return { comments: c, messages: m, subscriber: s > 0 };
}

// --- Hazır yanıtlar ---

export interface ReplyTemplate { id: string; title: string; body: string }
const MAX_TEMPLATES = 30;

export function replyTemplates(): ReplyTemplate[] {
  try {
    const v = JSON.parse(getSettings().inboxTemplates || '[]');
    return Array.isArray(v) ? v.filter((x): x is ReplyTemplate => typeof x?.id === 'string' && typeof x.title === 'string' && typeof x.body === 'string') : [];
  } catch {
    return [];
  }
}

export function saveReplyTemplate(input: { id?: unknown; title?: unknown; body?: unknown }): ReplyTemplate {
  const title = String(input.title ?? '').trim().slice(0, 80);
  const body = String(input.body ?? '').trim().slice(0, 4000);
  if (!title || body.length < 2) throw new InboxError(pt('Write a name and the text of the reply.'));
  const list = replyTemplates();
  const id = typeof input.id === 'string' && list.some((x) => x.id === input.id) ? input.id : Math.random().toString(36).slice(2, 10);
  const item = { id, title, body };
  const next = list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? item : x)) : [...list, item];
  if (next.length > MAX_TEMPLATES) throw new InboxError(pt('You can keep at most {n} saved replies.', { n: MAX_TEMPLATES }));
  setSetting('inboxTemplates', JSON.stringify(next));
  return item;
}

export const deleteReplyTemplate = (id: string) => setSetting('inboxTemplates', JSON.stringify(replyTemplates().filter((x) => x.id !== id)));

// --- İşlemler ---

export class InboxError extends UserError {}
export type InboxAction =
  | 'approve' | 'pending' | 'spam' | 'delete' | 'read' | 'unread' | 'reply' | 'block' | 'unblock' | 'empty-spam'
  | 'seen' | 'edit' | 'close' | 'reopen';
export const INBOX_ACTIONS: InboxAction[] = ['approve', 'pending', 'spam', 'delete', 'read', 'unread', 'reply', 'block', 'unblock', 'empty-spam', 'seen', 'edit', 'close', 'reopen'];
/** Seçilen birden çok öğeye uygulanabilenler. */
export const BULK_ACTIONS: InboxAction[] = ['approve', 'pending', 'spam', 'delete', 'read', 'unread', 'seen', 'close'];

export interface ActOptions {
  /** Yanıt metni (reply) ya da yeni metin (edit). */
  text?: string;
  /** Yoruma yanıt: yorumcuya e-postayla da haber verilsin (e-postası varsa). */
  email?: boolean;
}

/** Bir öğe üzerinde işlem. Yanıt: yoruma yazar olarak yorumla, mesaja e-postayla. */
export async function actOnInbox(type: InboxItem['type'], id: number, action: InboxAction, opts: ActOptions = {}): Promise<{ reply?: { body: string; createdAt: string } } | void> {
  if (action === 'empty-spam') {
    const c = db.delete(comments).where(eq(comments.status, 'spam')).returning({ id: comments.id }).all().length;
    const m = db.delete(messages).where(eq(messages.spam, true)).returning({ id: messages.id }).all().length;
    if (c) audit('yorum-sil', pt('{n} spam {n|comment|comments}', { n: c }));
    if (m) audit('mesaj-sil', pt('{n} spam {n|message|messages}', { n: m }));
    return;
  }
  return type === 'comment' ? actOnComment(id, action, opts) : actOnMessage(id, action, opts);
}

/** Aynı kaynağın onay bekleyen yorumları ve okunmamış mesajları spam'e alınır (yayımlanmış olanlara dokunulmaz). */
function blockSource(ipHash: string, block: boolean) {
  setBlocked(ipHash, block);
  if (!block) return;
  db.update(comments).set({ status: 'spam', spamReason: 'blocked' }).where(and(eq(comments.ipHash, ipHash), eq(comments.status, 'pending'))).run();
  db.update(messages).set({ spam: true, spamReason: 'blocked' }).where(and(eq(messages.ipHash, ipHash), eq(messages.read, false), eq(messages.spam, false))).run();
}

async function actOnComment(id: number, action: InboxAction, opts: ActOptions) {
  const c = db.select().from(comments).where(eq(comments.id, id)).get();
  if (!c) throw new InboxError(pt('Comment not found.'));
  if (action === 'block' || action === 'unblock') {
    if (!c.ipHash) throw new InboxError(pt('The source of this comment is not recorded.'));
    return blockSource(c.ipHash, action === 'block');
  }
  if (action === 'delete') {
    db.delete(comments).where(eq(comments.id, id)).run();
    return audit('yorum-sil', c.name);
  }
  if (action === 'seen') return void db.update(comments).set({ seen: true }).where(eq(comments.id, id)).run();
  if (action === 'approve' || action === 'pending' || action === 'spam') {
    const status = action === 'approve' ? 'approved' : action;
    db.update(comments).set({ status, seen: true, spamReason: action === 'spam' ? (c.status === 'spam' ? c.spamReason : 'manual') : null }).where(eq(comments.id, id)).run();
    if (action === 'approve') await notifyApproved(id);
    return;
  }
  if (action === 'edit') {
    const body = (opts.text ?? '').trim().slice(0, 4000);
    if (body.length < 2) throw new InboxError(pt('The comment cannot be empty.'));
    if (body !== c.body) db.update(comments).set({ body, editedAt: new Date() }).where(eq(comments.id, id)).run();
    return;
  }
  if (action === 'reply') {
    const body = (opts.text ?? '').trim().slice(0, 4000);
    if (body.length < 2) throw new InboxError(pt('Write a reply.'));
    // Yanıt, yanıtlanan yorumun altında yazar rozetiyle görünür; yanıtlanan yorum da onaylanır.
    if (c.status !== 'approved') {
      db.update(comments).set({ status: 'approved', seen: true, spamReason: null }).where(eq(comments.id, id)).run();
      await notifyApproved(id);
    } else if (!c.seen) db.update(comments).set({ seen: true }).where(eq(comments.id, id)).run();
    const reply = db.insert(comments).values({ postId: c.postId, listId: c.listId, parentId: c.parentId ?? c.id, name: siteName(), body, locale: c.locale, status: 'approved', isAuthor: true }).returning({ id: comments.id, createdAt: comments.createdAt }).get();
    if (opts.email && c.email) await emailCommentReply(c, body, reply.id);
    return { reply: { body, createdAt: reply.createdAt.toISOString() } };
  }
  throw new InboxError(pt('This action does not apply to comments.'));
}

/** Panelden verilen yanıt yorumcuya yorumun dilinde e-postayla da gider. */
async function emailCommentReply(c: typeof comments.$inferSelect, reply: string, replyId: number) {
  const page = commentPage(c);
  if (!page || !c.email) return;
  const m = t(page.locale).mail;
  const url = page.url.replace(/#yorum-\d+$/, `#yorum-${replyId}`);
  await sendEmail({
    to: c.email,
    subject: m.commentReplySubject({ site: siteName(), title: page.title }),
    text: m.commentReplyText({ name: c.name, site: siteName(), title: page.title, reply, url }),
    replyTo: env.adminEmail || undefined,
  }).catch((err) => {
    console.error('[email] comment reply could not be sent:', err);
    throw new InboxError(pt('The reply was published, but the email could not be sent. Check the email settings.'));
  });
}

async function actOnMessage(id: number, action: InboxAction, opts: ActOptions) {
  const m = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!m) throw new InboxError(pt('Message not found.'));
  if (action === 'delete') {
    db.delete(messages).where(eq(messages.id, id)).run();
    return audit('mesaj-sil', m.name);
  }
  if (action === 'block' || action === 'unblock') {
    if (!m.ipHash) throw new InboxError(pt('The source of this message is not recorded.'));
    return blockSource(m.ipHash, action === 'block');
  }
  // Durumlar birbirini dışlar: okundu ya da okunmadı yapılan mesaj spam olmaktan çıkar.
  if (action === 'read' || action === 'unread') return void db.update(messages).set({ read: action === 'read', spam: false, spamReason: null }).where(eq(messages.id, id)).run();
  if (action === 'spam') return void db.update(messages).set({ spam: true, spamReason: m.spam ? m.spamReason : 'manual' }).where(eq(messages.id, id)).run();
  if (action === 'close' || action === 'reopen') return void db.update(messages).set({ closed: action === 'close', read: true }).where(eq(messages.id, id)).run();
  if (action === 'reply') {
    const body = (opts.text ?? '').trim().slice(0, 10_000);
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
    const now = new Date();
    db.insert(messageReplies).values({ messageId: id, body, createdAt: now }).run();
    db.update(messages).set({ read: true, spam: false, repliedAt: now }).where(eq(messages.id, id)).run();
    return { reply: { body, createdAt: now.toISOString() } };
  }
  throw new InboxError(pt('This action does not apply to messages.'));
}

/** Birden çok öğeye aynı işlem; uygulanamayanlar atlanır. Kaç öğenin değiştiği döner. */
export async function actOnMany(items: { type: InboxItem['type']; id: number }[], action: InboxAction) {
  if (!BULK_ACTIONS.includes(action)) throw new InboxError(pt('This action cannot be applied to several items.'));
  let done = 0;
  for (const i of items.slice(0, 500)) {
    // Yoruma uymayan (okundu) ya da mesaja uymayan (onayla) işlem o öğeyi atlar.
    if (i.type === 'comment' && ['read', 'unread', 'close'].includes(action)) continue;
    if (i.type === 'message' && ['approve', 'pending', 'seen'].includes(action)) continue;
    try {
      await actOnInbox(i.type, i.id, action);
      done++;
    } catch (err) {
      if (!(err instanceof InboxError)) throw err;
    }
  }
  return done;
}
