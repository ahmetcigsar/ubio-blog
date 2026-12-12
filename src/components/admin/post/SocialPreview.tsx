import { useState } from 'react';
import { Segmented } from '@/components/admin/ui/segmented';

type Network = 'google' | 'facebook' | 'x';

/** Arama sonucu ve paylaşım kartlarının yaklaşık görünümü. Kart görseli kaydedilmiş yazı için sunucunun
 *  ürettiği gerçek karttır (/og/...png); kaydedilmemiş yazıda kapak ya da boş zemin gösterilir. */
export function SocialPreview(p: {
  host: string;
  crumbs: string[];
  serpTitle: string;
  socialTitle: string;
  description: string;
  /** Paylaşım kartının açıklaması (boşsa arama açıklaması). */
  socialDescription?: string;
  cardUrl: string | null;
  coverUrl: string | null;
  stale: boolean;
}) {
  const [net, setNet] = useState<Network>('google');
  const [broken, setBroken] = useState<string | null>(null);
  const img = p.cardUrl && broken !== p.cardUrl ? p.cardUrl : p.coverUrl;
  const art = img ? (
    <img src={img} alt="" onError={() => p.cardUrl && setBroken(p.cardUrl)} className="aspect-[1.91/1] w-full bg-muted object-cover" />
  ) : (
    <div className="aspect-[1.91/1] w-full" style={{ background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--write) 35%, transparent), transparent 60%), var(--muted)' }} />
  );

  return (
    <div className="grid gap-2.5">
      <Segmented
        label="Önizleme"
        value={net}
        onChange={setNet}
        options={[
          { value: 'google', label: 'Google' },
          { value: 'facebook', label: 'Facebook' },
          { value: 'x', label: 'X' },
        ]}
      />
      {net === 'google' && (
        <div className="grid gap-0.5 rounded-xl border bg-background p-3">
          <span className="flex items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[0.65rem] font-bold" aria-hidden="true">{p.host[0]?.toUpperCase()}</span>
            <span className="grid min-w-0 leading-tight">
              <span className="truncate text-xs">{p.host}</span>
              <span className="truncate text-[0.7rem] text-muted-foreground">https://{p.host} › {p.crumbs.join(' › ')}</span>
            </span>
          </span>
          <span className="mt-1 line-clamp-1 text-[1.05rem] leading-snug text-[#1a0dab] dark:text-[#99c3ff]">{p.serpTitle}</span>
          {p.description && <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{p.description}</span>}
        </div>
      )}
      {net === 'facebook' && (
        <div className="overflow-hidden rounded-xl border bg-background">
          {art}
          <div className="grid gap-0.5 border-t bg-muted/40 p-3">
            <span className="text-[0.7rem] text-muted-foreground uppercase">{p.host}</span>
            <span className="line-clamp-2 text-sm font-semibold leading-snug">{p.socialTitle}</span>
            {(p.socialDescription || p.description) && <span className="line-clamp-1 text-xs text-muted-foreground">{p.socialDescription || p.description}</span>}
          </div>
        </div>
      )}
      {net === 'x' && (
        <div className="grid gap-1">
          <div className="relative overflow-hidden rounded-2xl border bg-background">
            {art}
            <span className="absolute bottom-2 left-2 max-w-[85%] truncate rounded bg-black/65 px-1.5 py-0.5 text-[0.7rem] text-white">{p.socialTitle}</span>
          </div>
          <span className="text-xs text-muted-foreground">{p.host} adresinden</span>
        </div>
      )}
      {net !== 'google' && (
        <span className="text-xs text-muted-foreground">
          {p.cardUrl && broken !== p.cardUrl
            ? p.stale
              ? 'Kart son kaydedilen hâlden üretilir; değişiklikler kaydedince görünür.'
              : 'Sitenin ürettiği gerçek paylaşım kartı (1200×630).'
            : 'Kaydedince sitenin ürettiği paylaşım kartı burada görünür.'}
        </span>
      )}
    </div>
  );
}
