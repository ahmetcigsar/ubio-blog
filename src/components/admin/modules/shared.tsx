import { panelTag, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useState } from 'react';
import { Blocks, Bot, Construction, Heart, Loader2, Mail, MessageSquare, SearchCheck, Star, AtSign, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ModuleDef, ModuleField, ModuleKey, ModuleSettings } from '@/lib/modules';
import type { ModuleRow } from '@/lib/server/modules';
import type { ModuleInfo } from '@/lib/server/module-info';
import { Switch } from '@/components/admin/ui/switch';

export const ICON: Partial<Record<ModuleKey, LucideIcon>> = { review: Star, seo: SearchCheck, newsletter: Mail, comments: MessageSquare, likes: Heart, webmention: AtSign, ai: Bot, maintenance: Construction };
export const moduleIcon = (key: ModuleKey) => ICON[key] ?? Blocks;

/** Modül satırları ve kaydetme: değişiklik hemen görünür, hata olursa geri alınır. */
export function useModules(initial: ModuleRow[]) {
  const [rows, setRows] = useState(initial);
  // Kaydedilen alan: "review" (aç/kapat) ya da "review.ratings" (ayar).
  const [busy, setBusy] = useState<string | null>(null);

  const save = async (def: ModuleDef, change: { enabled?: boolean; settings?: ModuleSettings }, slot: string, done: string) => {
    if (busy) return;
    const before = rows;
    setRows((r) => r.map((m) => (m.key === def.key ? { ...m, ...(change.enabled !== undefined ? { enabled: change.enabled } : {}), settings: { ...m.settings, ...change.settings } } : m)));
    setBusy(slot);
    try {
      const json = await api('/api/admin/module', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: def.key, ...change }) }, pt('The module could not be saved.'));
      setRows(json.modules as ModuleRow[]);
      toast.success(done);
    } catch (e) {
      setRows(before);
      toast.error((e as Error).message);
    }
    setBusy(null);
  };

  const toggle = (def: ModuleDef, on: boolean) => save(def, { enabled: on }, def.key, on ? pt('{title} switched on', { title: def.title }) : pt('{title} switched off', { title: def.title }));
  return { rows, busy, save, toggle };
}

/** Modülün listede ve sayfasında görünen durum satırı; uyarı varsa `warn` doludur. */
export function moduleStatus(def: ModuleDef, row: ModuleRow, info: ModuleInfo): { text: string; warn?: boolean } {
  if (!row.enabled) return { text: def.short };
  if (def.key === 'review') {
    const n = info.review.length;
    return n ? { text: pt('Used in {n} {n|section|sections}', { n }) } : { text: pt('Not on for any section'), warn: true };
  }
  if (def.key === 'newsletter') {
    if (!info.newsletter.mailReady) return { text: pt('Email is not set up'), warn: true };
    return { text: pt('{v1} confirmed {v1|subscriber|subscribers}', { v1: info.newsletter.confirmed.toLocaleString(panelTag()) }) };
  }
  if (def.key === 'maintenance') return { text: pt('Visitors see the maintenance page') };
  if (def.key === 'ai') return info.ai.provider ? { text: pt('Works with {provider}', { provider: info.ai.provider }) } : { text: pt('No key set'), warn: true };
  return { text: def.short };
}

/** Tek bir ayar satırı: aç/kapa anahtarı ya da seçenek listesi. */
export function Setting({ field, value, disabled, busy, onChange }: { field: ModuleField; value: boolean | string | undefined; disabled: boolean; busy: boolean; onChange: (v: boolean | string) => void }) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{field.label}</span>
      {field.hint && <span className="mt-0.5 block text-xs text-muted-foreground">{field.hint}</span>}
    </span>
  );
  const spinner = busy && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />;
  if (field.type === 'boolean')
    return (
      <label className="flex items-center gap-4 px-4 py-3.5 sm:px-5">
        {text}
        {spinner}
        <Switch checked={value === true} disabled={disabled} onCheckedChange={onChange} />
      </label>
    );
  return (
    <label className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
      {text}
      {spinner}
      <select value={String(value ?? field.default)} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-md border border-input bg-card px-3 pe-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 sm:h-9 sm:w-auto">
        {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
