import { useState } from 'react';
import { ArrowRight, Blocks, Loader2, Mail, SearchCheck, Star, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { MODULES, type ModuleField, type ModuleKey, type ModuleSettings } from '@/lib/modules';
import type { ModuleRow } from '@/lib/server/modules';
import { Switch } from '@/components/admin/ui/switch';
import { Toaster } from '@/components/admin/ui/sonner';
import { cn } from '@/lib/utils';

const ICON: Partial<Record<ModuleKey, LucideIcon>> = { review: Star, seo: SearchCheck, newsletter: Mail };

interface Usage { id: number; title: string; tone: string; count: number }
/** E-bülten kartının özeti: abone sayıları ve e-posta gönderiminin kurulu olup olmadığı. */
interface NewsletterInfo { confirmed: number; pending: number; mailReady: boolean }

/** Modüller: her modül bir kart; anahtar modülü açar/kapatır, ayarlar değiştikçe kaydedilir. */
export default function ModuleManager({ initial, usage, newsletter }: { initial: ModuleRow[]; usage: Partial<Record<ModuleKey, Usage[]>>; newsletter?: NewsletterInfo }) {
  const [rows, setRows] = useState(initial);
  // Kaydedilen alan: "review" (aç/kapat) ya da "review.ratings" (ayar).
  const [busy, setBusy] = useState<string | null>(null);

  const save = async (key: ModuleKey, change: { enabled?: boolean; settings?: ModuleSettings }, slot: string, done: string) => {
    if (busy) return;
    const before = rows;
    setRows((r) => r.map((m) => (m.key === key ? { ...m, ...(change.enabled !== undefined ? { enabled: change.enabled } : {}), settings: { ...m.settings, ...change.settings } } : m)));
    setBusy(slot);
    try {
      const res = await fetch('/api/yonetim/modul', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, ...change }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Modül kaydedilemedi.');
      setRows(json.modules as ModuleRow[]);
      toast.success(done);
    } catch (e) {
      setRows(before);
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  return (
    <div className="grid gap-5">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Modüller sitenin isteğe bağlı özellikleridir. Kapatılan modülün alanları panelde ve sitede gizlenir; girdiğiniz bilgiler silinmez, modül yeniden açılınca olduğu gibi geri gelir.
      </p>

      <ul className="grid gap-4">
        {MODULES.map((def) => {
          const row = rows.find((r) => r.key === def.key);
          if (!row) return null;
          const Icon = ICON[def.key] ?? Blocks;
          const used = usage[def.key] ?? [];
          return (
            <li key={def.key} id={def.key} className="scroll-mt-20 overflow-hidden rounded-2xl border bg-card shadow-tile">
              <div className="flex items-start gap-4 px-4 py-4 sm:px-5">
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl border', row.enabled ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')} aria-hidden="true">
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">{def.title}</span>
                    <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', row.enabled ? 'text-foreground' : 'text-muted-foreground')}>{row.enabled ? 'Etkin' : 'Pasif'}</span>
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{def.summary}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 pt-1">
                  {busy === def.key && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                  <Switch
                    checked={row.enabled}
                    disabled={busy !== null}
                    aria-label={`${def.title} modülü`}
                    onCheckedChange={(v) => save(def.key, { enabled: v }, def.key, v ? `${def.title} modülü etkinleştirildi` : `${def.title} modülü pasifleştirildi`)}
                  />
                </span>
              </div>

              {!row.enabled && <p className="mx-4 mb-4 rounded-lg border bg-muted/60 px-3 py-2 text-xs text-muted-foreground sm:mx-5">{def.offNote}</p>}

              {def.key === 'review' && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3 text-sm sm:px-5">
                  <span className="text-[0.8125rem] font-medium text-muted-foreground">Kullanan kategoriler</span>
                  {used.length === 0 ? (
                    <span className="text-muted-foreground">Yok</span>
                  ) : (
                    used.map((c) => (
                      <span key={c.id} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5', !row.enabled && 'opacity-60')}>
                        <span className="size-2 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                        {c.title}
                        <span className="tnum text-xs text-muted-foreground">{c.count}</span>
                      </span>
                    ))
                  )}
                  <a href="/yonetim/kategoriler" className="ml-auto inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
                    Kategorilerde değiştir<ArrowRight className="size-3.5" />
                  </a>
                </div>
              )}

              {def.key === 'newsletter' && newsletter && (
                <div className="grid gap-2 border-t px-4 py-3 text-sm sm:px-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="text-[0.8125rem] font-medium text-muted-foreground">Aboneler</span>
                    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5', !row.enabled && 'opacity-60')}>
                      <span className="tnum font-medium">{newsletter.confirmed.toLocaleString('tr-TR')}</span> onaylı
                    </span>
                    {newsletter.pending > 0 && (
                      <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-muted-foreground', !row.enabled && 'opacity-60')}>
                        <span className="tnum">{newsletter.pending.toLocaleString('tr-TR')}</span> onay bekliyor
                      </span>
                    )}
                    <a href="/yonetim/aboneler" className="ml-auto inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
                      Gönderimler ve aboneler<ArrowRight className="size-3.5" />
                    </a>
                  </div>
                  {row.enabled && !newsletter.mailReady && (
                    <p className="rounded-lg border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                      E-posta gönderimi kurulu değil; modül etkin olsa da abonelik formu sitede görünmez. <a href="/yonetim/sistem" className="font-medium text-foreground hover:underline">Sistem</a> sayfasından durumu görebilirsiniz.
                    </p>
                  )}
                </div>
              )}

              {def.settingsHref && (
                <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:px-5">
                  <span className="text-[0.8125rem] text-muted-foreground">Bu modülün ayarları kendi sayfasında.</span>
                  <a href={def.settingsHref} className="inline-flex items-center gap-1 text-[0.8125rem] font-medium hover:underline">{def.title} ayarları<ArrowRight className="size-3.5" /></a>
                </div>
              )}

              {def.fields.length > 0 && (
                <div className="border-t bg-muted/30">
                  <p className="px-4 pt-3 text-[0.8125rem] font-medium text-muted-foreground sm:px-5">Ayarlar</p>
                  <ul className={cn('divide-y', !row.enabled && 'opacity-60')}>
                    {def.fields.map((f) => (
                      <li key={f.key}>
                        <Setting
                          field={f}
                          value={row.settings[f.key]}
                          disabled={!row.enabled || busy !== null}
                          busy={busy === `${def.key}.${f.key}`}
                          onChange={(v) => save(def.key, { settings: { [f.key]: v } }, `${def.key}.${f.key}`, `Kaydedildi: ${f.label}`)}
                        />
                      </li>
                    ))}
                  </ul>
                  {!row.enabled && <p className="px-4 pb-3 text-xs text-muted-foreground sm:px-5">Ayarlar modül etkinken değiştirilebilir.</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Toaster position="bottom-center" />
    </div>
  );
}

function Setting({ field, value, disabled, busy, onChange }: { field: ModuleField; value: boolean | string | undefined; disabled: boolean; busy: boolean; onChange: (v: boolean | string) => void }) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{field.label}</span>
      {field.hint && <span className="mt-0.5 block text-xs text-muted-foreground">{field.hint}</span>}
    </span>
  );
  if (field.type === 'boolean')
    return (
      <label className="flex items-center gap-4 px-4 py-3 sm:px-5">
        {text}
        {busy && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
        <Switch checked={value === true} disabled={disabled} onCheckedChange={onChange} />
      </label>
    );
  return (
    <label className="flex flex-wrap items-center gap-4 px-4 py-3 sm:px-5">
      {text}
      {busy && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
      <select value={String(value ?? field.default)} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-md border border-input bg-card px-3 pr-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25">
        {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
