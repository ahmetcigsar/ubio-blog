// E-posta: genel SMTP üzerinden gönderilir. Sunucu ortam değişkenleriyle (SMTP_*) ya da panelden tanımlanır;
// Cloudflare Email Service aynı SMTP'nin hazır ayarıdır (bkz. providers.mailConfig).
import nodemailer from 'nodemailer';
import { env } from './env';
import { mailConfig } from './providers';

let transport: { id: string; t: ReturnType<typeof nodemailer.createTransport> } | undefined;

export async function sendEmail(opts: { to: string; subject: string; text: string; html?: string; replyTo?: string; headers?: Record<string, string> }) {
  const { config, ready } = mailConfig();
  if (!config || !ready) {
    if (env.dev) {
      console.log(`\n[e-posta · geliştirme] Kime: ${opts.to}\nKonu: ${opts.subject}\n${opts.text}\n`);
      return;
    }
    throw new Error('E-posta ayarları eksik (Sistem → Entegrasyonlar ya da SMTP_* ve EMAIL_FROM).');
  }
  // Ayar panelden değişirse bağlantı yeniden kurulur.
  const id = `${config.host}|${config.port}|${config.secure}|${config.user}|${config.pass}`;
  if (transport?.id !== id) {
    transport = {
      id,
      t: nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure, auth: config.user || config.pass ? { user: config.user, pass: config.pass } : undefined }),
    };
  }
  await transport.t.sendMail({ from: config.from, ...opts });
}
