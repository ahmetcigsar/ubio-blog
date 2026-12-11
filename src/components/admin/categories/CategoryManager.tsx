import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, EyeOff, Loader2, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CategoryRow } from '@/lib/server/categories';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { Toaster } from '@/components/admin/ui/sonner';
import { cn } from '@/lib/utils';
import { CATEGORY_SOURCE_LABEL, TONE_LABEL, type CategorySource, type Tone } from '../media/kinds';

interface Form {
  id: number | null;
  titleTr: string;
  titleEn: string;
  slugTr: string;
  slugEn: string;
  introTr: string;
  introEn: string;
  hidden: boolean;
  review: boolean;
  creatorLabelTr: string;
  creatorLabelEn: string;
  source: CategorySource | '';
  tone: Tone | '';
  square: boolean;
}

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const TONES = Object.keys(TONE_LABEL) as Tone[];

const blank: Form = { id: null, titleTr: '', titleEn: '', slugTr: '', slugEn: '', introTr: '', introEn: '', hidden: false, review: true, creatorLabelTr: '', creatorLabelEn: '', source: '', tone: '', square: false };
const toForm = (c: CategoryRow): Form => ({
  id: c.id, titleTr: c.titleTr, titleEn: c.titleEn ?? '', slugTr: c.slugTr, slugEn: c.slugEn, introTr: c.introTr ?? '', introEn: c.introEn ?? '', hidden: c.hidden, review: c.review,
  creatorLabelTr: c.creatorLabelTr ?? '', creatorLabelEn: c.creatorLabelEn ?? '', source: c.source ?? '', tone: c.tone, square: c.square,
});
/** Adres önizlemesi: sunucudaki slugify ile aynı kurallar (Türkçe harfler sadeleşir, boşluklar tire olur). */
const slugify = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c] ?? c)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** Kategoriler: menü sırasıyla liste; bir kategoriye tıklayınca düzenleme penceresi açılır. */
export default function CategoryManager({ initial }: { initial: CategoryRow[] }) {
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const editing = useMemo(() => rows.find((r) => r.id === form?.id) ?? null, [rows, form?.id]);
  // Adres boş bırakılırsa başlıktan üretilir; önizleme bunu gösterir.
  const slugTr = form ? slugify(form.slugTr) || editing?.slugTr || slugify(form.titleTr) : '';
  const slugEn = form ? slugify(form.slugEn) || editing?.slugEn || slugify(form.titleEn) || slugTr : '';
  const moved = Boolean(editing && (editing.slugTr !== slugTr || editing.slugEn !== slugEn));

  const open = (f: Form) => {
    setForm(f);
    setError('');
    setConfirming(false);
  };

  const call = async (input: RequestInfo, init: RequestInit) => {
    const res = await fetch(input, init);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'İşlem tamamlanamadı.');
    setRows(json.categories as CategoryRow[]);
  };

  const save = async () => {
    if (!form || saving) return;
    if (!form.titleTr.trim()) return setError('Kategoriye bir ad verin.');
    setSaving(true);
    setError('');
    try {
      await call(`/api/yonetim/kategori${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      toast.success(form.id ? `Kaydedildi: ${form.titleTr}` : `Kategori açıldı: ${form.titleTr}`);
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
      await call(`/api/yonetim/kategori?id=${form.id}`, { method: 'DELETE' });
      toast.success(`Silindi: ${form.titleTr}`);
      setForm(null);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
    }
    setSaving(false);
  };

  const move = async (from: number, to: number) => {
    if (to < 0 || to >= rows.length) return;
    const before = rows;
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    setRows(next);
    try {
      await call('/api/yonetim/kategori', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order: next.map((r) => r.id) }) });
    } catch (e) {
      setRows(before);
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">Her kategori sitede kendi sayfasını ve menü girdisini alır. Sıra, menüdeki ve ana sayfadaki sırayı belirler; ilk üç kategori ana sayfadaki karolarda görünür.</p>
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
            <li key={c.id} className="flex items-center gap-2 border-b px-2 py-1.5 last:border-b-0 sm:gap-3 sm:px-3">
              <span className="flex shrink-0 flex-col">
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`${c.titleTr}: yukarı taşı`}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`${c.titleTr}: aşağı taşı`}><ArrowDown /></Button>
              </span>
              <button type="button" onClick={() => open(toForm(c))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.titleTr}</span>
                  <span className="block truncate text-[0.8125rem] text-muted-foreground">/{c.slugTr} · /en/{c.slugEn}</span>
                </span>
                <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  {c.review && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"><Star className="size-3" />Review</span>}
                  {c.source && <span className="rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">{CATEGORY_SOURCE_LABEL[c.source].split(' (')[0]}</span>}
                  {c.hidden && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"><EyeOff className="size-3" />Menüde gizli</span>}
                </span>
                <span className="tnum w-16 shrink-0 text-right text-[0.8125rem] text-muted-foreground">{c.count} kayıt</span>
              </button>
              <Button variant="ghost" size="icon-sm" asChild><a href={`/${c.slugTr}`} target="_blank" rel="noopener" aria-label={`${c.titleTr}: sitede gör`}><ExternalLink /></a></Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !saving && setForm(null)}>
        {form && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{form.id ? form.titleTr || 'Kategori' : 'Yeni kategori'}</DialogTitle>
              <DialogDescription>Başlık ve adres dilediğiniz zaman değiştirilebilir; adres değişirse eski adres yenisine yönlendirilir.</DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5"><span className={label}>Başlık</span><input value={form.titleTr} onChange={(e) => set({ titleTr: e.target.value })} maxLength={80} required autoFocus={!form.id} className={field} /></label>
                <label className="grid gap-1.5"><span className={label}>İngilizce başlık</span><input value={form.titleEn} onChange={(e) => set({ titleEn: e.target.value })} maxLength={80} lang="en" placeholder="Boşsa Türkçe başlık kullanılır" className={field} /></label>
                <label className="grid gap-1.5">
                  <span className={label}>Adres</span>
                  <input value={form.slugTr} onChange={(e) => set({ slugTr: e.target.value })} maxLength={60} placeholder={slugify(form.titleTr) || 'baslik'} className={field} />
                  <span className="truncate text-xs text-muted-foreground">ahmet.bio/{slugTr || '…'}</span>
                </label>
                <label className="grid gap-1.5">
                  <span className={label}>İngilizce adres</span>
                  <input value={form.slugEn} onChange={(e) => set({ slugEn: e.target.value })} maxLength={60} lang="en" placeholder={slugify(form.titleEn) || slugTr || 'title'} className={field} />
                  <span className="truncate text-xs text-muted-foreground">ahmet.bio/en/{slugEn || '…'}</span>
                </label>
                {moved && <p className="rounded-lg border px-3 py-2 text-xs text-muted-foreground sm:col-span-2">Adres değişiyor: eski adres ve içindeki kayıt sayfaları yeni adrese kalıcı olarak yönlendirilecek.</p>}
                <label className="grid gap-1.5"><span className={label}>Açıklama</span><textarea value={form.introTr} onChange={(e) => set({ introTr: e.target.value })} maxLength={300} rows={2} className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
                <label className="grid gap-1.5"><span className={label}>İngilizce açıklama</span><textarea value={form.introEn} onChange={(e) => set({ introEn: e.target.value })} maxLength={300} rows={2} lang="en" className={cn(field, 'h-auto py-2 leading-relaxed')} /></label>
              </div>

              <label className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
                <span><span className="block text-sm font-medium">Menüde göster</span><span className="block text-xs text-muted-foreground">Kapalıyken adres çalışmaya devam eder; menüde ve site haritasında yer almaz.</span></span>
                <Switch checked={!form.hidden} onCheckedChange={(v) => set({ hidden: !v })} />
              </label>

              <div className="grid gap-4 rounded-xl border px-4 py-3">
                <label className="flex items-center justify-between gap-4">
                  <span><span className="block text-sm font-medium">Review modülü</span><span className="block text-xs text-muted-foreground">Kayıtlara puan, durum (bitti, şu sıralar, listemde), tekrar sayısı, favori ve yıl ekler; istatistiklere dahil eder.</span></span>
                  <Switch checked={form.review} onCheckedChange={(v) => set({ review: v })} />
                </label>
                {form.review && (
                  <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                    <label className="grid gap-1.5"><span className={label}>“Kim” alanının adı</span><input value={form.creatorLabelTr} onChange={(e) => set({ creatorLabelTr: e.target.value })} maxLength={40} placeholder="Yönetmen, Yazar, Sanatçı…" className={field} /></label>
                    <label className="grid gap-1.5"><span className={label}>İngilizce adı</span><input value={form.creatorLabelEn} onChange={(e) => set({ creatorLabelEn: e.target.value })} maxLength={40} lang="en" placeholder="Director, Author, Artist…" className={field} /></label>
                    <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">Boş bırakılırsa kayıtlarda bu alan gösterilmez.</p>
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
              </div>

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
      <Toaster position="bottom-center" />
    </div>
  );
}
