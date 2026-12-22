// Yanıt kutusu: yorumda sitede yayımlanan (istenirse e-postayla da giden) yanıt, mesajda e-posta.
import { defaultLocale } from '@/lib/locale';
import { pt } from '@/lib/pt';
import type { RefObject } from 'react';
import { Loader2 } from 'lucide-react';
import { adm } from '../../../lib/admin-path';
import { Rich } from '@/components/admin/Rich';
import { Button } from '@/components/admin/ui/button';
import { Kbd } from '@/components/admin/ui/kbd';
import type { InboxItem, ReplyTemplate } from './shared';
import { TemplateMenu } from './Templates';

export function Composer({ item, text, onText, emailToo, onEmailToo, mailReady, sending, templates, onUse, onEditTemplates, onSubmit, onCancel, area }: {
  item: InboxItem; text: string; onText: (t: string) => void; emailToo: boolean; onEmailToo: (v: boolean) => void; mailReady: boolean; sending: boolean;
  templates: ReplyTemplate[]; onUse: (t: ReplyTemplate) => void; onEditTemplates: (save: boolean) => void; onSubmit: () => void; onCancel: () => void; area: RefObject<HTMLTextAreaElement | null>;
}) {
  const comment = item.type === 'comment';
  const blocked = !comment && !mailReady;
  return (
    <form className="border-t bg-muted/30 p-4 sm:px-5" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="me-auto text-xs text-muted-foreground">
          {blocked
            ? <Rich text={pt('Email is not set up, so replies cannot be sent. <0>Set it up</0>')} tags={[<a href={adm('/system?section=integrations')} className="font-medium text-foreground underline underline-offset-4" />]} />
            : comment
              ? pt('Your reply is published on the site as a comment with the author badge.') + (item.status === 'pending' ? pt(' This comment is approved as well.') : '')
              : pt('Your reply is emailed to {email}; answers come back to you.', { email: item.email })}
        </p>
        <TemplateMenu templates={templates} locale={item.locale} canSave={text.trim().length > 1} onUse={onUse} onEdit={onEditTemplates} />
      </div>
      <textarea
        ref={area}
        value={text}
        onChange={(e) => onText(e.target.value)}
        aria-label={pt('Reply to {name}', { name: item.name })}
        lang={item.locale ?? defaultLocale()}
        placeholder={comment ? pt('Reply to {name}…', { name: item.name }) : pt('Your reply…')}
        className="max-h-[40dvh] min-h-24 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-[0.9375rem] leading-relaxed shadow-xs outline-none [field-sizing:content] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 pointer-coarse:text-base"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={sending || blocked || text.trim().length < 2}>
          {sending && <Loader2 className="animate-spin" />}
          {comment ? (item.status === 'pending' ? pt('Approve and reply') : pt('Publish reply')) : pt('Send')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{pt('Cancel')}</Button>
        {comment && item.email && mailReady && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground pointer-coarse:py-2">
            <input type="checkbox" checked={emailToo} onChange={(e) => onEmailToo(e.target.checked)} className="size-3.5 accent-[color:var(--write)] pointer-coarse:size-5" />
            {pt('Also email {name}', { name: item.name })}
          </label>
        )}
        <span className="ms-auto hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><Kbd>⌘</Kbd><Kbd>↵</Kbd> {pt('send')}</span>
      </div>
    </form>
  );
}
