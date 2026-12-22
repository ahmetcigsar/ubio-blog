// Kişi kartı: aynı e-postadan gelen yorum ve mesajlar, abonelik ve güvenilen yorumcu bilgisi; KVKK talepleri için
// verilerin dışa aktarılması ve silinmesi.
import { pt } from '@/lib/pt';
import { useEffect, useState } from 'react';
import { BadgeCheck, Download, Loader2, Search, Trash2 } from 'lucide-react';
import type { InboxPerson } from '@/lib/server/inbox';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { ago, STATUS } from './shared';

const cache = new Map<string, InboxPerson>();

export function PersonCard({ email, onSearch, onOpen, onForget, version }: { email: string; onSearch: (q: string) => void; onOpen: (key: string) => void; onForget: (email: string) => void; version: number }) {
  const [person, setPerson] = useState<InboxPerson | null>(cache.get(email) ?? null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setError('');
    setPerson(cache.get(email) ?? null);
    api<InboxPerson>(`/api/admin/inbox?person=${encodeURIComponent(email)}`)
      .then((p) => {
        cache.set(email, p);
        if (live) setPerson(p);
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
    // `version`: gelen kutusunda bir işlem yapılınca kart tazelenir.
  }, [email, version]);

  if (error) return <p className="text-xs text-destructive">{error}</p>;
  if (!person) return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{pt('Loading…')}</p>;
  const c = person.comments;
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-x-4 gap-y-2 text-[0.8125rem]">
        <div><dt className="text-xs text-muted-foreground">{pt('Published comments')}</dt><dd className="tnum font-medium">{c.approved}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{pt('Awaiting approval')}</dt><dd className="tnum font-medium">{c.pending}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{pt('Messages')}</dt><dd className="tnum font-medium">{person.messages}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{pt('Spam')}</dt><dd className="tnum font-medium">{c.spam}</dd></div>
      </dl>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {person.trusted && <span className="inline-flex items-center gap-1 text-read"><BadgeCheck className="size-3.5" />{pt('Trusted commenter: has an approved comment')}</span>}
        {person.subscriber && <span>{person.subscriber === 'confirmed' ? pt('Newsletter subscriber') : pt('Newsletter subscription not confirmed')}</span>}
        {person.firstAt && <span>{pt('First seen {ago}', { ago: ago(person.firstAt) })}</span>}
      </p>
      {person.recent.length > 1 && (
        <ul className="divide-y rounded-lg border">
          {person.recent.map((i) => (
            <li key={i.key}>
              <button type="button" onClick={() => onOpen(i.key)} className="flex w-full items-baseline gap-2 px-3 py-2 text-start text-[0.8125rem] hover:bg-accent/50">
                <span className="shrink-0 text-xs" style={{ color: STATUS[i.status].tone }}>{i.type === 'comment' ? pt('Comment') : pt('Message')}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.body}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{ago(i.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" onClick={() => onSearch(email)}><Search />{pt('Show all')}</Button>
        <Button size="sm" variant="ghost" asChild><a href={`/api/admin/inbox?export=${encodeURIComponent(email)}`} download data-dogrula><Download />{pt('Export data')}</a></Button>
        <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onForget(email)}><Trash2 />{pt('Delete all data')}</Button>
      </div>
    </div>
  );
}
