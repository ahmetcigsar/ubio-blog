import { Loader2 } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import type { Draft } from './MarkdownPane';

export interface AiSuggestions { excerpt: string; summary?: string; seoTitle: string; seoDescription: string; focusKeyword: string; tags: string[] }
type Field = 'excerpt' | 'summary' | 'seoTitle' | 'seoDescription' | 'focusKeyword' | 'tags';
const FIELDS: [Field, string][] = [
  ['excerpt', 'Özet'],
  ['summary', 'Kısa yanıt'],
  ['seoTitle', 'Arama başlığı'],
  ['seoDescription', 'Arama açıklaması'],
  ['focusKeyword', 'Odak kelime'],
  ['tags', 'Etiketler'],
];
const valueOf = (s: AiSuggestions, f: Field) => (f === 'tags' ? s.tags.join(', ') : (s[f] ?? ''));

/** Yapay zekânın önerdiği özet, kısa yanıt, arama alanları, odak kelime ve etiketler: her biri tek tek ya da hepsi birden uygulanır. */
export function Suggestions({ open, onOpenChange, loading, error, suggestions, draft, onApply, onRetry }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  loading: boolean;
  error: string;
  suggestions: AiSuggestions | null;
  draft: Draft;
  onApply: (patch: Partial<Draft>) => void;
  onRetry: () => void;
}) {
  const patchOf = (f: Field): Partial<Draft> => (suggestions ? { [f]: valueOf(suggestions, f) } : {});
  const differs = (f: Field) => Boolean(suggestions && valueOf(suggestions, f) && valueOf(suggestions, f) !== draft[f]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Yapay zekâ önerileri</DialogTitle>
          <DialogDescription>Yazının metnine göre hazırlandı. Uyguladığınız alan düzenleyiciye yazılır; kaydetmeden önce değiştirebilirsiniz.</DialogDescription>
        </DialogHeader>
        {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Hazırlanıyor…</p>}
        {error && !loading && (
          <div className="flex items-center gap-3">
            <p className="flex-1 text-sm text-destructive" role="alert">{error}</p>
            <Button size="sm" variant="outline" onClick={onRetry}>Yeniden dene</Button>
          </div>
        )}
        {suggestions && !loading && (
          <>
            <ul className="grid gap-3">
              {FIELDS.map(([f, label]) => (
                <li key={f} className="grid gap-1 rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-[0.8125rem] font-medium text-muted-foreground">{label}</span>
                    <Button size="sm" variant={differs(f) ? 'outline' : 'ghost'} disabled={!differs(f)} onClick={() => onApply(patchOf(f))}>{differs(f) ? 'Uygula' : 'Aynı'}</Button>
                  </div>
                  <p className="text-sm">{valueOf(suggestions, f) || <span className="text-muted-foreground">(öneri yok)</span>}</p>
                  {draft[f] && differs(f) && <p className="text-xs text-muted-foreground">Şu an: {draft[f]}</p>}
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onRetry}>Yeniden öner</Button>
              <Button size="sm" disabled={!FIELDS.some(([f]) => differs(f))} onClick={() => onApply(Object.assign({}, ...FIELDS.filter(([f]) => differs(f)).map(([f]) => patchOf(f))))}>Hepsini uygula</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
