import { panelLocale, panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { ArrowRight, ExternalLink, Loader2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { differsFromDefault, fieldShown, moduleDef, type ModuleField, type ModuleKey } from '@/lib/modules';
import type { ModuleExtras, ModuleView } from '@/lib/server/module-info';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { Switch } from '@/components/admin/ui/switch';
import { formatDate } from '@/lib/format';
import { timeZone } from '@/lib/time';
import { cn } from '@/lib/utils';
import { ModuleIcon, Setting, useModules } from './shared';
import MaintenanceEditor, { type MaintenanceProps } from './MaintenanceEditor';

const CARD = 'overflow-hidden rounded-2xl border bg-card shadow-tile';
const LINK = 'inline-flex min-h-10 items-center gap-1 text-[0.8125rem] font-medium no-underline hover:underline sm:min-h-0';
const INLINE = 'font-medium text-foreground underline underline-offset-2';

/** Tek modülün sayfası: aç/kapat, ne yaptığı, eksiği, sayıları, sitede nerede göründüğü ve ayarları.
 *  Ayarlar değiştikçe kaydedilir; bölümler ve alanlar modülün tanımından (lib/modules) çizilir. */
export default function ModuleDetail({ moduleKey, initial, extras: initialExtras, maintenance }: { moduleKey: ModuleKey; initial: ModuleView[]; extras: ModuleExtras; maintenance?: MaintenanceProps }) {
  const { rows, busy, save, act, toggle, toggleNow, confirm } = useModules(initial);
  const [extras, setExtras] = useState(initialExtras);
  const [lang, setLang] = useState(initialExtras.languages[0]?.code ?? '');
  const [resetting, setResetting] = useState(false);
  const def = moduleDef(moduleKey)!;
  const row = rows.find((r) => r.key === moduleKey)!;
  const { status } = row;
  const locale = extras.languages.find((l) => l.code === lang);

  // Bakım modu kendi sayfasını çizer: üstte sitenin durumu ve başlat/bitir (onayı kendi penceresinde), altta düzenleyici.
  if (def.key === 'maintenance' && maintenance) {
    return <MaintenanceEditor {...maintenance} enabled={row.enabled} busy={busy === def.key} onToggle={(on) => toggleNow(def, on)} />;
  }

  // Ayarlar bölümlere ayrılır: bölümü olmayanlar "Ayarlar" kartında, ötekiler kendi başlıklarıyla.
  const sections: { title: string; fields: ModuleField[] }[] = [];
  for (const f of def.fields.filter((x) => fieldShown(x, row.settings))) {
    const title = f.section ?? pt('Settings');
    const section = sections.find((s) => s.title === title) ?? sections[sections.push({ title, fields: [] }) - 1]!;
    section.fields.push(f);
  }
  const isLocalized = (f: ModuleField) => (f.type === 'text' || f.type === 'textarea') && f.localized === true;
  const run = async (action: string, value: string, slot: string) => {
    const next = await act(def, action, value, slot);
    if (next) setExtras(next);
  };

  return (
    <div className="grid gap-4">
      <section className={CARD}>
        <label className="flex items-center gap-3 px-4 py-4 sm:px-5">
          <ModuleIcon view={row} className="size-11" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{row.enabled ? pt('On') : pt('Off')}</span>
            {/* Uyarılar aşağıda ayrıntısıyla yazılı; burada yalnızca olağan durum. */}
            {status.state === 'on' && <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{status.text}</span>}
          </span>
          {busy === def.key && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
          <Switch checked={row.enabled} disabled={busy !== null} aria-label={pt('{title} module', { title: def.title })} onCheckedChange={(v) => toggle(def, v)} />
        </label>
        <p className="border-t px-4 py-3.5 text-sm text-muted-foreground sm:px-5">{def.summary}</p>
        {!row.enabled && <p className="mx-4 mb-4 rounded-lg border bg-muted/60 px-3 py-2 text-[0.8125rem] text-muted-foreground sm:mx-5">{def.offNote}</p>}
      </section>

      {status.warn && (
        <p className="flex gap-2 rounded-lg border border-caution/40 bg-caution/10 px-3 py-2 text-[0.8125rem] text-foreground" role="status">
          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-caution" aria-hidden="true" />
          <span><Rich text={status.warn.detail} tags={[<a href={status.warn.href} className={INLINE} />]} /></span>
        </p>
      )}

      {(status.stats.length > 0 || def.pages || def.panel) && (
        <section className={cn(CARD, 'grid gap-3 px-4 py-4 sm:px-5')}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">{pt('At a glance')}</h2>
            {def.panel && <a href={adm(def.panel.href)} className={LINK}>{def.panel.label}<ArrowRight className="size-3.5 rtl:rotate-180" /></a>}
          </div>
          {status.stats.length > 0 && (
            <div className={cn('grid grid-cols-2 gap-3', !row.enabled && 'opacity-60')}>
              {status.stats.map((s) => (
                <div key={s.label} className="rounded-xl border bg-muted/30 px-3 py-2.5">
                  <div className="tnum text-2xl font-bold tracking-tight">{s.value.toLocaleString(panelTag())}</div>
                  <div className="text-xs text-muted-foreground">{s.label}</div>
                </div>
              ))}
            </div>
          )}
          {def.key === 'review' && (
            extras.sections.length === 0 ? (
              <p className="text-sm text-muted-foreground">{pt('None yet. Sections appear here once you switch on review for them.')}</p>
            ) : (
              <div className={cn('flex flex-wrap gap-2', !row.enabled && 'opacity-60')} aria-label={pt('Sections using it')}>
                {extras.sections.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm">
                    <span className="size-2 rounded-full" style={{ background: `var(--${c.tone})` }} aria-hidden="true" />
                    {c.title}
                    <span className="tnum text-xs text-muted-foreground">{c.count}</span>
                  </span>
                ))}
              </div>
            )
          )}
          {/* Sitede ne değişir: modülün o an yayımladığı sayfalar (tanımdaki `pages` ve ayarlara göre). */}
          {def.pages && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
              {status.pages.length === 0 ? pt('It publishes no page on the site right now.') : (
                <>
                  {pt('Pages on the site:')}
                  {status.pages.map((p) => (
                    <a key={p.path} href={p.path} target="_blank" rel="noopener" dir="ltr" className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-xs text-foreground no-underline hover:bg-accent">
                      {p.path}<ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  ))}
                </>
              )}
            </p>
          )}
        </section>
      )}

      {sections.map((section) => {
        const localized = section.fields.some(isLocalized);
        return (
          <section key={section.title} className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-1 sm:px-5">
              <h2 className="text-sm font-semibold">{section.title}</h2>
              {localized && extras.languages.length > 1 && (
                <Segmented value={lang} onChange={setLang} label={pt('Language')} options={extras.languages.map((l) => ({ value: l.code, label: l.name }))} />
              )}
            </div>
            <ul className={cn('divide-y', !row.enabled && 'opacity-60')}>
              {section.fields.map((f) => (
                <li key={f.key}>
                  <Setting
                    field={f}
                    value={row.settings[f.key]}
                    disabled={!row.enabled || (busy !== null && (f.type === 'boolean' || f.type === 'select'))}
                    busy={busy === `${def.key}.${f.key}`}
                    note={status.notes[f.key]}
                    locale={isLocalized(f) ? locale : undefined}
                    placeholder={extras.placeholders[f.key]?.[lang]}
                    onChange={(v) => save(def, { settings: { [f.key]: v } }, `${def.key}.${f.key}`, pt('Saved: {label}', { label: f.label }))}
                  />
                </li>
              ))}
            </ul>
            {def.key === 'newsletter' && localized && (
              <div className="border-t px-4 py-3 sm:px-5">
                <button type="button" className="btn ghost small" disabled={!row.enabled || busy !== null} onClick={() => run('test-welcome', lang, 'newsletter.test')}>
                  {busy === 'newsletter.test' && <Loader2 className="size-4 animate-spin" />}{pt('Send me a test')}
                </button>
              </div>
            )}
          </section>
        );
      })}

      {def.key === 'comments' && extras.blocked.length > 0 && (
        <section className={CARD}>
          <h2 className="px-4 pt-4 pb-1 text-sm font-semibold sm:px-5">{pt('Blocked sources ({blocked})', { blocked: extras.blocked.length })}</h2>
          <ul className="max-h-72 divide-y overflow-y-auto">
            {extras.blocked.map((b) => (
              <li key={b.hash} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{b.name ?? pt('Name unknown')}</span>
                  <span className="block text-xs text-muted-foreground">
                    {pt('{count} {count|comment|comments}{v2}', { count: b.count, v2: b.last ? pt(' · last {date}', { date: formatDate(new Date(b.last), panelLocale()) }) : '' })}
                  </span>
                </span>
                <button type="button" className="btn ghost small" disabled={busy !== null} onClick={() => run('unblock', b.hash, `comments.unblock.${b.hash}`)}>
                  {busy === `comments.unblock.${b.hash}` && <Loader2 className="size-4 animate-spin" />}{pt('Unblock')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {def.key === 'ai' && !status.warn && (
        <a href={adm('/system?section=integrations')} className={cn(LINK, 'justify-self-start text-muted-foreground hover:text-foreground')}>
          {pt('Test the keys under Integrations')}<ArrowRight className="size-3.5 rtl:rotate-180" />
        </a>
      )}

      {(row.changedAt !== null || differsFromDefault(def, row.settings)) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
          <span>{row.changedAt !== null && pt('Last changed {date}', { date: new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: timeZone() }).format(row.changedAt) })}</span>
          {differsFromDefault(def, row.settings) && (
            <button type="button" className="inline-flex min-h-10 items-center gap-1.5 font-medium hover:text-foreground sm:min-h-0" disabled={busy !== null} onClick={() => setResetting(true)}>
              <RotateCcw className="size-3.5" aria-hidden="true" />{pt('Reset to default')}
            </button>
          )}
        </div>
      )}

      <AlertDialog open={resetting} onOpenChange={setResetting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Reset the settings of {title}?', { title: def.title })}</AlertDialogTitle>
            <AlertDialogDescription>{pt('Switches, choices and numbers go back to their defaults. Texts you wrote stay, and the module stays on or off as it is.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setResetting(false); void save(def, { reset: true }, `${def.key}.reset`, pt('{title}: settings are back to default', { title: def.title })); }}>
              {pt('Reset to default')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {confirm}
    </div>
  );
}
