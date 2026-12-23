// Gelen kutusunun ortak parçaları: süzgeçler, durum etiketleri, tarih biçimleri.
import { panelTag, pt } from '@/lib/pt';
import { timeZone, zoned, zonedParts } from '../../../lib/time';
import type { GroupMessage, InboxAction, InboxCounts, InboxFacets, InboxFilter, InboxItem, InboxView, MessageReply, ReplyTemplate, ThreadComment, ConversationMessage } from '@/lib/server/inbox';

export type { ConversationMessage, InboxAction, InboxCounts, InboxFacets, InboxFilter, InboxItem, InboxView, MessageReply, ReplyTemplate, ThreadComment };
export interface Thread { root: ThreadComment; replies: ThreadComment[] }

export const isSnoozed = (i: InboxItem) => Boolean(i.snoozedUntil && new Date(i.snoozedUntil).getTime() > Date.now());
/** Yapılacak iş (sunucudaki isOpen ile aynı kural). */
export const isOpen = (i: InboxItem) => i.status !== 'spam' && !isSnoozed(i) && (i.status === 'pending' || i.status === 'unread' || Boolean(i.unseen) || i.unanswered);

export const VIEWS: { key: InboxView; label: string; count?: keyof InboxCounts; optional?: boolean }[] = [
  { key: 'todo', get label() { return pt('To do'); }, count: 'open' },
  { key: 'all', get label() { return pt('All'); } },
  // Ertelenen bir şey yoksa sekme görünmez.
  { key: 'snoozed', get label() { return pt('Snoozed'); }, count: 'snoozed', optional: true },
  { key: 'spam', get label() { return pt('Spam'); }, count: 'spam' },
];

export const STATUS: Record<InboxItem['status'], { label: string; tone: string }> = {
  pending: { get label() { return pt('Awaiting approval'); }, tone: 'var(--caution)' },
  approved: { get label() { return pt('Published'); }, tone: 'var(--success)' },
  spam: { get label() { return pt('Spam'); }, tone: 'var(--muted-foreground)' },
  unread: { get label() { return pt('Unread'); }, tone: 'var(--info)' },
  read: { get label() { return pt('Read ##status'); }, tone: 'var(--muted-foreground)' },
};

export const SPAM_REASON: Record<string, string> = {
  get blocked() { return pt('the source is blocked'); },
  get word() { return pt('it contains a word from the spam list'); },
  get links() { return pt('it contains too many links'); },
  get manual() { return pt('you marked it'); },
};

/** Satırdaki küçük durum noktası: açık işlerde görünür. */
export const dotOf = (i: InboxItem) =>
  !isOpen(i) ? null : i.unseen ? { label: pt('Not seen yet'), tone: 'var(--write)' } : i.status === 'pending' || i.status === 'unread' ? STATUS[i.status] : { label: pt('Awaiting a reply'), tone: 'var(--caution)' };

export const tone = (i: InboxItem) => (i.type === 'comment' ? 'var(--write)' : 'var(--signal)');

export const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return pt('just now');
  if (mins < 60) return pt('{n} min', { n: mins });
  const h = Math.round(mins / 60);
  if (h < 24) return pt('{n} h', { n: h });
  const d = Math.round(h / 24);
  return d < 7 ? pt('{d} {d|day|days}', { d }) : new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short' }).format(new Date(iso));
};
export const full = (iso: string) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(iso));
/** Yazı alanında mı: kısayollar oraya yazılanı bozmasın. Kutucuk yazı alanı sayılmaz (seçtikten sonra kısayollar çalışsın). */
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t instanceof HTMLInputElement && t.type !== 'checkbox' && t.type !== 'radio'));
export const initial = (name: string) => name.charAt(0).toLocaleUpperCase(panelTag());

/** Aynı kişinin satırları: mesaj satırı bütün yazışmayı temsil eder. */
export const samePerson = (a: InboxItem, b: InboxItem) => a.type === 'message' && b.type === 'message' && a.status !== 'spam' && b.status !== 'spam' && a.email === b.email;

/** İşlemin ekrandaki karşılığı (sunucu onaylamadan önce gösterilir). */
export function patchOf(i: InboxItem, action: InboxAction, until?: string): Partial<InboxItem> | null {
  const group = (fn: (g: GroupMessage) => GroupMessage) => (i.group ? { group: i.group.map(fn) } : {});
  switch (action) {
    // Soru soran yorum onaylandıktan sonra yanıt bekler.
    case 'approve': return { status: 'approved', unseen: false, unanswered: Boolean(i.asks) };
    case 'pending': return { status: 'pending', unseen: false, unanswered: false };
    case 'spam': return { status: 'spam', unseen: false, unanswered: false };
    case 'read': return { status: 'read', ...group((g) => ({ ...g, read: true })) };
    case 'unread': return { status: 'unread', ...group((g) => (g.id === i.id ? { ...g, read: false } : g)) };
    case 'seen': return { unseen: false };
    case 'close': return { closed: true, unanswered: false, unseen: false, asks: false, snoozedUntil: null, status: i.status === 'unread' ? 'read' : i.status, ...group((g) => ({ ...g, read: true, unanswered: false })) };
    case 'reopen': return { closed: false, unanswered: i.type === 'message' || i.status === 'approved', asks: true, ...group((g) => (g.id === i.id ? { ...g, unanswered: true } : g)) };
    case 'snooze': return { snoozedUntil: until ?? null };
    case 'unsnooze': return { snoozedUntil: null };
    case 'star': return { starred: true };
    case 'unstar': return { starred: false };
    default: return null;
  }
}

export interface Ref { type: InboxItem['type']; id: number }
/** İşlemin uygulanacağı kayıtlar: mesaj satırında yazışmanın ilgili bütün mesajları. */
export function refsOf(i: InboxItem, action: InboxAction): Ref[] {
  const g = i.type === 'message' && i.status !== 'spam' ? i.group ?? [] : [];
  const hit = action === 'read' ? g.filter((x) => !x.read) : action === 'close' ? g.filter((x) => !x.read || x.unanswered) : action === 'spam' || action === 'delete' ? g : [];
  return hit.length ? hit.map((x) => ({ type: 'message' as const, id: x.id })) : [{ type: i.type, id: i.id }];
}

export interface Step { action: InboxAction; items: Ref[]; until?: string }
/** Geri al: satırı önceki durumuna döndüren işlemler (yazışmadaki mesajlar farklı durumlardan gelmiş olabilir). */
export function undoOf(before: InboxItem, action: InboxAction): Step[] {
  const one = (a: InboxAction, until?: string): Step[] => [{ action: a, items: [{ type: before.type, id: before.id }], ...(until ? { until } : {}) }];
  if (action === 'seen') return [];
  if (action === 'star') return one('unstar');
  if (action === 'unstar') return one('star');
  if (action === 'snooze') return isSnoozed(before) ? one('snooze', before.snoozedUntil!) : one('unsnooze');
  if (action === 'unsnooze') return isSnoozed(before) ? one('snooze', before.snoozedUntil!) : [];
  if (action === 'reopen') return one('close');
  if (before.type === 'comment') return action === 'close' ? (before.unanswered ? one('reopen') : []) : one(before.status === 'approved' ? 'approve' : before.status === 'spam' ? 'spam' : 'pending');
  if (before.status === 'spam') return one('spam');
  const touched = new Set(refsOf(before, action).map((r) => r.id));
  const pick = (test: (g: GroupMessage) => boolean) => (before.group ?? []).filter((g) => touched.has(g.id) && test(g)).map((g): Ref => ({ type: 'message', id: g.id }));
  const steps: Step[] = [
    ...(action === 'close' ? [{ action: 'reopen' as const, items: pick((g) => g.unanswered) }] : []),
    { action: 'read', items: action === 'close' ? [] : pick((g) => g.read) },
    { action: 'unread', items: pick((g) => !g.read) },
  ];
  return steps.filter((s) => s.items.length);
}

export const DONE_LABEL: Partial<Record<InboxAction, string>> = {
  get approve() { return pt('Comment approved'); },
  get pending() { return pt('Comment unpublished'); },
  get spam() { return pt('Marked as spam'); },
  get read() { return pt('Read ##status'); },
  get unread() { return pt('Marked as unread'); },
  get close() { return pt('Marked as needing no reply'); },
  get reopen() { return pt('Back in To do'); },
  get unsnooze() { return pt('Back in To do'); },
};

/** Türüne uymayan toplu işlem öğeyi atlar (mesajı onaylamak gibi). */
export const applies = (i: InboxItem, action: InboxAction) => (i.type === 'comment' ? !['read', 'unread'].includes(action) : !['approve', 'pending', 'seen'].includes(action));

/** Ertelemenin hazır zamanları, sitenin saat diliminde. */
export function snoozeTimes(now = new Date()): { key: string; label: string; at: Date }[] {
  const p = zonedParts(now);
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const at = (plus: number, hour: string) => zoned(`${new Date(today + plus * 86_400_000).toISOString().slice(0, 10)}T${hour}:00`);
  const monday = (8 - new Date(today).getUTCDay()) % 7 || 7;
  return [
    ...(p.hour < 17 ? [{ key: 'evening', label: pt('This evening'), at: at(0, '18') }] : []),
    { key: 'tomorrow', label: pt('Tomorrow'), at: at(1, '09') },
    { key: 'week', label: pt('Next week'), at: at(monday, '09') },
    { key: 'month', label: pt('In a month'), at: at(30, '09') },
  ];
}
export const when = (d: Date | string) => new Intl.DateTimeFormat(panelTag(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(new Date(d));

// --- Yarım kalan yanıtlar ---
// Tarayıcıda saklanır: sayfa yenilense de kaybolmaz. Anahtar yazışmanın ilk mesajıdır (yeni mesaj gelince değişmez).
const DRAFTS = 'inbox-drafts';
const DRAFT_DAYS = 30;
type Drafts = Record<string, { text: string; at: number }>;
export const draftKey = (i: InboxItem) => (i.type === 'message' ? `mesaj-${i.group?.[0]?.id ?? i.id}` : i.key);
function drafts(): Drafts {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFTS) ?? '{}') as Drafts;
    return Object.fromEntries(Object.entries(all).filter(([, d]) => typeof d?.text === 'string' && Date.now() - d.at < DRAFT_DAYS * 86_400_000));
  } catch {
    return {};
  }
}
export const readDraft = (key: string) => drafts()[key]?.text ?? '';
export function writeDraft(key: string, text: string) {
  try {
    const { [key]: _old, ...rest } = drafts();
    localStorage.setItem(DRAFTS, JSON.stringify(text.trim() ? { ...rest, [key]: { text, at: Date.now() } } : rest));
  } catch {
    // Depolama kapalı ya da dolu: taslak yalnızca ekranda kalır.
  }
}
