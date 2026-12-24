// Yazı alanı: CodeMirror üzerinde Markdown. Bu dosya ve bağlı olduğu paketler yalnızca tarayıcıda, düzenleyici
// açılınca yüklenir (bkz. LiveArea.tsx); panelin geri kalanı alanı yalnızca `EditorHandle` olarak görür.
import { history, historyField, historyKeymap, isolateHistory, redo, standardKeymap, undo } from '@codemirror/commands';
import { EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, type DecorationSet, dropCursor, EditorView, keymap, placeholder } from '@codemirror/view';
import { minimalEdit } from '../blocks';
import type { EditorHandle, MarkedRange } from './handle';
import { markdownLanguage } from './language';
import { blockField, liveField, liveView, setLive, showSource, type WidgetHost, widgetHost } from './live';

export interface EditorOptions {
  parent: HTMLElement;
  doc: string;
  label: string;
  lang: string;
  dir?: 'ltr' | 'rtl';
  placeholder: string;
  live: boolean;
  /** Önceki açılıştan kalan geri alma geçmişi (metin aynıysa kullanılır). */
  saved?: unknown;
  host: WidgetHost;
  /** Geri çağrılar her seferinde güncel hâliyle okunur. */
  on: {
    change(value: string): void;
    /** Yazarken (harf eklenince ya da silinince): "/" ve "[[" menüleri. */
    type(grew: boolean): void;
    select(): void;
    focus(on: boolean): void;
    /** true dönerse tuş işlenmiştir. */
    key(e: KeyboardEvent): boolean;
    paste(e: ClipboardEvent): boolean;
    drop(e: DragEvent, pos: number | null): boolean;
    dragging(on: boolean): void;
    /** İmleç satırı ekranın ortasında tutulsun mu (odak modu). */
    typewriter(): boolean;
  };
}
export interface Editor {
  handle: EditorHandle;
  /** Dışarıdan gelen metin (çeviri, geri yükleme): yalnızca değişen kısım yazılır, geri alınabilir. */
  setDoc(value: string): void;
  setLive(on: boolean): void;
  showSource(pos: number): void;
  save(): unknown;
  destroy(): void;
}

const setMarks = StateEffect.define<{ layer: string; ranges: MarkedRange[] }>();
const marks = StateField.define<Record<string, DecorationSet>>({
  create: () => ({}),
  update(v, tr) {
    let next = v;
    if (tr.docChanged) next = Object.fromEntries(Object.entries(v).map(([k, set]) => [k, set.map(tr.changes)]));
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue;
      const max = tr.state.doc.length;
      const ranges = e.value.ranges.filter((r) => r.from < r.to && r.to <= max).map((r) => Decoration.mark({ class: r.className, ...(r.title ? { attributes: { title: r.title } } : {}) }).range(r.from, r.to));
      next = { ...next, [e.value.layer]: Decoration.set(ranges, true) };
    }
    return next;
  },
  provide: (f) => EditorView.decorations.computeN([f], (s) => Object.values(s.field(f))),
});

/** Görselin ya da tablonun hemen yanına yazılan metin ayrı bir paragraf olur; yoksa blok bozulup Markdown'a dönerdi. */
const apart = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('input.type') || tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop')) || !tr.startState.field(liveField)) return tr;
  let extra: { from: number; insert: string } | null = null;
  const { list, raw } = tr.startState.field(blockField);
  tr.changes.iterChanges((from, to, at, end, text) => {
    if (from !== to || !text.length || text.line(1).length === 0) return;
    const b = list.find((x) => (x.kind === 'image' || x.kind === 'table') && (x.start === from || x.end === from));
    if (!b || (raw !== null && raw >= b.start && raw <= b.end)) return;
    extra = { from: from === b.end ? at : end, insert: '\n\n' };
  });
  return extra ? [tr, { changes: extra, sequential: true }] : tr;
});

export function createEditor(o: EditorOptions): Editor {
  const { on } = o;
  let silent = false;
  const extensions = [
    history(),
    marks,
    widgetHost.of(o.host),
    liveView,
    apart,
    markdownLanguage.extension,
    EditorView.lineWrapping,
    EditorView.perLineTextDirection.of(true),
    dropCursor(),
    placeholder(o.placeholder),
    EditorView.contentAttributes.of({ 'aria-label': o.label, lang: o.lang, ...(o.dir ? { dir: o.dir } : {}), spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }),
    // Üstte yapışık duran çubukların ve telefonda klavye üstündeki çubuğun altında kalmasın.
    EditorView.scrollMargins.of(() => ({ top: 132, bottom: 88 })),
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (e) => on.key(e),
        paste: (e) => on.paste(e),
        drop: (e, view) => {
          on.dragging(false);
          return on.drop(e, view.posAtCoords({ x: e.clientX, y: e.clientY }));
        },
        dragover: (e) => {
          if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file')) on.dragging(true);
          return false;
        },
        dragleave: () => (on.dragging(false), false),
      }),
    ),
    keymap.of([...historyKeymap, ...standardKeymap]),
    EditorState.transactionExtender.of((tr) => (tr.docChanged && on.typewriter() && tr.isUserEvent('input') ? { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center' }) } : null)),
    EditorView.updateListener.of((u) => {
      if (u.focusChanged) on.focus(u.view.hasFocus);
      if (u.docChanged && !silent) {
        on.change(u.state.doc.toString());
        // Tablo hücresine ve altyazıya yazılan metin menü açmaz.
        if (u.transactions.some((t) => (t.isUserEvent('input.type') || t.isUserEvent('delete')) && !t.isUserEvent('input.type.block'))) on.type(u.state.doc.length > u.startState.doc.length);
      }
      if (u.docChanged || u.selectionSet || u.focusChanged) on.select();
    }),
  ];
  const doc = o.doc.replace(/\r\n?/g, '\n');
  const saved = o.saved as { doc?: string } | undefined;
  const state = saved?.doc === doc ? EditorState.fromJSON(saved, { extensions }, { history: historyField }) : EditorState.create({ doc, extensions });
  const view = new EditorView({ state: o.live ? state : state.update({ effects: setLive.of(false) }).state, parent: o.parent });
  const clamp = (n: number) => Math.max(0, Math.min(view.state.doc.length, n));

  const handle: EditorHandle = {
    get value() {
      return view.state.doc.toString();
    },
    get selectionStart() {
      return view.state.selection.main.from;
    },
    get selectionEnd() {
      return view.state.selection.main.to;
    },
    dom: view.contentDOM,
    focus: () => view.focus(),
    setSelectionRange: (start, end = start) => view.dispatch({ selection: { anchor: clamp(start), head: clamp(end) } }),
    replace(start, end, text, opts = {}) {
      const [from, to] = [clamp(start), clamp(end)];
      const insert = view.state.toText(text);
      view.dispatch({
        changes: { from, to, insert },
        selection: opts.select ? { anchor: from + opts.select[0], head: from + opts.select[1] } : opts.history === false ? undefined : { anchor: from + insert.length },
        annotations: opts.history === false ? Transaction.addToHistory.of(false) : isolateHistory.of('full'),
        userEvent: 'input.format',
        scrollIntoView: opts.history !== false && !opts.still,
      });
    },
    reveal: (pos, center = false) => view.dispatch({ effects: EditorView.scrollIntoView(clamp(pos), center ? { y: 'center' } : { y: 'nearest', yMargin: 132 }) }),
    coords: (pos) => {
      const r = view.coordsAtPos(clamp(pos));
      return r && { top: r.top, bottom: r.bottom, left: r.left };
    },
    posAt: (x, y) => view.posAtCoords({ x, y }),
    rowAt: (pos) => {
      const b = view.lineBlockAt(clamp(pos));
      return { top: view.documentTop + b.top, bottom: view.documentTop + b.bottom };
    },
    posAtRow: (y) => view.lineBlockAtHeight(y - view.documentTop).from,
    mark: (layer, ranges) => {
      // Boş katman yeniden boşaltılmaz: gereksiz çizim olmasın.
      if (ranges.length || view.state.field(marks)[layer]?.size) view.dispatch({ effects: setMarks.of({ layer, ranges }) });
    },
    undo: () => void undo(view),
    redo: () => void redo(view),
  };

  return {
    handle,
    setDoc(value) {
      const next = value.replace(/\r\n?/g, '\n');
      const edit = minimalEdit(view.state.doc.toString(), next, 0);
      if (!edit) return;
      silent = true;
      view.dispatch({ changes: { from: edit.start, to: edit.end, insert: edit.text }, annotations: isolateHistory.of('full') });
      silent = false;
    },
    setLive: (v) => view.dispatch({ effects: setLive.of(v) }),
    showSource: (pos) => {
      view.dispatch({ selection: { anchor: clamp(pos) }, effects: showSource.of(clamp(pos)) });
      view.focus();
    },
    save: () => view.state.toJSON({ history: historyField }),
    destroy: () => view.destroy(),
  };
}
