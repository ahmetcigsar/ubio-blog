import { useMemo } from 'react';
import { outline, stats } from './editing';
import { readingMinutes } from './markdown';

/** Belge anahattı ve yazı bilgileri (Gutenberg'in "Belge ana hattı" gibi): başlığa tıklayınca metinde oraya gidilir. */
export function Outline({ body, onJump }: { body: string; onJump: (offset: number) => void }) {
  const heads = useMemo(() => outline(body), [body]);
  const st = useMemo(() => stats(body), [body]);
  const cells: [string, number | string][] = [
    ['kelime', st.words],
    ['dk okuma', st.words ? readingMinutes(st.words) : 0],
    ['paragraf', st.paragraphs],
    ['karakter', st.characters],
    ['görsel', st.images],
    ['bağlantı', st.links],
  ];
  // Ara başlıklar sırayla gelmeli: H3, kendinden önce H2 olmadan kullanılırsa uyarılır.
  const orphan = heads.findIndex((h, i) => h.level === 3 && !heads.slice(0, i).some((x) => x.level === 2));
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-3 gap-2">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted/60 px-2.5 py-1.5">
            <dd className="tnum text-sm font-semibold">{typeof v === 'number' ? v.toLocaleString('tr-TR') : v}</dd>
            <dt className="text-[0.7rem] text-muted-foreground">{k}</dt>
          </div>
        ))}
      </dl>
      {heads.length === 0 ? (
        <p className="text-xs text-muted-foreground">Ara başlık yok. Uzun yazılarda ## ile bölümler açmak okumayı kolaylaştırır; üç ve daha fazla başlıkta sitede içindekiler listesi çıkar.</p>
      ) : (
        <ol className="grid gap-0.5 text-sm" aria-label="Anahat">
          {heads.map((h, i) => (
            <li key={`${h.offset}`}>
              <button
                type="button"
                onClick={() => onJump(h.offset)}
                className={`w-full truncate rounded-md px-2 py-1 text-left hover:bg-accent ${h.level === 3 ? 'pl-5 text-muted-foreground' : 'font-medium'}`}
                title={h.text}
              >
                {h.text}
              </button>
              {i === orphan && <span className="block px-2 text-xs text-[color:var(--caution)]">Küçük başlık, bir ara başlığın altında değil.</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
