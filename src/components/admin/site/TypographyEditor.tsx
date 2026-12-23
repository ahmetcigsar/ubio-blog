import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronDown, Loader2, RotateCcw } from 'lucide-react';
import { FontList, FontName, FontPicker, OWN_STACK } from './FontPicker';
import { Rich } from '@/components/admin/Rich';
import {
  applyPair, DEFAULT_FAMILY, defaultStyle, defaultTypography, familyOf, familyStack, familyWeights, fitWeights, fontById, FOLLOWS, isDefaultStyle, OWN_FAMILY, OWN_NAME, PAIRS, pairOf,
  ROLES, roleVars, serializeTypography, SIZE_MAX, SIZE_MIN, SIZE_STEPS, SYSTEM_FAMILY, weightSteps, type Role, type RoleKey, type RoleStyle, type Typography,
} from '@/lib/fonts';
import { panelPercent, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { previewShell } from '@/scripts/preview-shell';

const WEIGHT_NAMES: Record<number, string> = {
  get 100() { return pt('Thin'); }, get 200() { return pt('Extra light'); }, get 300() { return pt('Light ##weight'); }, get 400() { return pt('Normal'); }, get 500() { return pt('Medium'); }, get 600() { return pt('Semibold'); }, get 700() { return pt('Bold'); }, get 800() { return pt('Extra bold'); }, get 900() { return pt('Black'); },
};
const SIZE_NAMES = () => [pt('Small'), pt('Normal'), pt('Large'), pt('Very large')];
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const MAIN = ['head', 'body'] as const;
/** Önizlemede sitenin kendi parçalarının (üst çubuk) rolleri; yazının parçaları `data-rol` taşır. */
const PARTS: [string, RoleKey][] = [['.brand', 'brand'], ['.nav-list a, .head-search', 'ui']];

type Loaded = { css?: string; error?: string };

/** Seçilen ailelerin @font-face kurallarını sunucudan ister (dosyalar orada hazırlanır) ve panele de ekler. */
function useFonts(families: string[]) {
  const [fonts, setFonts] = useState<Record<string, Loaded>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const id of families) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      fetch(`/api/admin/font?aile=${encodeURIComponent(id)}`)
        .then(async (res) => {
          const json = (await res.json().catch(() => ({}))) as Loaded;
          if (!res.ok || !json.css) throw new Error(json.error ?? pt('The typeface could not be loaded.'));
          const style = document.createElement('style');
          style.textContent = json.css;
          document.head.append(style);
          setFonts((f) => ({ ...f, [id]: { css: json.css } }));
        })
        .catch((err: Error) => {
          // Aile yeniden seçilirse bir daha denenir.
          asked.current.delete(id);
          setFonts((f) => ({ ...f, [id]: { error: err.message } }));
        });
    }
  }, [families.join()]);
  return fonts;
}

const card = 'rounded-2xl border bg-card shadow-tile';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const hint = 'text-xs text-muted-foreground';

function Steps({ name, title, note, value, options, onPick }: { name: string; title: string; note?: string; value: string; options: { key: string; label: string }[]; onPick: (key: string) => void }) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-labelledby={`l-${name}`}>
      <span className={label} id={`l-${name}`}>{title}{note && <span className="font-normal"> · {note}</span>}</span>
      <div className="seg grid! w-full gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((x) => (
          <label key={x.key} className="h-auto min-h-8 px-1 py-1 text-center text-[0.8125rem] leading-tight wrap-anywhere pointer-coarse:h-auto pointer-coarse:min-h-10">
            <input type="radio" name={name} value={x.key} checked={value === x.key} onChange={() => onPick(x.key)} />{x.label}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Görünüm → Yazı tipleri: başlık ve yazı için aranabilir liste, hazır eşleşmeler ve bütün rollerin ayrıntıları; her değişiklik yandaki
 *  önizlemede görünür (bkz. PreviewShell, pages/admin/typeface-preview). Değer formun gizli alanıyla gider. */
export default function TypographyEditor({ initial }: { initial: Typography }) {
  const [t, setT] = useState<Typography>(initial);
  const [tab, setTab] = useState('bolum-fonts');
  /** Listenin hangi yazıyı değiştirdiği. */
  const [target, setTarget] = useState<(typeof MAIN)[number]>('head');
  const [open, setOpen] = useState<RoleKey | null>(null);
  const used = [...new Set(ROLES.map((r) => t[r.key].family).filter((id) => fontById(id)))];
  const fonts = useFonts(used);
  const waiting = (id: string) => Boolean(fontById(id)) && !fonts[id];
  const busy = used.some(waiting);
  const errors = [...new Set(used.flatMap((id) => fonts[id]?.error ?? []))];

  const field = useRef<HTMLInputElement>(null);
  const shell = useRef<ReturnType<typeof previewShell>>(null);
  /** Çerçeve yüklenince ve önizlemede bir parça seçilince çalışır; hep son durumu görür. */
  const live = useRef({ paint: () => {}, goTo: (_: RoleKey) => {} });

  live.current.paint = () => {
    const doc = shell.current?.frame.contentDocument;
    if (!doc?.querySelector('[data-icerik]')) return;
    shell.current!.box.toggleAttribute('data-mesgul', busy);
    // Seçilen aile hazırlanırken önceki görünüm kalır.
    if (busy) return;
    doc.querySelector('style[data-yazi-tipleri]')?.remove();
    let style = doc.querySelector('style[data-taslak]');
    if (!style) {
      style = doc.createElement('style');
      style.setAttribute('data-taslak', '');
      doc.body.append(style);
    }
    const vars = Object.entries(roleVars(t, (id) => Boolean(fonts[id]?.css))).filter(([, v]) => v !== null).map(([k, v]) => `${k}:${v}`);
    style.textContent = `${used.map((id) => fonts[id]?.css ?? '').join('\n')}\n:root{${vars.join(';')}}`;
  };
  live.current.goTo = (key) => {
    const main = key === 'head' || key === 'body';
    flushSync(() => (main ? setTarget(key) : setOpen(key)));
    const area = field.current!.form!.querySelector<HTMLElement>(`[data-alan="${main ? 'target' : `row-${key}`}"]`)!;
    shell.current!.reveal(area, area.querySelector(main ? 'input:checked' : 'button'));
  };

  useEffect(() => {
    const form = field.current!.form!;
    form.addEventListener('bolum', (e) => setTab((e as CustomEvent<string>).detail));
    const { frame } = (shell.current = previewShell(form));
    const start = () => {
      live.current.paint();
      // Önizlemede hiçbir bağlantı açılmaz, hiçbir düğme çalışmaz: tıklanan parçanın ayarına gidilir.
      frame.contentDocument?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const el = e.target as Element;
        const key = el.closest<HTMLElement>('[data-rol]')?.dataset.rol ?? PARTS.find(([sel]) => el.closest(sel))?.[1];
        if (key) live.current.goTo(key as RoleKey);
      }, true);
    };
    frame.addEventListener('load', start);
    if (frame.contentDocument?.readyState === 'complete' && frame.contentDocument.querySelector('[data-icerik]')) start();
  }, []);
  useEffect(() => live.current.paint(), [t, fonts]);

  // Düğmeyle yapılan değişiklikler girdi olayı üretmez: formun kaydet çubuğuna haber verilir.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    field.current?.form?.dispatchEvent(new Event('admin:dirty'));
  }, [t]);

  // Yeni ailede olmayan kalınlık sitedeki kalınlığa döner (izleyen rollerde de).
  const update = (key: RoleKey, patch: Partial<RoleStyle>) => setT((prev) => fitWeights({ ...prev, [key]: { ...prev[key], ...patch } }));

  /** Rolün "varsayılan" seçeneğinin adı: izlediği rol ya da kendi yazı tipi. */
  const defaultName = (key: RoleKey) => (key === 'code' ? pt('The system’s monospaced font') : FOLLOWS[key] === 'head' ? pt('Same as headings') : FOLLOWS[key] ? pt('Same as body') : OWN_NAME);
  const nameOf = (key: RoleKey, id = t[key].family) => (id === DEFAULT_FAMILY ? defaultName(key) : id === OWN_FAMILY ? OWN_NAME : id === SYSTEM_FAMILY ? pt('System font') : fontById(id)!.name);
  const topOf = (key: RoleKey) => [{ id: DEFAULT_FAMILY, label: defaultName(key) }, ...(FOLLOWS[key] ? [{ id: OWN_FAMILY, label: OWN_NAME }] : []), { id: SYSTEM_FAMILY, label: pt('The device’s system font') }];

  /** Seçili yazının boyutu ve kalınlığı, birkaç adımda. */
  const steps = (key: (typeof MAIN)[number]) => {
    const st = t[key];
    const { light, bold } = weightSteps(t, key);
    const weights = [...(light ? [{ key: String(light), label: pt('Thin') }] : []), { key: '', label: pt('Normal') }, ...(bold ? [{ key: String(bold), label: pt('Bold') }] : [])];
    const weight = String(st.weight ?? '');
    return (
      <div key={key} className="grid gap-4 border-t p-4">
        <Steps name={`boyut-${key}`} title={pt('Size')} note={SIZE_STEPS.includes(st.size) ? undefined : panelPercent(st.size)} value={String(st.size)} onPick={(v) => update(key, { size: Number(v) })}
          options={SIZE_NAMES().map((x, i) => ({ key: String(SIZE_STEPS[i]), label: x }))} />
        {weights.length > 1 && <Steps name={`kalinlik-${key}`} title={pt('Weight')} note={weights.some((w) => w.key === weight) ? undefined : `${weight} · ${WEIGHT_NAMES[st.weight!]}`} value={weight} options={weights} onPick={(v) => update(key, { weight: v ? Number(v) : null })} />}
      </div>
    );
  };

  const row = (role: Role) => {
    const { key } = role;
    const st = t[key];
    const isOpen = open === key;
    const id = `typo-${key}`;
    const family = familyOf(t, key);
    const stack = familyStack(family) ?? (key === 'code' && family === DEFAULT_FAMILY ? MONO : OWN_STACK);
    const summary = [nameOf(key), st.weight ? `${st.weight}` : null, st.size !== 100 ? panelPercent(st.size) : null].filter(Boolean).join(' · ');
    return (
      <li key={key} className={cn('border-b last:border-b-0', isOpen && 'bg-muted/40')} data-alan={`row-${key}`}>
        <button type="button" aria-expanded={isOpen} aria-controls={`${id}-panel`} onClick={() => setOpen(isOpen ? null : key)} className="flex w-full items-center gap-3 px-4 py-3 text-start outline-none hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/45">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span id={`l-${id}`} className="text-sm font-medium">{role.label}</span>
            <span className={cn('truncate text-xs', isDefaultStyle(st) ? 'text-muted-foreground' : 'text-foreground')}>{summary}</span>
          </span>
          <span aria-hidden="true" className={cn('text-xl', waiting(family) && 'opacity-40')} style={{ fontFamily: stack, fontWeight: st.weight ?? role.defaultWeight }}>Aa</span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
        </button>
        {isOpen && (
          <div id={`${id}-panel`} className="grid gap-4 px-4 pt-1 pb-4">
            <p className={hint}>{role.hint}</p>
            {key !== 'head' && key !== 'body' && <FontPicker id={`f-${key}`} labelledBy={`l-${id}`} value={t[key].family} loading={waiting(t[key].family)} onPick={(next) => update(key, { family: next })} top={topOf(key)} first={key === 'code' ? 'mono' : undefined} />}
            <div className="grid grid-cols-2 gap-3">
              <div className="field min-w-0">
                <label htmlFor={`${id}-weight`}>{pt('Weight')}</label>
                <select id={`${id}-weight`} value={st.weight ?? ''} onChange={(e) => update(key, { weight: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{pt('As on the site')}</option>
                  {familyWeights(family).map((w) => <option key={w} value={w}>{w} · {WEIGHT_NAMES[w]}</option>)}
                </select>
              </div>
              <div className="field min-w-0">
                <label htmlFor={`${id}-size`}><Rich text={pt('Size <0>{size}%</0>', { size: st.size })} tags={[<span className="tabular-nums text-foreground" />]} /></label>
                <input id={`${id}-size`} type="range" min={SIZE_MIN} max={SIZE_MAX} step={5} value={st.size} className="mt-2.5 w-full accent-[var(--write)]" onChange={(e) => update(key, { size: Number(e.target.value) })} />
              </div>
            </div>
            {!isDefaultStyle(st) && <div><button type="button" className="btn ghost small" onClick={() => update(key, defaultStyle())}><RotateCcw className="size-3.5" /> {pt('Reset to default')}</button></div>}
          </div>
        )}
      </li>
    );
  };

  const pair = pairOf(t)?.key;
  return (
    <>
      <input ref={field} type="hidden" name="typography" value={serializeTypography(t)} />
      <div role="tabpanel" id="bolum-fonts" aria-labelledby="sekme-fonts" hidden={tab !== 'bolum-fonts'} className={`${card} overflow-hidden`}>
        <div className="grid gap-3 p-4">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={pt('Text to change')} data-alan="target" data-gecici>
            {MAIN.map((key) => (
              <label key={key} className="grid min-w-0 cursor-pointer content-start gap-1 rounded-lg border px-3 py-2.5 transition-colors hover:border-input has-checked:border-primary has-checked:bg-primary/8 has-checked:ring-1 has-checked:ring-primary has-focus-visible:ring-[3px] has-focus-visible:ring-ring/45">
                <input type="radio" name="hedef" value={key} checked={target === key} onChange={() => setTarget(key)} className="sr-only" />
                <span className={cn('flex items-center justify-between gap-2 text-xs font-medium', target === key ? 'text-primary' : 'text-muted-foreground')}>{ROLES.find((r) => r.key === key)!.label}{waiting(t[key].family) && <Loader2 aria-hidden="true" className="size-3 animate-spin" />}</span>
                <FontName id={t[key].family} label={nameOf(key)} className="text-base" />
              </label>
            ))}
          </div>
          <FontList key={target} value={t[target].family} top={topOf(target)} shown={tab === 'bolum-fonts'} onPick={(family) => update(target, { family })} listClass="h-[19rem] [@media(max-height:47rem)]:h-[15rem]" />
        </div>
        {steps(target)}
      </div>
      <div role="tabpanel" id="bolum-pairs" aria-labelledby="sekme-pairs" hidden={tab !== 'bolum-pairs'} className={`${card} overflow-hidden`}>
        <div className="grid gap-3 p-4">
          <p className={hint}>{pt('Typefaces that go well together: the first for headings, the second for the text.')}</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={pt('Pairings')}>
            {PAIRS.map((p) => {
              const on = pair === p.key;
              return (
                <button key={p.key} type="button" aria-pressed={on} data-pair={p.key} onClick={() => setT(applyPair(t, p))}
                  className="relative grid min-w-0 cursor-pointer content-start gap-1 rounded-lg border p-3 text-start outline-none transition-colors hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/45 aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:ring-1 aria-pressed:ring-primary">
                  <span className="pe-6 text-xs font-medium text-muted-foreground">{p.label}</span>
                  <FontName id={p.head} label={OWN_NAME} className="text-[1.2rem]" />
                  <FontName id={p.body} label={OWN_NAME} className="text-[0.8125rem] opacity-75" />
                  {on && <span aria-hidden="true" className="absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">{busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" strokeWidth={3.5} />}</span>}
                </button>
              );
            })}
          </div>
          <p className={hint}>{pt('Open-licence typefaces from Google Fonts. Once saved they are served from your site; visitors do not connect to Google.')}</p>
        </div>
      </div>
      <div role="tabpanel" id="bolum-details" aria-labelledby="sekme-details" hidden={tab !== 'bolum-details'} className={`${card} overflow-hidden`}>
        <p className={`${hint} border-b p-4`}>{pt('Unless you choose something else here, subheadings and the site name follow the headings; quotes, the menu and small text follow the body.')}</p>
        <ul>{ROLES.map(row)}</ul>
      </div>
      {errors.map((message) => <p key={message} className="notice error" role="alert">{message}</p>)}
      <p className="sr-only" role="status">{busy ? pt('Getting ready') : ''}</p>
      <button type="button" className="btn ghost small justify-self-start" data-reset onClick={() => setT(defaultTypography())}><RotateCcw aria-hidden="true" className="size-3.5" />{pt('Back to the default')}</button>
    </>
  );
}
