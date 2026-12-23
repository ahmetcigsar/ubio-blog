// "Süz" penceresi: tür, yazı, dil, konu, yıldızlı ve yanıt bekleyen. Seçilenler listenin üstünde kaldırılabilir etiketler olarak durur.
import { panelLocale, pt } from '@/lib/pt';
import { X } from 'lucide-react';
import { FilterButton, filterSelect } from '@/components/admin/ListBar';
import { cn } from '@/lib/utils';
import type { InboxFacets, InboxFilter } from './shared';

const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames([panelLocale()], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Görünüm ve arama dışındaki süzgeçler. */
export function chipsOf(f: InboxFilter, facets: InboxFacets): { key: keyof InboxFilter; label: string }[] {
  return [
    ...(f.type ? [{ key: 'type' as const, label: f.type === 'comment' ? pt('Comments') : pt('Messages') }] : []),
    ...(f.unanswered ? [{ key: 'unanswered' as const, label: pt('Awaiting a reply') }] : []),
    ...(f.starred ? [{ key: 'starred' as const, label: pt('Starred') }] : []),
    ...(f.post ? [{ key: 'post' as const, label: facets.posts.find((p) => p.id === f.post)?.title ?? pt('Post') }] : []),
    ...(f.topic ? [{ key: 'topic' as const, label: f.topic }] : []),
    ...(f.locale ? [{ key: 'locale' as const, label: languageName(f.locale) }] : []),
  ];
}

export function FilterMenu({ filter, facets, onChange }: { filter: InboxFilter; facets: InboxFacets; onChange: (patch: Partial<InboxFilter>) => void }) {
  const n = chipsOf(filter, facets).length;
  const field = cn(filterSelect, 'w-full');
  return (
    <FilterButton active={n} labelled onClear={() => onChange({ type: undefined, post: undefined, topic: undefined, locale: undefined, unanswered: undefined, starred: undefined })}>
      {/* Yazı yalnızca yorumlarda, konu yalnızca mesajlarda vardır: biri seçilince ötekiyle çelişen seçim kalkar. */}
      <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Type')}</span>
        <select className={field} value={filter.type ?? ''} onChange={(e) => {
          const type = (e.target.value || undefined) as InboxFilter['type'];
          onChange({ type, ...(type === 'message' ? { post: undefined } : type === 'comment' ? { topic: undefined } : {}) });
        }}>
          <option value="">{pt('Comments and messages')}</option>
          <option value="comment">{pt('Comments')}</option>
          <option value="message">{pt('Messages')}</option>
        </select>
      </label>
      {facets.posts.length > 0 && filter.type !== 'message' && (
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Post')}</span>
          <select className={field} value={filter.post ?? ''} onChange={(e) => onChange({ post: Number(e.target.value) || undefined, topic: undefined })}>
            <option value="">{pt('All posts ##filter')}</option>
            {facets.posts.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
      )}
      {facets.topics.length > 0 && filter.type !== 'comment' && (
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Topic')}</span>
          <select className={field} value={filter.topic ?? ''} onChange={(e) => onChange({ topic: e.target.value || undefined, post: undefined })}>
            <option value="">{pt('All topics')}</option>
            {facets.topics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      )}
      {facets.locales.length > 1 && (
        <label className="grid gap-1"><span className="text-xs text-muted-foreground">{pt('Language')}</span>
          <select className={field} value={filter.locale ?? ''} onChange={(e) => onChange({ locale: e.target.value || undefined })}>
            <option value="">{pt('All languages')}</option>
            {facets.locales.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
          </select>
        </label>
      )}
      <label className="check"><input type="checkbox" className="size-4" checked={Boolean(filter.unanswered)} onChange={(e) => onChange({ unanswered: e.target.checked || undefined })} />{pt('Awaiting a reply')}</label>
      <label className="check"><input type="checkbox" className="size-4" checked={Boolean(filter.starred)} onChange={(e) => onChange({ starred: e.target.checked || undefined })} />{pt('Starred')}</label>
    </FilterButton>
  );
}

export function FilterChips({ filter, facets, onChange }: { filter: InboxFilter; facets: InboxFacets; onChange: (patch: Partial<InboxFilter>) => void }) {
  const chips = chipsOf(filter, facets);
  if (!chips.length) return null;
  return (
    <ul className="mb-3 flex flex-wrap items-center gap-1.5" aria-label={pt('Active filters')}>
      {chips.map((c) => (
        <li key={c.key}>
          <button type="button" onClick={() => onChange({ [c.key]: undefined })} aria-label={pt('Remove the filter {name}', { name: c.label })} className="inline-flex max-w-64 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium hover:bg-accent pointer-coarse:py-2">
            <span className="truncate">{c.label}</span><X className="size-3 shrink-0" />
          </button>
        </li>
      ))}
    </ul>
  );
}
