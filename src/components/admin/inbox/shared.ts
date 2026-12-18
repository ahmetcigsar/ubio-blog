// Gelen kutusunun ortak parçaları: süzgeçler, durum etiketleri, tarih biçimleri.
import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import type { InboxAction, InboxCounts, InboxItem } from '@/lib/server/inbox';

export type Filter = 'open' | 'unanswered' | 'all' | 'comments' | 'messages' | 'spam';
export type { InboxAction, InboxCounts, InboxItem };

export const isOpen = (i: InboxItem) => i.status === 'pending' || i.status === 'unread' || Boolean(i.unseen);
export const isUnanswered = (i: InboxItem) => i.type === 'message' && i.status !== 'spam' && !i.repliedAt && !i.closed;

export const FILTERS: { key: Filter; label: string; match: (i: InboxItem) => boolean; count?: keyof InboxCounts }[] = [
  { key: 'open', get label() { return pt('Pending'); }, match: isOpen, count: 'open' },
  { key: 'unanswered', get label() { return pt('Unanswered'); }, match: isUnanswered, count: 'unanswered' },
  { key: 'all', get label() { return pt('All'); }, match: (i) => i.status !== 'spam' },
  { key: 'comments', get label() { return pt('Comments'); }, match: (i) => i.type === 'comment' && i.status !== 'spam' },
  { key: 'messages', get label() { return pt('Messages'); }, match: (i) => i.type === 'message' && i.status !== 'spam' },
  { key: 'spam', get label() { return pt('Spam'); }, match: (i) => i.status === 'spam', count: 'spam' },
];
export const filterOf = (key: string | null | undefined) => FILTERS.find((f) => f.key === key) ?? FILTERS[0]!;

export const STATUS: Record<InboxItem['status'], { label: string; tone: string }> = {
  pending: { get label() { return pt('Awaiting approval'); }, tone: 'var(--watch)' },
  approved: { get label() { return pt('Published'); }, tone: 'var(--read)' },
  spam: { get label() { return pt('Spam'); }, tone: 'var(--muted-foreground)' },
  unread: { get label() { return pt('Unread'); }, tone: 'var(--signal)' },
  read: { get label() { return pt('Read ##status'); }, tone: 'var(--muted-foreground)' },
};

export const SPAM_REASON: Record<string, string> = {
  get blocked() { return pt('the source is blocked'); },
  get word() { return pt('it contains a word from the spam list'); },
  get links() { return pt('it contains too many links'); },
  get manual() { return pt('you marked it'); },
};

/** Satırdaki küçük durum noktası: açık işlerde görünür. */
export const dotOf = (i: InboxItem) => (i.unseen ? { label: pt('Not seen yet'), tone: 'var(--write)' } : isOpen(i) ? STATUS[i.status] : null);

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

/** İşlemin ekrandaki karşılığı (sunucu onaylamadan önce gösterilir). */
export function patchOf(i: InboxItem, action: InboxAction): Partial<InboxItem> | null {
  switch (action) {
    case 'approve': return { status: 'approved', unseen: false };
    case 'pending': return { status: 'pending', unseen: false };
    case 'spam': return { status: 'spam', unseen: false };
    case 'read': return { status: 'read' };
    case 'unread': return { status: 'unread' };
    case 'seen': return { unseen: false };
    case 'close': return { closed: true, status: i.status === 'unread' ? 'read' : i.status };
    case 'reopen': return { closed: false };
    default: return null;
  }
}

/** Geri al: öğeyi önceki durumuna döndüren işlem. */
export function undoOf(before: InboxItem, action: InboxAction): InboxAction | null {
  if (action === 'close') return 'reopen';
  if (action === 'reopen') return 'close';
  if (action === 'seen') return null;
  if (before.type === 'comment') return before.status === 'approved' ? 'approve' : before.status === 'spam' ? 'spam' : 'pending';
  return before.status === 'spam' ? 'spam' : before.status === 'unread' ? 'unread' : 'read';
}

export const DONE_LABEL: Partial<Record<InboxAction, string>> = {
  get approve() { return pt('Comment approved'); },
  get pending() { return pt('Comment unpublished'); },
  get spam() { return pt('Marked as spam'); },
  get read() { return pt('Read ##status'); },
  get unread() { return pt('Marked as unread'); },
  get close() { return pt('Marked as needing no reply'); },
  get reopen() { return pt('Back among unanswered messages'); },
};
