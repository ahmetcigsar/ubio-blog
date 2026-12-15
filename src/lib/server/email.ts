// E-posta: genel SMTP üzerinden gönderilir. Sunucu ortam değişkenleriyle (SMTP_*) ya da panelden tanımlanır;
// Cloudflare Email Service aynı SMTP'nin hazır ayarıdır (bkz. providers.mailConfig).
import { pt } from '../pt';
import nodemailer from 'nodemailer';
import { smtpSocket } from '@platform/mail';
import { env } from './env';
import { mailConfig } from './providers';

let transport: { id: string; t: ReturnType<typeof nodemailer.createTransport> } | undefined;

export async function sendEmail(opts: { to: string; subject: string; text: string; html?: string; replyTo?: string; headers?: Record<string, string> }) {
  const { config, ready } = mailConfig();
  if (!config || !ready) {
    if (env.dev) {
      console.log(`\n[email · development] To: ${opts.to}\nSubject: ${opts.subject}\n${opts.text}\n`);
      return;
    }
    throw new Error(pt('Email settings are incomplete (System → Integrations, or SMTP_* and EMAIL_FROM).'));
  }
  // Ayar panelden değişirse bağlantı yeniden kurulur.
  const id = `${config.host}|${config.port}|${config.secure}|${config.user}|${config.pass}`;
  if (transport?.id !== id) {
    transport = {
      id,
      t: nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure, auth: config.user || config.pass ? { user: config.user, pass: config.pass } : undefined, getSocket: smtpSocket(config) }),
    };
  }
  await transport.t.sendMail({ from: config.from, ...opts });
}
