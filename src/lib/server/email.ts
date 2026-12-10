// E-posta: Cloudflare Email Service'in SMTP ucu üzerinden gönderilir.
import nodemailer from 'nodemailer';
import { env } from './env';

let transport: ReturnType<typeof nodemailer.createTransport> | undefined;

export async function sendEmail(opts: { to: string; subject: string; text: string; html?: string; replyTo?: string; headers?: Record<string, string> }) {
  if (!env.email.token || !env.email.from) {
    if (env.dev) {
      console.log(`\n[e-posta · geliştirme] Kime: ${opts.to}\nKonu: ${opts.subject}\n${opts.text}\n`);
      return;
    }
    throw new Error('E-posta ayarları eksik (CF_EMAIL_API_TOKEN, EMAIL_FROM).');
  }
  transport ??= nodemailer.createTransport({
    host: 'smtp.mx.cloudflare.net',
    port: 465,
    secure: true,
    auth: { user: 'api_token', pass: env.email.token },
  });
  await transport.sendMail({ from: env.email.from, ...opts });
}
