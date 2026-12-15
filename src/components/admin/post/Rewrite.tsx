import { pt } from '@/lib/pt';
import { useMemo } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';
import { diffLines } from './diff';
import { wordCount } from './markdown';

export type RewriteMode = 'shorten' | 'simplify' | 'proofread';
export const REWRITE_LABEL: Record<RewriteMode, string> = { get shorten() { return pt('Shorten'); }, get simplify() { return pt('Simplify'); }, get proofread() { return pt('Spelling and grammar'); } };
const HINT: Record<RewriteMode, string> = {
  get shorten() { return pt('A shorter version that keeps the main ideas.'); },
  get simplify() { return pt('Long sentences are split and plainer words are chosen.'); },
  get proofread() { return pt('Only spelling, punctuation and grammar are corrected; the style stays.'); },
};

/** Seçili metnin yapay zekâyla düzenlenmiş hâli: önce fark gösterilir, "Uygula" ile metne yazılır (⌘Z ile geri alınır). */
export function Rewrite({ state, onApply, onRetry, onClose }: {
  state: { mode: RewriteMode; original: string; result: string | null; loading: boolean; error: string } | null;
  onApply: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const lines = useMemo(() => (state?.result ? diffLines(state.original.trim(), state.result.trim()) : []), [state?.original, state?.result]);
  const same = Boolean(state?.result) && state!.result!.trim() === state!.original.trim();
  const before = wordCount(state?.original ?? '');
  const after = wordCount(state?.result ?? '');
  return (
    <Dialog open={Boolean(state)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{state ? REWRITE_LABEL[state.mode] : ''}</DialogTitle>
          <DialogDescription>{pt('{v1} Look at the changes before applying.', { v1: state ? HINT[state.mode] : '' })}</DialogDescription>
        </DialogHeader>
        {state?.loading ? (
          <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" />{pt('Editing the text…')}</p>
        ) : state?.error ? (
          <p className="py-6 text-sm text-destructive" role="alert">{state.error}</p>
        ) : same ? (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">{pt('Nothing to change was found.')}</p>
        ) : (
          <>
            <div className="max-h-[55dvh] overflow-y-auto rounded-lg border text-sm leading-relaxed">
              {lines.map((l, i) => (
                <div key={i} className={cn('px-3 py-0.5 whitespace-pre-wrap break-words', l.kind === 'add' && 'bg-[color:var(--read)]/12', l.kind === 'del' && 'bg-destructive/10')}>
                  <span className="me-2 inline-block w-3 text-muted-foreground select-none" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                  <span className="sr-only">{l.kind === 'add' ? pt('added: ') : l.kind === 'del' ? pt('removed: ') : ''}</span>
                  {l.parts
                    ? l.parts.map((p, k) => <span key={k} className={cn(p.changed && (l.kind === 'add' ? 'rounded-sm bg-[color:var(--read)]/30' : 'rounded-sm bg-destructive/25 line-through'))}>{p.text}</span>)
                    : l.text || ' '}
                </div>
              ))}
            </div>
            <p className="tnum text-xs text-muted-foreground">{pt('{before} {before|word|words} → {after} {after|word|words}', { before, after })}</p>
          </>
        )}
        <DialogFooter>
          {!state?.loading && <Button variant="ghost" onClick={onRetry}><RotateCcw />{pt('Try again')}</Button>}
          <Button variant="outline" onClick={onClose}>{pt('Cancel')}</Button>
          <Button onClick={onApply} disabled={!state?.result || state.loading || same}>{pt('Apply')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
