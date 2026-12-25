// Tasarım kuralı (AGENTS.md → Design rules), panel ve sitenin kendi görünümü için; temalara uygulanmaz: hiçbir kutunun yalnızca bir yanında kalın renkli şerit olmaz; yuvarlak
// köşede çentik gibi kıvrılır. Sütunları ayıran 1 piksellik çizgi serbesttir.
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** 1 pikselden kalın uzunluk. */
const THICK = String.raw`(?:(?:[2-9]|[1-9]\d+)(?:\.\d+)?px|1\.\d*[1-9]\d*px|\d*\.?\d+r?em|thick|medium)`;
const STRIPES = [
  // border-left: 3px …, border-inline-start-width: 2px, borderLeft: '3px …'
  new RegExp(String.raw`border-?(?:left|right|inline(?:-?(?:start|end))?)(?:-?width)?['"]?\s*:\s*['"\x60]?[^;,}'"\x60]*?(?<![\w.-])${THICK}`, 'gi'),
  // Tailwind: border-s-2, border-l-[3px]
  /(?<![\w-])border-[selrx]-(?:[2-9]|\[(?!1px)[\d.])/g,
  // box-shadow: inset 3px 0 0 …
  new RegExp(String.raw`inset\s+-?${THICK}\s+0(?:px)?\s+0(?:px)?(?![\d.])`, 'g'),
  // İnce sözde öğe: ::before { … inset-inline-start: 0; … width: 3px … }
  /::?(?:before|after)\s*\{(?=[^}]*(?:inset-block|top)\s*:\s*0)(?=[^}]*(?:left|right|inset-inline(?:-start|-end)?)\s*:\s*0)[^}]*(?<![-\w])(?:width|inline-size)\s*:\s*[2-8]px[^}]*\}/g,
  // Aynısı Tailwind ile: "absolute inset-y-2 start-0 w-0.5" (sıra önemsiz)
  /(['"`])(?=[^'"`]*\babsolute\b)(?=[^'"`]*\binset-y-)(?=[^'"`]*(?<![\w])-?(?:start|end|left|right)-[\d[])[^'"`]*(?<![\w-])w-(?:0\.5|1|1\.5|\[[2-8]px\])(?![\d.])[^'"`]*\1/g,
];
const stripes = (text: string) => STRIPES.flatMap((r) => [...text.matchAll(r)].map((m) => m[0]));

describe('tasarım kuralları', () => {
  it('denetim şeridi her yazılışıyla tanır, ince ayırma çizgisine karışmaz', () => {
    for (const bad of ['border-inline-start: 3px solid red', 'border-left:2px solid', 'border-inline-start: solid 0.2rem red', 'border-left-width: 4px', "borderLeft: '3px solid red'", 'class="border-s-2 ps-3"', 'rounded border-l-[3px]', 'box-shadow: inset 3px 0 0 var(--c)', 'box-shadow: inset -2px 0 0 red', '.x::before { content: ""; inset-block: 0; inset-inline-start: 0; width: 3px; }', 'class="absolute inset-y-2 start-0 hidden w-0.5"', 'class="absolute inset-y-1.5 -start-3 w-1 rounded-e-full"']) expect(stripes(bad), bad).not.toEqual([]);
    for (const ok of ['border-inline-start: 1px solid var(--line)', 'border-left:1px solid', 'border: 2px solid red', 'class="border-s ps-3 border-2"', 'box-shadow: inset 0 1px 0 #fff', 'box-shadow: inset 0 0 0 2px red', 'border-inline: 0; padding: 3px', 'class="absolute inset-y-0 w-0.5 bg-foreground/40"', 'class="absolute inset-y-0 start-0 w-10"']) expect(stripes(ok), ok).toEqual([]);
  });

  it('hiçbir kutunun tek yanında kalın şerit yoktur', () => {
    const files = globSync('src/**/*.{css,astro,ts,tsx}').filter((f) => !f.startsWith('src/themes/'));
    expect(files.length).toBeGreaterThan(100);
    expect(files.flatMap((f) => stripes(readFileSync(f, 'utf8')).map((s) => `${f}: ${s}`))).toEqual([]);
  });
});
