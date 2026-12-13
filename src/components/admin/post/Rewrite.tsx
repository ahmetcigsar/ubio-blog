import { useMemo } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';
import { diffLines } from './diff';
import { wordCount } from './markdown';

export type RewriteMode = 'shorten' | 'simplify' | 'proofread';
export const REWRITE_LABEL: Record<RewriteMode, string> = { shorten: 'Kısalt', simplify: 'Sadeleştir', proofread: 'İmla ve dil bilgisi' };
const HINT: Record<RewriteMode, string> = {
  shorten: 'Ana fikirler korunarak daha kısa bir hâl.',
  simplify: 'Uzun cümleler bölünür, daha yalın kelimeler seçilir.',
  proofread: 'Yalnızca yazım, noktalama ve dil bilgisi düzeltilir; üslup değişmez.',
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
          <DialogDescription>{state ? HINT[state.mode] : ''} Uygulamadan önce farka bakın.</DialogDescription>
        </DialogHeader>
        {state?.loading ? (
          <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" />Metin düzenleniyor…</p>
        ) : state?.error ? (
          <p className="py-6 text-sm text-destructive" role="alert">{state.error}</p>
        ) : same ? (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">Değiştirilecek bir şey bulunmadı.</p>
        ) : (
          <>
            <div className="max-h-[55dvh] overflow-y-auto rounded-lg border text-sm leading-relaxed">
              {lines.map((l, i) => (
                <div key={i} className={cn('px-3 py-0.5 whitespace-pre-wrap break-words', l.kind === 'add' && 'bg-[color:var(--read)]/12', l.kind === 'del' && 'bg-destructive/10')}>
                  <span className="mr-2 inline-block w-3 text-muted-foreground select-none" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                  <span className="sr-only">{l.kind === 'add' ? 'eklendi: ' : l.kind === 'del' ? 'silindi: ' : ''}</span>
                  {l.parts
                    ? l.parts.map((p, k) => <span key={k} className={cn(p.changed && (l.kind === 'add' ? 'rounded-sm bg-[color:var(--read)]/30' : 'rounded-sm bg-destructive/25 line-through'))}>{p.text}</span>)
                    : l.text || ' '}
                </div>
              ))}
            </div>
            <p className="tnum text-xs text-muted-foreground">{before} kelime → {after} kelime</p>
          </>
        )}
        <DialogFooter>
          {!state?.loading && <Button variant="ghost" onClick={onRetry}><RotateCcw />Yeniden dene</Button>}
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button onClick={onApply} disabled={!state?.result || state.loading || same}>Uygula</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
