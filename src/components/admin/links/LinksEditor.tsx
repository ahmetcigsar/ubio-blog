import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { LinkRow } from '@/lib/server/links';
import { compact, describeLink, isSocial, type Social } from '@/lib/social';
import { Button } from '@/components/admin/ui/button';
import { Toaster } from '@/components/admin/ui/sonner';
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
import { DEFAULT_LOCALE } from '@/lib/locale';
import { cn } from '@/lib/utils';

/** `i18n`: diğer dillerdeki ad, { en: { label } } */
interface Draft { id: number | null; url: string; label: string; i18n: Record<string, { label?: string }>; followers: string }
interface Profile { name: string; tagline: string; avatar: string | null }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const toDraft = (l?: LinkRow): Draft => ({ id: l?.id ?? null, url: l?.url ?? '', label: l?.label ?? '', i18n: structuredClone(l?.i18n ?? {}), followers: l?.followers == null ? '' : String(l.followers) });
const describe = (l: { id: number; label: string; url: string; followers: number | null }) => describeLink(l, DEFAULT_LOCALE);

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

/** Bağlantı listesi: sürükleyerek (ya da oklarla) sıralanır, yerinde düzenlenir; sağda telefon önizlemesi. */
export default function LinksEditor({ links: initial, profile, languages }: { links: LinkRow[]; profile: Profile; languages: AdminLanguage[] }) {
  const others = languages.filter((l) => l.code !== DEFAULT_LOCALE);
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [links, setLinks] = useState(initial);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [labelTouched, setLabelTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LinkRow | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const orderBefore = useRef<number[]>([]);
  // Onay penceresi kapanırken metin boşalmasın.
  const lastDelete = useRef<LinkRow | null>(null);
  if (confirmDelete) lastDelete.current = confirmDelete;

  const described = useMemo(() => links.map((l) => ({ row: l, s: describe(l) })), [links]);
  // Önizleme ve toplamlar sitede görünenleri gösterir; gizlenenler yalnızca listede durur.
  const socials = described.filter((d) => isSocial(d.s) && !d.row.hidden);
  const buttons = described.filter((d) => !isSocial(d.s) && !d.row.hidden);
  const total = socials.reduce((n, d) => n + (d.row.followers ?? 0), 0);

  const call = async (body: object) => {
    const res = await fetch('/api/yonetim/baglanti', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Kaydedilemedi.');
    setLinks(json.links);
    return json;
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await call({ action: 'save', link: { ...editing, followers: editing.followers.replace(/[.,\s]/g, '') || null } });
      toast.success(editing.id ? 'Bağlantı güncellendi' : 'Bağlantı eklendi');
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
      toast(`${l.label} silindi`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggleHidden = async (l: LinkRow) => {
    try {
      await call({ action: 'hide', id: l.id, hidden: !l.hidden });
      toast(l.hidden ? `${l.label} yeniden sitede` : `${l.label} gizlendi`);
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

  const move = (id: number, delta: number) => {
    const i = links.findIndex((l) => l.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= links.length) return;
    const next = [...links];
    [next[i], next[j]] = [next[j]!, next[i]!];
    orderBefore.current = links.map((l) => l.id);
    setLinks(next);
    saveOrder(next);
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await call({ action: 'refresh' });
      if (r.errors?.length) toast.error(`Bazı hesaplar alınamadı: ${r.errors.join('; ')}`);
      else toast.success(r.updated ? `${r.updated} hesabın takipçi sayısı güncellendi` : 'Otomatik güncellenen hesap yok');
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
    const preview = describe({ id: 0, label: editing.label || 'Bağlantı', url: editing.url, followers: null });
    const current = others.find((o) => o.code === lang) ?? others[0];
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); save(); }}
        className="grid gap-3.5 border-t bg-muted/30 p-4"
      >
        <label className="grid gap-1.5">
          <span className={label}>Adres</span>
          <input autoFocus value={editing.url} onChange={(e) => onUrl(e.target.value)} placeholder="https://instagram.com/kullaniciadi ya da mailto:" maxLength={500} required className={field} />
          {editing.url && (
            <span className="text-xs text-muted-foreground">
              {isSocial(preview) ? `${preview.name} hesabı: ana sayfada simgesiyle görünür.` : 'Bağlantılar sayfasında düğme olarak görünür.'}
            </span>
          )}
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="grid gap-1.5"><span className={label}>Ad (Türkçe)</span><input value={editing.label} onChange={(e) => { setLabelTouched(true); setEditing({ ...editing, label: e.target.value }); }} maxLength={80} required className={field} /></label>
          {current && (
            <div className="grid gap-1.5">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className={label}>Ad ({current.name}, isteğe bağlı)</span>
                {others.length > 1 && <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(editing.i18n[code]?.label?.trim())} />}
              </span>
              <input
                key={current.code}
                value={editing.i18n[current.code]?.label ?? ''}
                onChange={(e) => setEditing({ ...editing, i18n: { ...editing.i18n, [current.code]: { label: e.target.value } } })}
                maxLength={80}
                lang={current.code}
                dir={current.dir}
                aria-label={`Ad (${current.name})`}
                className={field}
              />
            </div>
          )}
        </div>
        {isSocial(preview) && (
          <label className="grid gap-1.5 sm:max-w-60">
            <span className={label}>Takipçi sayısı</span>
            <input value={editing.followers} onChange={(e) => setEditing({ ...editing, followers: e.target.value })} inputMode="numeric" placeholder="Örn. 12400" className={cn(field, 'tnum')} />
            <span className="text-xs text-muted-foreground">{l?.auto ? 'Günde bir kez kendiliğinden güncellenir.' : 'Boş bırakırsanız gösterilmez. Girdiğiniz gün "güncellendi" tarihi olur.'}</span>
          </label>
        )}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{editing.id ? 'Kaydet' : 'Ekle'}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Vazgeç</Button>
          {l && <Button type="button" size="sm" variant="ghost" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(l)}><Trash2 />Sil</Button>}
        </div>
      </form>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-muted-foreground">Sürükleyerek sıralayın. Bilinen platformlar ana sayfada simgesiyle, diğerleri düğme olarak görünür.</p>
          {links.some((l) => l.auto) && (
            <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
              <RefreshCw className={cn(refreshing && 'animate-spin')} />Takipçileri güncelle
            </Button>
          )}
          <Button size="sm" onClick={startAdd} disabled={editing?.id === null}><Plus />Bağlantı ekle</Button>
        </div>

        {editing?.id === null && <div className="overflow-hidden rounded-2xl border bg-card shadow-tile">{editor()}</div>}

        {links.length === 0 && editing?.id !== null ? (
          <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-14 text-center">
            <p className="font-medium">Henüz bağlantı yok</p>
            <p className="mt-1 text-sm text-muted-foreground">Instagram, X, GitHub gibi hesaplarınızı ya da istediğiniz bir adresi ekleyin.</p>
          </div>
        ) : (
          <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label="Bağlantılar">
            {described.map(({ row: l, s }, i) => (
              <li
                key={l.id}
                draggable={armed === l.id}
                onDragStart={(e) => { setDragging(l.id); orderBefore.current = links.map((x) => x.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(e) => {
                  if (dragging === null || dragging === l.id) return;
                  e.preventDefault();
                  setLinks((all) => {
                    const from = all.findIndex((x) => x.id === dragging);
                    const to = all.findIndex((x) => x.id === l.id);
                    if (from < 0 || to < 0) return all;
                    const next = [...all];
                    next.splice(to, 0, next.splice(from, 1)[0]!);
                    return next;
                  });
                }}
                onDragEnd={() => { setDragging(null); setArmed(null); saveOrder(links); }}
                className={cn('border-b last:border-b-0', dragging === l.id && 'opacity-50')}
              >
                <div className={cn('flex items-center gap-3 px-3 py-2.5 sm:px-4', l.hidden && 'opacity-60')}>
                  <button
                    type="button"
                    onPointerDown={() => setArmed(l.id)}
                    onPointerUp={() => setArmed(null)}
                    className="hidden cursor-grab touch-none text-muted-foreground/60 hover:text-foreground active:cursor-grabbing sm:block"
                    aria-label="Sürükleyerek taşı"
                    title="Sürükleyerek taşı"
                  >
                    <GripVertical className="size-4" />
                  </button>
                  <BrandIcon s={s} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{l.label}</span>
                      <span className="shrink-0 rounded-full border px-1.5 text-[0.65rem] text-muted-foreground">{isSocial(s) ? 'Sosyal' : 'Düğme'}</span>
                      {l.hidden && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-[0.65rem] text-muted-foreground">Gizli</span>}
                    </div>
                    <span className="block truncate text-xs text-muted-foreground">{s.handle ?? l.url}</span>
                  </div>
                  <span className="hidden shrink-0 text-right sm:block" title={`Toplam ${l.clicks} tıklama`}>
                    <span className="tnum block text-sm font-medium">{l.clicks30 > 0 ? l.clicks30 : '—'}</span>
                    <span className="block text-[0.7rem] text-muted-foreground">tıklama · 30 gün</span>
                  </span>
                  {isSocial(s) && (
                    <span className="hidden shrink-0 text-right sm:block">
                      <span className="tnum block text-sm font-medium">{l.followers != null ? compact(l.followers, DEFAULT_LOCALE) : '—'}</span>
                      <span className="block text-[0.7rem] text-muted-foreground">{l.auto ? 'otomatik' : l.followers != null ? 'elle' : 'gizli'}</span>
                    </span>
                  )}
                  <div className="flex shrink-0 items-center">
                    <Button variant="ghost" size="icon-sm" onClick={() => move(l.id, -1)} disabled={i === 0} aria-label="Yukarı taşı" title="Yukarı"><ArrowUp /></Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => move(l.id, 1)} disabled={i === links.length - 1} aria-label="Aşağı taşı" title="Aşağı"><ArrowDown /></Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => toggleHidden(l)} aria-pressed={l.hidden} aria-label={l.hidden ? 'Sitede göster' : 'Sitede gizle'} title={l.hidden ? 'Sitede göster' : 'Sitede gizle'}>{l.hidden ? <EyeOff /> : <Eye />}</Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => { setEditing(editing?.id === l.id ? null : toDraft(l)); setLabelTouched(true); }} aria-label="Düzenle" aria-expanded={editing?.id === l.id}><Pencil /></Button>
                  </div>
                </div>
                {editing?.id === l.id && editor(l)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Telefon önizlemesi */}
      <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Önizleme">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Bağlantılar sayfası, telefonda</p>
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
              {total > 0 && <span className="mt-2 text-xs text-muted-foreground"><b className="tnum text-foreground">{compact(total, DEFAULT_LOCALE)}</b> takipçi</span>}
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
        <p className="mt-2 text-center text-xs text-muted-foreground">Yaklaşık görünüm. Gri satırlar son yazı ve kayıtlardır.</p>
      </aside>

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bağlantı silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>“{lastDelete.current?.label}” siteden kaldırılır. Bu işlem geri alınamaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-center" />
    </div>
  );
}
