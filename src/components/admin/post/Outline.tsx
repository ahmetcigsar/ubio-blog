import { panelTag, pt } from '@/lib/pt';
import { useMemo } from 'react';
import { outline, stats } from './editing';
import { readingMinutes } from './markdown';

/** Belge anahattı ve yazı bilgileri (Gutenberg'in "Belge ana hattı" gibi): başlığa tıklayınca metinde oraya gidilir. */
export function Outline({ body, onJump }: { body: string; onJump: (offset: number) => void }) {
  const heads = useMemo(() => outline(body), [body]);
  const st = useMemo(() => stats(body), [body]);
  const cells: [string, number | string][] = [
    [pt('words ##outline'), st.words],
    [pt('min read'), st.words ? readingMinutes(st.words) : 0],
    [pt('paragraphs'), st.paragraphs],
    [pt('characters'), st.characters],
    [pt('images ##outline'), st.images],
    [pt('links ##outline'), st.links],
  ];
  // Ara başlıklar sırayla gelmeli: H3, kendinden önce H2 olmadan kullanılırsa uyarılır.
  const orphan = heads.findIndex((h, i) => h.level === 3 && !heads.slice(0, i).some((x) => x.level === 2));
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-3 gap-2">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted/50 px-2.5 py-1.5">
            <dd className="tnum text-sm font-semibold">{typeof v === 'number' ? v.toLocaleString(panelTag()) : v}</dd>
            <dt className="text-2xs text-muted-foreground">{k}</dt>
          </div>
        ))}
      </dl>
      {heads.length === 0 ? (
        <p className="text-xs text-muted-foreground">{pt('No headings. In long posts, sections with ## make reading easier; with three or more headings the site shows a table of contents.')}</p>
      ) : (
        <ol className="grid gap-0.5 text-sm" aria-label={pt('Outline')}>
          {heads.map((h, i) => (
            <li key={`${h.offset}`}>
              <button
                type="button"
                onClick={() => onJump(h.offset)}
                className={`w-full truncate rounded-md px-2 py-1 text-start hover:bg-accent pointer-coarse:min-h-10 ${h.level === 3 ? 'ps-5 text-muted-foreground' : 'font-medium'}`}
                title={h.text}
              >
                {h.text}
              </button>
              {i === orphan && <span className="block px-2 text-xs text-caution">{pt('A subheading that is not under a heading.')}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
