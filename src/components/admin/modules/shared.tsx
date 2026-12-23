import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AtSign, Bot, Construction, Download, Loader2, Mail, MessageSquare, SearchCheck, Send, Star, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ModuleDef, ModuleField, ModuleKey, ModuleSettings, ModuleValue } from '@/lib/modules';
import type { ModuleExtras, ModuleView } from '@/lib/server/module-info';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';

/** Her modülün simgesi. Yeni modülün simgesi unutulursa derleme hata verir. */
export const ICON: Record<ModuleKey, LucideIcon> = {
  reviews: Star, downloads: Download, comments: MessageSquare, webmention: AtSign, newsletter: Mail, contact: Send, seo: SearchCheck, ai: Bot, maintenance: Construction,
};

/** Modülün simgesi: açıkken mavi, kapalıyken soluk, eksiği varken uyarı renginde. */
export function ModuleIcon({ view, className }: { view: ModuleView; className?: string }) {
  const Icon = ICON[view.key];
  const tone = { on: 'border-transparent bg-primary/10 text-primary', off: 'border-transparent bg-muted text-muted-foreground', attention: 'ton-caution kutu-ton text-caution' }[view.status.state];
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg border', tone, className)} aria-hidden="true">
      <Icon className="size-5" />
    </span>
  );
}

type Change = { enabled?: boolean; settings?: ModuleSettings; reset?: true };

/** Modül satırları ve kaydetme: değişiklik hemen görünür, hata olursa geri alınır. Kayıtlar sırayla gider: bir metin
 *  alanından çıkıp ötekine geçerken ikisi de kaydedilir. */
export function useModules(initial: ModuleView[]) {
  const [rows, setRows] = useState(initial);
  // Kaydedilen alan: "review" (aç/kapat) ya da "review.ratings" (ayar).
  const [busy, setBusy] = useState<string | null>(null);
  // Onay bekleyen aç/kapat (tanımında `confirm` olan modüller).
  const [asking, setAsking] = useState<{ def: ModuleDef; on: boolean; text: string } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Menüde modüle bağlı sayfalar (E-bülten, İndirmeler…) modül kapalıyken gizlenir: sayfa yenilenmeden eşitlenir.
  useEffect(() => {
    for (const m of rows) document.querySelectorAll(`[data-modul="${m.key}"]`).forEach((el) => el.toggleAttribute('data-kapali', !m.enabled));
  }, [rows]);
  const latest = useRef(rows);
  latest.current = rows;

  const request = <T,>(slot: string, body: Record<string, unknown>, optimistic?: (r: ModuleView[]) => ModuleView[]) => {
    const run = async () => {
      const before = latest.current;
      if (optimistic) setRows(optimistic);
      setBusy(slot);
      try {
        const json = await api<T & { modules: ModuleView[] }>('/api/admin/module', { method: 'POST', json: body }, pt('The module could not be saved.'));
        setRows(json.modules);
        return json;
      } catch (e) {
        setRows(before);
        toast.error((e as Error).message);
        return null;
      } finally {
        setBusy(null);
      }
    };
    const next = queue.current.then(run);
    queue.current = next;
    return next;
  };

  const save = async (def: ModuleDef, change: Change, slot: string, done: string) => {
    const ok = await request(slot, { key: def.key, ...change }, (r) =>
      r.map((m) => (m.key === def.key ? { ...m, ...(change.enabled !== undefined ? { enabled: change.enabled } : {}), settings: mergeSettings(m.settings, change.settings) } : m)));
    if (ok) toast.success(done);
  };

  /** Modüle özgü eylem (deneme e-postası, engeli kaldırma); yanıttaki ileti gösterilir, güncel ek veriler döner. */
  const act = async (def: ModuleDef, action: string, value: string, slot: string) => {
    const json = await request<{ extras: ModuleExtras; done: string }>(slot, { key: def.key, action, value });
    if (json) toast.success(json.done);
    return json?.extras ?? null;
  };

  const toggleNow = (def: ModuleDef, on: boolean) => save(def, { enabled: on }, def.key, on ? pt('{title} switched on', { title: def.title }) : pt('{title} switched off', { title: def.title }));
  /** Aç/kapat; tanımında o yön için onay metni varsa önce sorar. */
  const toggle = (def: ModuleDef, on: boolean) => {
    const text = on ? def.confirm?.on : def.confirm?.off;
    if (text) setAsking({ def, on, text });
    else void toggleNow(def, on);
  };

  const confirm = (
    <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{asking && (asking.on ? pt('Switch {title} on?', { title: asking.def.title }) : pt('Switch {title} off?', { title: asking.def.title }))}</AlertDialogTitle>
          <AlertDialogDescription>{asking?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (asking) void toggleNow(asking.def, asking.on); setAsking(null); }}>
            {asking?.on ? pt('Switch on') : pt('Switch off')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { rows, busy, save, act, toggle, toggleNow, confirm };
}

/** Dile göre metinde yalnızca değişen dil yazılır; diğer ayarlarda yeni değer eskisinin yerini alır. */
function mergeSettings(current: ModuleSettings, change: ModuleSettings = {}): ModuleSettings {
  const out = { ...current };
  for (const [k, v] of Object.entries(change)) {
    const prev = out[k];
    out[k] = typeof v === 'object' && typeof prev === 'object' ? { ...prev, ...v } : v;
  }
  return out;
}

const INPUT = 'w-full rounded-md border border-field bg-control px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60 disabled:opacity-60';

/** Tek bir ayar satırı. Anahtar ve seçim değişince, sayı ve metin alandan çıkınca (ya da Enter ile) kaydedilir.
 *  `locale`: dile göre metinde hangi dilin yazıldığı. */
export function Setting({ field, value, disabled, busy, note, locale, placeholder, onChange }: {
  field: ModuleField; value: ModuleValue | undefined; disabled: boolean; busy: boolean; note?: string;
  locale?: { code: string; dir: string }; placeholder?: string; onChange: (v: ModuleValue) => void;
}) {
  const hint = (field.hint || note) && (
    <span className="mt-0.5 block text-xs text-muted-foreground">
      {field.hint}{field.hint && note ? ' ' : ''}{note}
    </span>
  );
  const spinner = busy && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />;
  const row = 'flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5';

  if (field.type === 'boolean')
    return (
      <label className="flex items-center gap-4 px-4 py-3.5 sm:px-5">
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{field.label}</span>{hint}</span>
        {spinner}
        <Switch checked={value === true} disabled={disabled} onCheckedChange={onChange} />
      </label>
    );
  if (field.type === 'select')
    return (
      <label className={row}>
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{field.label}</span>{hint}</span>
        {spinner}
        <select value={String(value ?? field.default)} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, 'h-10 pe-8 sm:h-9 sm:w-auto')}>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    );
  if (field.type === 'number')
    return (
      <label className={row}>
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{field.label}</span>{hint}</span>
        {spinner}
        <Draft value={String(value ?? field.default)} onCommit={(v) => { const n = Math.round(Number(v)); if (v.trim() !== '' && Number.isFinite(n)) onChange(Math.min(Math.max(n, field.min), field.max)); }}>
          {(p) => <input {...p} type="number" inputMode="numeric" min={field.min} max={field.max} disabled={disabled} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className={cn(INPUT, 'tnum h-10 sm:h-9 sm:w-24')} />}
        </Draft>
      </label>
    );

  if (field.type === 'color') {
    const color = typeof value === 'string' ? value : '';
    return (
      <div className={row}>
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{field.label}</span>{hint}</span>
        {spinner}
        <span className="flex items-center gap-2">
          <ColorInput value={color} disabled={disabled} label={field.label} onChange={onChange} />
          <span className="tnum w-16 font-mono text-xs text-muted-foreground">{color || pt('Theme ##colour')}</span>
          {color && <button type="button" className="btn ghost small" disabled={disabled} onClick={() => onChange('')}>{pt('Reset')}</button>}
        </span>
      </div>
    );
  }

  const text = typeof value === 'object' ? (value[locale?.code ?? ''] ?? '') : typeof value === 'string' ? value : '';
  const commit = (v: string) => onChange(field.localized && locale ? { [locale.code]: v } : v);
  const shared = { disabled, maxLength: field.max, placeholder: placeholder ?? field.placeholder, lang: field.localized ? locale?.code : undefined, dir: field.localized ? locale?.dir : undefined };
  return (
    <label className="grid gap-1.5 px-4 py-3.5 sm:px-5">
      <span className="flex items-center gap-2 text-sm font-medium">{field.label}{spinner}</span>
      {/* Dil değişince alan o dilin metniyle yeniden kurulur. */}
      <Draft key={locale?.code} value={text} onCommit={commit}>
        {(p) => field.type === 'textarea'
          ? <textarea {...p} {...shared} rows={field.localized ? 8 : 3} className={cn(INPUT, 'py-2 [field-sizing:content]', field.localized ? 'min-h-40' : 'min-h-16')} />
          : <input {...p} {...shared} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className={cn(INPUT, 'h-10 sm:h-9')} />}
      </Draft>
      {hint}
    </label>
  );
}

/** Yazılırken yerelde tutulan, alandan çıkınca değiştiyse kaydedilen değer. Sunucudan gelen değer değişince ona döner. */
function Draft({ value, onCommit, children }: { value: string; onCommit: (v: string) => void; children: (p: { value: string; onChange: (e: { target: { value: string } }) => void; onBlur: () => void }) => ReactNode }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  // Sunucu metni kırpar (baştaki ve sondaki boşluk): yalnızca boşluk farkı kayıt sayılmaz.
  const onBlur = () => { if (draft.trim() !== value.trim()) onCommit(draft); else if (draft !== value) setDraft(value); };
  return <>{children({ value: draft, onChange: (e) => setDraft(e.target.value), onBlur })}</>;
}

/** Renk seçici: sürüklenirken her adımı kaydetmez, seçim bitince (yerel `change` olayı) bir kez yazar. */
function ColorInput({ value, disabled, label, onChange }: { value: string; disabled: boolean; label: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const done = () => el.value !== latest.current.value && latest.current.onChange(el.value);
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  useEffect(() => {
    if (ref.current) ref.current.value = value || '#888888';
  }, [value]);
  return <input ref={ref} type="color" defaultValue={value || '#888888'} disabled={disabled} aria-label={label} className={cn('h-10 w-14 cursor-pointer rounded-md border border-field bg-control p-1 sm:h-9', !value && 'opacity-50')} />;
}
