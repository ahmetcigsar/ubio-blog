// Ziyaretçi formları: yorum ve iletişim mesajı.
import { pt } from '../pt';
import { adm } from '../admin-path';
import type { APIContext } from 'astro';
import { and, eq } from 'drizzle-orm';
import { commentsAt, type CommentTarget } from './content';
import { listTitle } from './lists';
import { db, schema } from '../../db';
import { defaultLocale, fallbacks, isLocale, path, t } from '../i18n';
import type { Locale } from '../locale';
import { env } from './env';
import { sendEmail } from './email';
import { emit, queuePush } from './outbox';
import { hashIp, limitIp, verifyTurnstile } from './security';
import { mustHold, spamReason } from './spam';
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
  const form = await ctx.request.formData();
  const name = clean(form.get('name'), 60);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 4000);
  const wantsNotice = form.get('notify') === 'on';
  const values = { name, email, body, notify: wantsNotice ? 'on' : '', parent: clean(form.get('parent'), 12) };
  const blocked = await guard(ctx, form, 'yorum');
  if (blocked) return { result: blocked, values };
  const bad = failed({ name: name.length < 2, email: Boolean(email) && !EMAIL.test(email), body: body.length < 2 });
  if (bad.length) return { result: 'invalid', values, fields: bad };

  // Yanıt: yalnızca bu yazının ya da listenin yayımlanmış bir yorumuna; yanıta yanıt, asıl yorumun altına düşer (tek düzey).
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
  db.insert(schema.comments)
    .values({
      ...at,
      parentId,
      name,
      email: email || null,
      body,
      locale: ctx.locals.locale,
      status: isAuthor || trusted ? 'approved' : spam ? 'spam' : 'pending',
      spamReason: spam,
      // Beklemeden yayımlanan yorum, yönetici görene kadar gelen kutusunda açık kalır.
      seen: !trusted,
      isAuthor,
      // Hemen yayımlanan yorum için "yayımlanınca haber ver" e-postası gereksizdir.
      notify: !isAuthor && !trusted && wantsNotice && Boolean(email),
      ipHash,
    })
    .run();
  if (!isAuthor && !spam) queuePush({ title: trusted ? pt('New comment (published): {title}', { title: page.title }) : pt('New comment: {title}', { title: page.title }), body: `${name}: ${body}`, url: adm('/inbox?status=open') });
  if (!isAuthor && !spam) emit('comment.created', { name, body, status: trusted ? 'approved' : 'pending', ...('postId' in at ? { post: { id: at.postId, ...page } } : { list: { id: at.listId, ...page } }) });
  if (!isAuthor && !spam && rules.notifyComments) {
    notify(
      `${trusted ? pt('New comment (published)') : pt('New comment')}: ${page.title}`,
      pt('{name} commented on “{title}”:\n{url}\n\n{body}\n\n{v5}: {siteUrl}{v7}', { name, title: page.title, url: page.url, body, v5: trusted ? pt('Published without waiting because the commenter was approved before. To manage it') : pt('To approve it'), siteUrl: env.siteUrl, v7: adm('/inbox') }),
    );
  }
  return { result: 'ok', values: {} };
}

/** Yorumun yazıldığı sayfa, yorumun dilinde; o dil sonradan kapatıldıysa yazının açık bir dildeki çevirisi. */
export function commentPage(c: typeof schema.comments.$inferSelect): { locale: Locale; title: string; url: string } | null {
  const { lists, postTranslations } = schema;
  const trs = c.postId ? db.select().from(postTranslations).where(eq(postTranslations.postId, c.postId)).all() : [];
  const list = c.listId ? db.select().from(lists).where(eq(lists.id, c.listId)).get() : undefined;
  const open = isLocale(c.locale) ? [c.locale] : fallbacks(c.locale).filter(isLocale);
  const tr = list
    ? { locale: open[0] ?? defaultLocale(), title: listTitle(list, open[0] ?? defaultLocale()), slug: list.slug }
    : open.map((l) => trs.find((x) => x.locale === l)).find(Boolean);
  if (!tr || !isLocale(tr.locale)) return null;
  return { locale: tr.locale, title: tr.title, url: `${env.siteUrl}${path(tr.locale, list ? 'lists' : 'posts', tr.slug)}#yorum-${c.id}` };
}

/** Yorum onaylanınca, isteyen yorumcuya bir kez haber verilir. */
export async function notifyApproved(commentId: number) {
  const c = db.select().from(schema.comments).where(eq(schema.comments.id, commentId)).get();
  if (!c?.notify || !c.email) return;
  db.update(schema.comments).set({ notify: false }).where(eq(schema.comments.id, c.id)).run();
  const page = commentPage(c);
  if (!page) return;
  const m = t(page.locale).mail;
  await sendEmail({ to: c.email, subject: m.commentLiveSubject({ title: page.title }), text: m.commentLiveText({ name: c.name, title: page.title, url: page.url }) }).catch((err) =>
    console.error('[email] comment notification could not be sent:', err),
  );
}

export async function submitMessage(ctx: Ctx): Promise<FormOutcome> {
  const form = await ctx.request.formData();
  const name = clean(form.get('name'), 80);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 6000);
  const values = { name, email, body };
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
  db.insert(schema.messages).values({ name, email, body, ipHash, spam: Boolean(spam), spamReason: spam }).run();
  if (spam) return { result: 'ok', values: {} };
  emit('message.created', { name, body });
  queuePush({ title: pt('Contact form: {name}', { name }), body, url: adm('/inbox?status=messages') });
  if (rules.notifyMessages) notify(pt('Contact form: {name}', { name }), pt('{name} <{email}> wrote:\n\n{body}\n\n{siteUrl}{v5}', { name, email, body, siteUrl: env.siteUrl, v5: adm('/inbox?status=messages') }), email);
  return { result: 'ok', values: {} };
}
