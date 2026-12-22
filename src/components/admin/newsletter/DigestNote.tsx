// Özetin başına konacak not, dil başına. Sayfanın formuyla gönderilir (`notes`: dil kodu → Markdown).
import { useState } from 'react';
import { pt } from '@/lib/pt';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import MarkdownField from '../MarkdownField';

export default function DigestNote({ languages, main, initial }: { languages: AdminLanguage[]; main: string; initial: Record<string, string> }) {
  const [notes, setNotes] = useState(initial);
  const [lang, setLang] = useState(main);
  return (
    <div className="grid gap-2">
      <input type="hidden" name="notes" value={JSON.stringify(notes)} />
      <LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(c) => Boolean(notes[c]?.trim())} />
      <MarkdownField key={lang} name="" value={notes[lang] ?? ''} locale={lang} minHeight="7rem" label={pt('Note at the top of the digest')} onChange={(body) => setNotes((all) => ({ ...all, [lang]: body }))} />
    </div>
  );
}
