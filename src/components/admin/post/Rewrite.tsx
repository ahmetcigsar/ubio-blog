import { pt } from '@/lib/pt';
import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RotateCcw, WandSparkles, X } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Segmented } from '@/components/admin/ui/segmented';
import { applyChanges, changes } from './diff';
import { wordCount } from './markdown';

/** Seçili metni değiştiren işlemler (sunucudaki karşılıkları: lib/server/ai → REWRITE_MODES). */
export type RewriteMode = 'proofread' | 'shorten' | 'simplify' | 'expand' | 'friendly' | 'formal' | 'confident' | 'custom';
/** Bunlara ek olarak yazının devamı ve başlık önerileri. */
export type AiMode = RewriteMode | 'continue' | 'titles';
export interface AiTask { mode: AiMode; start: number; end: number; original: string; instruction?: string }
export interface AiState extends AiTask { result: string | null; titles?: string[]; loading: boolean; error: string }

const LABEL: Record<AiMode, () => string> = {
  proofread: () => pt('Spelling and grammar'), shorten: () => pt('Shorten'), simplify: () => pt('Simplify'), expand: () => pt('Expand ##text'),
  friendly: () => pt('Friendlier'), formal: () => pt('More formal'), confident: () => pt('More confident'), custom: () => pt('Your own instruction'),
  continue: () => pt('Continue writing'), titles: () => pt('Suggest titles'),
};
const HINT: Record<AiMode, () => string> = {
  proofread: () => pt('Only spelling, punctuation and grammar are corrected; the style stays.'),
  shorten: () => pt('A shorter version that keeps the main ideas.'),
  simplify: () => pt('Long sentences are split and plainer words are chosen.'),
  expand: () => pt('The same ideas in more detail, without inventing facts.'),
  friendly: () => pt('The same text in a warmer, more conversational tone.'),
  formal: () => pt('The same text in a more formal tone.'),
  confident: () => pt('The same text without hedging and filler.'),
  custom: () => pt('Say in your own words what should change.'),
  continue: () => pt('A next paragraph in your own voice. Read it and correct it before you publish.'),
  titles: () => pt('Titles for this text. Choosing one replaces the current title; you can undo it.'),
};

/** Yapay zekâ işlemlerinin menüsü: araç çubuğunda ve seçim balonunda aynıdır. */
export function AiMenu({ onPick, selection, titles, className }: { onPick: (m: AiMode) => void; /** Yalnızca seçili metne uygulananlar gösterilsin. */ selection?: boolean; titles?: boolean; className?: string }) {
  const item = (m: AiMode) => <DropdownMenuItem key={m} onSelect={() => onPick(m)}>{m === 'custom' ? pt('Your own instruction…') : LABEL[m]()}</DropdownMenuItem>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={pt('Edit the selected text with AI (without a selection, the paragraph at the cursor)')} aria-label={pt('Edit with AI')} onMouseDown={(e) => e.preventDefault()} className={className}>
          <WandSparkles className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        {!selection && <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('The selected text or the paragraph at the cursor')}</DropdownMenuLabel>}
        {(['proofread', 'shorten', 'simplify', 'expand'] as const).map(item)}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{pt('Change the tone')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>{(['friendly', 'formal', 'confident'] as const).map(item)}</DropdownMenuSubContent>
        </DropdownMenuSub>
        {item('custom')}
        {!selection && (
          <>
            <DropdownMenuSeparator />
            {item('continue')}
            {titles && item('titles')}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Yapay zekânın önerisi: metne ancak onaylanınca yazılır. Düzenlemelerde her değişiklik tek tek kabul ya da reddedilir. */
export function Rewrite({ state, onRun, onApply, onTitle, onClose }: {
  state: AiState | null;
  /** İsteği (yeniden) gönderir; kendi yönergesiyle düzenlemede yönerge verilir. */
  onRun: (instruction?: string) => void;
  onApply: (text: string) => void;
  onTitle: (title: string) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<'changes' | 'result'>('changes');
  const [rejected, setRejected] = useState<ReadonlySet<number>>(new Set());
  const [instruction, setInstruction] = useState('');
  const result = state?.result ?? null;
  useEffect(() => {
    setRejected(new Set());
    setView('changes');
  }, [result]);
  const mode = state?.mode;
  const list = useMemo(() => (state && result !== null && mode !== 'continue' ? changes(state.original, result) : []), [state?.original, result, mode]);
  const edits = list.flatMap((c, i) => ('same' in c ? [] : [i]));
  const text = mode === 'continue' ? (result ?? '') : applyChanges(list, rejected);
  const same = result !== null && mode !== 'continue' && !edits.length;
  const accepted = edits.length - rejected.size;
  const asking = mode === 'custom' && result === null && !state?.loading;
  const toggle = (i: number) => setRejected((r) => {
    const next = new Set(r);
    if (!next.delete(i)) next.add(i);
    return next;
  });
  const before = wordCount(state?.original ?? '');
  const after = wordCount(text);
  return (
    <Dialog open={Boolean(state)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode ? LABEL[mode]() : ''}</DialogTitle>
          <DialogDescription>{mode ? HINT[mode]() : ''}</DialogDescription>
        </DialogHeader>
        {asking && (
          <form id="yz-yonerge" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (instruction.trim()) onRun(instruction.trim()); }}>
            <blockquote className="line-clamp-3 rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">{state?.original}</blockquote>
            <textarea autoFocus rows={3} maxLength={500} value={instruction} onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} aria-label={pt('Instruction')} placeholder={pt('For example: explain it with an example from everyday life')} className="w-full rounded-md border border-field bg-control px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60" />
          </form>
        )}
        {state?.loading ? (
          <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" />{mode === 'continue' ? pt('Writing…') : mode === 'titles' ? pt('Thinking of titles…') : pt('Editing the text…')}</p>
        ) : state?.error ? (
          <p className="py-2 text-sm text-destructive" role="alert">{state.error}</p>
        ) : state?.titles ? (
          <ul className="grid gap-1">
            {state.titles.map((t) => (
              <li key={t}><button type="button" onClick={() => onTitle(t)} className="flex min-h-11 w-full items-center gap-3 rounded-lg border bg-control px-3 py-2 text-start text-sm font-medium hover:bg-accent"><span className="min-w-0 flex-1">{t}</span><span className="tnum shrink-0 text-xs font-normal text-muted-foreground">{t.length}</span></button></li>
            ))}
          </ul>
        ) : same ? (
          <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">{pt('Nothing to change was found.')}</p>
        ) : result !== null ? (
          <>
            {mode !== 'continue' && (
              <div className="flex flex-wrap items-center gap-2">
                <Segmented label={pt('View')} value={view} onChange={setView} options={[{ value: 'changes', label: pt('Changes ##list') }, { value: 'result', label: pt('Result') }]} />
                <span className="tnum text-xs text-muted-foreground" role="status">{pt('{accepted} of {total} {total|change|changes} accepted', { accepted, total: edits.length })}</span>
                {edits.length > 1 && <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setRejected(rejected.size ? new Set() : new Set(edits))}>{rejected.size ? pt('Accept all') : pt('Reject all')}</Button>}
              </div>
            )}
            <div className="max-h-[50dvh] overflow-y-auto rounded-lg border bg-card px-4 py-3 text-base leading-relaxed break-words whitespace-pre-wrap">
              {view === 'result' || mode === 'continue' ? text.trim() : list.map((c, i) => {
                if ('same' in c) return <span key={i}>{c.same}</span>;
                const off = rejected.has(i);
                return (
                  <button key={i} type="button" aria-pressed={!off} onClick={() => toggle(i)} title={off ? pt('Rejected: the old text stays. Click to accept.') : pt('Accepted. Click to keep the old text.')} className="dokun mx-px rounded-sm border px-1 text-start whitespace-pre-wrap hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none">
                    {c.before.trim() && <del className={off ? 'no-underline' : 'text-destructive line-through decoration-1'}>{c.before.trim()}</del>}
                    {c.before.trim() && c.after.trim() && ' '}
                    {c.after.trim() && <ins className={off ? 'text-muted-foreground line-through' : 'text-success no-underline'}>{c.after.trim()}</ins>}
                    {off ? <X className="ms-0.5 inline size-3 text-muted-foreground" /> : <Check className="ms-0.5 inline size-3 text-success" />}
                  </button>
                );
              })}
            </div>
            <p className="tnum text-xs text-muted-foreground">{mode === 'continue' ? pt('{after} {after|word|words}', { after }) : pt('{before} {before|word|words} → {after} {after|word|words}', { before, after })}</p>
          </>
        ) : null}
        <DialogFooter>
          {!state?.loading && !asking && <Button variant="ghost" onClick={() => onRun(state?.instruction)}><RotateCcw />{pt('Try again')}</Button>}
          <Button variant="outline" onClick={onClose}>{pt('Cancel')}</Button>
          {asking ? <Button type="submit" form="yz-yonerge" disabled={!instruction.trim()}>{pt('Edit')}</Button> : !state?.titles && <Button onClick={() => onApply(text)} disabled={!result || state?.loading || same || (mode !== 'continue' && !accepted)}>{mode === 'continue' ? pt('Insert') : pt('Apply')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
