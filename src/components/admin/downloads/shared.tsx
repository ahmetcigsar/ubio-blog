// İndirmeler panelinin ortak parçaları: erişim adları, dosya gönderme, küçük bileşenler, onay ve kaydedilmemiş değişiklik uyarısı.
import { panelTag, pt } from '@/lib/pt';
import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Check, Copy, EyeOff, Globe, Link2, Lock, QrCode } from 'lucide-react';
import type { CollectionView, DownloadState, DownloadView } from '@/lib/server/download-panel';
import { extensionOf, formatBytes, type Visibility } from '@/lib/downloads';
import { QrButtons } from '@/components/admin/links/shared';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';
import { cn } from '@/lib/utils';

export type { CollectionView, DownloadState, DownloadView };

export const field = 'h-9 w-full rounded-md border border-field bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';
export const area = cn(field, 'h-auto min-h-20 py-2 leading-relaxed');
export const label = 'text-ui font-medium text-muted-foreground';
export const hint = 'text-xs text-muted-foreground';

export const VIS: Record<Visibility, { icon: typeof Globe; tone: string; label: () => string; hint: () => string }> = {
  public: { icon: Globe, tone: 'var(--success)', label: () => pt('Public ##download'), hint: () => pt('Anyone can download it; it is listed on the Downloads page when that page is published.') },
  unlisted: { icon: Link2, tone: 'var(--signal)', label: () => pt('Hidden link'), hint: () => pt('Not listed anywhere. Only people who have the link, which cannot be guessed, can download it.') },
  password: { icon: Lock, tone: 'var(--listen)', label: () => pt('Password ##download'), hint: () => pt('The link opens a page that asks for the password first.') },
  closed: { icon: EyeOff, tone: 'var(--muted-foreground)', label: () => pt('Closed ##download'), hint: () => pt('Nobody can download it; it stays in the panel.') },
};
export const VIS_KEYS = Object.keys(VIS) as Visibility[];
export const visOptions = () => VIS_KEYS.map((v) => ({ value: v, label: VIS[v].label() }));

export const size = (n: number) => formatBytes(n, panelTag());
export const dayTime = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** ISO → datetime-local alanının değeri (tarayıcının saat diliminde) ve tersi. */
export const toInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromInput = (v: string) => (v ? new Date(v).toISOString() : '');

/** Dosyayı gövde olarak gönderir (form alanı değil): sunucu belleğe almadan depoya akıtır. İlerleme ve iptal için XHR.
 *  İptal edilen gönderim `null` ile biter. */
export function sendFile(file: File, params: Record<string, string>, onProgress: (percent: number) => void) {
  const xhr = new XMLHttpRequest();
  const done = new Promise<(DownloadState & { id: number }) | null>((resolve, reject) => {
    xhr.open('PUT', `/api/admin/download-file?${new URLSearchParams({ name: file.name, ...params })}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onabort = () => resolve(null);
    xhr.onerror = () => reject(new Error(pt('The server could not be reached. Check your connection and try again.')));
    xhr.onload = () => {
      let data: { error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText) as { error?: string };
      } catch {
        // HTML hata sayfası
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as DownloadState & { id: number });
      else reject(new Error(data.error || (xhr.status === 413 ? pt('The file is larger than the upload limit.') : pt('The file could not be uploaded.'))));
    };
    xhr.send(file);
  });
  return { done, cancel: () => xhr.abort() };
}

export function StatusBadge({ visibility, state }: { visibility: Visibility; state?: 'open' | 'expired' | 'limit' }) {
  const v = VIS[visibility];
  const Icon = v.icon;
  const over = visibility !== 'closed' && state && state !== 'open';
  const text = over ? (state === 'expired' ? pt('Expired') : pt('Limit reached')) : v.label();
  return (
    <span title={text} className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium max-sm:size-7 max-sm:justify-center max-sm:p-0" style={{ background: `color-mix(in srgb, ${over ? 'var(--destructive)' : v.tone} 14%, transparent)`, color: over ? 'var(--destructive)' : 'var(--foreground)' }}>
      <Icon className="size-3 max-sm:size-3.5" style={{ color: over ? undefined : v.tone }} />
      {/* Telefonda ada yer kalsın: yalnızca simge görünür, adı ekran okuyucuda ve ipucundadır. */}
      <span className="max-sm:sr-only">{text}</span>
    </span>
  );
}

export function Ext({ name }: { name: string }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-2xs font-bold uppercase tracking-wide text-foreground" aria-hidden="true">{extensionOf(name) || '·'}</span>;
}

/** Son 30 günün indirmeleri: küçük çubuklar. */
export function Spark({ series }: { series: number[] }) {
  const max = Math.max(1, ...series);
  return (
    <span className="flex h-7 w-24 items-end gap-px" aria-hidden="true">
      {series.map((n, i) => <span key={i} className="flex-1 rounded-sm" style={{ height: `${n ? Math.max(12, (n / max) * 100) : 6}%`, background: n ? 'var(--signal)' : 'var(--border)' }} />)}
    </span>
  );
}

export function CopyButton({ url, small = false }: { url: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      toast.error(pt('The link could not be copied.'));
    }
  };
  return (
    <Button type="button" variant={small ? 'ghost' : 'outline'} size={small ? 'icon' : 'sm'} className={small ? 'size-10 sm:size-8' : undefined} onClick={copy} aria-label={pt('Copy link')} title={pt('Copy link')}>
      {done ? <Check className="text-success" /> : <Copy />}{!small && (done ? pt('Copied') : pt('Copy link'))}
    </Button>
  );
}

export function Field({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('grid gap-1.5', className)}>
      <span className={label}>{title}</span>
      {children}
      {note && <span className={hint}>{note}</span>}
    </label>
  );
}

type Uses = DownloadView['usage'];

/** Dosyanın bağlantılandığı yerler. */
export function UseList({ uses }: { uses: Uses }) {
  return (
    <ul className="grid gap-1 text-sm">
      {uses.slice(0, 8).map((u) => <li key={`${u.label}-${u.href}`} className="truncate">{u.href ? <a className="underline underline-offset-2" href={u.href} target="_blank" rel="noopener">{u.label}</a> : u.label}</li>)}
      {uses.length > 8 && <li className={hint}>{pt('and {n} more', { n: uses.length - 8 })}</li>}
    </ul>
  );
}

/** Adresin QR kodu; istenince açılır. Çok uzun adres koda sığmaz: düğme hiç görünmez. */
function Qr({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const fits = useMemo(() => new TextEncoder().encode(url).length <= 213, [url]);
  if (!fits) return null;
  return open ? (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3"><QrButtons url={url} name={`qr-${url.split('/').pop()}`} preview /></div>
  ) : (
    <div><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}><QrCode />{pt('Show QR code')}</Button></div>
  );
}

/** Geri alınması zor bir işlemden önce sorulan soru; `uses`: işlemden etkilenecek bağlantıların yerleri. */
export interface Question { title: string; text: string; action: string; uses?: Uses; run: () => void }
export function Ask({ question, onClose }: { question: Question | null; onClose: () => void }) {
  return (
    <AlertDialog open={Boolean(question)} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{question?.title}</AlertDialogTitle>
          <AlertDialogDescription>{question?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        {Boolean(question?.uses?.length) && (
          <div className="grid gap-1.5 rounded-lg border px-3 py-2.5 text-sm">
            <span className="font-medium">{pt('Linked from')}</span>
            <UseList uses={question!.uses!} />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => question?.run()}>{question?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Pencereyi kapatmadan önce kaydedilmemiş değişikliği sorar. Odaktaki alan önce bırakılır: sürüm adı gibi alanlar
 *  odaktan çıkınca kaydedilir, Esc ile kapatınca kaybolmasın. */
export function closeGuard(dirty: boolean, onClose: () => void, ask: (q: Question) => void) {
  return () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!dirty) return onClose();
    ask({ title: pt('Close without saving?'), text: pt('Your changes have not been saved and will be lost.'), action: pt('Close without saving'), run: onClose });
  };
}

export type Call = (action: string, payload?: Record<string, unknown>, done?: string) => Promise<(DownloadState & Record<string, unknown>) | null>;

/** Erişim alanları: durum, şifre ve adres. Dosyada ve koleksiyonda aynıdır. */
export function Access({ visibility, saved, hasPassword, password, url, uses = [], onChange, onRenew }: {
  visibility: Visibility; /** Kayıtlı erişim; yeni koleksiyonda null (adresi daha yok). */ saved: Visibility | null; hasPassword: boolean; password: string; url: string; uses?: Uses;
  onChange: (patch: { visibility?: Visibility; password?: string }) => void; onRenew?: () => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className={label}>{pt('Who can download')}</span>
        <Segmented label={pt('Who can download')} value={visibility} onChange={(v) => onChange({ visibility: v })} options={visOptions()} />
        <span className={hint}>{VIS[visibility].hint()}</span>
      </div>
      {visibility === 'closed' && saved && saved !== 'closed' && uses.length > 0 && (
        <div className="grid gap-1.5 rounded-lg border ton-caution kutu-ton px-3 py-2.5 text-sm" role="note">
          <span>{pt('Links in these places stop working while it is closed:')}</span>
          <UseList uses={uses} />
        </div>
      )}
      {visibility === 'password' && (
        <Field title={hasPassword ? pt('New password') : pt('Password')} note={hasPassword ? pt('Leave empty to keep the current password.') : pt('At least 4 characters. It is stored hashed and cannot be shown again.')}>
          <input className={field} type="text" autoComplete="off" value={password} onChange={(e) => onChange({ password: e.target.value })} />
        </Field>
      )}
      {visibility !== 'closed' && (
        <div className="grid gap-1.5">
          <span className={label}>{pt('Address')}</span>
          <div className="flex items-center gap-2">
            <input className={cn(field, 'text-muted-foreground')} readOnly value={url} onFocus={(e) => e.target.select()} aria-label={pt('Address')} />
            <CopyButton url={url} />
          </div>
          {saved && <Qr url={url} />}
          {visibility === 'unlisted' && onRenew && (
            <span className={hint}>
              {pt('If the link reached the wrong people, replace it; the old one stops working.')}{' '}
              <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={onRenew}>{pt('Replace the link')}</button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
