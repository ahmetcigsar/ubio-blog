// Ziyaretçi formları: yorum ve iletişim mesajı.
import type { APIContext } from 'astro';
import { db, schema } from '../../db';
import { env } from './env';
import { sendEmail } from './email';
import { hashIp, rateLimit, verifyTurnstile } from './security';

export type FormResult = 'ok' | 'invalid' | 'limited' | 'bot' | null;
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

export async function submitComment(ctx: Ctx, post: { id: number; title: string; url: string }): Promise<FormResult> {
  const form = await ctx.request.formData();
  const blocked = await guard(ctx, form, 'yorum');
  if (blocked) return blocked;

  const name = clean(form.get('name'), 60);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 4000);
  if (name.length < 2 || body.length < 2 || (email && !EMAIL.test(email))) return 'invalid';

  const isAuthor = ctx.locals.admin;
  db.insert(schema.comments)
    .values({
      postId: post.id,
      name,
      email: email || null,
      body,
      locale: ctx.locals.locale,
      status: isAuthor ? 'approved' : 'pending',
      isAuthor,
      ipHash: hashIp(ctx.locals.ip),
    })
    .run();
  if (!isAuthor) {
    notify(
      `Yeni yorum: ${post.title}`,
      `${name} şu yazıya yorum yazdı: ${post.title}\n${post.url}\n\n${body}\n\nOnaylamak için: ${env.siteUrl}/yonetim/yorumlar`,
    );
  }
  return 'ok';
}

export async function submitMessage(ctx: Ctx): Promise<FormResult> {
  const form = await ctx.request.formData();
  const blocked = await guard(ctx, form, 'mesaj');
  if (blocked) return blocked;

  const name = clean(form.get('name'), 80);
  const email = clean(form.get('email'), 200).toLowerCase();
  const body = clean(form.get('body'), 6000);
  if (name.length < 2 || body.length < 5 || !EMAIL.test(email)) return 'invalid';

  db.insert(schema.messages).values({ name, email, body }).run();
  notify(`İletişim formu: ${name}`, `${name} <${email}> yazdı:\n\n${body}\n\n${env.siteUrl}/yonetim/mesajlar`, email);
  return 'ok';
}
