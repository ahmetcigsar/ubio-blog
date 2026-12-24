// Canlı görünüm: metin yazılırken sitedekine benzer. Markdown işaretleri gizlenir, yalnızca imlecin bulunduğu satırda
// görünür; metnin kendisi hiç değişmez. Görsel ve tablo gibi bloklar yerinde düzenlenen birer parçaya dönüşür
// (bkz. BlockWidgets.tsx). Düz Markdown görünümünde yalnızca renkler kalır.
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Extension, Facet, type Range, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { pt } from '@/lib/pt';
import { type Block, BUTTON, calloutOf, splitBlocks } from '../blocks';
import { CODE_LANGUAGES } from '../code-languages';

/** Blok parçalarını çizen taraf (React): parça çizilince ve güncellenince çağrılır, kalkınca öğede 'blok-kalkti' olayı atılır. */
export interface WidgetHost {
  mount(dom: HTMLElement, widget: BlockWidget, view: EditorView): void;
  update(dom: HTMLElement, widget: BlockWidget): void;
}
export const widgetHost = Facet.define<WidgetHost, WidgetHost | null>({ combine: (v) => v[0] ?? null });

export const setLive = StateEffect.define<boolean>();
/** Bu konumdaki tabloyu ya da görseli, imleç uzaklaşana kadar Markdown olarak gösterir. */
export const showSource = StateEffect.define<number>();
/** Fare bırakıldı: işaretler yeni satıra göre yeniden çizilir. */
const settle = StateEffect.define<null>();

export const liveField = StateField.define<boolean>({
  create: () => true,
  update: (v, tr) => tr.effects.reduce((x, e) => (e.is(setLive) ? e.value : x), v),
});

const heights = new Map<string, number>();
export class BlockWidget extends WidgetType {
  constructor(readonly kind: 'image' | 'table', readonly source: string) {
    super();
  }
  eq(o: BlockWidget) {
    return o.kind === this.kind && o.source === this.source;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement('div');
    dom.className = 'cm-blok';
    dom.dir = view.contentDOM.dir;
    view.state.facet(widgetHost)?.mount(dom, this, view);
    return dom;
  }
  updateDOM(dom: HTMLElement, view: EditorView, from: this) {
    if (from.kind !== this.kind) return false;
    view.state.facet(widgetHost)?.update(dom, this);
    return true;
  }
  destroy(dom: HTMLElement) {
    if (dom.offsetHeight) heights.set(this.source, dom.offsetHeight);
    dom.dispatchEvent(new CustomEvent('blok-kalkti'));
  }
  get estimatedHeight() {
    return heights.get(this.source) ?? (this.kind === 'table' ? this.source.split('\n').length * 40 : 360);
  }
  ignoreEvent() {
    return true;
  }
}

interface Blocks { list: Block[]; raw: number | null; deco: DecorationSet }
const touches = (state: EditorState, b: Block) => state.selection.ranges.some((r) => r.from <= b.end && r.to >= b.start);

function drawBlocks(state: EditorState, list: Block[], raw: number | null): Blocks {
  const deco: Range<Decoration>[] = [];
  if (state.field(liveField))
    for (const b of list)
      if ((b.kind === 'image' || b.kind === 'table') && !(raw !== null && raw >= b.start && raw <= b.end))
        deco.push(Decoration.replace({ widget: new BlockWidget(b.kind, state.sliceDoc(b.start, b.end)), block: true }).range(b.start, b.end));
  return { list, raw, deco: Decoration.set(deco) };
}

export const blockField = StateField.define<Blocks>({
  create: (state) => drawBlocks(state, splitBlocks(state.doc.toString()), null),
  update(v, tr) {
    let raw = v.raw === null ? null : tr.changes.mapPos(v.raw);
    for (const e of tr.effects) if (e.is(showSource)) raw = e.value;
    const list = tr.docChanged ? splitBlocks(tr.state.doc.toString()) : v.list;
    // İmleç Markdown'ı gösterilen bloktan çıkınca blok yeniden çizilir.
    if (raw !== null) {
      const b = list.find((x) => raw! >= x.start && raw! <= x.end);
      if (!b || !touches(tr.state, b)) raw = null;
    }
    if (!tr.docChanged && raw === v.raw && !tr.effects.some((e) => e.is(setLive))) return v;
    return drawBlocks(tr.state, list, raw);
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).deco)],
});

class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-madde';
    el.textContent = '•';
    return el;
  }
}
class Rule extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-ayrac';
    return el;
  }
}
class Checkbox extends WidgetType {
  constructor(readonly checked: boolean) { super(); }
  eq(o: Checkbox) { return o.checked === this.checked; }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span');
    wrap.className = 'cm-gorev';
    const el = document.createElement('input');
    el.type = 'checkbox';
    el.checked = this.checked;
    el.setAttribute('aria-label', pt('Done ##task'));
    wrap.append(el);
    wrap.addEventListener('mousedown', (e) => e.preventDefault());
    wrap.addEventListener('click', (e) => {
      e.preventDefault();
      const at = view.posAtDOM(wrap);
      if (!/^\[[ xX]\]/.test(view.state.sliceDoc(at, at + 3))) return;
      view.dispatch({ changes: { from: at + 1, to: at + 2, insert: this.checked ? ' ' : 'x' }, userEvent: 'input.format' });
    });
    return wrap;
  }
  ignoreEvent() { return true; }
}
class Label extends WidgetType {
  constructor(readonly text: string, readonly className: string) { super(); }
  eq(o: Label) { return o.text === this.text && o.className === this.className; }
  toDOM() {
    const el = document.createElement('span');
    el.className = this.className;
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() { return false; }
}
/** Kod bloğunun dili: listeden seçilir, ilk satıra yazılır. */
class CodeLanguage extends WidgetType {
  constructor(readonly lang: string) { super(); }
  eq(o: CodeLanguage) { return o.lang === this.lang; }
  toDOM(view: EditorView) {
    const el = document.createElement('select');
    el.className = 'cm-kod-dili';
    el.setAttribute('aria-label', pt('Code language'));
    const known = CODE_LANGUAGES.some(([k]) => k === this.lang);
    for (const [value, name] of [['', pt('Plain text')], ...CODE_LANGUAGES, ...(known || !this.lang ? [] : [[this.lang, this.lang]])]) {
      const o = document.createElement('option');
      o.value = value!;
      o.textContent = name!;
      o.selected = value === this.lang;
      el.append(o);
    }
    el.addEventListener('change', () => {
      const line = view.state.doc.lineAt(view.posAtDOM(el));
      const m = /^(\s*(?:`{3,}|~{3,}))\s*(\S*)/.exec(line.text);
      if (m) view.dispatch({ changes: { from: line.from + m[1]!.length, to: line.from + m[0].length, insert: el.value }, userEvent: 'input.format' });
    });
    return el;
  }
  ignoreEvent() { return true; }
}

const hide = Decoration.replace({});
const css = (className: string) => Decoration.mark({ class: className });
const line = (className: string) => Decoration.line({ class: className });
const S = {
  mark: css('cm-isaret'), strong: css('cm-kalin'), strike: css('cm-cizik'), code: css('cm-kod'), link: css('cm-bag'), url: css('cm-isaret'),
  note: css('cm-dipnot'), html: css('cm-html'), number: css('cm-sira'), done: css('cm-bitti'),
};
const boxTitle = () => ({ note: pt('Note'), tip: pt('Tip'), warning: pt('Warning ##box'), details: '▾' }) as Record<string, string>;
const PLACEHOLDER = /!\[([^\]\n]*)\]\(yukleniyor-[a-z0-9]+\)/g;

const linesIn = (doc: Text, from: number, to: number, fn: (l: { from: number; to: number; text: string; number: number }) => void) => {
  for (let pos = from; pos <= to; ) {
    const l = doc.lineAt(pos);
    fn(l);
    pos = l.to + 1;
  }
};

function decorate(view: EditorView, active: Set<number>): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const live = state.field(liveField);
  const out: Range<Decoration>[] = [];
  const add = (d: Decoration, from: number, to: number) => void (from < to && out.push(d.range(from, to)));
  /** Satırın biçimi ya da satıra eklenen parça: aralığı yoktur. */
  const put = (d: Decoration, at: number) => void out.push(d.range(at));
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  /** İşareti gizler; imleç o satırdaysa ya da düz görünümde soluk gösterir. */
  const mark = (from: number, to: number) => {
    if (from < to) add(live && !isActive(from) ? hide : S.mark, from, to);
  };
  const title = boxTitle();
  for (const range of view.visibleRanges) {
    for (const b of state.field(blockField).list) {
      if (b.end < range.from || b.start > range.to) continue;
      const first = doc.lineAt(b.start);
      const last = doc.lineAt(b.end);
      if (['quote', 'note', 'tip', 'warning', 'details'].includes(b.kind)) {
        const boxed = calloutOf(first.text);
        linesIn(doc, Math.max(first.from, range.from), Math.min(b.end, range.to), (l) => {
          if (live) put(line(`cm-kutu cm-kutu-${b.kind}${l.number === first.number ? ' cm-kutu-bas' : ''}${l.number === last.number ? ' cm-kutu-son' : ''}`), l.from);
          const lead = /^\s*(?:>[ \t]?)+/.exec(l.text)?.[0].length ?? 0;
          if (boxed && l.number === first.number) {
            const m = /^\s*>\s*\[![^\]\s]+\][+-]?[ \t]*/.exec(l.text)![0].length;
            if (live && !active.has(l.number)) add(Decoration.replace({ widget: new Label(title[b.kind]!, 'cm-kutu-adi') }), l.from, l.from + m);
            else add(S.mark, l.from, l.from + m);
            if (b.kind === 'details') add(S.strong, l.from + m, l.to);
          } else mark(l.from, l.from + lead);
        });
      } else if (b.kind === 'code') {
        const inside = [...active].some((n) => n >= first.number && n <= last.number);
        const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
        linesIn(doc, Math.max(first.from, range.from), Math.min(b.end, range.to), (l) => {
          const edge = l.number === first.number || (closed && l.number === last.number);
          put(line(`cm-kodblok${l.number === first.number ? ' cm-kutu-bas' : ''}${l.number === last.number ? ' cm-kutu-son' : ''}`), l.from);
          if (!edge) return;
          if (l.number === first.number && live) put(Decoration.widget({ widget: new CodeLanguage(/^\s*(?:`{3,}|~{3,})\s*(\S*)/.exec(l.text)![1]!), side: 1 }), l.to);
          if (l.from < l.to) add(live && !inside ? hide : S.mark, l.from, l.to);
        });
      } else if (b.kind === 'hr') {
        if (live && !active.has(first.number)) add(Decoration.replace({ widget: new Rule() }), b.start, b.end);
        else add(S.mark, b.start, b.end);
      } else if (b.kind === 'button') {
        const m = BUTTON.exec(first.text)!;
        if (live && !active.has(first.number)) add(Decoration.replace({ widget: new Label(m[1]!, 'cm-dugme') }), b.start, b.end);
        else add(S.link, b.start, b.end);
      } else if (b.kind === 'html') {
        add(S.html, b.start, b.end);
      } else if (b.kind === 'p' && live && /^\s*https?:\/\/\S+\s*$/.test(state.sliceDoc(b.start, b.end))) {
        put(line('cm-kart'), first.from);
      }
    }
    // Yüklenen görselin yer tutucusu her görünümde küçük bir bildirim olarak görünür.
    linesIn(doc, range.from, range.to, (l) => {
      if (l.text.includes('(yukleniyor-')) for (const m of l.text.matchAll(PLACEHOLDER)) add(Decoration.replace({ widget: new Label(m[1]!, 'cm-yukleniyor') }), l.from + m.index, l.from + m.index + m[0].length);
    });

    const items = new Map<number, { depth: number; marker: [number, number] | null; from: number; quoted: boolean }>();
    let quotes = 0;
    let depth = 0;
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter: (n) => {
        const { name, from, to } = n;
        const heading = /^(?:ATXHeading|SetextHeading)(\d)$/.exec(name);
        if (heading) {
          linesIn(doc, from, to, (l) => put(line(Number(heading[1]) <= 2 ? 'cm-h2' : 'cm-h3'), l.from));
        } else if (name === 'HeaderMark') {
          const end = doc.lineAt(to).to;
          let stop = to;
          while (stop < end && /[ \t]/.test(state.sliceDoc(stop, stop + 1))) stop++;
          mark(from, stop);
        } else if (name === 'Blockquote') quotes++;
        else if (name === 'ListItem') {
          depth++;
          linesIn(doc, Math.max(from, range.from), Math.min(to, range.to), (l) => items.set(l.number, { depth, marker: null, from: l.from, quoted: quotes > 0 }));
        } else if (name === 'ListMark') {
          const l = doc.lineAt(from);
          const item = items.get(l.number);
          const end = to < l.to && /[ \t]/.test(state.sliceDoc(to, to + 1)) ? to + 1 : to;
          if (item) item.marker = [from, end];
          if (n.node.parent?.parent?.name === 'BulletList') {
            const task = /^\[[ xX]\][ \t]/.test(state.sliceDoc(end, end + 4));
            if (live && !isActive(from)) add(task ? hide : Decoration.replace({ widget: new Bullet() }), from, end);
            else add(css('cm-sira'), from, end);
          } else add(S.number, from, end);
        } else if (name === 'TaskMarker') {
          const checked = /x/i.test(state.sliceDoc(from, to));
          if (live && !isActive(from)) add(Decoration.replace({ widget: new Checkbox(checked) }), from, Math.min(to + 1, doc.lineAt(to).to));
          else add(S.mark, from, to);
          if (checked && to < doc.lineAt(to).to) add(S.done, to, doc.lineAt(to).to);
        } else if (name === 'StrongEmphasis') add(S.strong, from, to);
        else if (name === 'Strikethrough') add(S.strike, from, to);
        else if (name === 'EmphasisMark' || name === 'StrikethroughMark') mark(from, to);
        else if (name === 'InlineCode') add(S.code, from, to);
        else if (name === 'CodeMark') {
          if (n.node.parent?.name === 'InlineCode') mark(from, to);
        } else if (name === 'Escape') mark(from, from + 1);
        else if (name === 'HTMLTag') add(S.html, from, to);
        else if (name === 'Table') {
          // Tablo Markdown olarak gösterilirken ayraç satırı ve çizgiler soluktur.
        } else if (name === 'TableDelimiter') add(S.mark, from, to);
        else if (name === 'URL') {
          if (n.node.parent?.name !== 'Link' && n.node.parent?.name !== 'Image') add(S.link, from, to);
        } else if (name === 'Image') {
          add(S.mark, from, to);
          return false;
        } else if (name === 'Link') {
          const text = state.sliceDoc(from, to);
          if (text.startsWith('[^')) {
            const definition = from === doc.lineAt(from).from && state.sliceDoc(to, to + 1) === ':';
            if (definition || !live || isActive(from)) add(S.mark, from, to);
            else {
              add(hide, from, from + 2);
              add(S.note, from + 2, to - 1);
              add(hide, to - 1, to);
            }
            return false;
          }
          const marks = n.node.getChildren('LinkMark');
          if (!n.node.getChild('URL') || marks.length < 2) return undefined;
          mark(from, marks[0]!.to);
          add(S.link, marks[0]!.to, marks[1]!.from);
          mark(marks[1]!.from, to);
        }
        return undefined;
      },
      leave: (n) => {
        if (n.name === 'ListItem') depth--;
        if (n.name === 'Blockquote') quotes--;
      },
    });
    if (live)
      for (const item of items.values()) {
        if (item.quoted) continue;
        const l = doc.lineAt(item.from);
        const lead = /^\s*/.exec(l.text)![0].length;
        put(Decoration.line({ class: `cm-liste${item.marker ? ' cm-liste-bas' : ''}`, attributes: { style: `--d:${item.depth}` } }), l.from);
        if (lead && lead < l.text.length) add(hide, l.from, l.from + lead);
      }
  }
  return Decoration.set(out, true);
}

const activeLines = (view: EditorView) => {
  const out = new Set<number>();
  if (!view.hasFocus) return out;
  const { doc, selection } = view.state;
  for (const r of selection.ranges) for (let n = doc.lineAt(r.from).number, e = doc.lineAt(r.to).number; n <= e; n++) out.add(n);
  return out;
};

/** Satır içi işaretler ve satır biçimleri: yalnızca ekrandaki kısım için çizilir. */
const inline = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    active: Set<number>;
    /** Fareyle seçerken işaretler olduğu gibi kalır: satır altından kayıp seçim bozulmasın. */
    held = false;
    release: () => void;
    constructor(readonly view: EditorView) {
      this.active = activeLines(view);
      this.decorations = decorate(view, this.active);
      this.release = () => {
        if (!this.held) return;
        this.held = false;
        view.dispatch({ effects: settle.of(null) });
      };
      window.addEventListener('pointerup', this.release);
      window.addEventListener('pointercancel', this.release);
    }
    update(u: ViewUpdate) {
      const settled = u.transactions.some((t) => t.effects.some((e) => e.is(settle) || e.is(setLive)));
      const tree = syntaxTree(u.startState) !== syntaxTree(u.state);
      if (!this.held || u.docChanged || settled) this.active = activeLines(u.view);
      if (u.docChanged || u.viewportChanged || u.focusChanged || tree || settled || u.startState.field(blockField) !== u.state.field(blockField) || (u.selectionSet && !this.held)) this.decorations = decorate(u.view, this.active);
    }
    destroy() {
      window.removeEventListener('pointerup', this.release);
      window.removeEventListener('pointercancel', this.release);
    }
  },
  {
    decorations: (v) => v.decorations,
    eventHandlers: {
      pointerdown(e) {
        if (e.button === 0) this.held = true;
      },
    },
  },
);

export const liveView: Extension = [liveField, blockField, inline];
