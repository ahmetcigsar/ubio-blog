import { pt } from '@/lib/pt';
import { ArrowRight, ChevronRight, Loader2 } from 'lucide-react';
import { MODULE_GROUPS, MODULES, moduleHref } from '@/lib/modules';
import type { ModuleView } from '@/lib/server/module-info';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { ModuleIcon, useModules } from './shared';

/** Modüller: bölümlere ayrılmış liste, her modül tek satır. Anahtar modülü açar/kapatır; satıra dokununca modülün
 *  sayfası açılır. Açık olduğu halde eksiği yüzünden çalışmayanlar en üstte, çözümün bağlantısıyla toplanır. */
export default function ModuleManager({ initial }: { initial: ModuleView[] }) {
  const { rows, busy, toggle, confirm } = useModules(initial);
  const view = (key: string) => rows.find((r) => r.key === key);
  const attention = MODULES.filter((def) => view(def.key)?.status.state === 'attention');

  return (
    <div className="grid max-w-3xl gap-6">
      {attention.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-caution/40 bg-caution/10" aria-labelledby="h-eksik">
          <h2 id="h-eksik" className="px-4 pt-3.5 text-sm font-semibold sm:px-5">{pt('On, but not working yet')}</h2>
          <ul className="px-2 pb-2 pt-1 sm:px-3">
            {attention.map((def) => {
              const warn = view(def.key)!.status.warn!;
              return (
                <li key={def.key}>
                  <a href={warn.href} className="flex min-h-10 items-center gap-2 rounded-lg px-2 py-1.5 text-sm no-underline hover:bg-caution/15">
                    <span className="size-1.5 shrink-0 rounded-full bg-caution" aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="font-medium">{def.title}</span><span className="text-muted-foreground"> · {warn.text}</span></span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {MODULE_GROUPS.map((group) => (
        <section key={group.key} className="grid gap-2" aria-labelledby={`h-${group.key}`}>
          <h2 id={`h-${group.key}`} className="px-1 text-sm font-semibold">{group.label}</h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-tile">
            {MODULES.filter((def) => def.group === group.key).map((def) => {
              const row = view(def.key);
              if (!row) return null;
              const warn = row.status.state === 'attention';
              return (
                <li key={def.key} className="relative flex items-center gap-3 px-4 py-3.5 has-[a:hover]:bg-muted/40 sm:px-5">
                  <ModuleIcon view={row} />
                  <a href={moduleHref(def)} className="min-w-0 flex-1 no-underline after:absolute after:inset-0">
                    <span className="flex items-center gap-1 font-semibold">
                      {def.title}
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
                    </span>
                    <span className={cn('mt-0.5 flex items-center gap-1.5 text-[0.8125rem]', warn ? 'text-caution' : 'text-muted-foreground')}>
                      {warn && <span className="size-1.5 shrink-0 rounded-full bg-caution" aria-hidden="true" />}
                      <span className="truncate">{row.status.text}</span>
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
        </section>
      ))}
      {confirm}
    </div>
  );
}
