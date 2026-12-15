// Panel editörlerinde dil seçimi: sitenin bütün dilleri, dolu olanlar renkli noktayla, kapalı diller soluk.
import { pt } from '@/lib/pt';
import { Segmented } from './ui/segmented';
import { cn } from '@/lib/utils';

/** Sunucudaki adminLanguages() ile aynı biçim (bkz. lib/i18n). */
export interface AdminLanguage { code: string; name: string; enabled: boolean; dir: 'ltr' | 'rtl' }

export function LocaleTabs({ languages, value, onChange, filled, stale, label = pt('Language') }: {
  languages: AdminLanguage[];
  value: string;
  onChange: (code: string) => void;
  /** Bu dilde içerik var mı (nokta rengi). */
  filled?: (code: string) => boolean;
  /** Bu dildeki çeviri kaynağından eski mi (nokta uyarı renginde). */
  stale?: (code: string) => boolean;
  label?: string;
}) {
  if (languages.length < 2) return null;
  return (
    <Segmented
      label={label}
      value={value}
      onChange={onChange}
      options={languages.map((l) => ({
        value: l.code,
        label: (
          <span className={cn('flex items-center gap-1.5', !l.enabled && 'opacity-60')} title={stale?.(l.code) ? pt('Translation out of date: the source text has changed since') : l.enabled ? undefined : pt('This language is off on the site')}>
            {filled && <span className={cn('size-1.5 rounded-full', stale?.(l.code) ? 'bg-[color:var(--caution)]' : filled(l.code) ? 'bg-read' : 'bg-muted-foreground/40')} />}
            {l.name}
          </span>
        ),
      }))}
    />
  );
}
