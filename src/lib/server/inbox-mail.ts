// Gelen kutusunun e-postaları: yayımlanan yorumun ve yazarın yanıtının haberi, mesaja verilen yanıt, günlük özet.
// Hepsi giden kuyruğundan (outbox, tür `email`) gider: kuyrukta yalnızca kimlikler durur, metin gönderim anında
// yazılır. Böylece bu arada geri alınan onay, silinen yanıt ya da silinen kişi için e-posta gitmez; ulaşılamayan
// sunucu artan aralıklarla yeniden denenir.
import { and, asc, eq, gt, lte, ne } from 'drizzle-orm';
import { adm } from '../admin-path';
import { db, schema } from '../../db';
import { defaultLocale, fallbacks, isLocale, path, t } from '../i18n';
import type { Locale } from '../locale';
import { pt } from '../pt';
import { siteName } from './content';
import { sendEmail } from './email';
import { env } from './env';
import { commentRules } from './site-settings';

const { comments, messages, messageReplies, postTranslations } = schema;

export type InboxMail =
  | { mail: 'comment-live' | 'message-reply'; id: number }
  /** `id` yazarın yanıtı, `to` yanıtlanan yorum. */
  | { mail: 'comment-reply'; id: number; to: number }
  /** Günlük özet: iki an (ms) arasında gelenler. */
  | { mail: 'digest'; since: number; until: number };

/** Yorumun yazıldığı sayfa, yorumun dilinde; o dil sonradan kapatıldıysa yazının açık bir dildeki çevirisi. */
export function commentPage(c: Pick<typeof comments.$inferSelect, 'id' | 'postId' | 'locale'>): { locale: Locale; title: string; url: string } | null {
  const trs = c.postId ? db.select().from(postTranslations).where(eq(postTranslations.postId, c.postId)).all() : [];
  const open = isLocale(c.locale) ? [c.locale] : fallbacks(c.locale).filter(isLocale);
  const tr = open.map((l) => trs.find((x) => x.locale === l)).find(Boolean);
  if (!tr || !isLocale(tr.locale)) return null;
  return { locale: tr.locale, title: tr.title, url: `${env.siteUrl}${path(tr.locale, 'posts', tr.slug)}#yorum-${c.id}` };
}

/** Yorum yayımlandı: isteyen yorumcuya bir kez. Onay bu arada geri alındıysa gitmez, istek kayıtlı kalır. */
async function commentLive(id: number) {
  const c = db.select().from(comments).where(eq(comments.id, id)).get();
  if (!c?.notify || !c.email || c.status !== 'approved') return;
  const page = commentPage(c);
  if (page) {
    const m = t(page.locale).mail;
    await sendEmail({ to: c.email, subject: m.commentLiveSubject({ title: page.title }), text: m.commentLiveText({ name: c.name, title: page.title, url: page.url }) });
  }
  db.update(comments).set({ notify: false }).where(eq(comments.id, id)).run();
}

/** Yazarın yanıtı (`id`), yanıtlanan yorumcuya (`toId`). */
async function commentReply(id: number, toId: number) {
  const reply = db.select().from(comments).where(eq(comments.id, id)).get();
  const c = db.select().from(comments).where(eq(comments.id, toId)).get();
  if (!reply || !c?.email) return;
  const page = commentPage(c);
  if (!page) return;
  const m = t(page.locale).mail;
  await sendEmail({
    to: c.email,
    subject: m.commentReplySubject({ site: siteName(), title: page.title }),
    text: m.commentReplyText({ name: c.name, site: siteName(), title: page.title, reply: reply.body, url: page.url.replace(/#yorum-\d+$/, `#yorum-${id}`) }),
    replyTo: env.adminEmail || undefined,
  });
  db.update(comments).set({ mailStatus: 'sent' }).where(eq(comments.id, id)).run();
}

/** Mesajın yanıtı, mesajın yazıldığı dildeki konu satırıyla. */
async function messageReply(id: number) {
  const row = db.select({ r: messageReplies, m: messages }).from(messageReplies).innerJoin(messages, eq(messages.id, messageReplies.messageId)).where(eq(messageReplies.id, id)).get();
  if (!row || row.r.status === 'sent') return;
  const { r, m } = row;
  const d = t(m.locale && isLocale(m.locale) ? m.locale : defaultLocale()).mail;
  await sendEmail({
    to: m.email,
    subject: d.messageReplySubject({ site: siteName() }),
    text: `${r.body}\n\n${d.messageReplyQuote({ name: m.name })}\n${m.body.split('\n').map((l) => `> ${l}`).join('\n')}`,
    replyTo: env.adminEmail || undefined,
  });
  db.update(messageReplies).set({ status: 'sent', error: null }).where(eq(messageReplies.id, id)).run();
}

/** İki an arasında gelen yorum ve mesajlar (spam hariç); e-postası kapatılan tür özete girmez. */
export function digestItems(since: number, until: number) {
  const rules = commentRules();
  const between = (c: typeof comments.createdAt | typeof messages.createdAt) => and(gt(c, new Date(since)), lte(c, new Date(until)));
  const cs = rules.notifyComments
    ? db.select().from(comments).where(and(eq(comments.isAuthor, false), ne(comments.status, 'spam'), between(comments.createdAt))).orderBy(asc(comments.createdAt)).all()
    : [];
  const ms = rules.notifyMessages ? db.select().from(messages).where(and(eq(messages.spam, false), between(messages.createdAt))).orderBy(asc(messages.createdAt)).all() : [];
  return { comments: cs, messages: ms, total: cs.length + ms.length };
}

const MAX_LINES = 40;
const short = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 160 ? `${one.slice(0, 160).trimEnd()}…` : one;
};

async function digest(since: number, until: number) {
  if (!env.adminEmail) return;
  const { comments: cs, messages: ms, total } = digestItems(since, until);
  if (!total) return;
  const link = (key: string) => `${env.siteUrl}${adm(`/inbox?selected=${key}`)}`;
  const lines = [
    ...ms.map((m) => ({ at: m.createdAt, text: `${m.topic ? pt('Message · {topic}', { topic: m.topic }) : pt('Message')} · ${m.name}\n${short(m.body)}\n${link(`mesaj-${m.id}`)}` })),
    ...cs.map((c) => {
      const title = commentPage(c)?.title;
      return { at: c.createdAt, text: `${title ? pt('Comment · {title}', { title }) : pt('Comment')} · ${c.name}\n${short(c.body)}\n${link(`yorum-${c.id}`)}` };
    }),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const rest = lines.length - MAX_LINES;
  await sendEmail({
    to: env.adminEmail,
    subject: pt('Inbox: {n} new {n|item|items}', { n: total }),
    text: [...lines.slice(0, MAX_LINES).map((l) => l.text), ...(rest > 0 ? [pt('and {n} more', { n: rest })] : []), `${pt('Inbox')}: ${env.siteUrl}${adm('/inbox')}`].join('\n\n'),
  });
}

/** Kuyruktan çağrılır; hata fırlatırsa kuyruk yeniden dener. */
export async function sendInboxMail(p: Record<string, unknown>) {
  const id = Number(p.id);
  if (p.mail === 'comment-live') return commentLive(id);
  if (p.mail === 'comment-reply') return commentReply(id, Number(p.to));
  if (p.mail === 'message-reply') return messageReply(id);
  if (p.mail === 'digest') return digest(Number(p.since), Number(p.until));
}

/** Deneme başarısız oldu. `final`: artık denenmeyecek; yanıtın durumu değişir ve mesaj yeniden yapılacaklara düşer. */
export function inboxMailFailed(p: Record<string, unknown>, error: string, final: boolean) {
  const id = Number(p.id);
  if (p.mail === 'comment-reply' && final) db.update(comments).set({ mailStatus: 'failed' }).where(eq(comments.id, id)).run();
  if (p.mail === 'message-reply') {
    const r = db.update(messageReplies).set(final ? { status: 'failed', error } : { error }).where(eq(messageReplies.id, id)).returning({ messageId: messageReplies.messageId }).get();
    if (r && final) db.update(messages).set({ repliedAt: null, closed: false }).where(eq(messages.id, r.messageId)).run();
  }
}
