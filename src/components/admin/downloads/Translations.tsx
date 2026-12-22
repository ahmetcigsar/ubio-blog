// Dosyanın ve koleksiyonun diğer dillerdeki alanları: ad, açıklama ve (dosyada) lisans ile gereksinimler.
import { pt } from '@/lib/pt';
import { useState } from 'react';
import { defaultLocale } from '@/lib/locale';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { area, field, label } from './shared';

export type I18n = Record<string, Record<string, string | undefined>>;
export interface TextField { key: string; max: number; long?: boolean; source: string; name: (language: string) => string }

export function Translations({ languages, value, fields, onChange }: { languages: AdminLanguage[]; value: I18n; fields: TextField[]; onChange: (i18n: I18n) => void }) {
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const current = others.find((l) => l.code === lang);
  if (!current) return null;
  const set = (key: string, text: string) => onChange({ ...value, [current.code]: { ...value[current.code], [key]: text } });
  return (
    <div className="grid gap-2 rounded-xl border border-dashed p-3">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className={label}>{others.length > 1 ? pt('In other languages (optional)') : pt('In {name} (optional)', { name: current.name })}</span>
        <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(value[code]?.title?.trim())} />
      </span>
      {fields.map((f) => {
        const props = { lang: current.code, dir: current.dir, placeholder: f.source, 'aria-label': f.name(current.name), maxLength: f.max, value: value[current.code]?.[f.key] ?? '' };
        // Dil değişince alan yeniden kurulur: tarayıcının geri alma geçmişi iki dil arasında karışmasın.
        return f.long
          ? <textarea key={`${f.key}-${current.code}`} className={area} {...props} onChange={(e) => set(f.key, e.target.value)} />
          : <input key={`${f.key}-${current.code}`} className={field} {...props} onChange={(e) => set(f.key, e.target.value)} />;
      })}
    </div>
  );
}
