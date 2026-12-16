import { panelLocale, panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, GripVertical, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { LinkRow } from '@/lib/server/links';
import { compact, describeLink, isSocial, type Social } from '@/lib/social';
import { Button } from '@/components/admin/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { defaultLocale, displayName } from '@/lib/locale';
import { QR_MARGIN, qrMatrix, qrSvg } from '@/lib/qr';
import { cn } from '@/lib/utils';

/** `i18n`: diğer dillerdeki ad, { en: { label } } */
interface Draft { id: number | null; url: string; label: string; i18n: Record<string, { label?: string }>; followers: string; startsOn: string; endsOn: string }
interface Profile { name: string; tagline: string; avatar: string | null }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const toDraft = (l?: LinkRow): Draft => ({ id: l?.id ?? null, url: l?.url ?? '', label: l?.label ?? '', i18n: structuredClone(l?.i18n ?? {}), followers: l?.followers == null ? '' : String(l.followers), startsOn: l?.startsOn ?? '', endsOn: l?.endsOn ?? '' });
const onSite = (l: LinkRow) => !l.hidden && l.window === 'open';
const describe = (l: { id: number; label: string; url: string; followers: number | null }) => describeLink(l, panelLocale());

function BrandIcon({ s, size = 'md' }: { s: Social; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full', size === 'sm' ? 'size-8' : 'size-9')}
      style={{ background: s.color ? `color-mix(in srgb, ${s.color} 16%, transparent)` : 'var(--muted)', color: s.color ?? 'var(--foreground)' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="currentColor"><path d={s.icon.path} /></svg>
    </span>
  );
}

const shortDay = (day: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

const save = (name: string, href: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

/** Bağlantılar sayfasının QR kodu: kartvizite, afişe ya da sunuma koymak için SVG ve PNG olarak iner. */
function QrCard({ pages, languages }: { pages: { code: string; url: string }[]; languages: AdminLanguage[] }) {
  const [code, setCode] = useState(pages[0]?.code ?? '');
  const page = pages.find((p) => p.code === code) ?? pages[0];
  const svg = useMemo(() => (page ? qrSvg(page.url) : ''), [page]);
  if (!page) return null;
  const src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  const png = () => {
    const m = qrMatrix(page.url);
    const n = m.length + QR_MARGIN * 2;
    const px = Math.ceil(1200 / n);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n * px;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, n * px, n * px);
    c.fillStyle = '#000';
    m.forEach((row, y) => row.forEach((dark, x) => dark && c.fillRect((x + QR_MARGIN) * px, (y + QR_MARGIN) * px, px, px)));
    save('links-qr.png', canvas.toDataURL('image/png'));
  };
  return (
    <section className="mt-5 grid gap-3 rounded-2xl border bg-card p-4 shadow-tile" aria-label={pt('QR code')}>
      <div className="flex items-center gap-4">
        <img src={src} alt={pt('QR code of the Links page')} className="size-24 shrink-0 rounded-lg border" />
        <div className="grid min-w-0 gap-1">
          <h2 className="text-sm font-semibold">{pt('QR code')}</h2>
          <p className="text-xs text-muted-foreground">{pt('Opens your Links page. Put it on a business card, a poster or a slide.')}</p>
          <p className="truncate text-xs text-muted-foreground" dir="ltr">{page.url.replace(/^https?:\/\//, '')}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={png}>{pt('Download {type}', { type: 'PNG' })}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => save('links-qr.svg', src)}>{pt('Download {type}', { type: 'SVG' })}</Button>
        {pages.length > 1 && <LocaleTabs languages={languages.filter((l) => pages.some((p) => p.code === l.code))} value={page.code} onChange={setCode} />}
      </div>
    </section>
  );
}

/** Bağlantı listesi: sürükleyerek (ya da oklarla) sıralanır, yerinde düzenlenir; sağda telefon önizlemesi. */
export default function LinksEditor({ links: initial, profile, languages, pages }: { links: LinkRow[]; profile: Profile; languages: AdminLanguage[]; /** Bağlantılar sayfasının açık dillerdeki tam adresi. */ pages: { code: string; url: string }[] }) {
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [links, setLinks] = useState(initial);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [labelTouched, setLabelTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LinkRow | null>(null);
  const orderBefore = useRef<number[]>([]);
  // Onay penceresi kapanırken metin boşalmasın.
  const lastDelete = useRef<LinkRow | null>(null);
  if (confirmDelete) lastDelete.current = confirmDelete;

  const described = useMemo(() => links.map((l) => ({ row: l, s: describe(l) })), [links]);
  // Önizleme ve toplamlar sitede görünenleri gösterir; gizlenenler ve günü gelmeyenler yalnızca listede durur.
  const socials = described.filter((d) => isSocial(d.s) && onSite(d.row));
  const buttons = described.filter((d) => !isSocial(d.s) && onSite(d.row));
  const total = socials.reduce((n, d) => n + (d.row.followers ?? 0), 0);

  const call = async (body: object) => {
    const json = await api('/api/admin/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, pt('Could not be saved.'));
    setLinks(json.links);
    return json;
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await call({ action: 'save', link: { ...editing, followers: editing.followers.replace(/[.,\s]/g, '') || null } });
      toast.success(editing.id ? pt('Link updated') : pt('Link added'));
      setEditing(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (l: LinkRow) => {
    setConfirmDelete(null);
    try {
      await call({ action: 'delete', id: l.id });
      if (editing?.id === l.id) setEditing(null);
      toast(pt('{name} deleted', { name: l.label }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggleHidden = async (l: LinkRow) => {
    try {
      await call({ action: 'hide', id: l.id, hidden: !l.hidden });
      toast(l.hidden ? pt('{label} is back on the site', { label: l.label }) : pt('{label} is hidden', { label: l.label }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const saveOrder = async (next: LinkRow[]) => {
    const ids = next.map((l) => l.id);
    if (ids.join() === orderBefore.current.join()) return;
    try {
      await call({ action: 'order', ids });
    } catch (e) {
      toast.error((e as Error).message);
      // Yalnızca sıra eski hâline döner; arada yapılan ekleme ve düzenlemeler korunur.
      const before = orderBefore.current;
      setLinks((cur) => [...cur].sort((a, b) => {
        const ia = before.indexOf(a.id);
        const ib = before.indexOf(b.id);
        return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib);
      }));
    }
  };

  // Sürükleyerek sıralama (dokunmatikte de); sıra değişince sunucuya kaydedilir, hata olursa eski sıraya döner.
  const sort = useDragSort(links, (l) => l.id, setLinks, (ids) => {
    void saveOrder(ids.map((id) => links.find((l) => l.id === id)!).filter(Boolean));
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await call({ action: 'refresh' });
      if (r.errors?.length) toast.error(pt('Some accounts could not be fetched: {v1}', { v1: r.errors.join('; ') }));
      else toast.success(r.updated ? pt('Follower count updated for {updated} {updated|account|accounts}', { updated: r.updated }) : pt('No accounts update automatically'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const startAdd = () => {
    setEditing(toDraft());
    setLabelTouched(false);
  };
  const onUrl = (url: string) => {
    if (!editing) return;
    const next = { ...editing, url };
    // Ad elle yazılmadıysa platformun adı önerilir (Instagram, GitHub…).
    if (!labelTouched && !editing.id) {
      const s = describe({ id: 0, label: '', url, followers: null });
      next.label = s.platform === 'link' || s.platform === 'mail' ? next.label : s.name;
    }
    setEditing(next);
  };

  const editor = (l?: LinkRow) => {
    if (!editing) return null;
    const preview = describe({ id: 0, label: editing.label || pt('Link'), url: editing.url, followers: null });
    const current = others.find((o) => o.code === lang) ?? others[0];
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); save(); }}
        className="grid gap-3.5 border-t bg-muted/30 p-4"
      >
        <label className="grid gap-1.5">
          <span className={label}>{pt('Address')}</span>
          <input autoFocus value={editing.url} onChange={(e) => onUrl(e.target.value)} placeholder={pt('https://instagram.com/username or mailto:')} maxLength={500} required className={field} />
          {editing.url && (
            <span className="text-xs text-muted-foreground">
              {isSocial(preview) ? pt('{name} account: shown with its icon on the home page.', { name: preview.name }) : pt('Shown as a button on the Links page.')}
            </span>
          )}
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="grid gap-1.5"><span className={label}>{pt('Name ({defaultLocale})', { defaultLocale: displayName(defaultLocale(), panelLocale()) })}</span><input value={editing.label} onChange={(e) => { setLabelTouched(true); setEditing({ ...editing, label: e.target.value }); }} maxLength={80} required className={field} /></label>
          {current && (
            <div className="grid gap-1.5">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className={label}>{pt('Name ({name}, optional)', { name: current.name })}</span>
                {others.length > 1 && <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(editing.i18n[code]?.label?.trim())} />}
              </span>
              <input
                key={current.code}
                value={editing.i18n[current.code]?.label ?? ''}
                onChange={(e) => setEditing({ ...editing, i18n: { ...editing.i18n, [current.code]: { label: e.target.value } } })}
                maxLength={80}
                lang={current.code}
                dir={current.dir}
                aria-label={pt('Name ({name})', { name: current.name })}
                className={field}
              />
            </div>
          )}
        </div>
        {isSocial(preview) && (
          <label className="grid gap-1.5 sm:max-w-60">
            <span className={label}>{pt('Follower count')}</span>
            <input value={editing.followers} onChange={(e) => setEditing({ ...editing, followers: e.target.value })} inputMode="numeric" placeholder={pt('E.g. 12400')} className={cn(field, 'tnum')} />
            <span className="text-xs text-muted-foreground">{l?.auto ? pt('Updated automatically once a day.') : pt('Not shown if left empty. The day you enter it becomes the “updated” date.')}</span>
          </label>
        )}
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="grid gap-1.5"><span className={label}>{pt('First day (optional)')}</span><input type="date" value={editing.startsOn} onChange={(e) => setEditing({ ...editing, startsOn: e.target.value })} className={field} /></label>
          <label className="grid gap-1.5"><span className={label}>{pt('Last day (optional)')}</span><input type="date" value={editing.endsOn} min={editing.startsOn || undefined} onChange={(e) => setEditing({ ...editing, endsOn: e.target.value })} className={field} /></label>
          <span className="text-xs text-muted-foreground sm:col-span-2">{pt('The link is on the site only between these days. Leave both empty to show it always.')}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{editing.id ? pt('Save') : pt('Add')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>{pt('Cancel')}</Button>
          {l && <Button type="button" size="sm" variant="ghost" className="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(l)}><Trash2 />{pt('Delete')}</Button>}
        </div>
      </form>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-auto" />
          {links.some((l) => l.auto) && (
            <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
              <RefreshCw className={cn(refreshing && 'animate-spin')} />{pt('Update followers')}
            </Button>
          )}
          <Button size="sm" onClick={startAdd} disabled={editing?.id === null}><Plus />{pt('Add a link')}</Button>
        </div>

        {editing?.id === null && <div className="overflow-hidden rounded-2xl border bg-card shadow-tile">{editor()}</div>}

        {links.length === 0 && editing?.id !== null ? (
          <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-14 text-center">
            <p className="font-medium">{pt('No links yet')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{pt('Add accounts such as Instagram, X or GitHub, or any address you like.')}</p>
          </div>
        ) : (
          <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Links')}>
            {described.map(({ row: l, s }, i) => (
              <li
                key={l.id}
                ref={sort.rowRef(l.id)}
                className={cn('border-b bg-card last:border-b-0', sort.dragId === l.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}
              >
                <div className={cn('flex items-center gap-2 py-1.5 pe-2 ps-1 sm:gap-3 sm:pe-4', !onSite(l) && 'opacity-60')}>
                  <button
                    type="button"
                    {...sort.handle(l.id, i)}
                    className={cn(HANDLE_CLASS, sort.dragId === l.id ? 'cursor-grabbing' : 'cursor-grab')}
                    aria-label={pt('{label}: drag to move, or use the arrow keys', { label: l.label })}
                    title={pt('Drag to move')}
                  >
                    <GripVertical className="size-4" />
                  </button>
                  <BrandIcon s={s} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{l.label}</span>
                      {l.hidden && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-[0.65rem] text-muted-foreground">{pt('Hidden')}</span>}
                      {!l.hidden && l.window !== 'open' && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-[0.65rem] text-muted-foreground">{l.window === 'soon' ? pt('From {day}', { day: shortDay(l.startsOn!) }) : pt('Ended {day}', { day: shortDay(l.endsOn!) })}</span>}
                    </div>
                    <span className="block truncate text-xs text-muted-foreground">{s.handle ?? l.url}</span>
                  </div>
                  <span className="hidden shrink-0 text-end sm:block" title={pt('{clicks} {clicks|click|clicks} in total', { clicks: l.clicks })}>
                    <span className="tnum block text-sm font-medium">{l.clicks30 > 0 ? l.clicks30 : '—'}</span>
                    <span className="block text-[0.7rem] text-muted-foreground">{pt('clicks · 30 days')}</span>
                  </span>
                  {isSocial(s) && (
                    <span className="hidden shrink-0 text-end sm:block">
                      <span className="tnum block text-sm font-medium">{l.followers != null ? compact(l.followers, panelLocale()) : '—'}</span>
                      <span className="block text-[0.7rem] text-muted-foreground">{l.auto ? pt('automatic') : l.followers != null ? pt('by hand') : pt('hidden')}</span>
                    </span>
                  )}
                  <div className="flex shrink-0 items-center">
                    <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => toggleHidden(l)} aria-pressed={l.hidden} aria-label={l.hidden ? pt('Show on the site') : pt('Hide from the site')} title={l.hidden ? pt('Show on the site') : pt('Hide from the site')}>{l.hidden ? <EyeOff /> : <Eye />}</Button>
                    <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => { setEditing(editing?.id === l.id ? null : toDraft(l)); setLabelTouched(true); }} aria-label={pt('Edit')} aria-expanded={editing?.id === l.id}><Pencil /></Button>
                  </div>
                </div>
                {editing?.id === l.id && editor(l)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Telefon önizlemesi */}
      <aside className="lg:sticky lg:top-[5rem] lg:self-start" aria-label={pt('Preview')}>
        <p className="mb-2 text-xs font-medium text-muted-foreground">{pt('The Links page on a phone')}</p>
        <div className="mx-auto w-full max-w-[20rem] rounded-[2.25rem] border-[6px] border-foreground/10 bg-background p-1.5 shadow-xl">
          <div className="overflow-hidden rounded-[1.75rem] border bg-background px-4 pt-8 pb-6">
            <div className="grid justify-items-center text-center">
              <span className="grid size-16 place-items-center overflow-hidden rounded-full bg-muted text-xl font-bold">
                {profile.avatar ? <img src={profile.avatar} alt="" className="size-full object-cover" /> : profile.name.charAt(0)}
              </span>
              <span className="mt-3 text-lg font-bold tracking-tight [font-stretch:88%]">{profile.name}</span>
              {profile.tagline && <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{profile.tagline}</span>}
              {socials.length > 0 && (
                <span className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {socials.map(({ row, s }) => <BrandIcon key={row.id} s={s} size="sm" />)}
                </span>
              )}
              {total > 0 && <span className="mt-2 text-xs text-muted-foreground"><Rich text={pt('<0>{total}</0> followers', { total: compact(total, panelLocale()) })} tags={[<b className="tnum text-foreground" />]} /></span>}
            </div>
            <div className="mt-5 grid gap-2">
              {[0, 1].map((i) => (
                <span key={i} className="flex items-center gap-2.5 rounded-xl border bg-card p-2.5">
                  <span className="size-8 rounded-lg bg-muted" />
                  <span className="grid flex-1 gap-1"><span className="h-2 w-3/4 rounded bg-muted" /><span className="h-2 w-1/3 rounded bg-muted/70" /></span>
                </span>
              ))}
              {buttons.map(({ row, s }) => (
                <span key={row.id} className="flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 text-sm font-medium">
                  <svg viewBox="0 0 24 24" className="size-4 text-muted-foreground" fill="currentColor" aria-hidden="true"><path d={s.icon.path} /></svg>
                  <span className="truncate">{row.label}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-muted-foreground">{pt('Approximate view. The grey rows are the latest post and entries.')}</p>
        <QrCard pages={pages} languages={languages} />
      </aside>

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this link?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('“{label}” is removed from the site. This cannot be undone.', { label: lastDelete.current?.label })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
