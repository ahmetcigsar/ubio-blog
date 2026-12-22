import { pt } from '@/lib/pt';
import { BriefcaseBusiness, CircleHelp, Clock3, FolderKanban, Laptop } from 'lucide-react';
import { PAGE_TEMPLATES, type PageTemplate, type TemplateKey } from '@/lib/page-templates';

const CARD: Record<TemplateKey, { icon: typeof Laptop; label: () => string; text: () => string }> = {
  resume: { icon: BriefcaseBusiness, label: () => pt('Résumé'), text: () => pt('Experience, education and skills') },
  uses: { icon: Laptop, label: () => pt('What I use'), text: () => pt('Equipment and software') },
  projects: { icon: FolderKanban, label: () => pt('Projects'), text: () => pt('Your work, with links') },
  now: { icon: Clock3, label: () => pt('Now ##page'), text: () => pt('What you are busy with these days') },
  faq: { icon: CircleHelp, label: () => pt('Questions and answers'), text: () => pt('Search engines read the questions too') },
};
export const templateLabel = (k: TemplateKey) => CARD[k].label();

/** Boş sayfanın üstündeki hazır şablonlar: seçilen şablon başlığı, metni ve sayfanın ayarlarını doldurur. */
export function PageTemplates({ onPick }: { onPick: (t: PageTemplate) => void }) {
  return (
    <section className="mb-6 grid gap-2" aria-label={pt('Start from a template')}>
      <p className="text-sm text-muted-foreground">{pt('Start from a template, or just write.')}</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PAGE_TEMPLATES.map((t) => {
          const c = CARD[t.key];
          return (
            <li key={t.key}>
              <button type="button" onClick={() => onPick(t)} className="flex size-full items-start gap-3 rounded-xl border bg-card p-3 text-start shadow-tile hover:border-ring hover:bg-accent">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><c.icon className="size-4" /></span>
                <span className="grid min-w-0 gap-0.5">
                  <span className="text-sm font-medium">{c.label()}</span>
                  <span className="text-xs text-muted-foreground">{c.text()}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
