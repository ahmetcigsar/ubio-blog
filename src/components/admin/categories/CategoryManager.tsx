import { adm } from '../../../lib/admin-path';
import { useSiteHost } from '../useSiteHost';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState } from 'react';
import { ExternalLink, EyeOff, GripVertical, Loader2, Plus, Star, Trash2 } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { CategoryRow } from '@/lib/server/categories';
import { defaultLocale, fallbacks } from '@/lib/locale';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';
import { CATEGORY_SOURCE_LABEL, TONE_LABEL, type CategorySource, type Tone } from '../media/kinds';

type Fields = { title: string; slug: string; intro: string; creatorLabel: string };
interface Form extends Fields {
  id: number | null;
  /** Diğer dillerin alanları: { en: { title, slug, intro, creatorLabel } } */
  i18n: Record<string, Partial<Fields>>;
  hidden: boolean;
  review: boolean;
  source: CategorySource | '';
  tone: Tone | '';
  square: boolean;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const TONES = Object.keys(TONE_LABEL) as Tone[];

const blank: Form = { id: null, title: '', slug: '', intro: '', creatorLabel: '', i18n: {}, hidden: false, review: true, source: '', tone: '', square: false };
const toForm = (c: CategoryRow): Form => ({
  id: c.id, title: c.title, slug: c.slug, intro: c.intro ?? '', creatorLabel: c.creatorLabel ?? '', i18n: structuredClone(c.i18n ?? {}), hidden: c.hidden, review: c.review,
  source: c.source ?? '', tone: c.tone, square: c.square,
});
/** Adres önizlemesi: sunucudaki slugify ile aynı kurallar (Türkçe harfler sadeleşir, boşluklar tire olur). */
const slugify = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c] ?? c)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
/** Bir dilin adres ön eki: Türkçe için boş, diğerleri /en/, /de/… */
const prefixOf = (code: string) => (code === defaultLocale() ? '/' : `/${code}/`);
/** Kayıtlı kategorinin bir dildeki adresi (sunucudaki categorySlug gibi yedek dillere düşer). */
const rowSlug = (c: Pick<CategoryRow, 'slug' | 'i18n'>, code: string) =>
  fallbacks(code).map((l) => (l === defaultLocale() ? c.slug : c.i18n?.[l]?.slug)).find((s) => s?.trim()) ?? c.slug;

/** Kategoriler: menü sırasıyla liste; bir kategoriye tıklayınca düzenleme penceresi açılır. */
/** reviewModule: Panel → Modüller'de review modülü etkin mi; değilse review ayarları gizlenir (kayıtlı değerleri korunur). */
export default function CategoryManager({ initial, languages, reviewModule }: { initial: CategoryRow[]; languages: AdminLanguage[]; reviewModule: boolean }) {
  const host = useSiteHost();
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [rows, setRows] = useState(initial);
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const editing = useMemo(() => rows.find((r) => r.id === form?.id) ?? null, [rows, form?.id]);
  const setI18n = (code: string, patch: Partial<Fields>) => setForm((f) => (f ? { ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } } : f));
  // Adres boş bırakılırsa başlıktan üretilir; diğer dillerde o dilin başlığından, o da yoksa yedek dilin adresinden.
  // Önizleme sunucudaki kuralı (bkz. saveCategory) izler.
  const ownSlug = (code: string): string => {
    if (!form) return '';
    if (code === defaultLocale()) return slugify(form.slug) || editing?.slug || slugify(form.title);
    const e = form.i18n[code] ?? {};
    const filled = Object.values(e).some((v) => v?.trim());
    return filled ? slugify(e.slug ?? '') || editing?.i18n?.[code]?.slug || slugify(e.title ?? '') : '';
  };
  const slugIn = (code: string) => fallbacks(code).map(ownSlug).find(Boolean) ?? '';
  const moved = Boolean(form && editing && languages.some((l) => rowSlug(editing, l.code) !== slugIn(l.code)));
  const current = others.find((l) => l.code === lang) ?? others[0];
  const tr = form?.i18n[current?.code ?? ''] ?? {};

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };

  const call = async (input: string, init: RequestInit) => {
    const json = await api(input, init, 'İşlem tamamlanamadı.');
    setRows(json.categories as CategoryRow[]);
  };

  const save = async () => {
    if (!form || saving) return;
    if (!form.title.trim()) return setError('Kategoriye bir ad verin.');
    setSaving(true);
    setError('');
    try {
      await call(`/api/admin/category${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      toast.success(form.id ? `Kaydedildi: ${form.title}` : `Kategori açıldı: ${form.title}`);
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setSaving(false);
  };

  const remove = async () => {
    if (!form?.id || saving) return;
    setSaving(true);
    try {
      await call(`/api/admin/category?id=${form.id}`, { method: 'DELETE' });
      toast.success(`Silindi: ${form.title}`);
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  // Sürükleyerek sıralama (dokunmatikte de): menüdeki ve ana sayfadaki sıra. Kaydedilemezse eski sıraya döner.
  const orderBefore = useRef<CategoryRow[]>([]);
  const sort = useDragSort(rows, (r) => r.id, (fn) => setRows((cur) => {
    if (!orderBefore.current.length) orderBefore.current = cur;
    return fn(cur);
  }), async (ids) => {
    const before = orderBefore.current;
    orderBefore.current = [];
    try {
      await call('/api/admin/category', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: ids }) });
    } catch (e) {
      if (before.length) setRows(before);
      toast.error((e as Error).message);
    }
  });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button onClick={() => open(blank)}><Plus />Yeni kategori</Button>
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">Henüz kategori yok</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Kayıt ekleyebilmek için önce bir kategori açın: İzlediklerim, Oyunlar, Yer imleri…</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {rows.map((c, i) => (
            <li key={c.id} ref={sort.rowRef(c.id)} className={cn('flex items-center gap-1.5 border-b bg-card py-1.5 pr-1.5 pl-1 last:border-b-0 sm:gap-3 sm:pr-3', sort.dragId === c.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
              <button type="button" {...sort.handle(c.id, i)} className={cn(HANDLE_CLASS, sort.dragId === c.id ? 'cursor-grabbing' : 'cursor-grab')} aria-label={`${c.title}: sürükleyerek ya da ok tuşlarıyla taşı`}>
                <GripVertical className="size-4" />
              </button>
              <button type="button" onClick={() => open(toForm(c))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.title}</span>
                  <span className="block truncate text-[0.8125rem] text-muted-foreground">{languages.filter((l) => l.enabled || l.code === defaultLocale()).map((l) => `${prefixOf(l.code)}${rowSlug(c, l.code)}`).join(' · ')}</span>
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  {reviewModule && c.review && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"><Star className="size-3" />Review</span>}
                  {c.source && <span className="rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">{CATEGORY_SOURCE_LABEL[c.source].split(' (')[0]}</span>}
                  {c.hidden && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"><EyeOff className="size-3" />Menüde gizli</span>}
                </span>
                <span className="tnum w-16 shrink-0 text-right text-[0.8125rem] text-muted-foreground">{c.count} kayıt</span>
              </button>
              <Button variant="ghost" size="icon" className="size-10 sm:size-8" asChild><a href={`/${c.slug}`} target="_blank" rel="noopener" aria-label={`${c.title}: sitede gör`}><ExternalLink /></a></Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !saving && setForm(null)}>
        {form && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{form.id ? form.title || 'Kategori' : 'Yeni kategori'}</DialogTitle>
              <DialogDescription>Başlık ve adres dilediğiniz zaman değiştirilebilir; adres değişirse eski adres yenisine yönlendirilir.</DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>Başlık</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus={!form.id} className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>Adres</span>
                  <input value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={60} placeholder={slugify(form.title) || 'baslik'} className={field} />
                  <span className="truncate text-xs text-muted-foreground">{host}/{slugIn(defaultLocale()) || '…'}</span>
                </label>
                <label className="grid gap-1.5 sm:col-span-2"><span className={label}>Açıklama</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                {moved && <p className="rounded-lg border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">Adres değişiyor: eski adres ve içindeki kayıt sayfaları yeni adrese kalıcı olarak yönlendirilecek.</p>}
              </div>

              {current && (
                <div className="grid gap-4 rounded-xl border px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><span className="block text-sm font-medium">Diğer diller</span><span className="block text-xs text-muted-foreground">Boş bırakılan alanda İngilizce, o da yoksa sitenin varsayılan dilindeki metin gösterilir.</span></span>
                    {others.length > 1 ? (
                      <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Object.values(form.i18n[code] ?? {}).some((v) => v?.trim())} />
                    ) : (
                      <span className="text-sm text-muted-foreground">{current.name}</span>
                    )}
                  </div>
                  <div key={current.code} className="grid gap-4 sm:grid-cols-2" lang={current.code} dir={current.dir}>
                    <label className="grid gap-1.5"><span className={label}>Başlık ({current.name})</span><input value={tr.title ?? ''} onChange={(e) => setI18n(current.code, { title: e.target.value })} maxLength={80} placeholder="Boşsa yedek dildeki başlık kullanılır" className={field} /></label>
                    <label className="grid gap-1.5">
                      <span className={label}>Adres ({current.name})</span>
                      <input value={tr.slug ?? ''} onChange={(e) => setI18n(current.code, { slug: e.target.value })} maxLength={60} placeholder={slugify(tr.title ?? '') || slugIn(current.code) || 'title'} className={field} />
                      <span className="truncate text-xs text-muted-foreground" dir="ltr">{host}{prefixOf(current.code)}{slugIn(current.code) || '…'}</span>
                    </label>
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>Açıklama ({current.name})</span><textarea value={tr.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                    {reviewModule && form.review && (
                      <label className="grid gap-1.5"><span className={label}>“Kim” alanının adı ({current.name})</span><input value={tr.creatorLabel ?? ''} onChange={(e) => setI18n(current.code, { creatorLabel: e.target.value })} maxLength={40} placeholder="Director, Author, Artist…" className={field} /></label>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
                <span><span className="block text-sm font-medium">Menüde göster</span><span className="block text-xs text-muted-foreground">Kapalıyken adres çalışmaya devam eder; menüde ve site haritasında yer almaz.</span></span>
                <Switch checked={!form.hidden} onCheckedChange={(v) => set({ hidden: !v })} />
              </label>

              {!reviewModule && (
                <p className="rounded-xl border px-4 py-3 text-xs text-muted-foreground">
                  Review modülü pasif: puan, durum ve “kim” ayarları gizli. Bu kategorinin review ayarları korunuyor; <a href={adm('/modules/review')} className="font-medium text-foreground underline underline-offset-2">Modüller</a> sayfasından modülü yeniden etkinleştirebilirsiniz.
                </p>
              )}
              {reviewModule && <div className="grid gap-4 rounded-xl border px-4 py-3">
                <label className="flex items-center justify-between gap-4">
                  <span><span className="block text-sm font-medium">Review modülü</span><span className="block text-xs text-muted-foreground">Kayıtlara puan, durum (bitti, şu sıralar, listemde), tekrar sayısı, favori ve yıl ekler; istatistiklere dahil eder.</span></span>
                  <Switch checked={form.review} onCheckedChange={(v) => set({ review: v })} />
                </label>
                {form.review && (
                  <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                    <label className="grid gap-1.5 sm:col-span-2"><span className={label}>“Kim” alanının adı</span><input value={form.creatorLabel} onChange={(e) => set({ creatorLabel: e.target.value })} maxLength={40} placeholder="Yönetmen, Yazar, Sanatçı…" className={field} /></label>
                    <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">Boş bırakılırsa kayıtlarda bu alan gösterilmez. Diğer dillerdeki adı yukarıdaki dil alanlarından girilir.</p>
                    <label className="grid gap-1.5 sm:col-span-2">
                      <span className={label}>Otomatik doldurma</span>
                      <select value={form.source} onChange={(e) => set({ source: e.target.value as Form['source'] })} className={cn(field, 'pr-8')}>
                        <option value="">Yok: kayıtlar elle girilir</option>
                        {(Object.keys(CATEGORY_SOURCE_LABEL) as CategorySource[]).map((s) => <option key={s} value={s}>{CATEGORY_SOURCE_LABEL[s]}</option>)}
                      </select>
                      <span className="text-xs text-muted-foreground">Kaynak seçilirse kayıt eklerken arama yapılır; başlık, kapak ve yıl kendiliğinden gelir.</span>
                    </label>
                  </div>
                )}
              </div>}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <span className={label}>Renk</span>
                  <div className="flex gap-2" role="radiogroup" aria-label="Renk">
                    {TONES.map((t) => (
                      <button key={t} type="button" role="radio" aria-checked={form.tone === t} aria-label={TONE_LABEL[t]} title={TONE_LABEL[t]} onClick={() => set({ tone: t })}
                        className={cn('grid size-9 place-items-center rounded-full border-2', form.tone === t ? 'border-foreground' : 'border-transparent')}>
                        <span className="size-6 rounded-full" style={{ background: `var(--${t})` }} />
                      </button>
                    ))}
                  </div>
                  {!form.tone && <span className="text-xs text-muted-foreground">Seçilmezse sıradaki renk verilir.</span>}
                </div>
                <div className="grid content-start gap-1.5">
                  <span className={label}>Kapak biçimi</span>
                  <div><Segmented label="Kapak biçimi" value={form.square ? 'kare' : 'dikey'} onChange={(v) => set({ square: v === 'kare' })} options={[{ value: 'dikey', label: 'Dikey (afiş, kitap)' }, { value: 'kare', label: 'Kare (albüm)' }]} /></div>
                </div>
              </div>

              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

              <DialogFooter className="items-center gap-2 sm:justify-between">
                <span className="flex items-center gap-2">
                  {form.id && !confirming && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={saving || (editing?.count ?? 0) > 0} onClick={() => setConfirming(true)}><Trash2 />Sil</Button>
                  )}
                  {form.id && !confirming && (editing?.count ?? 0) > 0 && <span className="text-xs text-muted-foreground">Silmek için önce {editing!.count} kaydı taşıyın ya da silin.</span>}
                  {confirming && (
                    <>
                      <span className="text-sm">Kategori silinsin mi?</span>
                      <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={remove}>Evet, sil</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirming(false)}>Vazgeç</Button>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={saving} onClick={() => setForm(null)}>Vazgeç</Button>
                  <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? 'Kaydet' : 'Kategoriyi aç'}</Button>
                </span>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
