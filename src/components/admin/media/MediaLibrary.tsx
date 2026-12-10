import { useEffect, useMemo, useState } from 'react';
import { Heart, LayoutGrid, List, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Toaster } from '@/components/admin/ui/sonner';
import { cn } from '@/lib/utils';
import { GROUPS, type Group, type Kind } from './kinds';
import { Rating } from './Rating';

export interface LibraryItem {
  id: number;
  kind: Kind;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  favorite: boolean;
  consumedAt: string;
  image: string | null;
}
type Sort = 'date' | 'rating' | 'title';
type View = 'grid' | 'list';
const PAGE = 60;
export const FLASH_KEY = 'yonetim-bildirim';

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const yearOf = (iso: string) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Europe/Istanbul' }).format(new Date(iso)));
const day = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'Europe/Istanbul' }).format(new Date(iso));

/** Kayıtların kapaklı ızgarası: arama, sıralama, favori süzgeci; puan ve favori yerinde değişir. */
export default function MediaLibrary({ group, items: initial }: { group: Group; items: LibraryItem[] }) {
  const g = GROUPS[group];
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const [favOnly, setFavOnly] = useState(false);
  const [view, setView] = useState<View>('grid');
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    const v = localStorage.getItem('yonetim-kayit-gorunum');
    if (v === 'list' || v === 'grid') setView(v);
    const flash = sessionStorage.getItem(FLASH_KEY);
    if (flash) {
      sessionStorage.removeItem(FLASH_KEY);
      toast.success(flash);
    }
  }, []);
  useEffect(() => setLimit(PAGE), [query, sort, favOnly]);

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    const list = items.filter((i) => (!favOnly || i.favorite) && (!q || norm(`${i.title} ${i.creator ?? ''} ${i.year ?? ''}`).includes(q)));
    if (sort === 'rating') list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.consumedAt.localeCompare(a.consumedAt));
    else if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    else list.sort((a, b) => b.consumedAt.localeCompare(a.consumedAt) || b.id - a.id);
    return list;
  }, [items, query, sort, favOnly]);

  // Tarihe göre sıralıyken yıllara bölünür.
  const sections = useMemo(() => {
    const shown = filtered.slice(0, limit);
    if (sort !== 'date') return [{ key: 'all', label: null as string | null, items: shown }];
    const out: { key: string; label: string | null; items: LibraryItem[] }[] = [];
    for (const it of shown) {
      const y = String(yearOf(it.consumedAt));
      const last = out.at(-1);
      if (last?.key === y) last.items.push(it);
      else out.push({ key: y, label: y, items: [it] });
    }
    return out;
  }, [filtered, limit, sort]);
  const yearCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filtered) m.set(String(yearOf(it.consumedAt)), (m.get(String(yearOf(it.consumedAt))) ?? 0) + 1);
    return m;
  }, [filtered]);

  const patch = async (id: number, change: Partial<Pick<LibraryItem, 'rating' | 'favorite'>>) => {
    const before = items.find((i) => i.id === id);
    if (!before) return;
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
    try {
      const res = await fetch(`/api/yonetim/kayit?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      if ('favorite' in change) toast(change.favorite ? `${before.title} favorilere eklendi` : `${before.title} favorilerden çıkarıldı`);
    } catch (e) {
      setItems((list) => list.map((i) => (i.id === id ? before : i)));
      toast.error((e as Error).message || 'Değişiklik kaydedilemedi.');
    }
  };
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem('yonetim-kayit-gorunum', v);
  };

  const control = 'h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';

  return (
    <div style={{ ['--c' as string]: `var(--${g.tone})` }}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1 basis-full sm:basis-auto">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${g.label} içinde ara`} aria-label="Ara" className={cn(control, 'w-full pl-9')} />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sırala" className={cn(control, 'flex-1 pr-8 sm:flex-none')}>
          <option value="date">En yeni</option>
          <option value="rating">En yüksek puan</option>
          <option value="title">Ada göre</option>
        </select>
        <button
          type="button"
          onClick={() => setFavOnly((v) => !v)}
          aria-pressed={favOnly}
          aria-label="Yalnızca favoriler"
          className={cn(control, 'flex items-center gap-1.5', favOnly && 'border-[color:var(--c)] text-[color:var(--c)]')}
        >
          <Heart className="size-4" style={favOnly ? { fill: 'currentColor' } : undefined} /><span className="hidden sm:inline">Favoriler</span>
        </button>
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Görünüm">
          {([['grid', LayoutGrid, 'Izgara'], ['list', List, 'Liste']] as const).map(([v, Icon, label]) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} aria-label={label} title={label} onClick={() => changeView(v)}
              className={cn('grid h-8 w-9 place-items-center rounded-md', view === v ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{g.empty}</p>
          <p className="mt-1 text-sm text-muted-foreground">Arayıp seçmek yeterli: kapak ve bilgiler kendiliğinden gelir.</p>
          <a className="btn mt-5" href={`/yonetim/medya/yeni?tur=${group}`}>{g.short} ekle</a>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Bu aramaya uyan kayıt yok.
          <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-foreground" onClick={() => { setQuery(''); setFavOnly(false); }}><X className="size-3.5" />Süzgeci temizle</button>
        </div>
      ) : (
        <div className="grid gap-8">
          {sections.map((s) => (
            <section key={s.key} aria-label={s.label ?? undefined}>
              {s.label && (
                <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold">
                  {s.label}<span className="tnum text-xs font-normal text-muted-foreground">{yearCounts.get(s.key)}</span>
                </h2>
              )}
              {view === 'grid' ? (
                <ul className={cn('grid gap-x-4 gap-y-6', 'grid-cols-2', g.square ? 'sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]' : 'sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]')}>
                  {s.items.map((it) => (
                    <li key={it.id} className="group relative min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_18rem]">
                      <a href={`/yonetim/medya/${it.id}`} className="block no-underline">
                        <span className={cn('relative block overflow-hidden rounded-xl border bg-muted shadow-tile transition-transform duration-300 group-hover:-translate-y-0.5', g.square ? 'aspect-square' : 'aspect-[2/3]')}>
                          {it.image ? (
                            <img src={it.image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                          ) : (
                            <span className="grid size-full place-items-center p-3 text-center text-sm font-semibold text-muted-foreground" style={{ background: 'radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, var(--c) 22%, transparent), transparent 70%)' }}>{it.title}</span>
                          )}
                        </span>
                        <span className="mt-2 block truncate text-sm font-medium">{it.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{[it.kind === 'series' ? 'Dizi' : null, it.creator, it.year].filter(Boolean).join(' · ') || '—'}</span>
                      </a>
                      <div className="mt-1.5"><Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} /></div>
                      <button
                        type="button"
                        onClick={() => patch(it.id, { favorite: !it.favorite })}
                        aria-pressed={it.favorite}
                        aria-label={it.favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                        className={cn(
                          'absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-opacity',
                          it.favorite ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
                        )}
                      >
                        <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
                  {s.items.map((it) => (
                    <li key={it.id} className="flex items-center gap-3.5 border-b px-4 py-2.5 last:border-b-0">
                      <a href={`/yonetim/medya/${it.id}`} className={cn('w-10 shrink-0 overflow-hidden rounded-md bg-muted', g.square ? 'aspect-square' : 'aspect-[2/3]')} tabIndex={-1} aria-hidden="true">
                        {it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}
                      </a>
                      <a href={`/yonetim/medya/${it.id}`} className="min-w-0 flex-1 no-underline">
                        <span className="block truncate font-medium hover:underline hover:underline-offset-4">{it.title}</span>
                        <span className="block truncate text-[0.8125rem] text-muted-foreground">{[it.kind === 'series' ? 'Dizi' : null, it.creator, it.year].filter(Boolean).join(' · ')}</span>
                      </a>
                      <span className="tnum hidden w-16 shrink-0 text-right text-xs text-muted-foreground sm:block">{day(it.consumedAt)}</span>
                      <Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} />
                      <button type="button" onClick={() => patch(it.id, { favorite: !it.favorite })} aria-pressed={it.favorite} aria-label={it.favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                        <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {filtered.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="btn ghost justify-self-center">
              Daha fazla göster <span className="tnum text-muted-foreground">({filtered.length - limit})</span>
            </button>
          )}
        </div>
      )}
      <Toaster position="bottom-center" />
    </div>
  );
}
