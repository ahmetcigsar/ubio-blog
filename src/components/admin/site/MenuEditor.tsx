import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ExternalLink, GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { isExternal, isSafeUrl, MAX_MENU_NAME, tidyUrl, type MenuLink, type MenuLook, type Names } from '@/lib/menu';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { Switch } from '@/components/admin/ui/switch';
import MenuLookFields, { IconMark, toneColor } from './MenuLookFields';
import LinkAddress, { type LinkTargetItem } from './LinkAddress';

interface Entry { label: string; url: string; on: boolean; /** İçeriğin kendi düzenleme sayfası. */ edit: string | null }
/** Yazılar ve kategoriler: sırası da değişir. Yazılar'ın kimliği 0, kategorilerinki kendi numarasıdır. */
export interface MenuItem extends Entry { id: number; tone: string }
/** `top`: üst menüde duran sayfa (Hakkımda, İletişim); diğerleri alt bilgide ve telefon menüsünde. */
export interface MenuPage extends Entry { key: string; top: boolean }
interface Language { code: string; label: string; dir: 'ltr' | 'rtl' }
interface LinkRow extends MenuLook { id: number; url: string; names: Names; newTab?: boolean; off?: boolean; /** Adresten önerilen ad: elle değiştirilmediyse adresle birlikte yenilenir. */ auto?: string }

const keyOf = (id: number) => (id === 0 ? 'posts' : `k${id}`);
const filled = (names: Names) => Object.values(names).some((n) => n.trim());
const isEmpty = (l: LinkRow) => !l.url.trim() && !filled(l.names);
const without = (names: Names) => Object.fromEntries(Object.entries(names).filter(([, n]) => n.trim()));

/** Dil başına ad alanları; tek dilli sitede tek alan. */
function NameFields({ id, label, languages, value, placeholder, required, onChange }: { id: string; label: string; languages: Language[]; value: Names; placeholder?: string; required?: boolean; onChange: (names: Names) => void }) {
  return (
    <div className={cn('grid gap-3', languages.length > 1 && 'sm:grid-cols-2')}>
      {languages.map((l, i) => (
        <div className="field" key={l.code}>
          <label htmlFor={`${id}-${l.code}`}>{label}{languages.length > 1 && ` (${l.label})`}</label>
          <input id={`${id}-${l.code}`} value={value[l.code] ?? ''} onChange={(e) => onChange({ ...value, [l.code]: e.target.value })} maxLength={MAX_MENU_NAME} required={required && i === 0} placeholder={placeholder} lang={l.code} dir={l.dir} autoComplete="off" />
        </div>
      ))}
    </div>
  );
}

/** Site → Menü ve ana sayfa → Menü. Her satır tıklanınca açılır ve düzenlenir; anahtar gizler, tutamaç sıralar.
 *  Değerler formun gizli alanlarıyla gider: menuOrder, menuHidden, menu_<sayfa>, menuNames, menuLooks ve menuLinks (bkz. lib/menu). */
export default function MenuEditor({ initial, pages: initialPages, links: initialLinks, names: initialNames, looks: initialLooks, maxLinks, languages, targets, siteHost }: {
  initial: MenuItem[]; pages: MenuPage[]; links: MenuLink[]; names: Record<string, Names>; looks: Record<string, MenuLook>; maxLinks: number; languages: Language[]; targets: LinkTargetItem[]; siteHost: string;
}) {
  const main = languages[0]!.code;
  const [items, setItems] = useState(initial);
  const [pages, setPages] = useState(initialPages);
  const [names, setNames] = useState(initialNames);
  const [looks, setLooks] = useState(initialLooks);
  const [links, setLinks] = useState<LinkRow[]>(() => initialLinks.map((l, id) => ({ id, url: l.url, names: { ...l.names, [main]: l.names?.[main] ?? l.label }, newTab: l.newTab, off: l.off, tone: l.tone, icon: l.icon })));
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const nextId = useRef(initialLinks.length);
  const sort = useDragSort(items, (x) => x.id, setItems, () => {});
  const linkSort = useDragSort(links, (x) => x.id, setLinks, () => {});

  // Düğmeyle ve sürükleyerek yapılan değişiklikler girdi olayı üretmez: formun kaydet çubuğuna haber verilir.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    root.current?.closest('form')?.dispatchEvent(new Event('admin:dirty'));
  }, [items, pages, links, names, looks]);

  const valid = (l: LinkRow) => isEmpty(l) || (Boolean(l.names[main]?.trim()) && isSafeUrl(tidyUrl(l.url, siteHost)));
  const setLink = (id: number, patch: Partial<LinkRow>) => setLinks((all) => all.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const add = () => {
    const id = nextId.current++;
    setLinks((all) => [...all.filter((l) => !isEmpty(l)), { id, url: '', names: {} }]);
    setOpen(`l${id}`);
  };
  /** Satırı kapatır. Eksik bağlantı kapanmaz, hatası alanda gösterilir; hiç doldurulmamış bağlantı kaldırılır. */
  const close = (key: string) => {
    const link = links.find((l) => `l${l.id}` === key);
    if (link && !valid(link)) {
      for (const el of root.current!.querySelectorAll<HTMLInputElement>(`#menu-${key} input`)) if (!el.reportValidity()) return;
      return;
    }
    if (link && isEmpty(link)) setLinks((all) => all.filter((l) => l.id !== link.id));
    setOpen(null);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[aria-controls="menu-${key}"]`)?.focus());
  };

  /** Ögenin satırı; `body` satır açıkken görünür. */
  const row = ({ key, title, sub, on, toggle, handle, dot, isOpen = open === key, body }: { key: string; title: string; sub: string; on: boolean; toggle: (on: boolean) => void; handle?: ReactNode; dot?: ReactNode; isOpen?: boolean; body: ReactNode }) => (
    <>
      <div className="flex min-h-14 items-center gap-2 ps-1.5 pe-4">
        {handle ?? <span className="w-8 shrink-0" />}
        <button type="button" aria-expanded={isOpen} aria-controls={`menu-${key}`} onClick={() => (isOpen ? close(key) : setOpen(key))} className="group/edit flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-2 text-start focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none">
          <span className="grid w-4 shrink-0 place-items-center">{dot}</span>
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-sm font-medium', !on && 'text-muted-foreground')}>{title}</span>
            <span className="adres block truncate text-xs text-muted-foreground">{sub}</span>
          </span>
          <span className={cn('grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground group-hover/edit:bg-accent group-hover/edit:text-foreground', isOpen && 'bg-accent text-foreground')}><Pencil className="size-3.5" aria-hidden="true" /><span className="sr-only">{pt('Edit')}</span></span>
        </button>
        <Switch checked={on} onCheckedChange={toggle} aria-label={pt('Show {name} in the menu', { name: title })} />
      </div>
      {isOpen && (
        <div id={`menu-${key}`} className="grid gap-4 bg-muted/30 px-4 pt-3 pb-4 sm:ps-17" onKeyDown={(e: KeyboardEvent) => {
          // Enter formun tamamını göndermesin: satırı kapatır.
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.defaultPrevented) (e.preventDefault(), close(key));
        }}>{body}</div>
      )}
    </>
  );

  const done = (key: string) => <button type="button" className="btn small" onClick={() => close(key)}>{pt('Done')}</button>;
  /** Satırın başındaki işaret sitedeki gibi görünür: ikon, yoksa renk. */
  const markOf = (look: MenuLook, own?: string) => {
    const tone = look.tone ?? own;
    const color = tone && toneColor(tone);
    return look.icon ? <IconMark icon={look.icon} className="size-4" color={color} /> : color && <span className="size-2 rounded-full" style={{ background: color }} aria-hidden="true" />;
  };
  /** Yazılar, kategori ya da sayfa: menüdeki adı, rengi ve ikonu değişir, kendi adı ve adresi değişmez. */
  const entry = (key: string, x: Entry, rest: { toggle: (on: boolean) => void; handle?: ReactNode; tone?: string }) => {
    const own = names[key]?.[main]?.trim();
    return row({
      key, title: own || x.label, sub: own && own !== x.label ? `${x.label} · ${x.url}` : x.url, on: x.on, toggle: rest.toggle, handle: rest.handle, dot: markOf(looks[key] ?? {}, rest.tone),
      body: (
        <>
          <NameFields id={`menu-ad-${key}`} label={pt('Name in the menu')} languages={languages} value={names[key] ?? {}} placeholder={languages.length > 1 ? undefined : x.label} onChange={(v) => setNames((all) => ({ ...all, [key]: v }))} />
          <MenuLookFields value={looks[key] ?? {}} own={rest.tone} onChange={(v) => setLooks((all) => ({ ...all, [key]: v }))} />
          <p className="text-xs text-muted-foreground">{pt('Changes only the menus. If empty, its own name is shown.')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {done(key)}
            {x.edit && <a href={x.edit} className="btn ghost small no-underline">{key.startsWith('k') ? pt('Edit the collection') : pt('Edit the content')}</a>}
          </div>
        </>
      ),
    });
  };
  const page = (p: MenuPage) => entry(p.key, p, { toggle: (on) => setPages((all) => all.map((y) => (y.key === p.key ? { ...y, on } : y))) });
  const handleOf = (s: ReturnType<typeof useDragSort<never>>, id: number, i: number, title: string) => (
    <button type="button" {...s.handle(id, i)} className={cn(HANDLE_CLASS, s.dragId === id ? 'cursor-grabbing' : 'cursor-grab')} aria-label={pt('{title}: drag to move, or use the arrow keys', { title })}><GripVertical className="size-4" /></button>
  );
  const li = (dragging = false) => cn('border-b bg-card', dragging && 'relative z-10 shadow-lg ring-2 ring-ring/40');
  const rest = pages.filter((p) => !p.top);

  return (
    <div ref={root} className="overflow-hidden rounded-2xl border bg-card shadow-tile">
      <input type="hidden" name="menuOrder" value={items.map((x) => keyOf(x.id)).join(',')} />
      <input type="hidden" name="menuHidden" value={items.filter((x) => !x.on).map((x) => keyOf(x.id)).join(',')} />
      <input type="hidden" name="menuNames" value={JSON.stringify(names)} />
      <input type="hidden" name="menuLinks" value={JSON.stringify(links.filter((l) => !isEmpty(l)).map((l) => ({ url: tidyUrl(l.url, siteHost), names: without(l.names), newTab: l.newTab, off: l.off, tone: l.tone, icon: l.icon })))} />
      <input type="hidden" name="menuLooks" value={JSON.stringify(looks)} />
      {items.some((x) => x.id === 0 && x.on) && <input type="hidden" name="menu_posts" value="on" />}
      {pages.filter((p) => p.on).map((p) => <input key={p.key} type="hidden" name={`menu_${p.key}`} value="on" />)}

      <ul>
        {items.map((x, i) => (
          <li key={x.id} ref={sort.rowRef(x.id)} className={li(sort.dragId === x.id)}>
            {entry(keyOf(x.id), x, {
              toggle: (on) => setItems((all) => all.map((y) => (y.id === x.id ? { ...y, on } : y))),
              handle: handleOf(sort as never, x.id, i, x.label),
              tone: x.tone,
            })}
          </li>
        ))}
        {pages.filter((p) => p.top).map((p) => <li key={p.key} className={li()}>{page(p)}</li>)}
      </ul>

      <ul>
        {links.map((l, i) => {
          const key = `l${l.id}`;
          const url = tidyUrl(l.url, siteHost);
          const title = l.names[main]?.trim() || pt('New link');
          return (
            <li key={key} ref={linkSort.rowRef(l.id)} className={li(linkSort.dragId === l.id)}>
              {row({
                key, title, sub: url || pt('No address yet'), on: !l.off, dot: markOf(l), isOpen: open === key || !valid(l),
                toggle: (on) => setLink(l.id, { off: on ? undefined : true }),
                handle: handleOf(linkSort as never, l.id, i, title),
                body: (
                  <>
                    <LinkAddress id={`menu-adres-${l.id}`} value={l.url} targets={targets} locale={main} siteHost={siteHost} required={!isEmpty(l)} autoFocus={isEmpty(l)}
                      onChange={(v) => setLink(l.id, { url: v })}
                      onPick={(p) => setLinks((all) => all.map((y) => {
                        if (y.id !== l.id) return y;
                        const auto = p.label.slice(0, MAX_MENU_NAME);
                        const own = y.names[main]?.trim();
                        return own && own !== y.auto ? { ...y, url: p.url } : { ...y, url: p.url, auto, names: { ...y.names, [main]: auto } };
                      }))} />
                    <NameFields id={`menu-ad-${key}`} label={pt('Name in the menu')} languages={languages} value={l.names} required={!isEmpty(l)} onChange={(v) => setLink(l.id, { names: v })} />
                    <MenuLookFields value={{ tone: l.tone, icon: l.icon }} onChange={(v) => setLink(l.id, { tone: v.tone, icon: v.icon })} />
                    <label className="flex items-center gap-3 text-sm">
                      <Switch checked={l.newTab ?? isExternal(url)} onCheckedChange={(newTab) => setLink(l.id, { newTab })} />
                      {pt('Open in a new tab')}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {done(key)}
                      {isSafeUrl(url) && <a href={url} target="_blank" rel="noopener noreferrer" className="btn ghost small no-underline"><ExternalLink className="size-3.5" />{pt('Try the link')}</a>}
                      <button type="button" className="btn danger small ms-auto" onClick={() => { setLinks((all) => all.filter((y) => y.id !== l.id)); setOpen(null); }}><Trash2 className="size-3.5" />{pt('Remove')}</button>
                    </div>
                  </>
                ),
              })}
            </li>
          );
        })}
      </ul>
      {links.length < maxLinks ? (
        <button type="button" onClick={add} className="flex min-h-14 w-full items-center gap-3 border-b px-4 text-start text-sm font-medium -outline-offset-2 hover:bg-accent"><Plus className="size-4 text-muted-foreground" />{pt('Add a link')}</button>
      ) : (
        <p className="border-b px-4 py-3 text-xs text-muted-foreground">{pt('You can add up to {max} links.', { max: maxLinks })}</p>
      )}

      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 -outline-offset-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{pt('Other pages')}</span>
            <span className="block text-xs text-muted-foreground">{pt('In the footer and the phone menu')}</span>
          </span>
          <span className="tnum text-xs text-muted-foreground">{pt('{on} of {total} on', { on: rest.filter((p) => p.on).length, total: rest.length })}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <ul className="border-t [&>li:last-child]:border-b-0">{rest.map((p) => <li key={p.key} className={li()}>{page(p)}</li>)}</ul>
      </details>
    </div>
  );
}
