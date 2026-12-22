// Gelen kutusunun adresteki süzgeci: panel sayfası, API ve tarayıcı aynı parametreleri okur ve yazar.
import type { InboxFilter, InboxView } from './server/inbox';

const VIEWS: readonly InboxView[] = ['todo', 'all', 'snoozed', 'spam'];
/** Eski adresler (?status=…): gönderilmiş e-postalardaki ve bildirimlerdeki bağlantılar çalışmaya devam etsin. */
const LEGACY: Record<string, InboxFilter> = {
  open: { view: 'todo' },
  unanswered: { view: 'todo', unanswered: true },
  all: { view: 'all' },
  comments: { view: 'all', type: 'comment' },
  messages: { view: 'all', type: 'message' },
  spam: { view: 'spam' },
};
const text = (v: string | null, max: number) => v?.trim().slice(0, max) || undefined;

export function readInboxFilter(p: URLSearchParams): InboxFilter {
  const view = VIEWS.find((v) => v === p.get('view'));
  const type = p.get('type');
  const post = Number(p.get('post'));
  const f: InboxFilter = {
    ...LEGACY[p.get('status') ?? ''],
    ...(view ? { view } : {}),
    ...(type === 'comment' || type === 'message' ? { type } : {}),
    ...(Number.isInteger(post) && post > 0 ? { post } : {}),
    ...(p.get('starred') === '1' ? { starred: true } : {}),
    ...(p.get('unanswered') === '1' ? { unanswered: true } : {}),
  };
  const q = text(p.get('q'), 100);
  if (q && q.length > 1) f.q = q;
  for (const [key, max] of [['locale', 20], ['topic', 60], ['source', 128]] as const) {
    const v = text(p.get(key), max);
    if (v) f[key] = v;
  }
  return f;
}

export function writeInboxFilter(f: InboxFilter): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v === true ? '1' : String(v));
  return p;
}
