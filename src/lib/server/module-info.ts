// Modüller listesi ve modül sayfaları için canlı durum: modül çalışıyor mu, eksiği ne, kaç kaydı var, sitede hangi
// sayfaları yayımlıyor. Bağımlılıklar (`requires`, `needs`) ve sayfalar tanımdan (lib/modules) okunur; burada yalnızca
// modüle özgü sayılar vardır. Panel sayfalarında ve /api/admin/module yanıtında kullanılır.
import { panelLocale, panelTag, pt } from '../pt';
import { adm } from '../admin-path';
import { and, count, desc, eq, isNotNull, isNull, sum, type SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { db, schema } from '../../db';
import { adminLanguages, defaultLocale, displayName, path, t, type RouteKey } from '../i18n';
import { MODULES, moduleDef, moduleHref, type LocalizedText, type ModuleDef, type ModuleKey } from '../modules';
import { activeProvider, PROVIDER_INFO } from './ai';
import { categoryRows } from './categories';
import { env } from './env';
import { modulePages, moduleRows, type ModuleRow } from './modules';
import { mailReady } from './providers';
import { blockedDetails } from './spam';

export interface ModuleStatus {
  /** `attention`: açık ama bir eksik yüzünden çalışmıyor. */
  state: 'on' | 'off' | 'attention';
  /** Listede adın altındaki satır: açıkken canlı durum, kapalıyken kısa tanım. */
  text: string;
  /** Eksik olan şey. `detail` içindeki <0>…</0> çözümün bağlantısıdır (`href`). Modül kapalıyken de doludur:
   *  açmadan önce neyin eksik olduğu görülsün. */
  warn?: { text: string; detail: string; href: string };
  /** Modül sayfasındaki sayılar. */
  stats: { value: number; label: string }[];
  /** Sitede o an yayımladığı sayfalar. */
  pages: { path: string }[];
  /** Ayarın altına eklenen not (alan adı → metin): yalnızca sunucunun bildiği durumlar. */
  notes: Record<string, string>;
}
export type ModuleView = ModuleRow & { status: ModuleStatus };

const num = (n: number) => n.toLocaleString(panelTag());
const { comments, messages, subscribers, likes, listItems, downloads, seoScores } = schema;
const rows = (table: SQLiteTable, where?: SQL) => db.select({ n: count() }).from(table).where(where).get()?.n ?? 0;

type Live = { text?: string; stats?: ModuleStatus['stats']; warn?: ModuleStatus['warn']; notes?: ModuleStatus['notes'] };
const noAdminEmail = (): Record<string, string> => (env.adminEmail ? {} : { notify: pt('Notifications cannot be sent because ADMIN_EMAIL is not set (see System).') });

/** Modüle özgü durum. Her modülün bir satırı vardır: yeni modül eklenince derleyici burayı da ister. */
const LIVE: Record<ModuleKey, () => Live> = {
  review() {
    const n = categoryRows().filter((c) => c.review).length;
    if (n) return { text: pt('Used in {n} {n|section|sections}', { n }) };
    return { warn: { text: pt('Not on for any section'), detail: pt('Review is not switched on for any section yet, so nothing changes on the site. <0>Sections</0>'), href: adm('/collections') } };
  },
  downloads() {
    const files = rows(downloads);
    const total = Number(db.select({ n: sum(downloads.downloadCount) }).from(downloads).get()?.n ?? 0);
    return {
      text: `${pt('{n} {n|file|files}', { n: files })} · ${pt('{n} {n|download|downloads} in total', { n: total })}`,
      stats: [{ value: files, label: pt('Files') }, { value: total, label: pt('Downloads') }],
    };
  },
  comments() {
    const own = isNull(comments.source);
    const pending = rows(comments, and(own, eq(comments.status, 'pending')));
    const approved = rows(comments, and(own, eq(comments.status, 'approved')));
    return {
      text: pending ? pt('{n} awaiting approval', { n: num(pending) }) : pt('{n} {n|comment|comments}', { n: approved }),
      stats: [{ value: pending, label: pt('Awaiting approval') }, { value: approved, label: pt('Published') }],
      notes: noAdminEmail(),
    };
  },
  likes() {
    const total = Number(db.select({ n: sum(likes.n) }).from(likes).innerJoin(listItems, and(eq(listItems.listId, likes.listId), eq(listItems.mediaId, likes.mediaId))).get()?.n ?? 0);
    return { text: pt('{n} {n|reaction|reactions}', { n: total }), stats: [{ value: total, label: pt('Reactions') }] };
  },
  webmention() {
    const pending = rows(comments, and(isNotNull(comments.source), eq(comments.status, 'pending')));
    const approved = rows(comments, and(isNotNull(comments.source), eq(comments.status, 'approved')));
    return {
      text: pending ? pt('{n} awaiting approval', { n: num(pending) }) : pt('{n} {n|mention|mentions}', { n: approved }),
      stats: [{ value: pending, label: pt('Awaiting approval') }, { value: approved, label: pt('Published') }],
    };
  },
  newsletter() {
    const confirmed = rows(subscribers, isNotNull(subscribers.confirmedAt));
    const pending = rows(subscribers, isNull(subscribers.confirmedAt));
    return {
      text: pt('{v1} confirmed {v1|subscriber|subscribers}', { v1: num(confirmed) }),
      stats: [{ value: confirmed, label: pt('Confirmed') }, { value: pending, label: pt('Awaiting approval') }],
    };
  },
  contact() {
    const real = eq(messages.spam, false);
    const unread = rows(messages, and(real, eq(messages.read, false)));
    const total = rows(messages, real);
    return {
      text: unread ? pt('{n} unread', { n: num(unread) }) : pt('{n} {n|message|messages}', { n: total }),
      stats: [{ value: unread, label: pt('Unread') }, { value: total, label: pt('Total') }],
      notes: noAdminEmail(),
    };
  },
  seo() {
    const last = db.select().from(seoScores).orderBy(desc(seoScores.day)).limit(1).get();
    return last ? { text: pt('Site SEO score {score} / 100', { score: last.score }) } : {};
  },
  ai() {
    const provider = activeProvider();
    return provider ? { text: pt('Works with {provider}', { provider: PROVIDER_INFO[provider].label }) } : {};
  },
  maintenance: () => ({ text: pt('Visitors see the maintenance page') }),
};

/** Tanımdaki bağımlılıklardan doğan eksik: kapalı bir modül, kurulmamış e-posta ya da olmayan anahtar. */
function missing(def: ModuleDef, all: ModuleRow[]): ModuleStatus['warn'] {
  for (const key of def.requires ?? []) {
    const other = moduleDef(key);
    if (other && !all.find((r) => r.key === other.key)?.enabled)
      return { text: pt('Needs {title}, which is off', { title: other.title }), detail: pt('This module works only together with {title}, which is switched off. <0>Open {title}</0>', { title: other.title }), href: moduleHref(other) };
  }
  if (def.needs === 'mail' && !mailReady())
    return { text: pt('Email is not set up'), detail: pt('Email sending is not set up; even with the module on, the sign-up form does not appear on the site. <0>System</0>'), href: adm('/system?section=integrations') };
  if (def.needs === 'ai' && !activeProvider())
    return { text: pt('No key set'), detail: pt('No provider has a key yet; even with the module on, the buttons do not appear. <0>Integrations</0>'), href: adm('/system?section=integrations') };
  return undefined;
}

function statusOf(def: ModuleDef & { key: ModuleKey }, row: ModuleRow, all: ModuleRow[]): ModuleStatus {
  const live = LIVE[def.key]();
  const warn = missing(def, all) ?? live.warn;
  return {
    state: !row.enabled ? 'off' : warn ? 'attention' : 'on',
    text: !row.enabled ? def.short : warn ? warn.text : (live.text ?? def.short),
    warn,
    stats: live.stats ?? [],
    pages: modulePages(def).map((p) => ({ path: path(defaultLocale(), p as RouteKey) })),
    notes: live.notes ?? {},
  };
}

/** Bütün modüller, durumlarıyla (Modüller sayfası ve kayıt yanıtı). */
export function moduleViews(): ModuleView[] {
  const all = moduleRows();
  return MODULES.map((def) => {
    const row = all.find((r) => r.key === def.key)!;
    return { ...row, status: statusOf(def, row, all) };
  });
}

/** Açık olduğu halde eksiği yüzünden çalışmayan modüller (Özet ve bildirimler). */
export const modulesNeedingAttention = () => moduleViews().filter((m) => m.status.state === 'attention').map((m) => ({ def: moduleDef(m.key)!, warn: m.status.warn! }));

/** Tek modülün sayfasına özgü veriler. */
export interface ModuleExtras {
  /** Dile göre metin alanları için sitenin dilleri ve her alanın o dildeki hazır metni (boş bırakılırsa giden). */
  languages: { code: string; name: string; dir: string }[];
  placeholders: Record<string, LocalizedText>;
  /** Review kullanan bölümler. */
  sections: { id: number; title: string; tone: string; count: number }[];
  /** Yorumlar: engellenen kaynaklar. */
  blocked: { hash: string; name: string | null; count: number; last: number | null }[];
  /** E-bülten: deneme e-postasının gideceği adres; ADMIN_EMAIL yoksa null. */
  testEmail: string | null;
}

export function moduleExtras(key: ModuleKey): ModuleExtras {
  const languages = adminLanguages().map((l) => ({ code: l.code, name: displayName(l.code, panelLocale()), dir: l.dir }));
  const ready = (pick: (m: ReturnType<typeof t>['mail']) => string) => Object.fromEntries(languages.map((l) => [l.code, pick(t(l.code).mail)]));
  return {
    languages,
    placeholders: key === 'newsletter' ? { welcomeSubject: ready((m) => m.welcomeSubject), welcomeText: ready((m) => m.welcomeText) } : {},
    sections: key === 'review' ? categoryRows().filter((c) => c.review).map((c) => ({ id: c.id, title: c.title, tone: c.tone, count: c.count })) : [],
    blocked: key === 'comments' ? blockedDetails().map((b) => ({ ...b, last: b.last ? b.last.getTime() : null })) : [],
    testEmail: env.adminEmail ?? null,
  };
}
