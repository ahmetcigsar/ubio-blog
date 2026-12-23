// Yazı ve sayfa düzenleyicilerinin ortak parçaları: ayar bölmesi ve dar ekranda dil sekmelerinin yanındaki düğmeler.
// Ayar bölmesi geniş ekranda metnin yanında durur; telefonda ve tablette alttan açılan bir sayfadır, metin arkada kalır.
import { pt } from '@/lib/pt';
import { useEffect, useState, type ReactNode } from 'react';
import { Eye, PenLine, SlidersHorizontal, XIcon } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { Button } from '@/components/admin/ui/button';
import { DialogOverlay } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';

const NARROW = '(max-width: 63.99rem)';

/** Ekran, ayarların metnin yanına sığmayacağı kadar dar mı (sunucuda ve ilk çizimde hayır). */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const read = () => setNarrow(m.matches);
    read();
    m.addEventListener('change', read);
    return () => m.removeEventListener('change', read);
  }, []);
  return narrow;
}

export function EditorSettings({ title, open, onClose, docked, inert, children }: {
  title: string;
  /** Dar ekranda alttan açılan sayfa açık mı. */
  open: boolean;
  onClose: () => void;
  /** Geniş ekranda bölme metnin yanında görünüyor mu. */
  docked: boolean;
  inert?: boolean;
  children: ReactNode;
}) {
  const narrow = useNarrow();
  if (!narrow) {
    return (
      <aside className={cn('hidden', docked && 'lg:block', inert && 'opacity-60')} aria-label={title} inert={inert || undefined}>
        <div className="lg:sticky lg:top-[4.75rem] lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:pb-4">{children}</div>
      </aside>
    );
  }
  return (
    <Primitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Primitive.Portal>
        <DialogOverlay />
        <Primitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // İlk alana odaklanmak telefonda klavyeyi açar: odak sayfanın kendisine gelir.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-2xl flex-col rounded-t-2xl border border-b-0 bg-background shadow-pop outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom motion-reduce:animate-none"
        >
          <div className="flex shrink-0 items-center gap-2 border-b py-1.5 ps-4 pe-2 sm:ps-6 sm:pe-4">
            <Primitive.Title className="flex-1 text-base font-semibold">{title}</Primitive.Title>
            <Primitive.Close asChild><Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label={pt('Close')}><XIcon /></Button></Primitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6">{children}</div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

/** Dar ekranda dil sekmeleriyle aynı satırda: önizlemeye geçiş ve ayarlar. */
export function EditorSwitch({ preview, onPreview, onSettings, disabled }: { preview: boolean; onPreview: () => void; onSettings: () => void; disabled?: boolean }) {
  return (
    <div className="ms-auto flex shrink-0 items-center gap-1.5 lg:hidden">
      <Button variant="outline" className="px-3" onClick={onPreview} aria-label={preview ? pt('Write') : pt('Preview')}>
        {preview ? <PenLine /> : <Eye />}<span className="max-sm:sr-only">{preview ? pt('Write') : pt('Preview')}</span>
      </Button>
      <Button variant="outline" className="px-3" onClick={onSettings} disabled={disabled} aria-label={pt('Settings')}>
        <SlidersHorizontal /><span className="max-sm:sr-only">{pt('Settings')}</span>
      </Button>
    </div>
  );
}
