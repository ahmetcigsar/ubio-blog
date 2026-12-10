// Ziyaretçi formları: yorum ve iletişim mesajı.
import type { APIContext } from 'astro';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path } from '../i18n';
import { env } from './env';
import { sendEmail } from './email';
import { hashIp, rateLimit, verifyTurnstile } from './security';
import { spamReason } from './spam';

export type FormResult = 'ok' | 'invalid' | 'limited' | 'bot' | null;
/** Hata durumunda formun yeniden doldurulması için ziyaretçinin yazdıkları. */
export type FormValues = Record<string, string>;
export type FormOutcome = { result: FormResult; values: FormValues };
type Ctx = Pick<APIContext, 'request' | 'locals'>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v: FormDataEntryValue | null, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function notify(subject: string, text: string, replyTo?: string) {
  if (!env.adminEmail) return;
  sendEmail({ to: env.adminEmail, subject, text, replyTo }).catch((err) => console.error('[e-posta] bildirim gönderilemedi:', err));
}

async function guard(ctx: Ctx, form: FormData, bucket: string): Promise<FormResult> {
  // Görünmez alan: insanlar doldurmaz, botlar doldurur. Bot başarılı sansın.
  if (clean(form.get('website'), 200)) return 'ok';
  if (!rateLimit(`${bucket}:${ctx.locals.ip}`, 5, 10 * 60_000)) return 'limited';
  if (!ctx.locals.admin && !(await verifyTurnstile(form.get('cf-turnstile-response'), ctx.locals.ip))) return 'bot';
  return null;
}

export async function submitComment(ctx: Ctx, post: { id: number; title: string; url: string }): Promise<FormOutcome> {
  const form = await ctx.request.formData();
  const name = clean(form.get('name'), 60);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 4000);
  const wantsNotice = form.get('notify') === 'on';
  const values = { name, email, body, notify: wantsNotice ? 'on' : '', parent: clean(form.get('parent'), 12) };
  const blocked = await guard(ctx, form, 'yorum');
  if (blocked) return { result: blocked, values };
  if (name.length < 2 || body.length < 2 || (email && !EMAIL.test(email))) return { result: 'invalid', values };

  // Yanıt: yalnızca bu yazının yayımlanmış bir yorumuna; yanıta yanıt, asıl yorumun altına düşer (tek düzey).
  const parentRaw = Number(form.get('parent'));
  const parent = Number.isInteger(parentRaw) && parentRaw > 0
    ? db.select().from(schema.comments).where(and(eq(schema.comments.id, parentRaw), eq(schema.comments.postId, post.id), eq(schema.comments.status, 'approved'))).get()
    : undefined;
  const parentId = parent ? (parent.parentId ?? parent.id) : null;

  const isAuthor = ctx.locals.admin;
  const ipHash = hashIp(ctx.locals.ip);
  // Spam sayılan yorum silinmez, onaya da düşmez: Spam süzgecinde durur ve bildirim e-postası gitmez.
  // Ziyaretçiye her durumda aynı yanıt verilir.
  const spam = isAuthor ? null : spamReason(`${name} ${email} ${body}`, ipHash);
  db.insert(schema.comments)
    .values({
      postId: post.id,
      parentId,
      name,
      email: email || null,
      body,
      locale: ctx.locals.locale,
      status: isAuthor ? 'approved' : spam ? 'spam' : 'pending',
      isAuthor,
      notify: !isAuthor && wantsNotice && Boolean(email),
      ipHash,
    })
    .run();
  if (!isAuthor && !spam) {
    notify(
      `Yeni yorum: ${post.title}`,
      `${name} şu yazıya yorum yazdı: ${post.title}\n${post.url}\n\n${body}\n\nOnaylamak için: ${env.siteUrl}/yonetim/gelen`,
    );
  }
  return { result: 'ok', values: {} };
}

/** Yorum onaylanınca, isteyen yorumcuya bir kez haber verilir. */
export async function notifyApproved(commentId: number) {
  const { comments, postTranslations } = schema;
  const c = db.select().from(comments).where(eq(comments.id, commentId)).get();
  if (!c?.notify || !c.email) return;
  const tr = db
    .select()
    .from(postTranslations)
    .where(and(eq(postTranslations.postId, c.postId), eq(postTranslations.locale, c.locale)))
    .get();
  db.update(comments).set({ notify: false }).where(eq(comments.id, c.id)).run();
  if (!tr) return;
  const url = `${env.siteUrl}${path(c.locale, 'posts', tr.slug)}#yorum-${c.id}`;
  const text =
    c.locale === 'tr'
      ? `Merhaba ${c.name},\n\n"${tr.title}" yazısına yaptığınız yorum yayımlandı:\n${url}\n\nBu e-postayı yorum yazarken istediğiniz için aldınız.`
      : `Hi ${c.name},\n\nYour comment on "${tr.title}" is now published:\n${url}\n\nYou received this because you asked to be notified.`;
  await sendEmail({ to: c.email, subject: c.locale === 'tr' ? `Yorumunuz yayımlandı: ${tr.title}` : `Your comment is live: ${tr.title}`, text }).catch((err) =>
    console.error('[e-posta] yorum bildirimi gönderilemedi:', err),
  );
}

export async function submitMessage(ctx: Ctx): Promise<FormOutcome> {
  const form = await ctx.request.formData();
  const name = clean(form.get('name'), 80);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 6000);
  const values = { name, email, body };
  const blocked = await guard(ctx, form, 'mesaj');
  if (blocked) return { result: blocked, values };
  if (name.length < 2 || body.length < 5 || !EMAIL.test(email)) return { result: 'invalid', values };

  db.insert(schema.messages).values({ name, email, body }).run();
  notify(`İletişim formu: ${name}`, `${name} <${email}> yazdı:\n\n${body}\n\n${env.siteUrl}/yonetim/gelen?durum=mesaj`, email);
  return { result: 'ok', values: {} };
}
