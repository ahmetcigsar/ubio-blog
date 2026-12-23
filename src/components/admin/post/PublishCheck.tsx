import { pt } from '@/lib/pt';
import { CircleAlert, CircleCheck, Info, Loader2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';

export interface Check {
  tone: 'good' | 'warn' | 'info';
  label: string;
  hint?: string;
  /** Sorunu gösteren ya da düzelten kısa işlem ("Göster", "Düzelt"); pencere kapanır, işlem çalışır. */
  action?: { label: string; run: () => void };
  /** Sonuç bekleniyor (bağlantı denetimi gibi). */
  pending?: boolean;
}

const ICON = { good: CircleCheck, warn: CircleAlert, info: Info };
const COLOR = { good: 'var(--success)', warn: 'var(--caution)', info: 'var(--muted-foreground)' };

/** Yayımlamadan önceki son bakış (Gutenberg'in "Yayımlamaya hazır mısınız?" adımı): ne zaman, kime duyurulacak,
 *  eksik çeviri, kapak, SEO. Uyarılar yayımlamayı engellemez; yalnızca gözden kaçmasın diye gösterilir. */
export function PublishCheck({ open, onOpenChange, title, description, checks, confirm, onConfirm }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  checks: Check[];
  confirm: string;
  onConfirm: () => void;
}) {
  const warnings = checks.filter((c) => c.tone === 'warn').length;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="grid max-h-[60dvh] gap-2.5 overflow-y-auto text-sm">
          {checks.map((c, i) => {
            const Icon = c.pending ? Loader2 : ICON[c.tone];
            return (
              <li key={i} className="flex gap-2.5">
                <Icon className={c.pending ? 'mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground' : 'mt-0.5 size-4 shrink-0'} style={c.pending ? undefined : { color: COLOR[c.tone] }} />
                <span className="grid min-w-0 flex-1">
                  <span className="break-words">{c.label}</span>
                  {c.hint && <span className="text-xs text-muted-foreground">{c.hint}</span>}
                </span>
                {c.action && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      c.action!.run();
                    }}
                    className="h-7 shrink-0 self-start rounded-md border px-2 text-xs hover:bg-accent"
                  >
                    {c.action.label}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{warnings ? pt('Back to editing') : pt('Cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
