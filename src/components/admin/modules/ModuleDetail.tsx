import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { moduleDef, type ModuleKey } from '@/lib/modules';
import type { ModuleRow } from '@/lib/server/modules';
import type { ModuleInfo } from '@/lib/server/module-info';
import { Switch } from '@/components/admin/ui/switch';
import { cn } from '@/lib/utils';
import { moduleIcon, moduleStatus, Setting, useModules } from './shared';
import MaintenanceEditor, { type MaintenanceProps } from './MaintenanceEditor';

const CARD = 'overflow-hidden rounded-2xl border bg-card shadow-tile';
const LINK = 'inline-flex min-h-10 items-center gap-1 text-[0.8125rem] font-medium no-underline hover:underline sm:min-h-0';

/** Tek modülün sayfası: aç/kapat, ne yaptığı, nerede kullanıldığı ve ayarları. Ayarlar değiştikçe kaydedilir. */
export default function ModuleDetail({ moduleKey, initial, info, maintenance }: { moduleKey: ModuleKey; initial: ModuleRow[]; info: ModuleInfo; maintenance?: MaintenanceProps }) {
  const { rows, busy, save, toggle } = useModules(initial);
  const def = moduleDef(moduleKey)!;
  const row = rows.find((r) => r.key === moduleKey)!;
  const Icon = moduleIcon(def.key);
  const status = moduleStatus(def, row, info);
  const fields = def.fields.filter((f) => !f.when || row.settings[f.when.field] === f.when.value);

  // Bakım modu kendi sayfasını çizer: üstte sitenin durumu ve başlat/bitir, altta bakım sayfasının düzenleyicisi.
  if (def.key === 'maintenance' && maintenance) {
    return <MaintenanceEditor {...maintenance} enabled={row.enabled} busy={busy === def.key} onToggle={(on) => toggle(def, on)} />;
  }

  return (
    <div className="grid gap-4">
      <section className={CARD}>
        <label className="flex items-center gap-3 px-4 py-4 sm:px-5">
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl border', row.enabled ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')} aria-hidden="true">
            <Icon className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{row.enabled ? pt('On') : pt('Off')}</span>
            {/* Uyarılar aşağıda ayrıntısıyla yazılı; burada yalnızca olağan durum. */}
            {row.enabled && !status.warn && <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{status.text}</span>}
          </span>
          {busy === def.key && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
          <Switch checked={row.enabled} disabled={busy !== null} aria-label={pt('{title} module', { title: def.title })} onCheckedChange={(v) => toggle(def, v)} />
        </label>
        <p className="border-t px-4 py-3.5 text-sm text-muted-foreground sm:px-5">{def.summary}</p>
        {!row.enabled && <p className="mx-4 mb-4 rounded-lg border bg-muted/60 px-3 py-2 text-[0.8125rem] text-muted-foreground sm:mx-5">{def.offNote}</p>}
      </section>

      {def.key === 'review' && (
        <Block title={pt('Categories using it')} link={<a href={adm('/categories')} className={LINK}>{pt('Categories')}<ArrowRight className="size-3.5" /></a>}>
          {info.review.length === 0 ? (
            <p className="text-sm text-muted-foreground">{pt('None yet. Categories appear here once you switch on review for them.')}</p>
          ) : (
            <div className={cn('flex flex-wrap gap-2', !row.enabled && 'opacity-60')}>
              {info.review.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm">
                  <span className="size-2 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                  {c.title}
                  <span className="tnum text-xs text-muted-foreground">{c.count}</span>
                </span>
              ))}
            </div>
          )}
        </Block>
      )}

      {def.key === 'newsletter' && (
        <Block title={pt('Subscribers')} link={<a href={adm('/subscribers')} className={LINK}>{pt('Issues and subscribers')}<ArrowRight className="size-3.5" /></a>}>
          <div className={cn('grid grid-cols-2 gap-3', !row.enabled && 'opacity-60')}>
            <Stat value={info.newsletter.confirmed} label={pt('Confirmed')} />
            <Stat value={info.newsletter.pending} label={pt('Awaiting approval')} />
          </div>
          {!info.newsletter.mailReady && (
            <Warn><Rich text={pt('Email sending is not set up; even with the module on, the sign-up form does not appear on the site. <0>System</0>')} tags={[<a href={adm('/system?section=integrations')} className="font-medium text-foreground underline underline-offset-2" />]} /></Warn>
          )}
        </Block>
      )}

      {def.key === 'ai' && !info.ai.provider && (
        <Warn>
          <Rich text={pt('No provider key is set (ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY); even with the module on, the buttons do not appear. <0>Integrations</0>')} tags={[<a href={adm('/system?section=integrations')} className="font-medium text-foreground underline underline-offset-2" />]} />
        </Warn>
      )}

      {fields.length > 0 && (
        <section className={CARD}>
          <h2 className="px-4 pt-4 pb-1 text-sm font-semibold sm:px-5">{pt('Settings')}</h2>
          <ul className={cn('divide-y', !row.enabled && 'opacity-60')}>
            {fields.map((f) => (
              <li key={f.key}>
                <Setting
                  field={f}
                  value={row.settings[f.key]}
                  disabled={!row.enabled || busy !== null}
                  busy={busy === `${def.key}.${f.key}`}
                  onChange={(v) => save(def, { settings: { [f.key]: v } }, `${def.key}.${f.key}`, pt('Saved: {label}', { label: f.label }))}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {def.key === 'ai' && info.ai.provider && (
        <a href={adm('/system?section=integrations')} className={cn(LINK, 'justify-self-start text-muted-foreground hover:text-foreground')}>
          {pt('Test the keys under Integrations')}<ArrowRight className="size-3.5" />
        </a>
      )}
    </div>
  );
}

function Block({ title, link, children }: { title: string; link: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(CARD, 'grid gap-3 px-4 py-4 sm:px-5')}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {link}
      </div>
      {children}
    </section>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-xl border bg-muted/30 px-3 py-2.5">
      <div className="tnum text-2xl font-bold tracking-tight">{value.toLocaleString(panelTag())}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Warn({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 rounded-lg border border-caution/40 bg-caution/10 px-3 py-2 text-[0.8125rem] text-foreground">
      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-caution" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
