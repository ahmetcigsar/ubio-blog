import { pt } from '@/lib/pt';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, SpellCheck } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { Switch } from '@/components/admin/ui/switch';
import { LONG_SENTENCE } from '@/lib/seo-analysis';
import type { EditorHandle } from './cm/handle';
import { brokenLinks, type Finding, type FindingKind, findings, LONG_PARAGRAPH } from './quality';

const KEY = 'yazi-uzun-cumle';
const KINDS: { kind: FindingKind; label: () => string; hint: () => string }[] = [
  { kind: 'long', label: () => pt('Long sentences'), hint: () => pt('More than {n} words', { n: LONG_SENTENCE }) },
  { kind: 'repeat', label: () => pt('Repeated words'), hint: () => pt('The same word again within a few sentences') },
  { kind: 'paragraph', label: () => pt('Very long paragraphs'), hint: () => pt('More than {n} words', { n: LONG_PARAGRAPH }) },
  { kind: 'link', label: () => pt('Broken links'), hint: () => pt('Addresses on this site that do not open for readers') },
];

/** Yazım bulguları: açıkken metinde işaretlenir. Seçim bütün yazılarda hatırlanır. `link` verilmezse bağlantılar sorulmaz. */
export function useFindings(area: EditorHandle | null, body: string, locale: string, link?: { id: number | null; origin: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(localStorage.getItem(KEY) === '1'), []);
  // Yazarken her harfte değil, kısa bir duraklamada yeniden bakılır.
  const [text, setText] = useState(body);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setText(body), 300);
    return () => clearTimeout(t);
  }, [on, body]);
  const [broken, setBroken] = useState<string[]>([]);
  const urls = useMemo(() => (on && link ? [...text.matchAll(/(?<!!)\]\(\s*<?([^)\s>]+)|^[ \t]*(https?:\/\/\S+)[ \t]*$/gm)].map((m) => m[1] ?? m[2]).join('\n') : ''), [on, link, text]);
  const latest = useRef(text);
  latest.current = text;
  const id = link?.id ?? null;
  useEffect(() => {
    if (!urls) return setBroken([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch('/api/admin/link-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, bodies: [{ locale, body: latest.current }] }), signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { issues: [] }))
        .then((j: { issues?: { path: string; state: string }[] }) => setBroken((j.issues ?? []).filter((x) => ['missing', 'trash', 'draft'].includes(x.state)).map((x) => x.path)))
        // Sorulamadıysa bir şey işaretlenmez; yayımlamadan önce nasılsa yeniden bakılır.
        .catch(() => {});
    }, 800);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [urls, id, locale]);
  const list = useMemo(() => (on ? [...findings(text, locale, LONG_SENTENCE), ...brokenLinks(text, broken, link?.origin)] : []), [on, text, locale, broken, link?.origin]);
  useEffect(() => {
    if (!area || text !== area.value) return;
    const title = Object.fromEntries(KINDS.map((k) => [k.kind, `${k.label()}: ${k.hint()}`]));
    area.mark('bulgu', list.map((f) => ({ from: f.from, to: f.to, className: `cm-bulgu cm-bulgu-${f.kind}`, title: title[f.kind] })));
  }, [area, list, text]);
  const toggle = (v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0');
    if (v) setText(body);
    setOn(v);
  };
  return { on, toggle, list };
}

/** Araç çubuğundaki yazım denetimi: bulguları işaretlemeyi açar, sayılarını gösterir; satıra basınca sıradaki bulguya gider. */
export function WritingCheck({ state, links, onGo, className }: { state: ReturnType<typeof useFindings>; links: boolean; onGo: (f: Finding) => void; className?: string }) {
  const turn = useRef<Partial<Record<FindingKind, number>>>({});
  const go = (kind: FindingKind) => {
    const all = state.list.filter((f) => f.kind === kind);
    if (!all.length) return;
    const i = (turn.current[kind] ?? 0) % all.length;
    turn.current[kind] = i + 1;
    onGo(all[i]!);
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" title={pt('Writing check')} aria-label={pt('Writing check')} aria-pressed={state.on} className={className}>
          <SpellCheck className="size-4" />
          {state.on && state.list.length > 0 && <span className="tnum text-xs font-medium text-caution">{state.list.length}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent sheet align="end" className="w-80 p-3">
        <label className="flex items-center gap-3 px-1 pb-2 text-sm font-medium">
          <span className="flex-1">{pt('Mark writing problems in the text')}</span>
          <Switch checked={state.on} onCheckedChange={state.toggle} />
        </label>
        <ul className="grid gap-0.5 border-t pt-2">
          {KINDS.filter((k) => links || k.kind !== 'link').map((k) => {
            const n = state.list.filter((f) => f.kind === k.kind).length;
            return (
              <li key={k.kind}>
                <button type="button" disabled={!n} onClick={() => go(k.kind)} className="flex min-h-11 w-full items-center gap-3 rounded-md px-1 py-1.5 text-start enabled:hover:bg-accent">
                  <span className={`cm-bulgu-ornek cm-bulgu-${k.kind}`} aria-hidden="true">Aa</span>
                  <span className="grid min-w-0 flex-1"><span className="text-sm">{k.label()}</span><span className="text-xs text-muted-foreground">{k.hint()}</span></span>
                  <span className="tnum text-sm text-muted-foreground">{state.on ? n : '–'}</span>
                  {n > 0 && <ChevronRight className="size-4 text-muted-foreground rtl:-scale-x-100" />}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
