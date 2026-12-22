// Gelen kutusu: ziyaretçi yorumları ve iletişim mesajları tek listede.
// Süzme, arama (bkz. db/contains) ve sayfalama sunucuda yapılır; aynı kişinin mesajları listede tek satırdır. Durable
// Object'te bir sorguya en çok 100 değer bağlanabildiği için kimlik listeleri parçalara bölünür.
import { pt } from '../pt';
import { UserError } from './http';
import { and, asc, count, countDistinct, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, max, min, ne, or, sql, type SQL } from 'drizzle-orm';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import { defaultLocale, path } from '../i18n';
import { getSettings, setSetting, siteName } from './content';
import { contactTopics } from './contact-topics';
import { emailReady } from './email';
import { env } from './env';
import { answerThread, notifyApproved } from './forms';
import { commentPage } from './inbox-mail';
import { queueMail } from './outbox';
import { audit } from './audit';
import { blockedSources, setBlocked, type SpamReason } from './spam';
import { unsubscribeEmail } from './subscribers';

const { comments, messages, messageReplies, postTranslations, subscribers } = schema;

/** Mesajın yazışması: aynı kişiden (e-posta) gelen, spam olmayan mesajların durumu. */
export interface GroupMessage { id: number; read: boolean; unanswered: boolean }
export interface MessageReply { id: number; body: string; createdAt: string; status: 'sending' | 'sent' | 'failed'; error: string | null }

export interface InboxItem {
  key: string;
  type: 'comment' | 'message';
  id: number;
  name: string;
  email: string | null;
  body: string;
  createdAt: string;
  /** Listedeki yeri: yazıldığı an ya da ertelemeden döndüğü an. */
  sortAt: string;
  /** Yorum: pending | approved | spam. Mesaj: unread | read | spam (yazışmada okunmamış mesaj varsa unread). */
  status: 'pending' | 'approved' | 'spam' | 'unread' | 'read';
  /** Beklemeden yayımlanan yorum henüz görülmedi. */
  unseen?: boolean;
  /** Yanıt bekliyor: yanıtlanmamış mesaj ya da soru soran, yanıtlanmamış yorum. */
  unanswered: boolean;
  /** Yorum bir şey soruyor: onaylanınca yanıt bekler. */
  asks?: boolean;
  locale?: string;
  /** Yorumun yazıldığı yazı. */
  page?: { kind: 'post'; id: number; title: string; url: string } | null;
  notify?: boolean;
  /** Yorum bir yanıtsa yanıtlanan yorum. */
  parentId?: number | null;
  /** Yorumun altında (ya da konuşmasında, bundan sonra) yazarın yanıtı var. */
  authorReplied?: boolean;
  editedAt?: string | null;
  repliedAt?: string | null;
  /** Mesaj: yanıt gerekmiyor. */
  closed?: boolean;
  /** Mesaj: iletişim formunda seçilen konu. */
  topic?: string | null;
  /** Mesaj: panelden gönderilen yanıtlar, eskiden yeniye. */
  replies?: MessageReply[];
  /** Mesaj: aynı kişinin bütün mesajları, eskiden yeniye (kendisi dahil). */
  group?: GroupMessage[];
  /** Bu ana kadar ertelendi; geçmişse ertelemeden dönmüştür. */
  snoozedUntil?: string | null;
  starred: boolean;
  /** Yalnızca yöneticinin gördüğü not. */
  note: string | null;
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

export const isSnoozed = (i: Pick<InboxItem, 'snoozedUntil'>) => Boolean(i.snoozedUntil && new Date(i.snoozedUntil).getTime() > Date.now());
/** Yapılacak iş: onay bekleyen, okunmamış, görülmemiş ya da yanıt bekleyen; ertelenmişse zamanı gelene kadar sayılmaz. */
export const isOpen = (i: Pick<InboxItem, 'status' | 'unseen' | 'unanswered' | 'snoozedUntil'>) =>
  i.status !== 'spam' && !isSnoozed(i) && (i.status === 'pending' || i.status === 'unread' || Boolean(i.unseen) || i.unanswered);
export const isUnanswered = (i: Pick<InboxItem, 'unanswered'>) => i.unanswered;

/** Bir sorguya bağlanan değerler 100'ü geçmesin (Durable Object sınırı). */
const PARAMS = 90;
function inChunks<T, R>(values: T[], run: (part: T[]) => R[]): R[] {
  const out: R[] = [];
  for (let i = 0; i < values.length; i += PARAMS) out.push(...run(values.slice(i, i + PARAMS)));
  return out;
}

// --- Süzgeçler ---

/** `todo`: yapılacaklar · `all`: spam dışında hepsi · `snoozed`: ertelenenler · `spam`. Boşsa spam dahil hepsi. */
export const INBOX_VIEWS = ['todo', 'all', 'snoozed', 'spam'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];
export interface InboxFilter {
  view?: InboxView;
  type?: InboxItem['type'];
  /** Yorumun yazısı. */
  post?: number;
  locale?: string;
  /** Mesajın konusu. */
  topic?: string;
  starred?: boolean;
  unanswered?: boolean;
  /** Ad, e-posta ve metinde arama. */
  q?: string;
  /** Kaynak (IP özeti). */
  source?: string;
}

const visitorComment = eq(comments.isAuthor, false);
const unseenComment = and(visitorComment, eq(comments.status, 'approved'), eq(comments.seen, false));
const unansweredComment = and(visitorComment, eq(comments.status, 'approved'), eq(comments.needsReply, true));
const unansweredMessage = and(eq(messages.spam, false), isNull(messages.repliedAt), eq(messages.closed, false));
type Table = typeof comments | typeof messages;
const awake = (t: Table) => or(isNull(t.snoozedUntil), lte(t.snoozedUntil, new Date()));
const todoComment = () => and(visitorComment, awake(comments), or(eq(comments.status, 'pending'), unseenComment, unansweredComment));
const todoMessage = () => and(eq(messages.spam, false), awake(messages), or(eq(messages.read, false), unansweredMessage));

/** Süzgecin yorumlardaki koşulu; süzgeç yorum içermiyorsa null. */
function commentFilter(f: InboxFilter): SQL | undefined | null {
  if (f.type === 'message' || f.topic) return null;
  return and(
    f.view === 'todo' ? todoComment() : f.view === 'all' ? ne(comments.status, 'spam') : f.view === 'spam' ? eq(comments.status, 'spam') : f.view === 'snoozed' ? and(ne(comments.status, 'spam'), gt(comments.snoozedUntil, new Date())) : undefined,
    f.post ? eq(comments.postId, f.post) : undefined,
    f.locale ? eq(comments.locale, f.locale) : undefined,
    f.starred ? eq(comments.starred, true) : undefined,
    f.unanswered ? unansweredComment : undefined,
    f.q ? or(contains(comments.name, f.q), contains(comments.email, f.q), contains(comments.body, f.q), contains(comments.source, f.q), contains(comments.note, f.q)) : undefined,
    f.source ? eq(comments.ipHash, f.source) : undefined,
  );
}
function messageFilter(f: InboxFilter): SQL | undefined | null {
  if (f.type === 'comment' || f.post) return null;
  return and(
    f.view === 'todo' ? todoMessage() : f.view === 'all' ? eq(messages.spam, false) : f.view === 'spam' ? eq(messages.spam, true) : f.view === 'snoozed' ? and(eq(messages.spam, false), gt(messages.snoozedUntil, new Date())) : undefined,
    f.locale ? eq(messages.locale, f.locale) : undefined,
    f.topic ? eq(messages.topic, f.topic) : undefined,
    f.starred ? eq(messages.starred, true) : undefined,
    f.unanswered ? unansweredMessage : undefined,
    f.q ? or(contains(messages.name, f.q), contains(messages.email, f.q), contains(messages.body, f.q), contains(messages.topic, f.q), contains(messages.note, f.q)) : undefined,
    f.source ? eq(messages.ipHash, f.source) : undefined,
  );
}

// --- Sorgular ---

/** Sıradaki yer (saniye): yazıldığı an; ertelemeden dönmüşse döndüğü an. */
const sortOf = (t: Table) => sql<number>`case when ${t.snoozedUntil} <= ${Math.floor(Date.now() / 1000)} then max(${t.createdAt}, ${t.snoozedUntil}) else ${t.createdAt} end`;
const sortAt = (r: { createdAt: Date; snoozedUntil: Date | null }) => {
  const woke = r.snoozedUntil && r.snoozedUntil.getTime() <= Date.now() ? r.snoozedUntil.getTime() : 0;
  return new Date(Math.max(r.createdAt.getTime(), woke)).toISOString();
};

function commentRows(where: SQL | undefined, limit: number) {
  return db
    .select({ c: comments, tr: postTranslations })
    .from(comments)
    .leftJoin(postTranslations, and(eq(postTranslations.postId, comments.postId), eq(postTranslations.locale, comments.locale)))
    // Yazarın kendi yanıtları gelen kutusunda gürültü olur.
    .where(and(visitorComment, where))
    .orderBy(desc(sortOf(comments)), desc(comments.id))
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
      sortAt: sortAt(c),
      status: c.status,
      unseen: c.status === 'approved' && !c.seen,
      unanswered: c.status === 'approved' && c.needsReply,
      asks: c.needsReply,
      locale: c.locale,
      page: tr ? { kind: 'post', id: tr.postId, title: tr.title, url: `${path(c.locale, 'posts', tr.slug)}#yorum-${c.id}` } : null,
      notify: c.notify,
      parentId: c.parentId,
      editedAt: c.editedAt?.toISOString() ?? null,
      snoozedUntil: c.snoozedUntil?.toISOString() ?? null,
      starred: c.starred,
      note: c.note,
      source: c.ipHash,
      spamReason: (c.spamReason as SpamReason | null) ?? null,
      mention: c.source,
    }));
}

/** `grouped`: aynı kişinin mesajlarından yalnızca (koşula uyan) en yenisi listelenir. */
function messageRows(where: SQL | undefined, limit: number, opts: { grouped?: boolean; before?: SQL } = {}) {
  const newest = opts.grouped ? inArray(messages.id, db.select({ id: max(messages.id) }).from(messages).where(where).groupBy(messages.email, messages.spam)) : where;
  return db
    .select()
    .from(messages)
    .where(and(newest, opts.before))
    .orderBy(desc(sortOf(messages)), desc(messages.id))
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
      sortAt: sortAt(m),
      status: m.spam ? 'spam' : m.read ? 'read' : 'unread',
      unanswered: !m.spam && !m.repliedAt && !m.closed,
      locale: m.locale ?? undefined,
      topic: m.topic,
      repliedAt: m.repliedAt?.toISOString() ?? null,
      closed: m.closed,
      snoozedUntil: m.snoozedUntil?.toISOString() ?? null,
      starred: m.starred,
      note: m.note,
      source: m.ipHash,
      spamReason: (m.spamReason as SpamReason | null) ?? null,
    }));
}

const replyOf = (r: typeof messageReplies.$inferSelect): MessageReply => ({ id: r.id, body: r.body, createdAt: r.createdAt.toISOString(), status: r.status, error: r.error });

/** Kaynak sayıları, engeller, yazar yanıtları ve yazışmalar: yalnızca listedeki öğeler için. */
function decorate(items: InboxItem[], grouped = false): InboxItem[] {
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

  const ms = items.filter((i) => i.type === 'message');
  const replies = new Map<number, MessageReply[]>();
  inChunks(ms.map((i) => i.id), (part) => db.select().from(messageReplies).where(inArray(messageReplies.messageId, part)).orderBy(asc(messageReplies.createdAt), asc(messageReplies.id)).all()).forEach((r) => {
    replies.set(r.messageId, [...(replies.get(r.messageId) ?? []), replyOf(r)]);
  });

  type Row = { id: number; email: string; read: boolean; repliedAt: Date | null; closed: boolean; starred: boolean; note: string | null };
  const groups = new Map<string, Row[]>();
  const emails = [...new Set(ms.filter((i) => i.status !== 'spam').map((i) => i.email!))];
  inChunks(emails, (part) => db
    .select({ id: messages.id, email: messages.email, read: messages.read, repliedAt: messages.repliedAt, closed: messages.closed, starred: messages.starred, note: messages.note })
    .from(messages).where(and(eq(messages.spam, false), inArray(messages.email, part))).orderBy(asc(messages.id)).all()).forEach((r) => {
    groups.set(r.email, [...(groups.get(r.email) ?? []), r]);
  });

  return items.map((i) => {
    const shared = { ...i, sameSource: i.source ? Math.max(0, (bySource.get(i.source) ?? 1) - 1) : 0, blocked: i.source ? blocked.has(i.source) : false };
    if (i.type === 'comment') return { ...shared, authorReplied: (authorAt.get(i.parentId ?? i.id) ?? 0) >= new Date(i.createdAt).getTime() };
    const rows = i.status === 'spam' ? [] : groups.get(i.email!) ?? [];
    const group = rows.map((r): GroupMessage => ({ id: r.id, read: r.read, unanswered: !r.repliedAt && !r.closed }));
    const own = { ...shared, replies: replies.get(i.id) ?? [], group };
    if (!grouped || !rows.length) return own;
    // Satır bütün yazışmayı temsil eder: durum, yıldız ve not kişinin mesajlarının ortağıdır.
    return {
      ...own,
      status: group.some((g) => !g.read) ? ('unread' as const) : ('read' as const),
      unanswered: group.some((g) => g.unanswered),
      starred: rows.some((r) => r.starred),
      note: rows.findLast((r) => r.note)?.note ?? null,
    };
  });
}

/** Sıra: yeniden eskiye; aynı saniyede önce yorumlar, sonra mesajlar, numarası büyük olan önce. */
const rank = (t: InboxItem['type']) => (t === 'comment' ? 0 : 1);
const byDate = (a: InboxItem, b: InboxItem) => b.sortAt.localeCompare(a.sortAt) || rank(a.type) - rank(b.type) || b.id - a.id;

/** Sayfa imleci: son öğenin sıradaki yeri, türü ve numarası (aynı saniyede yazılmış öğeler atlanmasın, yinelenmesin). */
const cursorOf = (i: InboxItem) => `${i.sortAt}~${i.type}~${i.id}`;
function parseCursor(raw: string) {
  const [iso, type, id] = raw.split('~');
  const at = Math.floor(new Date(iso ?? '').getTime() / 1000);
  if (Number.isNaN(at)) return null;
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

/** Süzgece uyan öğeler, yeniden eskiye sayfa sayfa; `before` (imleç) verilince ondan sonrakiler. Bir görünümde ya da
 *  aramada aynı kişinin mesajları tek satırdır; spam'de ve süzgeçsiz listede ayrı ayrı gelir. */
export function listInbox(opts: InboxFilter & { before?: string | null; limit?: number } = {}): InboxPage {
  const limit = Math.min(500, Math.max(1, opts.limit ?? PAGE));
  const before = opts.before ? parseCursor(opts.before) : null;
  const older = (t: Table, tie: SQL) => (before ? or(sql`${sortOf(t)} < ${before.at}`, and(sql`${sortOf(t)} = ${before.at}`, tie)) : undefined);
  const grouped = Boolean((opts.view && opts.view !== 'spam') || opts.q);
  const cf = commentFilter(opts);
  const mf = messageFilter(opts);
  const page = [
    ...(cf === null ? [] : commentRows(and(cf, before ? older(comments, before.type === 'comment' ? lt(comments.id, before.id) : sql`0`) : undefined), limit + 1)),
    ...(mf === null ? [] : messageRows(mf, limit + 1, { grouped, before: before ? older(messages, before.type === 'comment' ? sql`1` : lt(messages.id, before.id)) : undefined })),
  ].sort(byDate);
  const items = page.slice(0, limit);
  const last = items.at(-1);
  return { items: decorate(items, grouped), more: page.length > limit, cursor: last ? cursorOf(last) : null };
}

/** Ad, e-posta, metin, konu ve notta arama (en yeni 100). */
export function searchInbox(q: string): InboxItem[] {
  const text = q.trim().slice(0, 100);
  return text.length < 2 ? [] : listInbox({ q: text }).items;
}

/** Aynı kaynaktan (IP özeti) gelen yorum ve mesajlar (en yeni 100). */
export function inboxBySource(hash: string): InboxItem[] {
  const source = hash.trim().slice(0, 128);
  return source ? listInbox({ source }).items : [];
}

/** Sayfa açıkken gelenler: verilen andan sonra yazılanlar ve ertelemeden dönenler, süzgece göre. Aynı saniyede
 *  yazılan kaçmasın diye o saniye de dahildir; istemci bildiklerini eler. */
export function inboxSince(since: string, f: InboxFilter = {}): InboxItem[] {
  const at = new Date(Math.floor(new Date(since).getTime() / 1000) * 1000);
  if (Number.isNaN(at.getTime())) return [];
  const fresh = (t: Table) => or(gte(t.createdAt, at), and(gte(t.snoozedUntil, at), lte(t.snoozedUntil, new Date())));
  const cf = commentFilter(f);
  const mf = messageFilter(f);
  const grouped = Boolean(f.view && f.view !== 'spam');
  return decorate([...(cf === null ? [] : commentRows(and(cf, fresh(comments)), 100)), ...(mf === null ? [] : messageRows(and(mf, fresh(messages)), 100, { grouped }))].sort(byDate), grouped);
}

/** Tek öğe (`yorum-12`, `mesaj-7`): bildirimdeki bağlantı listede olmayan bir öğeyi gösterebilir. */
export function inboxItem(key: string): InboxItem | null {
  const m = /^(yorum|mesaj)-(\d{1,12})$/.exec(key);
  if (!m) return null;
  const id = Number(m[2]);
  return decorate(m[1] === 'yorum' ? commentRows(eq(comments.id, id), 1) : messageRows(eq(messages.id, id), 1), true)[0] ?? null;
}

export interface InboxCounts { pending: number; unread: number; unseen: number; unanswered: number; snoozed: number; spam: number; open: number }

/** Menüdeki rozet ve görünümlerin sayıları. `open`: Yapılacak'taki satır sayısı (aynı kişinin mesajları bir satırdır). */
export function inboxCounts(): InboxCounts {
  const cs = (where: SQL | undefined) => db.select({ n: count() }).from(comments).where(where).get()?.n ?? 0;
  const ms = (where: SQL | undefined) => db.select({ n: count() }).from(messages).where(where).get()?.n ?? 0;
  const people = (where: SQL | undefined) => db.select({ n: countDistinct(messages.email) }).from(messages).where(where).get()?.n ?? 0;
  return {
    pending: cs(eq(comments.status, 'pending')),
    unseen: cs(unseenComment),
    unread: ms(and(eq(messages.read, false), eq(messages.spam, false))),
    unanswered: ms(unansweredMessage) + cs(unansweredComment),
    snoozed: cs(and(visitorComment, commentFilter({ view: 'snoozed' })!)) + people(messageFilter({ view: 'snoozed' })!),
    spam: cs(eq(comments.status, 'spam')) + ms(eq(messages.spam, true)),
    open: cs(todoComment()) + people(todoMessage()),
  };
}

export interface InboxFacets { posts: { id: number; title: string }[]; locales: string[]; topics: string[] }

/** Süz menüsünün seçenekleri: yorum almış yazılar (en çok 200), yorum ve mesajların dilleri, mesajların konuları. */
export function inboxFacets(): InboxFacets {
  const ids = db.select({ id: comments.postId, n: max(comments.id) }).from(comments).where(and(visitorComment, isNotNull(comments.postId))).groupBy(comments.postId).orderBy(desc(max(comments.id))).limit(200).all().map((r) => r.id!);
  const titles = new Map<number, string>();
  inChunks(ids, (part) => db.select({ id: postTranslations.postId, locale: postTranslations.locale, title: postTranslations.title }).from(postTranslations).where(inArray(postTranslations.postId, part)).all()).forEach((r) => {
    if (r.title && (!titles.has(r.id) || r.locale === defaultLocale())) titles.set(r.id, r.title);
  });
  const locales = [
    ...db.selectDistinct({ l: comments.locale }).from(comments).where(visitorComment).all(),
    ...db.selectDistinct({ l: messages.locale }).from(messages).all(),
  ].flatMap((r) => (r.l ? [r.l] : []));
  const topics = [...contactTopics(defaultLocale()).map((x) => x.value), ...db.selectDistinct({ t: messages.topic }).from(messages).all().flatMap((r) => (r.t ? [r.t] : []))];
  return {
    posts: ids.filter((id) => titles.has(id)).map((id) => ({ id, title: titles.get(id)! })),
    locales: [...new Set(locales)].sort(),
    topics: [...new Set(topics)],
  };
}

// --- Konuşma ve kişi ---

export interface ThreadComment { id: number; name: string; body: string; createdAt: string; status: InboxItem['status']; isAuthor: boolean; mailStatus: 'sending' | 'sent' | 'failed' | null }

/** Yorumun konuşması: asıl yorum ve altındaki bütün yanıtlar (yazarınkiler dahil, spam hariç). */
export function inboxThread(commentId: number): { root: ThreadComment; replies: ThreadComment[] } | null {
  const c = db.select().from(comments).where(eq(comments.id, commentId)).get();
  if (!c) return null;
  const rootId = c.parentId ?? c.id;
  const rows = db.select().from(comments).where(and(or(eq(comments.id, rootId), eq(comments.parentId, rootId)), ne(comments.status, 'spam'))).orderBy(asc(comments.createdAt), asc(comments.id)).all();
  const lite = (r: (typeof rows)[number]): ThreadComment => ({ id: r.id, name: r.name, body: r.body, createdAt: r.createdAt.toISOString(), status: r.status, isAuthor: r.isAuthor, mailStatus: r.mailStatus });
  const root = rows.find((r) => r.id === rootId) ?? c;
  return { root: lite(root), replies: rows.filter((r) => r.id !== root.id).map(lite) };
}

export interface ConversationMessage { id: number; body: string; createdAt: string; topic: string | null; replies: MessageReply[] }
/** Mesajın yazışması: aynı kişinin spam olmayan mesajları ve verilen yanıtlar, eskiden yeniye (son 100 mesaj). */
export function inboxConversation(messageId: number): ConversationMessage[] | null {
  const m = db.select().from(messages).where(eq(messages.id, messageId)).get();
  if (!m) return null;
  const rows = db.select().from(messages).where(conversation(m)).orderBy(desc(messages.id)).limit(100).all().reverse();
  const replies = inChunks(rows.map((r) => r.id), (part) => db.select().from(messageReplies).where(inArray(messageReplies.messageId, part)).orderBy(asc(messageReplies.id)).all());
  return rows.map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt.toISOString(), topic: r.topic, replies: replies.filter((x) => x.messageId === r.id).map(replyOf) }));
}

/** Aynı kişinin spam olmayan mesajları; spam mesaj yalnızca kendisidir. */
const conversation = (m: { id: number; email: string; spam: boolean }) => (m.spam ? eq(messages.id, m.id) : and(eq(messages.email, m.email), eq(messages.spam, false)));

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
  const first = [
    db.select({ at: min(comments.createdAt) }).from(comments).where(and(visitorComment, eq(comments.email, email))).get()?.at,
    db.select({ at: min(messages.createdAt) }).from(messages).where(eq(messages.email, email)).get()?.at,
  ].flatMap((d) => (d ? [d.getTime()] : []));
  const recent = [...commentRows(eq(comments.email, email), 10), ...messageRows(eq(messages.email, email), 10)].sort(byDate);
  return {
    email,
    comments: { approved: byStatus.get('approved') ?? 0, pending: byStatus.get('pending') ?? 0, spam: byStatus.get('spam') ?? 0 },
    messages: msgs,
    trusted: (byStatus.get('approved') ?? 0) > 0,
    subscriber: sub ? (sub.confirmedAt ? 'confirmed' : 'pending') : null,
    firstAt: first.length ? new Date(Math.min(...first)).toISOString() : null,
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
    comments: cs.map((c) => ({ id: c.id, name: c.name, body: c.body, locale: c.locale, status: c.status, createdAt: c.createdAt.toISOString(), postId: c.postId, note: c.note })),
    messages: ms.map((m) => ({ id: m.id, name: m.name, body: m.body, topic: m.topic, locale: m.locale, note: m.note, createdAt: m.createdAt.toISOString(), replies: replies.filter((r) => r.messageId === m.id).map((r) => ({ body: r.body, createdAt: r.createdAt.toISOString() })) })),
    subscription: sub ? { locale: sub.locale, createdAt: sub.createdAt.toISOString(), confirmedAt: sub.confirmedAt?.toISOString() ?? null, stoppedAt: sub.stoppedAt?.toISOString() ?? null, source: sub.source, frequency: sub.frequency, categories: sub.categories } : null,
  };
}

/** KVKK silme talebi: bir e-postaya ait yorumlar (yanıtlarıyla), mesajlar ve abonelik silinir. */
export function forgetPerson(raw: string) {
  const email = norm(raw);
  if (!email.includes('@')) throw new InboxError(pt('Enter an email address.'));
  const c = db.delete(comments).where(and(visitorComment, eq(comments.email, email))).returning({ id: comments.id }).all().length;
  const m = db.delete(messages).where(eq(messages.email, email)).returning({ id: messages.id }).all().length;
  // Adresin geri döndürülemeyen özeti kalır: eski bir liste içe aktarılırsa kişi yeniden eklenmesin.
  const s = unsubscribeEmail(email);
  audit('kisi-sil', pt('{email}: {c} {c|comment|comments}, {m} {m|message|messages}, subscription: {s}', { email, c, m, s: s ? pt('yes') : pt('no') }));
  return { comments: c, messages: m, subscriber: s };
}

// --- Hazır yanıtlar ---

/** `locale`: yanıtın dili; boşsa her dilde önerilir. */
export interface ReplyTemplate { id: string; title: string; body: string; locale?: string }
const MAX_TEMPLATES = 30;

export function replyTemplates(): ReplyTemplate[] {
  try {
    const v = JSON.parse(getSettings().inboxTemplates || '[]');
    return Array.isArray(v) ? v.filter((x): x is ReplyTemplate => typeof x?.id === 'string' && typeof x.title === 'string' && typeof x.body === 'string') : [];
  } catch {
    return [];
  }
}

export function saveReplyTemplate(input: { id?: unknown; title?: unknown; body?: unknown; locale?: unknown }): ReplyTemplate {
  const title = String(input.title ?? '').trim().slice(0, 80);
  const body = String(input.body ?? '').trim().slice(0, 4000);
  if (!title || body.length < 2) throw new InboxError(pt('Write a name and the text of the reply.'));
  const list = replyTemplates();
  const id = typeof input.id === 'string' && list.some((x) => x.id === input.id) ? input.id : Math.random().toString(36).slice(2, 10);
  const locale = String(input.locale ?? '').trim().slice(0, 20);
  const item: ReplyTemplate = { id, title, body, ...(locale ? { locale } : {}) };
  const next = list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? item : x)) : [...list, item];
  if (next.length > MAX_TEMPLATES) throw new InboxError(pt('You can keep at most {n} saved replies.', { n: MAX_TEMPLATES }));
  setSetting('inboxTemplates', JSON.stringify(next));
  return item;
}

export const deleteReplyTemplate = (id: string) => setSetting('inboxTemplates', JSON.stringify(replyTemplates().filter((x) => x.id !== id)));

// --- İşlemler ---

export class InboxError extends UserError {}
export const INBOX_ACTIONS = [
  'approve', 'pending', 'spam', 'delete', 'read', 'unread', 'reply', 'retry', 'block', 'unblock', 'empty-spam', 'seen', 'edit', 'close', 'reopen', 'snooze', 'unsnooze', 'star', 'unstar', 'note',
] as const;
export type InboxAction = (typeof INBOX_ACTIONS)[number];
/** Seçilen birden çok öğeye uygulanabilenler. */
export const BULK_ACTIONS: InboxAction[] = ['approve', 'pending', 'spam', 'delete', 'read', 'unread', 'seen', 'close', 'reopen', 'snooze', 'unsnooze', 'star', 'unstar'];

export interface ActOptions {
  /** Yanıt metni (reply), yeni metin (edit) ya da not (note). */
  text?: string;
  /** Yoruma yanıt: yorumcuya e-postayla da haber verilsin (e-postası varsa). */
  email?: boolean;
  /** Ertelemenin bittiği an (snooze). */
  until?: string;
  /** Yeniden gönderilecek yanıt (retry). */
  replyId?: number;
}

const YEAR = 366 * 86_400_000;
function snoozeEnd(raw: string | undefined) {
  const at = new Date(raw ?? '');
  if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now() || at.getTime() > Date.now() + YEAR) throw new InboxError(pt('Choose a time in the future, within a year.'));
  return at;
}
const noteOf = (text: string | undefined) => (text ?? '').trim().slice(0, 1000) || null;

/** Bir öğe üzerinde işlem. Yanıt: yoruma yazar olarak yorumla, mesaja e-postayla. */
export async function actOnInbox(type: InboxItem['type'], id: number, action: InboxAction, opts: ActOptions = {}): Promise<{ reply?: MessageReply } | void> {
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
  db.update(comments).set({ status: 'spam', spamReason: 'blocked', spamAt: new Date() }).where(and(eq(comments.ipHash, ipHash), eq(comments.status, 'pending'))).run();
  db.update(messages).set({ spam: true, spamReason: 'blocked', spamAt: new Date() }).where(and(eq(messages.ipHash, ipHash), eq(messages.read, false), eq(messages.spam, false))).run();
}

async function actOnComment(id: number, action: InboxAction, opts: ActOptions): Promise<{ reply?: MessageReply } | void> {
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
    const spam = action === 'spam' ? (c.status === 'spam' ? { spamReason: c.spamReason, spamAt: c.spamAt } : { spamReason: 'manual', spamAt: new Date() }) : { spamReason: null, spamAt: null };
    db.update(comments).set({ status, seen: true, ...spam }).where(eq(comments.id, id)).run();
    if (action === 'approve') notifyApproved(id);
    return;
  }
  const set = (v: Partial<typeof comments.$inferInsert>) => void db.update(comments).set(v).where(eq(comments.id, id)).run();
  if (action === 'close') return set({ needsReply: false, seen: true, snoozedUntil: null });
  if (action === 'reopen') return set({ needsReply: true });
  if (action === 'snooze') return set({ snoozedUntil: snoozeEnd(opts.until) });
  if (action === 'unsnooze') return set({ snoozedUntil: null });
  if (action === 'star' || action === 'unstar') return set({ starred: action === 'star' });
  if (action === 'note') return set({ note: noteOf(opts.text) });
  if (action === 'edit') {
    const body = (opts.text ?? '').trim().slice(0, 4000);
    if (body.length < 2) throw new InboxError(pt('The comment cannot be empty.'));
    if (body !== c.body) db.update(comments).set({ body, editedAt: new Date() }).where(eq(comments.id, id)).run();
    return;
  }
  if (action === 'reply') {
    const body = (opts.text ?? '').trim().slice(0, 4000);
    if (body.length < 2) throw new InboxError(pt('Write a reply.'));
    const mail = Boolean(opts.email && c.email && commentPage(c));
    // Yanıt, yanıtlanan yorumun altında yazar rozetiyle görünür; yanıtlanan yorum da onaylanır. Yanıt e-postayla da
    // gidiyorsa ayrıca "yorumunuz yayımlandı" denmez.
    db.update(comments).set({ status: 'approved', seen: true, spamReason: null, spamAt: null, snoozedUntil: null, ...(mail ? { notify: false } : {}) }).where(eq(comments.id, id)).run();
    if (c.status !== 'approved' && !mail) notifyApproved(id);
    const mailStatus = mail ? (emailReady() ? ('sending' as const) : ('failed' as const)) : null;
    const reply = db.insert(comments).values({ postId: c.postId, parentId: c.parentId ?? c.id, name: siteName(), body, locale: c.locale, status: 'approved', isAuthor: true, mailStatus }).returning({ id: comments.id, createdAt: comments.createdAt }).get();
    answerThread(c.parentId ?? c.id);
    if (mailStatus === 'sending') queueMail({ mail: 'comment-reply', id: reply.id, to: c.id });
    return { reply: { id: reply.id, body, createdAt: reply.createdAt.toISOString(), status: mailStatus ?? 'sent', error: null } };
  }
  if (action === 'retry') {
    // `id` yanıtlanan yorumdur; yanıt aynı konuşmada olmalıdır.
    const reply = db.select().from(comments).where(and(eq(comments.id, opts.replyId ?? 0), eq(comments.isAuthor, true), eq(comments.parentId, c.parentId ?? c.id))).get();
    if (!reply || !c.email || reply.mailStatus !== 'failed') throw new InboxError(pt('This reply cannot be sent again.'));
    if (!emailReady()) throw new InboxError(MAIL_OFF());
    db.update(comments).set({ mailStatus: 'sending' }).where(eq(comments.id, reply.id)).run();
    return queueMail({ mail: 'comment-reply', id: reply.id, to: c.id });
  }
  throw new InboxError(pt('This action does not apply to comments.'));
}

const MAIL_OFF = () => pt('Email is not set up, so replies cannot be sent. Set it up under System → Integrations.');

async function actOnMessage(id: number, action: InboxAction, opts: ActOptions): Promise<{ reply?: MessageReply } | void> {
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
  if (action === 'read' || action === 'unread') return void db.update(messages).set({ read: action === 'read', spam: false, spamReason: null, spamAt: null }).where(eq(messages.id, id)).run();
  if (action === 'spam') return void db.update(messages).set({ spam: true, spamReason: m.spam ? m.spamReason : 'manual', spamAt: m.spam ? m.spamAt : new Date() }).where(eq(messages.id, id)).run();
  if (action === 'close' || action === 'reopen') return void db.update(messages).set({ closed: action === 'close', read: true, ...(action === 'close' ? { snoozedUntil: null } : {}) }).where(eq(messages.id, id)).run();
  // Erteleme, yıldız ve not mesajın değil yazışmanındır.
  const all = (v: Partial<typeof messages.$inferInsert>) => void db.update(messages).set(v).where(conversation(m)).run();
  if (action === 'snooze') return all({ snoozedUntil: snoozeEnd(opts.until) });
  if (action === 'unsnooze') return all({ snoozedUntil: null });
  if (action === 'unstar') return all({ starred: false });
  if (action === 'star') return void db.update(messages).set({ starred: true }).where(eq(messages.id, id)).run();
  if (action === 'note') {
    all({ note: null });
    return void db.update(messages).set({ note: noteOf(opts.text) }).where(eq(messages.id, id)).run();
  }
  if (action === 'reply') {
    const body = (opts.text ?? '').trim().slice(0, 10_000);
    if (body.length < 2) throw new InboxError(pt('Write a reply.'));
    if (!emailReady()) throw new InboxError(MAIL_OFF());
    const now = new Date();
    const reply = db.insert(messageReplies).values({ messageId: id, body, status: 'sending', createdAt: now }).returning().get();
    db.update(messages).set({ read: true, spam: false, spamReason: null, spamAt: null, repliedAt: now }).where(eq(messages.id, id)).run();
    // Tek yanıt yazışmanın tamamını yanıtlar: kişinin açık kalan öteki mesajları da yanıtlanmış sayılır.
    const talk = conversation({ ...m, spam: false });
    db.update(messages).set({ read: true, repliedAt: now }).where(and(talk, unansweredMessage)).run();
    db.update(messages).set({ snoozedUntil: null }).where(talk).run();
    queueMail({ mail: 'message-reply', id: reply.id });
    return { reply: replyOf(reply) };
  }
  if (action === 'retry') {
    const reply = db.select({ r: messageReplies }).from(messageReplies).innerJoin(messages, eq(messages.id, messageReplies.messageId)).where(and(eq(messageReplies.id, opts.replyId ?? 0), conversation(m))).get()?.r;
    if (!reply || reply.status === 'sent') throw new InboxError(pt('This reply cannot be sent again.'));
    if (!emailReady()) throw new InboxError(MAIL_OFF());
    db.update(messageReplies).set({ status: 'sending', error: null }).where(eq(messageReplies.id, reply.id)).run();
    db.update(messages).set({ repliedAt: new Date() }).where(eq(messages.id, reply.messageId)).run();
    return queueMail({ mail: 'message-reply', id: reply.id });
  }
  throw new InboxError(pt('This action does not apply to messages.'));
}

/** Birden çok öğeye aynı işlem; uygulanamayanlar atlanır. Kaç öğenin değiştiği döner. */
export async function actOnMany(items: { type: InboxItem['type']; id: number }[], action: InboxAction, opts: ActOptions = {}) {
  if (!BULK_ACTIONS.includes(action)) throw new InboxError(pt('This action cannot be applied to several items.'));
  if (action === 'snooze') snoozeEnd(opts.until);
  let done = 0;
  for (const i of items.slice(0, 500)) {
    // Yoruma uymayan (okundu) ya da mesaja uymayan (onayla) işlem o öğeyi atlar.
    if (i.type === 'comment' && ['read', 'unread'].includes(action)) continue;
    if (i.type === 'message' && ['approve', 'pending', 'seen'].includes(action)) continue;
    try {
      await actOnInbox(i.type, i.id, action, opts);
      done++;
    } catch (err) {
      if (!(err instanceof InboxError)) throw err;
    }
  }
  return done;
}
