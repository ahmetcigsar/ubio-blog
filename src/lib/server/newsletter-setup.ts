// E-bültenin gönderime hazırlığı: e-posta kurulumunun denetimi (sunucu, gönderen adresi, alan adındaki SPF, DKIM ve DMARC
// kayıtları) ve bir bülten gönderilmeden önce metninin denetimi. İkisi de yalnızca panelden istenince çalışır.
import { resolveTxt } from 'node:dns/promises';
import { panelLocale, pt } from '../pt';
import { fallbacks } from '../i18n';
import { displayName } from '../locale';
import { fromAddress } from './email';
import { env } from './env';
import { checkExternal } from './external-links';
import { checkBodyLinks } from './link-check';
import { buildLetterMail, letterForWeb, sampleUrls, senderOptions } from './newsletter-mail';
import { cleanLetter, type LetterInput } from './newsletter';
import { newsletterSettings } from './newsletter-config';
import { mailConfig } from './providers';
import { linksOf, ownPath } from './seo-scan';
import { audienceByLocale, audienceCount } from './subscribers';

/** ok: tamam, info: bilinmesi iyi, warn: bakılmalı, error: düzeltilmeli. */
export interface Check { tone: 'ok' | 'info' | 'warn' | 'error'; title: string; text?: string; /** Alan adına eklenecek ya da bulunan kayıt. */ record?: { name: string; value: string } }

// --- Kurulum ---

type Txt = (name: string) => Promise<string[]>;
const readTxt: Txt = async (name) => {
  const rows = await Promise.race([resolveTxt(name), new Promise<never>((_r, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), 6000))]);
  return rows.map((parts) => parts.join(''));
};
/** Kayıt yoksa boş liste, ad sunucusuna ulaşılamadıysa null. */
async function txt(read: Txt, name: string) {
  try {
    return await read(name);
  } catch (err) {
    return ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes(String((err as { code?: unknown }).code)) ? [] : null;
  }
}

/** Sağlayıcıların sık kullandığı DKIM adları; başka bir ad panelden yazılır. */
const SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 'k2', 'k3', 's1', 's2', 'mail', 'dkim', 'resend', 'zoho', 'protonmail', 'fm1', 'sig1', 'mandrill', 'pm', 'brevo1', 'mlsend', 'cf2024-1', 'cf-bounce'];
/** Başkasının alan adı: buradan toplu gönderim yapılamaz. */
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|aol|icloud|me|mac|proton|protonmail|gmx|yandex|mail)\.[a-z.]{2,6}$/i;
export const cleanSelector = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9]([A-Za-z0-9._-]{0,60}[A-Za-z0-9])?$/.test(v.trim()) ? v.trim() : '');

export async function setupChecks(selector = '', read: Txt = readTxt): Promise<{ domain: string | null; checks: Check[] }> {
  const { config, ready } = mailConfig();
  const checks: Check[] = [];
  if (!config || !ready) return { domain: null, checks: [{ tone: 'error', title: pt('Email sending is not set up'), text: pt('Enter the SMTP server of your email provider under System → Integrations.') }] };
  checks.push({ tone: 'ok', title: pt('Email server'), text: config.host });
  const from = fromAddress(config.from);
  const domain = from.split('@')[1]?.toLowerCase() ?? '';
  if (!domain) return { domain: null, checks: [...checks, { tone: 'error', title: pt('Sender address'), text: pt('The sender address is not valid.') }] };
  if (FREE_MAIL.test(domain)) {
    checks.push({ tone: 'error', title: pt('Sender address'), text: pt('{from} belongs to a mail service. Use an address on your own domain; otherwise most newsletters land in spam.', { from }) });
    return { domain, checks };
  }
  checks.push({ tone: 'ok', title: pt('Sender address'), text: from });
  const reply = newsletterSettings().replyTo.trim();
  if (reply && !senderOptions().replyTo) checks.push({ tone: 'warn', title: pt('Reply address'), text: pt('“{reply}” is not a valid email address, so it is not used.', { reply }) });

  const unknown = pt('The DNS server did not answer. Try again in a moment.');
  const names = [...new Set([cleanSelector(selector), ...SELECTORS].filter(Boolean))];
  const parent = domain.split('.').slice(-2).join('.');
  const [root, ownDmarc, ...keys] = await Promise.all([txt(read, domain), txt(read, `_dmarc.${domain}`), ...names.map((n) => txt(read, `${n}._domainkey.${domain}`))]);

  const spf = root?.filter((r) => /^v=spf1(\s|$)/i.test(r));
  if (!spf) checks.push({ tone: 'warn', title: 'SPF', text: unknown });
  else if (!spf.length) checks.push({ tone: 'warn', title: 'SPF', text: pt('No SPF record was found. It says which servers may send email for your domain; your provider gives you the exact value.'), record: { name: domain, value: 'v=spf1 include:… ~all' } });
  else if (spf.length > 1) checks.push({ tone: 'error', title: 'SPF', text: pt('There is more than one SPF record. Only one is allowed; merge them into a single record.'), record: { name: domain, value: spf.join('\n') } });
  else if (/\+all\b|\sall\b/.test(spf[0]!)) checks.push({ tone: 'error', title: 'SPF', text: pt('This record lets any server send email in your name. Replace the ending with ~all.'), record: { name: domain, value: spf[0]! } });
  else checks.push({ tone: 'ok', title: 'SPF', record: { name: domain, value: spf[0]! } });

  const at = keys.findIndex((rows) => rows?.some((r) => /(^|;)\s*p=[A-Za-z0-9+/]/.test(r)));
  if (at >= 0) checks.push({ tone: 'ok', title: 'DKIM', record: { name: `${names[at]}._domainkey.${domain}`, value: keys[at]!.find((r) => /p=/.test(r))!.slice(0, 120) } });
  else if (keys.every((k) => k === null)) checks.push({ tone: 'warn', title: 'DKIM', text: unknown });
  else checks.push({ tone: 'warn', title: 'DKIM', text: pt('No DKIM record was found under the common names. If your provider gave you a name (selector), enter it below and check again.') });

  let dmarc = ownDmarc?.filter((r) => /^v=DMARC1/i.test(r)) ?? null;
  let dmarcName = `_dmarc.${domain}`;
  if (dmarc && !dmarc.length && parent !== domain) {
    dmarcName = `_dmarc.${parent}`;
    dmarc = (await txt(read, dmarcName))?.filter((r) => /^v=DMARC1/i.test(r)) ?? null;
  }
  if (!dmarc) checks.push({ tone: 'warn', title: 'DMARC', text: unknown });
  else if (!dmarc.length) checks.push({ tone: 'warn', title: 'DMARC', text: pt('No DMARC record was found. Gmail and Yahoo expect one from senders of newsletters. You can start with this one, which only monitors.'), record: { name: `_dmarc.${domain}`, value: 'v=DMARC1; p=none' } });
  else checks.push({ tone: 'ok', title: 'DMARC', text: /;\s*p=none/i.test(dmarc[0]!) ? pt('Monitoring only. Once SPF and DKIM work, p=quarantine protects your domain from forged email.') : undefined, record: { name: dmarcName, value: dmarc[0]! } });
  return { domain, checks };
}

// --- Gönderim öncesi ---

/** Gmail bundan büyük iletinin sonunu keser: çıkış bağlantısı da görünmez. */
const CLIP_BYTES = 100_000;
const LONG_SUBJECT = 60;

/** Bültenin (henüz kaydedilmemiş olabilir) gönderim öncesi denetimi; sorun yoksa tek bir "tamam" satırı döner. */
export async function letterChecks(input: LetterInput): Promise<Check[]> {
  const letter = cleanLetter(input);
  const out: Check[] = [];
  const add = (tone: Check['tone'], title: string, text?: string) => void out.push({ tone, title, ...(text ? { text } : {}) });
  const name = (code: string) => displayName(code, panelLocale());
  const texts = [{ code: letter.locale, subject: letter.subject, preheader: letter.preheader, body: letter.body }, ...Object.entries(letter.translations).map(([code, v]) => ({ code, subject: v.subject ?? '', preheader: v.preheader ?? '', body: v.body ?? '' }))];
  const where = (code: string) => (texts.length > 1 ? ` (${name(code)})` : '');

  if (!audienceCount(letter.audience)) add('error', pt('None of these recipients is a confirmed subscriber.'));
  for (const x of texts) {
    if (!x.subject) add(x.code === letter.locale ? 'error' : 'warn', pt('There is no subject') + where(x.code), x.code === letter.locale ? undefined : pt('Without a subject and a text this language is not used.'));
    else if (x.subject.length > LONG_SUBJECT) add('warn', pt('The subject is long') + where(x.code), pt('{n} characters; phones show about the first 40.', { n: x.subject.length }));
    if (!x.body.trim()) add(x.code === letter.locale ? 'error' : 'warn', pt('There is no text') + where(x.code), x.code === letter.locale ? undefined : pt('Without a subject and a text this language is not used.'));
    else if (!x.preheader) add('info', pt('There is no preview text') + where(x.code), pt('The inbox shows the first words of the newsletter instead.'));
    const noAlt = linksOf(x.body).filter((l) => l.image && !l.alt).length;
    if (noAlt) add('warn', pt('{n} {n|image has|images have} no description', { n: noAlt }) + where(x.code), pt('Many email programs hide images at first and show the description instead.'));
    if (/\]\((https?:\/\/)?\)/.test(x.body)) add('error', pt('A link has no address') + where(x.code));
    const size = Buffer.byteLength(buildLetterMail({ ...x, locale: x.code }, sampleUrls(x.code)).html);
    if (size > CLIP_BYTES) add('warn', pt('The email is very long') + where(x.code), pt('Gmail cuts off emails over 100 KB, including the unsubscribe link at the end.'));
  }

  // Kimlerin dilinde metin yok: ana dildekini alırlar.
  if (letter.audience === 'all') {
    const written = new Set(texts.filter((x) => x.subject && x.body.trim()).map((x) => x.code));
    const missing = [...audienceByLocale()].filter(([code]) => !written.has(code) && fallbacks(code).find((l) => written.has(l)) !== undefined);
    if (missing.length) add('info', pt('{n} {n|subscriber gets|subscribers get} the text in another language', { n: missing.reduce((a, [, n]) => a + n, 0) }), missing.map(([code, n]) => `${name(code)}: ${n}`).join(' · '));
  }

  // Düğmeler bağlantı olarak okunur.
  const bodies = texts.map((x) => ({ locale: x.code, body: letterForWeb(x.body) }));
  for (const i of await checkBodyLinks(null, bodies)) {
    if (i.state === 'redirect') continue;
    if (i.state === 'error') add('warn', pt('A link does not open'), i.path);
    else add('error', i.state === 'missing' ? pt('A link goes to a page that does not exist') : pt('A link goes to a post that is not published'), i.title ?? i.path);
  }
  const external = [...new Set(bodies.flatMap((b) => linksOf(b.body).filter((l) => !l.image && /^https?:\/\//i.test(l.url) && !ownPath(l.url)).map((l) => l.url)))].slice(0, 30);
  if (external.length) for (const [url, state] of await checkExternal(external, Date.now(), false)) if (state === 'gone' || state === 'error') add('error', pt('A link does not open'), url);
  if (/\]\(http:\/\//i.test(bodies.map((b) => b.body).join('\n')) && env.siteUrl.startsWith('https:')) add('info', pt('A link starts with http://'), pt('Use https:// where the site supports it.'));
  const order = { error: 0, warn: 1, info: 2, ok: 3 };
  out.sort((a, b) => order[a.tone] - order[b.tone]);
  return out.length ? out : [{ tone: 'ok', title: pt('No problems found') }];
}
