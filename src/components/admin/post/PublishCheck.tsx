import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';

export interface Check { tone: 'good' | 'warn' | 'info'; label: string; hint?: string }

const ICON = { good: CircleCheck, warn: CircleAlert, info: Info };
const COLOR = { good: 'var(--read)', warn: 'var(--caution)', info: 'var(--muted-foreground)' };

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
        <ul className="grid gap-2.5 text-sm">
          {checks.map((c, i) => {
            const Icon = ICON[c.tone];
            return (
              <li key={i} className="flex gap-2.5">
                <Icon className="mt-0.5 size-4 shrink-0" style={{ color: COLOR[c.tone] }} />
                <span className="grid">
                  <span>{c.label}</span>
                  {c.hint && <span className="text-xs text-muted-foreground">{c.hint}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{warnings ? 'Düzeltmeye dön' : 'Vazgeç'}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
