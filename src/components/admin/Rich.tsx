import { cloneElement, Fragment, type ReactElement, type ReactNode } from 'react';
import { richParts } from '@/lib/pt';

/** İçinde öğe geçen panel metni: text="… <0>Modules</0> …" tags={[<a href="…" />]}. Öğenin yeri çeviride değişebilir. */
export function Rich({ text, tags }: { text: string; tags: ReactElement<{ children?: ReactNode }>[] }) {
  return richParts(text).map((p, i) => <Fragment key={i}>{p.tag === null || !tags[p.tag] ? p.text : cloneElement(tags[p.tag]!, {}, p.text)}</Fragment>);
}
