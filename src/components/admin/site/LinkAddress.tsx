import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { FileText, Globe } from 'lucide-react';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { Segmented } from '@/components/admin/ui/segmented';
import { isExternal, isSafeUrl, tidyUrl } from '@/lib/menu';

export interface LinkTargetItem { label: string; url: string }

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Bağlantının adresi. "Dış adres" seçiliyken adres yazılır ya da yapıştırılır, öneri çıkmaz; "Sitedeki sayfa" seçiliyken
 *  sitenin sayfaları önerilir, yazılar ve kayıtlar yazdıkça aranır. `onPick` seçilen (ya da çıkınca tamamlanan) adresi ve önerilen adı verir. */
export default function LinkAddress({ id, value, targets, locale, siteHost, required, autoFocus, onChange, onPick }: {
  id: string; value: string; targets: LinkTargetItem[]; locale: string; siteHost: string; required: boolean; autoFocus: boolean;
  onChange: (value: string) => void; onPick: (item: LinkTargetItem) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<LinkTargetItem[]>([]);
  const [active, setActive] = useState(-1);
  const q = value.trim();
  const url = tidyUrl(q, siteHost);
  const external = isExternal(url);
  const [mode, setMode] = useState<'web' | 'site'>(q && !external ? 'site' : 'web');
  // Seçenek değişince ötekinde yazılan adres kaybolmaz: geri dönünce yerinde durur.
  const kept = useRef({ web: '', site: '' });
  const change = (next: 'web' | 'site') => {
    if (next === mode) return;
    kept.current[mode] = value;
    onChange(kept.current[next]);
    setMode(next);
    setOpen(false);
    setActive(-1);
  };

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, []);
  useEffect(() => {
    input.current?.setCustomValidity(q && !isSafeUrl(url) ? (mode === 'web' ? pt('Write the full address, such as example.com or https://example.com/page.') : pt('Pick a page from the list.')) : '');
  }, [q, url, mode]);
  useEffect(() => {
    if (!open || mode === 'web' || q.length < 2 || external || q.startsWith('/')) return setRemote([]);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/admin/link-search?dil=${locale}&q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((j: { items: { title: string; path: string }[] }) => setRemote(j.items.map((x) => ({ label: x.title, url: x.path }))))
        .catch(() => {});
    }, 150);
    return () => (clearTimeout(timer), ctrl.abort());
  }, [q, open, external, locale, mode]);

  const list = useMemo(() => {
    if (external || mode === 'web') return [];
    const terms = fold(q).split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    return [...targets.filter((x) => terms.every((w) => fold(`${x.label} ${x.url}`).includes(w))), ...remote].filter((x) => !seen.has(x.url) && seen.add(x.url)).slice(0, q ? 8 : 6);
  }, [q, external, targets, remote, mode]);
  const shown = open && list.length > 0;

  const pick = (x: LinkTargetItem) => {
    onPick(x);
    setOpen(false);
    setActive(-1);
  };
  /** Elle yazılan adres alandan çıkınca tamamlanır; ad boşsa sitenin adı önerilir. */
  const leave = () => {
    setOpen(false);
    if (isSafeUrl(url)) onPick({ url, label: targets.find((x) => x.url === url)?.label ?? hostOf(url) });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && shown) return void (e.preventDefault(), setOpen(false));
    if (e.key === 'Enter' && shown && active >= 0) return void (e.preventDefault(), pick(list[active]!));
    // Adres yazılıp Enter'a basılınca tamamlanır ve ad önerilir; satır açık kalır ki ad düzeltilebilsin.
    if (e.key === 'Enter' && q) return void (e.preventDefault(), leave());
    if (mode === 'web') return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!shown) return setOpen(true);
    setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % list.length : (i <= 0 ? list.length : i) - 1));
  };

  return (
    <div className="field">
      <label htmlFor={id}>{pt('Where it goes')}</label>
      <Segmented className="mb-1 justify-self-start" label={pt('Type of link')} value={mode} onChange={change} options={[{ value: 'web', label: pt('Another website') }, { value: 'site', label: pt('A page on this site') }]} />
      <input ref={input} id={id} value={value} onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(-1); }} onFocus={() => !q && setOpen(true)} onBlur={leave} onKeyDown={onKeyDown}
        required={required} maxLength={500} placeholder={mode === 'web' ? 'https://example.com' : pt('Search for a page, post or entry')} inputMode={mode === 'web' ? 'url' : undefined} autoComplete="off" autoCapitalize="off" spellCheck={false}
        {...(mode === 'site' && { role: 'combobox', 'aria-expanded': shown, 'aria-controls': `${id}-liste`, 'aria-autocomplete': 'list' as const, 'aria-activedescendant': shown && active >= 0 ? `${id}-${active}` : undefined })} />
      {/* Kartın taşan kısmı kırpıldığı için liste alanın altında, akışın içinde açılır. */}
      <ul id={`${id}-liste`} role="listbox" aria-label={pt('Pages of the site')} hidden={!shown} className="max-h-64 overflow-y-auto rounded-lg border bg-popover p-1">
        {list.map((x, i) => (
          <li key={x.url} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)} className={cn('flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-accent pointer-coarse:min-h-11', i === active && 'bg-accent')}>
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{x.label}</span>
            <span className="adres max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{x.url}</span>
          </li>
        ))}
      </ul>
      {external && url !== q && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Globe className="size-3.5" aria-hidden="true" />{url}</p>}
    </div>
  );
}
