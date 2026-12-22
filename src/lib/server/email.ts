// E-posta: genel SMTP üzerinden gönderilir. Sunucu ortam değişkenleriyle (SMTP_*) ya da panelden tanımlanır;
// Cloudflare Email Service aynı SMTP'nin hazır ayarıdır (bkz. providers.mailConfig).
import { pt } from '../pt';
import nodemailer from 'nodemailer';
import { smtpSocket } from '@platform/mail';
import { env } from './env';
import { mailConfig, type MailConfig } from './providers';

/** E-posta gönderilebilir mi: ayar tamam ya da geliştirme ortamı (orada günlüğe yazılır). */
export const emailReady = () => env.dev || mailConfig().ready;

const connect = (config: MailConfig) =>
  nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure, auth: config.user || config.pass ? { user: config.user, pass: config.pass } : undefined, getSocket: smtpSocket(config) });
let transport: { id: string; t: ReturnType<typeof nodemailer.createTransport> } | undefined;

/** `via`: etkin ayar yerine bu sunucudan gönderilir (e-posta sunucusu değişince haber eskisinden gitsin). */
export async function sendEmail(opts: { to: string; subject: string; text: string; html?: string; /** Gönderen adı; adres değişmez. */ fromName?: string; replyTo?: string; headers?: Record<string, string> }, via?: MailConfig | null) {
  if (via) {
    const t = connect(via);
    try {
      await t.sendMail({ from: via.from, ...opts });
    } finally {
      t.close();
    }
    return;
  }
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
    transport = { id, t: connect(config) };
  }
  const { fromName, ...message } = opts;
  await transport.t.sendMail({ from: fromName ? { name: fromName, address: fromAddress(config.from) } : config.from, ...message });
}

/** "Ad <adres>" ya da yalın adresten adresin kendisi. */
export const fromAddress = (from: string) => from.match(/<([^>]+)>/)?.[1] ?? from.trim();
