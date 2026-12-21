import { pt } from '@/lib/pt';
import { adm } from '@/lib/admin-path';
import { toInputDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { ArrowLeft, Check, FileText, Library, Lightbulb, ListOrdered, ListPlus, Loader2, PencilLine, Search, SlidersHorizontal, X } from 'lucide-react';
import { toast } from 'sonner';
import type { AddLookup, FoundResult } from '@/lib/server/add';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { api } from './api';
import { Rating } from './media/Rating';
import { DRAFT_KEY, FLASH_KEY, SOURCE_LABEL, defaultKind, sourcesOf, type Cat } from './media/kinds';
import { ADD_EVENT, ADDED_EVENT, type AddedEntry, type CreateItem } from './nav';

type Status = 'done' | 'current' | 'planned';
/** Seçilen sonuç ve konabileceği bölümler; elle eklenende sonuç yalnızca başlıktır. */
interface Chosen { result: FoundResult; sections: Cat[] }

const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const row = 'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm select-none data-[selected=true]:bg-accent';
const heading = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/**
 * Ekleme kutusu: "Yeni" düğmesi, telefondaki + ve ⌘K buradan ekler. Boşken türler kart olarak görünür; bir ad yazılınca
 * bölümlerin kaynaklarında birlikte aranır, bağlantı yapıştırılınca ne olduğu anlaşılır. Seçilen sonuç sayfadan
 * çıkmadan, yalnızca durum, puan ve notla eklenir; gerisi "Ayrıntılar" ile tam formda.
 */
export default function AddBox({ create, sections }: { create: CreateItem[]; sections: Cat[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<AddLookup | null>(null);
  const [failed, setFailed] = useState('');
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [busy, setBusy] = useState(false);
  // Kutu açıkken eklenen son kaydın bölümü: kayıt listesindeyken kapanınca liste tazelenir.
  const added = useRef<{ section: number; title: string } | null>(null);
  const term = query.trim();
  const waiting = term.length > 1 && !found && !failed;

  useEffect(() => {
    const show = (q = '') => {
      setQuery(q);
      setChosen(null);
      setOpen(true);
    };
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest('[data-ekle]')) show();
    };
    const onEvent = (e: Event) => show(String((e as CustomEvent).detail ?? ''));
    document.addEventListener('click', onClick);
    window.addEventListener(ADD_EVENT, onEvent);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener(ADD_EVENT, onEvent);
    };
  }, []);

  // Yazdıkça arama: eski isteğin yanıtı yenisinin üzerine yazmasın diye her değişiklikte iptal edilir.
  useEffect(() => {
    setFound(null);
    setFailed('');
    if (!open || term.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      api<AddLookup>(`/api/admin/add?q=${encodeURIComponent(term)}`, { signal: ctl.signal }, pt('The search failed.'))
        .then(setFound)
        .catch((e: Error) => { if (!ctl.signal.aborted) setFailed(e.message); });
    }, 400);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [term, open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setChosen(null);
    const last = added.current;
    added.current = null;
    if (last && location.pathname.replace(/\/$/, '') === adm('/entries')) {
      sessionStorage.setItem(FLASH_KEY, `${pt('Added')}: ${last.title}`);
      location.href = adm(`/entries?category=${last.section}`);
    }
  };
  const go = (href: string) => {
    close();
    location.href = href;
  };

  const title = (found?.title || term).slice(0, 200);
  /** Başlıklı bir taslak açar; bağlantı varsa metne yazılır. `write`: düzenleyiciye gider, yoksa fikir olarak kalır. */
  const draft = async (write: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const body = found?.link ? `[${title.replace(/[[\]]/g, '')}](${found.link})\n\n` : '';
      const { id } = await api<{ id: number }>('/api/admin/posts', { method: 'POST', json: { action: 'idea', title, body } }, pt('Could not be saved.'));
      if (write) return go(adm(`/posts/${id}`));
      toast.success(pt('Idea saved: {title}', { title }), { action: { label: pt('Start writing'), onClick: () => (location.href = adm(`/posts/${id}`)) } });
      close();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const byHand = () => {
    // Kaynağı olmayan bölüm (Projeler, Yer imleri) elle doldurulur: varsa önce o önerilir.
    const order = [...sections].sort((a, b) => Number(Boolean(a.source)) - Number(Boolean(b.source)));
    setChosen({ sections: order, result: { source: 'manual', sourceId: '', kind: 'other', title, creator: null, year: null, imageUrl: null, externalUrl: found?.link ?? null, existingId: null } });
  };

  const groups = (found?.groups ?? []).map((g) => ({ ...g, cats: g.sections.map((id) => sections.find((s) => s.id === id)).filter((s): s is Cat => Boolean(s)) })).filter((g) => g.cats.length);
  const hits = groups.filter((g) => g.results.length);
  const errors = [...new Set(groups.map((g) => g.error).filter(Boolean))];
  const names = useMemo(() => [...new Set(sections.flatMap((s) => sourcesOf(s)).filter((s) => s !== 'youtube').map((s) => SOURCE_LABEL[s]))].join(', '), [sections]);

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogContent
        showCloseButton={false}
        className="top-[8dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
        onEscapeKeyDown={(e) => {
          // Seçim adımında Esc bir adım geri gider.
          if (!chosen) return;
          e.preventDefault();
          setChosen(null);
        }}
      >
        <DialogTitle className="sr-only">{pt('What would you like to add?')}</DialogTitle>
        <DialogDescription className="sr-only">{pt('Type a name or paste a link, then choose what it is.')}</DialogDescription>
        {chosen ? (
          <QuickEntry
            key={`${chosen.result.source}-${chosen.result.sourceId}`}
            chosen={chosen}
            onBack={() => setChosen(null)}
            onAdded={(entry, again) => {
              added.current = { section: entry.section, title: entry.title };
              if (again || location.pathname.replace(/\/$/, '') !== adm('/entries'))
                toast.success(`${pt('Added')}: ${entry.title}`, { action: { label: pt('Edit'), onClick: () => (location.href = adm(`/entries/${entry.id}`)) } });
              if (!again) return close();
              setChosen(null);
              setQuery('');
            }}
            onDetails={go}
          />
        ) : (
          <CommandPrimitive shouldFilter={false} loop className="flex flex-col" label={pt('What would you like to add?')}>
            <div className="flex h-14 items-center gap-2.5 border-b px-4">
              {waiting ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <Search className="size-4 shrink-0 text-muted-foreground" />}
              <CommandPrimitive.Input
                autoFocus
                value={query}
                onValueChange={setQuery}
                maxLength={500}
                placeholder={pt('What would you like to add? A name or a link…')}
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-[0.9375rem]"
              />
              <button type="button" onClick={close} className="shrink-0 text-sm text-muted-foreground hover:text-foreground">{pt('Close')}</button>
            </div>
            <CommandPrimitive.List className="max-h-[min(32rem,62dvh)] scroll-py-2 overflow-y-auto overscroll-contain p-2">
              {term.length < 2 ? (
                <CommandPrimitive.Group className="[&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:grid-cols-2 [&_[cmdk-group-items]]:gap-2 sm:[&_[cmdk-group-items]]:grid-cols-3">
                  {create.map((c) => (
                    <CommandPrimitive.Item key={c.href} value={c.href} onSelect={() => go(c.href)}
                      style={{ '--ton': `var(--${c.tone})` } as React.CSSProperties}
                      className="flex h-[5.25rem] cursor-pointer flex-col justify-between rounded-xl border bg-card p-3 text-sm font-semibold select-none transition-colors data-[selected=true]:border-(--ton)/55 data-[selected=true]:bg-(--ton)/8">
                      <span aria-hidden className="ikon-kutu size-8 rounded-lg">{c.kind === 'post' ? <FileText /> : c.kind === 'idea' ? <Lightbulb /> : c.kind === 'list' ? <ListOrdered /> : <Library />}</span>
                      <span className="truncate">{c.label}</span>
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              ) : waiting ? (
                // Sonuçlar gelmeden seçenek çıkmaz: erken basılan Enter yanlış şeyi eklemesin.
                <div className="grid gap-1 p-1" role="status" aria-label={pt('Searching…')}>
                  {[0, 1, 2].map((i) => <div key={i} className="flex items-center gap-3 p-1.5"><span className="h-12 w-9 animate-pulse rounded-md bg-muted" /><span className="h-4 w-1/2 animate-pulse rounded bg-muted" /></div>)}
                </div>
              ) : (
                <>
                  {hits.map((g) => (
                    <CommandPrimitive.Group key={g.source} heading={g.cats.map((c) => c.title).join(' · ')} className={heading}>
                      {g.results.map((r) => (
                        <CommandPrimitive.Item key={r.sourceId} value={`${r.source}-${r.sourceId}`} className={row}
                          onSelect={() => (r.existingId ? go(adm(`/entries/${r.existingId}`)) : setChosen({ result: r, sections: g.cats }))}>
                          <Cover src={r.imageUrl} square={g.cats[0]!.square} className="w-9" />
                          <span className="grid min-w-0 flex-1">
                            <span className="truncate font-medium">{r.title}</span>
                            <span className="truncate text-xs text-muted-foreground">{meta(r)}</span>
                          </span>
                          {r.existingId && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Check className="size-3.5" />{pt('Already added')}</span>}
                        </CommandPrimitive.Item>
                      ))}
                    </CommandPrimitive.Group>
                  ))}
                  <CommandPrimitive.Group heading={hits.length ? pt('Something else') : pt('What is it?')} className={heading}>
                    <CommandPrimitive.Item value="write" onSelect={() => void draft(true)} className={row}>
                      <FileText className="size-4 shrink-0" style={{ color: 'var(--write)' }} /><span className="min-w-0 flex-1 truncate">{pt('Start a post: “{title}”', { title })}</span>
                    </CommandPrimitive.Item>
                    <CommandPrimitive.Item value="idea" onSelect={() => void draft(false)} className={row}>
                      <Lightbulb className="size-4 shrink-0" style={{ color: 'var(--caution)' }} /><span className="min-w-0 flex-1 truncate">{pt('Save as an idea: “{title}”', { title })}</span>
                    </CommandPrimitive.Item>
                    {sections.length > 0 && (
                      <CommandPrimitive.Item value="hand" onSelect={byHand} className={row}>
                        <PencilLine className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{pt('Add an entry by hand: “{title}”', { title })}</span>
                      </CommandPrimitive.Item>
                    )}
                  </CommandPrimitive.Group>
                  {[...errors, failed].filter(Boolean).map((e) => <p key={e} className="px-2.5 pt-2 text-xs text-muted-foreground" role="status">{e}</p>)}
                </>
              )}
            </CommandPrimitive.List>
            {names && <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{pt('Searched as you type in: {names}.', { names })}</p>}
          </CommandPrimitive>
        )}
      </DialogContent>
    </Dialog>
  );
}

const meta = (r: FoundResult) => [r.kind === 'series' ? pt('Series ##tv') : null, r.creator, r.year].filter(Boolean).join(' · ');

function Cover({ src, square, className }: { src: string | null; square: boolean; className?: string }) {
  return (
    <span className={cn('block shrink-0 overflow-hidden rounded-md border bg-muted', square ? 'aspect-square' : 'aspect-[2/3]', className)}>
      {src && <img src={src} alt="" loading="lazy" className="size-full object-cover" />}
    </span>
  );
}

/** Kısa kayıt formu: durum, puan ve not. Tarih bugündür; kişi, yıl, kapak ve bağlantı sonuçtan gelir. */
function QuickEntry({ chosen: { result, sections }, onBack, onAdded, onDetails }: {
  chosen: Chosen;
  onBack: () => void;
  onAdded: (entry: { id: number; section: number; title: string }, again: boolean) => void;
  onDetails: (href: string) => void;
}) {
  const manual = result.source === 'manual';
  const [section, setSection] = useState(sections[0]!);
  const [title, setTitle] = useState(result.title);
  const [status, setStatus] = useState<Status>('done');
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');
  // Eklenecek listeler: seçenekler kutu açılınca bir kez yüklenir (akıllı listeler hariç).
  const [lists, setLists] = useState<{ id: number; title: string; published: boolean }[] | null>(null);
  const [inLists, setInLists] = useState<number[]>([]);
  useEffect(() => {
    api<{ id: number; title: string; published: boolean }[]>('/api/admin/list', {}).then(setLists).catch(() => setLists([]));
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => first.current?.focus(), []);

  // Henüz izlenmemiş, okunmamış kaydın puanı olmaz.
  const fields = () => ({
    categoryId: section.id, kind: manual ? defaultKind(section) : result.kind, source: result.source, sourceId: result.sourceId, title: title.trim(),
    creator: result.creator ?? '', year: result.year ? String(result.year) : '', externalUrl: result.externalUrl ?? '', imageUrl: result.imageUrl ?? '',
    status, rating: status === 'planned' ? null : rating, note,
  });
  const save = async (again: boolean) => {
    if (saving) return;
    if (!title.trim()) return setError(pt('Type a title or choose a search result.'));
    setSaving(true);
    setError('');
    const body = new FormData();
    for (const [k, v] of Object.entries(fields())) body.append(k, v === null ? '' : String(v));
    body.append('consumedAt', toInputDate(new Date()));
    body.append('lists', JSON.stringify(inLists));
    try {
      const { id, skipped } = await api<{ id: number; skipped?: string[] }>('/api/admin/entry', { method: 'POST', body }, pt('The entry could not be saved.'));
      if (skipped?.length) toast.warning(skipped.join(' '));
      const added: AddedEntry = { id, categoryId: section.id, title: title.trim(), creator: result.creator, year: result.year, image: result.imageUrl, status, rating: status === 'planned' ? null : rating };
      window.dispatchEvent(new CustomEvent(ADDED_EVENT, { detail: added }));
      onAdded({ id, section: section.id, title: title.trim() }, again);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  const details = () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...fields(), lists: inLists }));
    onDetails(adm(`/entries/new?category=${section.id}&draft=1`));
  };

  return (
    <form
      style={{ ['--c' as string]: `var(--${section.tone})` }}
      className="flex max-h-[84dvh] flex-col"
      onSubmit={(e) => { e.preventDefault(); void save(false); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(false); } }}
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}><ArrowLeft />{pt('Back')}</Button>
        <span className="ms-auto flex items-center gap-2 pe-2 text-sm text-muted-foreground"><span className="size-2 rounded-full bg-(--c)" />{section.title}</span>
      </div>
      <div ref={first} tabIndex={-1} className="grid gap-4 overflow-y-auto p-4 outline-none sm:p-5">
        <div className="flex gap-4">
          {!manual && <Cover src={result.imageUrl} square={section.square} className="w-20" />}
          <div className="grid min-w-0 flex-1 content-start gap-1">
            {manual ? (
              <label className="grid gap-1.5"><span className={label}>{pt('Title')}</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} className="input" /></label>
            ) : (
              <><p className="text-base leading-snug font-semibold">{title}</p><p className="text-sm text-muted-foreground">{meta(result)}</p></>
            )}
          </div>
        </div>
        {sections.length > 1 && (
          <div className="grid min-w-0 gap-1.5">
            <span className={label}>{pt('Section ##entries')}</span>
            <div className="min-w-0"><Segmented label={pt('Section ##entries')} value={String(section.id)} onChange={(v) => setSection(sections.find((s) => String(s.id) === v)!)} options={sections.map((s) => ({ value: String(s.id), label: s.title }))} /></div>
          </div>
        )}
        {section.review && (
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div className="grid gap-1.5">
              <span className={label}>{pt('Status')}</span>
              <Segmented label={pt('Status')} value={status} onChange={setStatus} options={[{ value: 'done', label: pt('Done') }, { value: 'current', label: pt('In progress') }, { value: 'planned', label: pt('On my list') }]} />
            </div>
            {status !== 'planned' && <div className="grid gap-1.5"><span className={label}>{pt('Rating')}</span><Rating value={rating} onChange={setRating} size="lg" /></div>}
          </div>
        )}
        <label className="grid gap-1.5">
          <span className={label}>{pt('Short note')}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder={pt('A sentence that stayed with you…')} className="input h-auto min-h-18 py-2 [field-sizing:content]" />
        </label>
        {lists && lists.length > 0 && (
          <div className="grid gap-1.5">
            <span className={label}>{pt('Lists')}</span>
            <div className="flex flex-wrap items-center gap-2">
              {lists.filter((l) => inLists.includes(l.id)).map((l) => (
                <span key={l.id} className="inline-flex h-8 max-w-full items-center rounded-md border border-input bg-card ps-2.5 text-sm">
                  <span className="min-w-0 truncate">{l.title}</span>
                  <button type="button" onClick={() => setInLists((x) => x.filter((id) => id !== l.id))} aria-label={pt('Remove from “{title}”', { title: l.title })} className="grid size-8 shrink-0 place-items-center text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
                </span>
              ))}
              {lists.some((l) => !inLists.includes(l.id)) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm"><ListPlus />{pt('Add to a list')}</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-64 w-60 overflow-y-auto">
                    {lists.filter((l) => !inLists.includes(l.id)).map((l) => (
                      <DropdownMenuItem key={l.id} onSelect={() => setInLists((x) => [...x, l.id])}>
                        <span className="min-w-0 flex-1 truncate">{l.title}</span>
                        {!l.published && <span className="shrink-0 text-xs text-muted-foreground">{pt('Draft')}</span>}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        )}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t p-3">
        <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{pt('Add')}</Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => void save(true)}>{pt('Add, then another')}</Button>
        <Button type="button" variant="ghost" className="ms-auto" disabled={saving} onClick={details}><SlidersHorizontal />{pt('More details')}</Button>
      </div>
    </form>
  );
}
