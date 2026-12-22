// Yöneticinin özel notu: sitede ve e-postalarda görünmez.
import { pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { StickyNote } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';

export function Note({ note, editing, onEdit, onSave }: { note: string | null; editing: boolean; onEdit: (open: boolean) => void; onSave: (text: string) => void }) {
  const [text, setText] = useState(note ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) return;
    setText(note ?? '');
    setTimeout(() => area.current?.focus());
  }, [editing, note]);
  if (editing) {
    return (
      <form className="mt-4 grid gap-2 rounded-lg border border-caution/40 bg-caution/8 p-3" onSubmit={(e) => { e.preventDefault(); onSave(text); }}>
        <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} aria-label={pt('Private note')} placeholder={pt('For example: answer by 14 January')} className="input min-h-16 w-full resize-none py-2 text-sm [field-sizing:content]"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(text); } else if (e.key === 'Escape') { e.stopPropagation(); onEdit(false); } }} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm">{pt('Save')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onEdit(false)}>{pt('Cancel')}</Button>
          <span className="text-xs text-muted-foreground">{pt('Only you see this note.')}</span>
        </div>
      </form>
    );
  }
  if (!note) return null;
  return (
    <button type="button" onClick={() => onEdit(true)} className="mt-4 flex w-full items-start gap-2 rounded-lg border border-caution/40 bg-caution/8 px-3 py-2 text-start text-sm" title={pt('Edit the note')}>
      <StickyNote className="mt-0.5 size-4 shrink-0 text-caution" /><span className="min-w-0 break-words whitespace-pre-line">{note}</span>
    </button>
  );
}
