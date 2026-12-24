import type { EditorView } from '@codemirror/view';
import type { BlockWidget, WidgetHost } from './live';

export interface BlockItem {
  id: number;
  dom: HTMLElement;
  kind: BlockWidget['kind'];
  source: string;
  /** Bloğun Markdown'ını değiştirir. */
  write(markdown: string): void;
  /** Bloğun metindeki başı. */
  at(): number;
  view: EditorView;
}

/** Yazı alanındaki görsel ve tablo parçalarının listesi: alan onlara yer açar, içlerini React çizer. */
export class WidgetStore implements WidgetHost {
  private items: BlockItem[] = [];
  private listeners = new Set<() => void>();
  private last = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  snapshot = () => this.items;
  private set(items: BlockItem[]) {
    this.items = items;
    for (const fn of this.listeners) fn();
  }

  mount(dom: HTMLElement, widget: BlockWidget, view: EditorView) {
    const id = ++this.last;
    const at = () => view.posAtDOM(dom);
    const write = (markdown: string) => {
      const source = this.items.find((x) => x.id === id)?.source;
      const from = at();
      // Yazı bu arada başka bir yerden değiştiyse yanlış yerin üzerine yazılmaz.
      if (source === undefined || source === markdown || view.state.sliceDoc(from, from + source.length) !== source) return;
      view.dispatch({ changes: { from, to: from + source.length, insert: markdown }, userEvent: 'input.type.block' });
    };
    this.set([...this.items, { id, dom, kind: widget.kind, source: widget.source, write, at, view }]);
    dom.addEventListener('blok-kalkti', () => this.set(this.items.filter((x) => x.id !== id)), { once: true });
  }
  update(dom: HTMLElement, widget: BlockWidget) {
    this.set(this.items.map((x) => (x.dom === dom ? { ...x, source: widget.source } : x)));
  }
}
