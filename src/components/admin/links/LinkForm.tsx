// Bir satırın düzenleme formu: bağlantı (hesap ya da düğme), ara başlık ya da oynatıcı.
import { panelLocale, panelTag, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { LinkRow } from '@/lib/server/links';
import { isSocial } from '@/lib/social';
import { Button } from '@/components/admin/ui/button';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { defaultLocale, displayName } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { describe, field, hint, label, placeName, PLACES, QrButtons, shortDay, Sparkline, type Draft, type DraftKind, type Place } from './shared';

interface Found { kind: 'post' | 'media'; title: string; path: string }

/** Sitenin kendi yazılarını ve kayıtlarını arar; seçilen sayfanın adresi ve adı forma yazılır. */
function SiteSearch({ onPick }: { onPick: (item: Found) => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) {
      setItems([]);
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api<{ items: Found[] }>(`/api/admin/link-search?dil=${encodeURIComponent(defaultLocale())}&q=${encodeURIComponent(q)}`, { signal: stop.signal });
        setItems(r.items.slice(0, 6));
      } catch {
        // Arama başarısızsa liste boş kalır; adres elle yazılabilir.
      } finally {
        setBusy(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [q]);
  return (
    <div className="grid gap-1.5 rounded-lg border bg-card p-2">
      <div className="relative">
        <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search posts and entries')} aria-label={pt('Search posts and entries')} className={cn(field, 'ps-8')} />
        {busy && <Loader2 className="absolute end-2.5 top-2.5 size-4 animate-spin text-muted-foreground" />}
      </div>
      {items.length > 0 && (
        <ul className="grid">
          {items.map((it) => (
            <li key={it.path}>
              <button type="button" onClick={() => onPick(it)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted">
                <span className="min-w-0 flex-1 truncate font-medium">{it.title}</span>
                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground" dir="ltr">{it.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LinkForm({ draft, setDraft, row, languages, platforms, siteUrl, pageViews, saving, onSave, onCancel, onDelete }: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  /** Kayıtlı satır (yenisi eklenirken yok). */
  row?: LinkRow;
  languages: AdminLanguage[];
  platforms: { key: string; name: string }[];
  /** Kısa adresin başına gelen site adresi. */
  siteUrl: string;
  /** Bağlantılar sayfasının son 30 gündeki görüntülenmesi (tıklama oranı için). */
  pageViews: number;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [labelTouched, setLabelTouched] = useState(draft.id !== null);
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const current = others.find((o) => o.code === lang) ?? others[0];
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setI18n = (code: string, key: 'label' | 'note' | 'url', value: string) => set({ i18n: { ...draft.i18n, [code]: { ...draft.i18n[code], [key]: value } } });
  const filled = (key: 'label' | 'note' | 'url') => (code: string) => Boolean(draft.i18n[code]?.[key]?.trim());

  const kind = draft.kind;
  const link = kind === 'auto' || kind === 'social' || kind === 'button';
  const preview = describe({ id: 0, label: draft.label || pt('Link'), url: draft.url, followers: null, kind, icon: draft.icon || null });
  const social = link && isSocial(preview);
  const host = siteUrl.replace(/^https?:\/\//, '');

  const onUrl = (url: string) => {
    const next = { ...draft, url };
    // Ad elle yazılmadıysa platformun adı önerilir (Instagram, GitHub…).
    if (link && !labelTouched && !draft.id) {
      const s = describe({ id: 0, label: '', url, followers: null });
      if (s.platform !== 'link' && s.platform !== 'mail' && s.platform !== 'phone' && s.platform !== 'sms') next.label = s.name;
    }
    setDraft(next);
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('alt', draft.label);
      const r = await api<{ id: string; preview: string }>('/api/admin/image', { method: 'POST', body }, pt('The image could not be uploaded. Check the storage settings.'));
      set({ imageId: r.id, image: r.preview });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const nameLabel = kind === 'heading' ? pt('Heading') : pt('Name');
  const sources = Object.entries(row?.sources ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const rate = row && pageViews > 0 && row.sources.links ? Math.min(100, Math.round((row.sources.links / pageViews) * 100)) : null;

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(); }} className="@container grid gap-3.5 border-t bg-muted/30 p-4">
      {kind !== 'heading' && (
        <div className="grid gap-1.5">
          <label className="grid gap-1.5">
            <span className={label}>{kind === 'embed' ? pt('Address of the video, track or playlist') : pt('Address')}</span>
            <input autoFocus={!draft.id} value={draft.url} onChange={(e) => onUrl(e.target.value)} placeholder={kind === 'embed' ? 'https://www.youtube.com/watch?v=…' : pt('https://instagram.com/username or mailto:')} maxLength={500} required className={field} dir="ltr" />
          </label>
          {kind === 'embed' ? (
            <span className={hint}>{pt('YouTube, Vimeo or Spotify. Nothing loads from them until the visitor presses play.')}</span>
          ) : draft.url ? (
            <span className={hint}>{social ? pt('{name} account: shown with its icon on the home page.', { name: preview.name }) : pt('Shown as a button on the Links page.')}</span>
          ) : (
            <span className={hint}>{pt('A web address, mailto:, tel:, sms: or a page of this site such as /about.')}</span>
          )}
          {link && (
            <div className="grid gap-1.5">
              <Button type="button" size="sm" variant="ghost" className="justify-self-start px-2 text-muted-foreground" onClick={() => setSearching(!searching)} aria-expanded={searching}><Search />{pt('Pick a post or an entry of this site')}</Button>
              {searching && <SiteSearch onPick={(it) => { setDraft({ ...draft, url: it.path, label: labelTouched && draft.label ? draft.label : it.title.slice(0, 80) }); setSearching(false); }} />}
            </div>
          )}
        </div>
      )}

      <div className={cn('grid gap-3.5', current && '@md:grid-cols-2')}>
        <label className="grid gap-1.5">
          <span className={label}>{others.length ? `${nameLabel} (${displayName(defaultLocale(), panelLocale())})` : nameLabel}</span>
          <input autoFocus={!draft.id && kind === 'heading'} value={draft.label} onChange={(e) => { setLabelTouched(true); set({ label: e.target.value }); }} maxLength={80} required className={field} />
        </label>
        {current && (
          <div className="grid gap-1.5">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className={label}>{pt('{field} ({name}, optional)', { field: nameLabel, name: current.name })}</span>
              {others.length > 1 && <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={filled('label')} />}
            </span>
            <input key={current.code} value={draft.i18n[current.code]?.label ?? ''} onChange={(e) => setI18n(current.code, 'label', e.target.value)} maxLength={80} lang={current.code} dir={current.dir} aria-label={`${nameLabel} (${current.name})`} className={field} />
          </div>
        )}
      </div>

      {link && !social && (
        <div className={cn('grid gap-3.5', current && '@md:grid-cols-2')}>
          <label className="grid gap-1.5">
            <span className={label}>{pt('Description (optional)')}</span>
            <input value={draft.note} onChange={(e) => set({ note: e.target.value })} maxLength={160} placeholder={pt('A short line under the name')} className={field} />
          </label>
          {current && (
            <label className="grid gap-1.5">
              <span className={label}>{pt('{field} ({name}, optional)', { field: pt('Description'), name: current.name })}</span>
              <input key={current.code} value={draft.i18n[current.code]?.note ?? ''} onChange={(e) => setI18n(current.code, 'note', e.target.value)} maxLength={160} lang={current.code} dir={current.dir} className={field} />
            </label>
          )}
        </div>
      )}

      {social && (
        <label className="grid gap-1.5 sm:max-w-60">
          <span className={label}>{pt('Follower count')}</span>
          <input value={draft.followers} onChange={(e) => set({ followers: e.target.value })} inputMode="numeric" placeholder={pt('E.g. 12400')} className={cn(field, 'tnum')} />
          <span className={hint}>{row?.auto ? pt('Updated automatically once a day.') : pt('Not shown if left empty. The day you enter it becomes the “updated” date.')}</span>
        </label>
      )}

      {kind !== 'heading' && (
        <details className="group rounded-lg border bg-card" open={Boolean(draft.slug || draft.startDay || draft.endDay || draft.hideOn.length || draft.imageId || draft.icon || kind === 'social' || kind === 'button' || (current && draft.i18n[current.code]?.url))}>
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium">{pt('More options')}</summary>
          <div className="grid gap-3.5 border-t p-3">
            {current && (
              <label className="grid gap-1.5">
                <span className={label}>{pt('Address in {name} (optional)', { name: current.name })}</span>
                <input key={current.code} value={draft.i18n[current.code]?.url ?? ''} onChange={(e) => setI18n(current.code, 'url', e.target.value)} maxLength={500} placeholder={draft.url} className={field} dir="ltr" />
                <span className={hint}>{pt('Only if this language should go to a different page. Left empty, the address above is used.')}</span>
              </label>
            )}

            {link && (
              <div className="grid gap-3.5 @md:grid-cols-2">
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Shown as')}</span>
                  <select value={kind} onChange={(e) => set({ kind: e.target.value as DraftKind })} className={field}>
                    <option value="auto">{pt('Automatic (from the address)')}</option>
                    <option value="social">{pt('Account: an icon')}</option>
                    <option value="button">{pt('Button: a row on the Links page')}</option>
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Icon')}</span>
                  <select value={draft.icon} onChange={(e) => set({ icon: e.target.value })} className={field}>
                    <option value="">{pt('Automatic (from the address)')}</option>
                    {platforms.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                </label>
                <span className={cn(hint, '@md:col-span-2')}>{pt('A video or a playlist is not an account: choose “Button”. For an account on your own domain (Mastodon…), choose its icon.')}</span>
              </div>
            )}

            {link && !social && (
              <div className="grid gap-2">
                <span className={label}>{pt('Image and emphasis')}</span>
                <div className="flex flex-wrap items-center gap-3">
                  {draft.image && <img src={draft.image} alt="" className="size-12 shrink-0 rounded-lg border object-cover" />}
                  <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
                  <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => fileInput.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}{draft.imageId ? pt('Replace the image') : pt('Add a small image')}</Button>
                  {draft.imageId && <Button type="button" size="sm" variant="ghost" onClick={() => set({ imageId: '', image: null })}><X />{pt('Remove')}</Button>}
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.featured} onChange={(e) => set({ featured: e.target.checked })} className="size-4 accent-[var(--primary)]" />{pt('Feature this button (drawn in the accent colour)')}</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.badge} onChange={(e) => set({ badge: e.target.checked })} className="size-4 accent-[var(--primary)]" />{row?.isNew && row.badgeUntil ? pt('“New” badge (until {day})', { day: shortDay(row.badgeUntil) }) : pt('Show a “New” badge for two weeks')}</label>
              </div>
            )}

            {link && (
              <fieldset className="grid gap-2">
                <legend className={cn(label, 'mb-2')}>{pt('Where it appears')}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {PLACES.filter((p) => social || p === 'links' || p === 'home' || p === 'contact').map((p: Place) => (
                    <label key={p} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={!draft.hideOn.includes(p)} onChange={(e) => set({ hideOn: e.target.checked ? draft.hideOn.filter((x) => x !== p) : [...draft.hideOn, p] })} className="size-4 accent-[var(--primary)]" />
                      {placeName(p)}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="grid gap-1.5">
              <label className="grid gap-1.5">
                <span className={label}>{pt('Short address (optional)')}</span>
                <span className="flex items-center gap-1.5">
                  <span className="max-w-[55%] shrink-0 truncate text-sm text-muted-foreground" dir="ltr">{host}/</span>
                  <input value={draft.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} maxLength={40} placeholder="shop" className={field} dir="ltr" />
                </span>
              </label>
              <span className={hint}>{pt('Opens this link and counts the click on the server, so it also works in print and where scripts are off.')}</span>
              {row?.slug && row.slug === draft.slug && (
                <div className="flex flex-wrap items-center gap-2"><QrButtons url={`${siteUrl}/${row.slug}`} name={`qr-${row.slug}`} preview /></div>
              )}
            </div>

            <div className="grid gap-3.5 @md:grid-cols-2">
              <div className="grid gap-1.5">
                <span className={label}>{pt('Starts (optional)')}</span>
                <span className="flex gap-1.5">
                  <input type="date" value={draft.startDay} onChange={(e) => set({ startDay: e.target.value, startTime: e.target.value ? draft.startTime : '' })} aria-label={pt('First day')} className={field} />
                  <input type="time" value={draft.startTime} disabled={!draft.startDay} onChange={(e) => set({ startTime: e.target.value })} aria-label={pt('Start time')} className={cn(field, 'w-28 shrink-0')} />
                </span>
              </div>
              <div className="grid gap-1.5">
                <span className={label}>{pt('Ends (optional)')}</span>
                <span className="flex gap-1.5">
                  <input type="date" value={draft.endDay} min={draft.startDay || undefined} onChange={(e) => set({ endDay: e.target.value, endTime: e.target.value ? draft.endTime : '' })} aria-label={pt('Last day')} className={field} />
                  <input type="time" value={draft.endTime} disabled={!draft.endDay} onChange={(e) => set({ endTime: e.target.value })} aria-label={pt('End time')} className={cn(field, 'w-28 shrink-0')} />
                </span>
              </div>
              <span className={cn(hint, '@md:col-span-2')}>{pt('On the site only between these moments. Without a time, the first day counts from its start and the last day to its end.')}</span>
            </div>
          </div>
        </details>
      )}

      {row && row.clicks > 0 && (
        <div className="grid gap-2 rounded-lg border bg-card p-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <span className="font-medium">{pt('{n} {n|click|clicks} in 30 days', { n: row.clicks30.toLocaleString(panelTag()) })}</span>
            <span className="text-xs text-muted-foreground">{pt('{clicks} {clicks|click|clicks} in total', { clicks: row.clicks.toLocaleString(panelTag()) })}</span>
            {rate !== null && <span className="text-xs text-muted-foreground">{pt('{rate}% of Links page views', { rate })}</span>}
          </div>
          {row.spark && <Sparkline values={row.spark} />}
          {sources.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 text-xs">
              {sources.map(([place, n]) => <li key={place} className="rounded-full border px-2 py-0.5">{placeName(place)} <b className="tnum">{n.toLocaleString(panelTag())}</b></li>)}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{draft.id ? pt('Save') : pt('Add')}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{pt('Cancel')}</Button>
        {onDelete && <Button type="button" size="sm" variant="ghost" className="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}><Trash2 />{pt('Delete')}</Button>}
      </div>
    </form>
  );
}
