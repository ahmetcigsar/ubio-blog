import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Languages, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { LanguageRow } from '@/lib/server/languages';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Progress } from '@/components/admin/ui/progress';
import { Switch } from '@/components/admin/ui/switch';
import { Toaster } from '@/components/admin/ui/sonner';
import { Segmented } from '@/components/admin/ui/segmented';

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

/** Kod yazarken önerilen diller. */
const COMMON = ['de', 'fr', 'es', 'it', 'pt', 'pt-BR', 'nl', 'ru', 'uk', 'pl', 'sv', 'da', 'no', 'fi', 'el', 'ar', 'fa', 'he', 'ja', 'ko', 'zh-Hans', 'zh-Hant', 'az', 'ka', 'ku'];
const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);

/** Dilin kendi dilindeki ve Türkçe adı (tarayıcının Intl verisinden). */
function names(code: string) {
  try {
    const own = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    const tr = new Intl.DisplayNames(['tr'], { type: 'language' }).of(code);
    const up = (s?: string) => (s ? s.charAt(0).toLocaleUpperCase(code) + s.slice(1) : '');
    return { own: own && own !== code ? up(own) : '', tr: tr && tr !== code ? tr : '' };
  } catch {
    return { own: '', tr: '' };
  }
}

const sitePath = (r: LanguageRow) => (r.isDefault ? '/' : `/${r.code}`);

export default function LanguageManager({ initial }: { initial: LanguageRow[] }) {
  const [rows, setRows] = useState(initial);
  const [adding, setAdding] = useState<{ code: string; name: string; dir: 'ltr' | 'rtl'; dirTouched: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);

  const call = async (init: RequestInit & { query?: string }) => {
    const res = await fetch(`/api/yonetim/dil${init.query ?? ''}`, { ...init, headers: { 'Content-Type': 'application/json' } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'İşlem tamamlanamadı.');
    setRows(json.languages as LanguageRow[]);
    return json;
  };

  const suggestion = useMemo(() => (adding?.code ? names(adding.code.trim()) : { own: '', tr: '' }), [adding?.code]);

  const add = async () => {
    if (!adding || busy) return;
    setBusy('add');
    setError('');
    try {
      const json = await call({ method: 'POST', body: JSON.stringify({ code: adding.code, name: adding.name || suggestion.own, dir: adding.dir }) });
      toast.success(`Dil eklendi: ${json.code}. Çevirileri hazırlayıp açabilirsiniz.`);
      setAdding(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const toggle = async (r: LanguageRow, enabled: boolean) => {
    setBusy(r.code);
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ code: r.code, enabled }) });
      toast.success(enabled ? `${r.name} sitede açıldı` : `${r.name} sitede kapatıldı`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  const move = async (from: number, to: number) => {
    // Varsayılan dil hep ilk sırada kalır.
    if (to < 1 || to >= rows.length) return;
    const before = rows;
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    setRows(next);
    try {
      await call({ method: 'PATCH', body: JSON.stringify({ order: next.map((r) => r.code) }) });
    } catch (e) {
      setRows(before);
      toast.error((e as Error).message);
    }
  };

  const remove = async (r: LanguageRow) => {
    setBusy(r.code);
    try {
      await call({ method: 'DELETE', query: `?code=${encodeURIComponent(r.code)}` });
      toast.success(`Silindi: ${r.name}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setConfirm(null);
    setBusy(null);
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          Türkçe varsayılan dildir ve adreslerde ön ek taşımaz; diğer diller /en, /de gibi adreslerde yayımlanır. Yeni dil kapalı başlar: arayüz metinlerini çevirip açın.
          Çevrilmemiş metinler ve içerikler sırasıyla İngilizceye ve Türkçeye düşer.
        </p>
        <Button onClick={() => { setAdding({ code: '', name: '', dir: 'ltr', dirTouched: false }); setError(''); }}><Plus />Dil ekle</Button>
      </div>

      <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
        {rows.map((r, i) => {
          const pct = Math.round((r.translated / Math.max(1, r.total)) * 100);
          return (
            <li key={r.code} className="flex flex-wrap items-center gap-2 border-b px-2 py-2 last:border-b-0 sm:flex-nowrap sm:gap-3 sm:px-3">
              <span className="flex shrink-0 flex-col">
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i - 1)} disabled={r.isDefault || i <= 1} aria-label={`${r.name}: yukarı taşı`}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, i + 1)} disabled={r.isDefault || i === rows.length - 1} aria-label={`${r.name}: aşağı taşı`}><ArrowDown /></Button>
              </span>
              <span className="min-w-0 flex-1 px-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium" lang={r.code} dir={r.dir}>{r.name}</span>
                  <span className="rounded-full border px-2 py-0.5 font-mono text-xs text-muted-foreground">{r.code}</span>
                  {r.isDefault && <span className="rounded-full border px-2 py-0.5 text-xs font-medium">Varsayılan</span>}
                  {r.dir === 'rtl' && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Sağdan sola</span>}
                </span>
                <span className="mt-1.5 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                  <Progress value={pct} className="h-1.5 w-28" aria-label={`${r.name}: çeviri oranı`} />
                  <span className="tnum">{r.translated} / {r.total} metin çevrili</span>
                  {!r.isDefault && <span className="hidden sm:inline">· {r.label}</span>}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <Button variant="outline" size="sm" asChild><a href={`/yonetim/diller/${encodeURIComponent(r.code)}`}><Languages />Çevir</a></Button>
                {r.enabled && <Button variant="ghost" size="icon-sm" asChild><a href={sitePath(r)} target="_blank" rel="noopener" aria-label={`${r.name}: sitede gör`}><ExternalLink /></a></Button>}
                {!r.builtin && confirm !== r.code && <Button variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirm(r.code)} aria-label={`${r.name}: sil`}><Trash2 /></Button>}
                {confirm === r.code && (
                  <>
                    <Button variant="destructive" size="sm" disabled={busy === r.code} onClick={() => remove(r)}>Sil</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>Vazgeç</Button>
                  </>
                )}
                <label className="ml-2 flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
                  <span className="hidden sm:inline">{r.enabled ? 'Açık' : 'Kapalı'}</span>
                  <Switch checked={r.enabled} disabled={r.isDefault || busy === r.code} onCheckedChange={(v) => toggle(r, v)} aria-label={`${r.name}: sitede göster`} />
                </label>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Bir dili silmek yalnızca dil kaydını kaldırır; yazıların, kayıtların ve listelerin o dildeki çevirileri saklanır ve dil yeniden eklenirse geri gelir.</p>

      <Dialog open={adding !== null} onOpenChange={(o) => !o && !busy && setAdding(null)}>
        {adding && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Dil ekle</DialogTitle>
              <DialogDescription>Kod adreste görünür (ahmet.bio/de). Dil kapalı eklenir; çevirileri hazırladıktan sonra açarsınız.</DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); add(); }} className="grid gap-4">
              <label className="grid gap-1.5">
                <span className={label}>Dil kodu</span>
                <input
                  value={adding.code}
                  onChange={(e) => {
                    const code = e.target.value;
                    setAdding((a) => a && { ...a, code, dir: a.dirTouched ? a.dir : RTL.has(code.split('-')[0]!.toLowerCase()) ? 'rtl' : 'ltr' });
                  }}
                  list="dil-kodlari"
                  maxLength={20}
                  required
                  autoFocus
                  placeholder="de, fr, pt-BR…"
                  className={field}
                />
                <datalist id="dil-kodlari">{COMMON.filter((c) => !rows.some((r) => r.code === c)).map((c) => <option key={c} value={c}>{names(c).tr}</option>)}</datalist>
                {suggestion.tr && <span className="text-xs text-muted-foreground">{suggestion.tr}</span>}
              </label>
              <label className="grid gap-1.5">
                <span className={label}>Dil seçicide görünen ad</span>
                <input value={adding.name} onChange={(e) => setAdding((a) => a && { ...a, name: e.target.value })} maxLength={40} placeholder={suggestion.own || 'Deutsch'} className={field} />
                <span className="text-xs text-muted-foreground">Dilin kendi dilinde yazılır; boş bırakılırsa önerilen ad kullanılır.</span>
              </label>
              <div className="grid gap-1.5">
                <span className={label}>Yazı yönü</span>
                <div><Segmented label="Yazı yönü" value={adding.dir} onChange={(dir) => setAdding((a) => a && { ...a, dir, dirTouched: true })} options={[{ value: 'ltr', label: 'Soldan sağa' }, { value: 'rtl', label: 'Sağdan sola' }]} /></div>
              </div>
              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="ghost" disabled={busy === 'add'} onClick={() => setAdding(null)}>Vazgeç</Button>
                <Button type="submit" disabled={busy === 'add' || !adding.code.trim()}>{busy === 'add' && <Loader2 className="animate-spin" />}Ekle</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
      <Toaster position="bottom-center" />
    </div>
  );
}
