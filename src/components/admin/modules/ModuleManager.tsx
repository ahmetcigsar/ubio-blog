import { pt } from '@/lib/pt';
import { ChevronRight, Loader2 } from 'lucide-react';
import { MODULES, moduleHref } from '@/lib/modules';
import type { ModuleRow } from '@/lib/server/modules';
import type { ModuleInfo } from '@/lib/server/module-info';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { moduleIcon, moduleStatus, useModules } from './shared';

/** Modüller: her modül tek satır. Anahtar modülü açar/kapatır; satıra dokununca modülün sayfası açılır. */
export default function ModuleManager({ initial, info }: { initial: ModuleRow[]; info: ModuleInfo }) {
  const { rows, busy, toggle } = useModules(initial);

  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-tile">
      {MODULES.map((def) => {
        const row = rows.find((r) => r.key === def.key);
        if (!row) return null;
        const Icon = moduleIcon(def.key);
        const status = moduleStatus(def, row, info);
        return (
          <li key={def.key} className="relative flex items-center gap-3 px-4 py-3.5 has-[a:hover]:bg-muted/40 sm:px-5">
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl border', row.enabled ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')} aria-hidden="true">
              <Icon className="size-5" />
            </span>
            <a href={moduleHref(def)} className="min-w-0 flex-1 no-underline after:absolute after:inset-0">
              <span className="flex items-center gap-1 font-semibold">
                {def.title}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </span>
              <span className={cn('mt-0.5 flex items-center gap-1.5 text-[0.8125rem]', status.warn ? 'text-caution' : 'text-muted-foreground')}>
                {status.warn && <span className="size-1.5 shrink-0 rounded-full bg-caution" aria-hidden="true" />}
                <span className="truncate">{status.text}</span>
              </span>
            </a>
            <span className="relative z-10 flex shrink-0 items-center gap-2">
              {busy === def.key && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Switch checked={row.enabled} disabled={busy !== null} aria-label={pt('{title} module', { title: def.title })} onCheckedChange={(v) => toggle(def, v)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
