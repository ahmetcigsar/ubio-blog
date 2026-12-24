// Ziyaretçi formları: yorum ve iletişim mesajı.
import { pt } from '../pt';
import { adm } from '../admin-path';
import type { APIContext } from 'astro';
import type { Locale } from '../i18n';
import { and, eq, or } from 'drizzle-orm';
import { commentsAt, type CommentTarget } from './content';
import { db, schema } from '../../db';
import { env } from './env';
import { sendEmail } from './email';
import { contactTopics } from './contact-topics';
import { addDraftNote, type NoteTarget } from './draft-notes';
import { emit, queueMail, queuePush } from './outbox';
import { hashIp, limitIp, postedForm, verifyTurnstile } from './security';
import { asksSomething, mustHold, spamReason } from './spam';
import { commentRules } from './site-settings';

export type FormResult = 'ok' | 'invalid' | 'limited' | 'bot' | null;
/** Hata durumunda formun yeniden doldurulması için ziyaretçinin yazdıkları. */
export type FormValues = Record<string, string>;
/** `fields`: 'invalid' sonucunda kuralı karşılamayan alanların adları (form bunları işaretler). */
export type FormOutcome = { result: FormResult; values: FormValues; fields?: string[] };
const failed = (checks: Record<string, boolean>) => Object.keys(checks).filter((k) => checks[k]);
type Ctx = Pick<APIContext, 'request' | 'locals'>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v: FormDataEntryValue | null, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function notify(subject: string, text: string, replyTo?: string) {
  if (!env.adminEmail) return;
  sendEmail({ to: env.adminEmail, subject, text, replyTo }).catch((err) => console.error('[email] notification could not be sent:', err));
}

async function guard(ctx: Ctx, form: FormData, bucket: string): Promise<FormResult> {
  // Görünmez alan: insanlar doldurmaz, botlar doldurur. Bot başarılı sansın.
  if (clean(form.get('website'), 200)) return 'ok';
  if (!limitIp(bucket, ctx.locals.ip, 5, 10 * 60_000)) return 'limited';
  if (!ctx.locals.admin && !(await verifyTurnstile(form.get('cf-turnstile-response'), ctx.locals.ip))) return 'bot';
  return null;
}

export async function submitComment(ctx: Ctx, at: CommentTarget, page: { title: string; url: string }): Promise<FormOutcome> {
  const form = await postedForm(ctx.request);
  const name = clean(form.get('name'), 60);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 4000);
  const wantsNotice = form.get('notify') === 'on';
  const values = { name, email, body, notify: wantsNotice ? 'on' : '', parent: clean(form.get('parent'), 12) };
  const blocked = await guard(ctx, form, 'yorum');
  if (blocked) return { result: blocked, values };
  const bad = failed({ name: name.length < 2, email: Boolean(email) && !EMAIL.test(email), body: body.length < 2 });
  if (bad.length) return { result: 'invalid', values, fields: bad };

  // Yanıt: yalnızca bu yazının yayımlanmış bir yorumuna; yanıta yanıt, asıl yorumun altına düşer (tek düzey).
  const parentRaw = Number(form.get('parent'));
  const parent = Number.isInteger(parentRaw) && parentRaw > 0
    ? db.select().from(schema.comments).where(and(eq(schema.comments.id, parentRaw), commentsAt(at), eq(schema.comments.status, 'approved'))).get()
    : undefined;
  const parentId = parent ? (parent.parentId ?? parent.id) : null;

  const isAuthor = ctx.locals.admin;
  const ipHash = hashIp(ctx.locals.ip);
  // Spam sayılan yorum silinmez, onaya da düşmez: Spam süzgecinde durur ve bildirim e-postası gitmez.
  // Ziyaretçiye her durumda aynı yanıt verilir.
  const text = `${name} ${email} ${body}`;
  const spam = isAuthor ? null : spamReason(text, ipHash);
  // Güvenilen yorumcu: aynı e-postayla daha önce yorumu onaylanmış biri. Bağlantı ya da bekletilecek kelime
  // içeren yorumu yine onaya düşer (WordPress'teki "daha önce onaylanmış yorumu olsun" kuralı).
  const rules = commentRules();
  const trusted =
    !isAuthor && !spam && rules.trustApproved && Boolean(email) && !mustHold(text) &&
    Boolean(db.select({ id: schema.comments.id }).from(schema.comments).where(and(eq(schema.comments.email, email), eq(schema.comments.status, 'approved'), eq(schema.comments.isAuthor, false))).get());
  const { id } = db.insert(schema.comments)
    .values({
      ...at,
      parentId,
      name,
      email: email || null,
      body,
      locale: ctx.locals.locale,
      status: isAuthor || trusted ? 'approved' : spam ? 'spam' : 'pending',
      spamReason: spam,
      spamAt: spam ? new Date() : null,
      // Soru soran yorum, onaylandıktan sonra da yanıtlanana kadar yapılacaklarda kalır.
      needsReply: !isAuthor && asksSomething(body),
      // Beklemeden yayımlanan yorum, yönetici görene kadar gelen kutusunda açık kalır.
      seen: !trusted,
      isAuthor,
      // Hemen yayımlanan yorum için "yayımlanınca haber ver" e-postası gereksizdir.
      notify: !isAuthor && !trusted && wantsNotice && Boolean(email),
      ipHash,
    })
    .returning({ id: schema.comments.id })
    .get();
  // Yazar siteden yanıtladı: konuşmada yanıt bekleyen yorum kalmaz.
  if (isAuthor && parentId) answerThread(parentId);
  const link = adm(`/inbox?selected=yorum-${id}`);
  if (!isAuthor && !spam) queuePush({ title: trusted ? pt('New comment (published): {title}', { title: page.title }) : pt('New comment: {title}', { title: page.title }), body: `${name}: ${body}`, url: link, tag: `yorum-${id}` });
  if (!isAuthor && !spam) emit('comment.created', { name, body, status: trusted ? 'approved' : 'pending', post: { id: at.postId, ...page } });
  if (!isAuthor && !spam && rules.notifyComments && !rules.digest) {
    notify(
      `${trusted ? pt('New comment (published)') : pt('New comment')}: ${page.title}`,
      pt('{name} commented on “{title}”:\n{url}\n\n{body}\n\n{v5}: {siteUrl}{v7}', { name, title: page.title, url: page.url, body, v5: trusted ? pt('Published without waiting because the commenter was approved before. To manage it') : pt('To approve it'), siteUrl: env.siteUrl, v7: link }),
    );
  }
  return { result: 'ok', values: {} };
}

/** Konuşmadaki (asıl yorum ve altındakiler) yorumlar yanıtlanmış sayılır. */
export const answerThread = (rootId: number) =>
  void db.update(schema.comments).set({ needsReply: false }).where(or(eq(schema.comments.id, rootId), eq(schema.comments.parentId, rootId))).run();

/** "Yorumunuz yayımlandı" e-postasından önceki bekleme: panelde "Geri al" denirse hiç gitmez. */
const LIVE_MAIL_DELAY_MS = 60_000;

/** Yorum onaylanınca, isteyen yorumcuya bir kez haber verilir. */
export function notifyApproved(commentId: number) {
  const c = db.select().from(schema.comments).where(eq(schema.comments.id, commentId)).get();
  if (c?.notify && c.email) queueMail({ mail: 'comment-live', id: c.id }, LIVE_MAIL_DELAY_MS);
}

export async function submitMessage(ctx: Ctx): Promise<FormOutcome> {
  const form = await postedForm(ctx.request);
  const name = clean(form.get('name'), 80);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 6000);
  const topicRaw = clean(form.get('topic'), 60);
  const values = { name, email, body, topic: topicRaw };
  const rules = commentRules();
  // Form kapalıyken gelen gönderim (eski sekme, bot) kaydedilmez.
  if (!rules.contactForm) return { result: 'invalid', values };
  const blocked = await guard(ctx, form, 'mesaj');
  if (blocked) return { result: blocked, values };
  const bad = failed({ name: name.length < 2, email: !EMAIL.test(email), body: body.length < 5 });
  if (bad.length) return { result: 'invalid', values, fields: bad };

  // Yorumlardaki gibi: yasaklı kelime, engellenen kaynak ya da çok bağlantı içeren mesaj Spam süzgecine düşer ve bildirim göndermez.
  const ipHash = hashIp(ctx.locals.ip);
  const spam = spamReason(`${name} ${email} ${body}`, ipHash);
  const { locale } = ctx.locals;
  // Yalnızca tanımlı konular kaydedilir.
  const topic = contactTopics(locale).find((x) => x.value === topicRaw)?.value ?? null;
  const { id } = db.insert(schema.messages).values({ name, email, body, locale, topic, ipHash, spam: Boolean(spam), spamReason: spam, spamAt: spam ? new Date() : null }).returning({ id: schema.messages.id }).get();
  if (spam) return { result: 'ok', values: {} };
  emit('message.created', { name, body, topic, locale });
  const link = adm(`/inbox?selected=mesaj-${id}`);
  const title = [pt('Contact form: {name}', { name }), topic].filter(Boolean).join(' · ');
  queuePush({ title, body, url: link, tag: `mesaj-${id}` });
  if (rules.notifyMessages && !rules.digest) notify(title, pt('{name} <{email}> wrote:\n\n{body}\n\n{siteUrl}{v5}', { name, email, body, siteUrl: env.siteUrl, v5: link }), email);
  return { result: 'ok', values: {} };
}

/** Gizli önizleme bağlantısından bırakılan not. Bağlantının belirteci sayfada doğrulanmıştır (bkz. pages/posts/[slug]). */
export async function submitDraftNote(ctx: Ctx, at: NoteTarget, draft: { title: string; locale: Locale }): Promise<FormOutcome> {
  const form = await postedForm(ctx.request);
  const values = { name: clean(form.get('name'), 60), body: clean(form.get('body'), 2000), quote: clean(form.get('quote'), 500).replace(/\s+/g, ' ') };
  if (clean(form.get('website'), 200)) return { result: 'ok', values: {} };
  if (!limitIp('taslak-notu', ctx.locals.ip, 30, 10 * 60_000)) return { result: 'limited', values };
  const bad = failed({ name: !values.name, body: values.body.length < 2 });
  if (bad.length) return { result: 'invalid', values, fields: bad };
  if (!addDraftNote(at, { locale: draft.locale, name: values.name, body: values.body, quote: values.quote || null })) return { result: 'limited', values };
  const link = adm('postId' in at ? `/posts/${at.postId}` : `/pages/${at.pageId}`);
  const title = pt('New note on the draft: {title}', { title: draft.title || pt('Untitled') });
  if (!ctx.locals.admin) {
    queuePush({ title, body: `${values.name}: ${values.body}`, url: link, tag: `taslak-notu-${'postId' in at ? at.postId : `s${at.pageId}`}` });
    const rules = commentRules();
    if (rules.notifyComments && !rules.digest) notify(title, `${values.name}:\n${values.quote ? `\n“${values.quote}”\n` : ''}\n${values.body}\n\n${env.siteUrl}${link}`);
  }
  return { result: 'ok', values: {} };
}
