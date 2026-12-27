// Özet: sitede kurulumda eklenen örnek yazılar duruyorsa bunu söyler ve hepsini birden siler.
import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { pt } from '@/lib/pt';
import { api } from '../api';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '../ui/alert-dialog';
import { Button } from '../ui/button';

export default function SampleCard({ posts }: { posts: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api('/api/admin/sample-content', { method: 'DELETE' });
      // Özet'in sayıları, taslakları ve listeleri de değişti: sayfa yenilenir.
      location.reload();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
      setOpen(false);
    }
  };
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="h-ornek">
      <span className="ikon-kutu ton-sun size-10 rounded-lg"><Sparkles /></span>
      <div className="min-w-48 flex-1">
        <h2 id="h-ornek" className="text-sm font-semibold">{pt('This site shows sample content')}</h2>
        <p className="mt-0.5 text-ui text-pretty text-muted-foreground">{pt('Visitors see {n} sample {n|post|posts}. Edit them to try things out, or delete them when you have your own.', { n: posts })}</p>
      </div>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogTrigger asChild><Button type="button" size="sm" variant="outline">{pt('Delete sample content')}</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete the sample content?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('{n} sample {n|post is|posts are} deleted for good, with comments, categories and pictures that only they use. Posts you have edited and everything you added yourself stay.', { n: posts })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); void remove(); }}>{busy && <Loader2 className="animate-spin" />}{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
