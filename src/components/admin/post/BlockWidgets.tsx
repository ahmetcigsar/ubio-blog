import { pt } from '@/lib/pt';
import { memo, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Captions, CodeXml, Columns3, FileText, Plus, Rows3, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { BlockItem, WidgetStore } from './cm/widget-store';
import { IMAGE } from './blocks';
import { IMAGE_WIDTHS, imageMarkdown, imageWidth, withImageWidth } from './editing';
import { inline, type Kind, type Token } from './highlight';
import { addColumn, addRow, type Align, moveColumn, moveRow, parseTable, removeColumn, removeRow, setAlign, setCell, type TableData, tableMarkdown } from './table';

export interface WidgetActions {
  /** Bloğu siler. */
  remove(at: number): void;
  /** Bloğu, imleç uzaklaşana kadar Markdown olarak gösterir. */
  source(at: number): void;
  /** İmleci bloğun ardına alır. */
  leave(at: number): void;
  undo(redo: boolean): void;
}

/** Yazı alanındaki görsel ve tabloların içi; yerlerini alan belirler (bkz. cm/live.ts). */
export function BlockWidgets({ store, actions }: { store: WidgetStore; actions: WidgetActions }) {
  const items = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return items.map((it) => createPortal(it.kind === 'table' ? <TableBlock item={it} actions={actions} /> : <ImageBlock item={it} actions={actions} />, it.dom, String(it.id)));
}

const bar = 'flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-pop transition-opacity';
const btn = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground';
const textBtn = 'flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-ui text-muted-foreground hover:bg-accent hover:text-foreground';
const input = 'w-full rounded-md border border-transparent bg-transparent px-2 outline-none hover:border-border focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';

/** Blok büyüyüp küçülünce alan satırların yerini yeniden ölçer. */
function useMeasure(item: BlockItem) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => item.view.requestMeasure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [item.view]);
  return ref;
}
/** Kutulardaki ⌘Z yazı alanının geri almasıdır: kutunun kendi geçmişi metinden kopuk kalırdı. */
const undoKey = (e: React.KeyboardEvent, undo: (redo: boolean) => void) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || (e.code !== 'KeyZ' && e.code !== 'KeyY')) return false;
  e.preventDefault();
  undo(e.shiftKey || e.code === 'KeyY');
  return true;
};

// --- Görsel ---

interface Picture { alt: string; url: string; width: number | null; caption: string }
const picturesOf = (source: string): Picture[] => [...source.matchAll(IMAGE)].map((m) => ({ alt: m[1]!, ...imageWidth(m[2]!), caption: m[3] ?? '' }));

function Media({ url, alt }: { url: string; alt: string }) {
  const ext = /\.(\w{2,4})(?:[?#].*)?$/.exec(url)?.[1]?.toLowerCase() ?? '';
  const [broken, setBroken] = useState(false);
  if (['mp4', 'webm', 'mov'].includes(ext)) return <video src={url} controls preload="metadata" className="w-full rounded-lg bg-black" />;
  if (['mp3', 'm4a', 'ogg', 'wav'].includes(ext)) return <audio src={url} controls preload="metadata" className="w-full" />;
  if (ext === 'pdf' || broken)
    return (
      <span className="flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-4 text-sm text-muted-foreground">
        <FileText className="size-4 shrink-0" /><span className="min-w-0 truncate">{broken ? pt('The image could not be loaded: {url}', { url }) : url}</span>
      </span>
    );
  return <img src={url} alt={alt} onError={() => setBroken(true)} className="block h-auto w-full rounded-lg border bg-muted" />;
}

const ImageBlock = memo(function ImageBlock({ item, actions }: { item: BlockItem; actions: WidgetActions }) {
  const ref = useMeasure(item);
  const list = picturesOf(item.source);
  const [current, setCurrent] = useState(0);
  const [altOpen, setAltOpen] = useState(false);
  const altBox = useRef<HTMLInputElement>(null);
  const at = Math.min(current, list.length - 1);
  const pic = list[at]!;
  const single = list.length === 1;
  const write = (patch: Partial<Picture>) => item.write(list.map((p, i) => (i === at ? { ...p, ...patch } : p)).map((p) => imageMarkdown(p.alt, withImageWidth(p.url, p.width), p.caption, true)).join('\n'));
  const openAlt = () => {
    setAltOpen(true);
    requestAnimationFrame(() => altBox.current?.focus());
  };
  // Yayın öncesi denetim ve yükleme bildirimi görselin alt metnini doğrudan açar.
  useLayoutEffect(() => {
    const ask = (e: Event) => {
      setCurrent((e as CustomEvent<number>).detail ?? 0);
      openAlt();
    };
    item.dom.addEventListener('alt-metin', ask);
    return () => item.dom.removeEventListener('alt-metin', ask);
  }, [item.dom]);
  const onKey = (e: React.KeyboardEvent) => {
    if (undoKey(e, actions.undo)) return;
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    setAltOpen(false);
    actions.leave(item.at());
  };
  return (
    <div ref={ref} className="group/gorsel py-3" data-blok="image">
      <div className="relative mx-auto max-w-full" style={single && pic.width ? { width: `${pic.width}%`, minWidth: 'min(16rem, 100%)' } : undefined}>
        {single ? <Media url={pic.url} alt={pic.alt} /> : (
          <div className={cn('grid gap-2', list.length === 2 || list.length === 4 ? 'grid-cols-2' : 'grid-cols-3')}>
            {list.map((p, i) => (
              <button key={i} type="button" onClick={() => setCurrent(i)} aria-pressed={i === at} aria-label={p.alt || pt('Image {n}', { n: i + 1 })} className="overflow-hidden rounded-lg border outline-none aria-pressed:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60">
                <img src={p.url} alt="" className="aspect-square w-full object-cover" />
              </button>
            ))}
          </div>
        )}
        <div className={cn(bar, 'absolute end-2 top-2 opacity-0 group-focus-within/gorsel:opacity-100 group-hover/gorsel:opacity-100 pointer-coarse:opacity-100')} role="toolbar" aria-label={pt('Image')}>
          <button type="button" onClick={() => (altOpen ? setAltOpen(false) : openAlt())} aria-pressed={altOpen} title={pt('Alt text')} className={textBtn}><Captions className="size-4" />{pt('Alt text')}</button>
          {single && (
            <DropdownMenu>
              <DropdownMenuTrigger className={cn(textBtn, 'tnum')} title={pt('Width')}>{pic.width ? `${pic.width}%` : pt('Full width')}</DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {[null, ...[...IMAGE_WIDTHS].reverse()].map((w) => <DropdownMenuItem key={w ?? 0} onSelect={() => write({ width: w })}>{w ? pt('{w}% of the text', { w }) : pt('Full width')}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button type="button" onClick={() => actions.source(item.at())} title={pt('Edit as Markdown')} aria-label={pt('Edit as Markdown')} className={btn}><CodeXml className="size-4" /></button>
          <button type="button" onClick={() => (single ? actions.remove(item.at()) : item.write(list.filter((_, i) => i !== at).map((p) => imageMarkdown(p.alt, withImageWidth(p.url, p.width), p.caption, true)).join('\n')))} title={pt('Remove')} aria-label={pt('Remove')} className={cn(btn, 'hover:text-destructive')}><Trash2 className="size-4" /></button>
        </div>
        {!altOpen && !pic.alt.trim() && (
          <button type="button" onClick={openAlt} className="absolute start-2 bottom-2 h-7 rounded-full border bg-popover px-2.5 text-xs font-medium text-caution shadow-pop">{pt('No alt text')}</button>
        )}
      </div>
      {altOpen && (
        <label className="mx-auto mt-2 grid max-w-xl gap-1 rounded-lg border bg-card p-3 text-sm">
          <span className="text-ui font-medium">{pt('Alt text')}</span>
          <input ref={altBox} value={pic.alt} maxLength={200} onChange={(e) => write({ alt: e.target.value })} onKeyDown={onKey} placeholder={pt('What is in the image? Describe it briefly.')} className="h-9 w-full rounded-md border border-field bg-control px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60" />
          <span className="text-xs text-muted-foreground">{pt('Alt text is for people who cannot see the image and for search engines.')}</span>
        </label>
      )}
      {single && (
        <input value={pic.caption} maxLength={300} onChange={(e) => write({ caption: e.target.value })} onKeyDown={onKey} placeholder={pt('Add a caption')} aria-label={pt('Caption')} className={cn(input, 'mt-1.5 h-8 text-center text-sm text-muted-foreground', !pic.caption && 'opacity-0 group-focus-within/gorsel:opacity-100 group-hover/gorsel:opacity-100 pointer-coarse:opacity-100')} />
      )}
    </div>
  );
});

// --- Tablo ---

const STYLE: Partial<Record<Kind, string>> = { strong: 'font-semibold', strike: 'line-through', code: 'rounded-sm bg-muted px-1 font-mono text-sm', link: 'text-write underline underline-offset-4' };
/** Hücrenin sitedeki görünümü: işaretler gizli. */
function Cell({ text }: { text: string }) {
  const tokens: Token[] = [];
  inline(tokens, text, []);
  return tokens.filter((t) => !t.kinds.includes('mark') && !t.kinds.includes('url')).map((t, i) => <span key={i} className={t.kinds.map((k) => STYLE[k]).join(' ')}>{t.text}</span>);
}

const ALIGN: Record<'left' | 'center' | 'right', { icon: typeof AlignLeft; className: string }> = {
  left: { icon: AlignLeft, className: 'text-left' }, center: { icon: AlignCenter, className: 'text-center' }, right: { icon: AlignRight, className: 'text-right' },
};

const TableBlock = memo(function TableBlock({ item, actions }: { item: BlockItem; actions: WidgetActions }) {
  const ref = useMeasure(item);
  const [cell, setCurrent] = useState({ r: 1, c: 0 });
  // Yazılan hücrenin sonundaki boşluk Markdown'a geçmez; yazarken kaybolmasın diye burada durur.
  const [typing, setTyping] = useState<{ r: number; c: number; text: string } | null>(null);
  const table = parseTable(item.source);
  if (!table) return null;
  const { rows, align } = table;
  const r = Math.min(cell.r, rows.length - 1);
  const c = Math.min(cell.c, align.length - 1);
  const focus = (row: number, col: number) => {
    setCurrent({ r: row, c: col });
    const go = () => {
      const el = ref.current?.querySelector<HTMLTextAreaElement>(`[data-hucre="${row}-${col}"]`);
      el?.focus();
      return Boolean(el);
    };
    // Hemen geçilir ki hızlı yazılan harf eski hücreye düşmesin; yeni eklenen hücre ise çizilmeyi bekler.
    if (!go()) requestAnimationFrame(go);
  };
  const write = (t: TableData, to?: { r: number; c: number }) => {
    item.write(tableMarkdown(t));
    if (to) focus(to.r, to.c);
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>, row: number, col: number) => {
    if (undoKey(e, actions.undo) || e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const mark = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey ? { KeyB: '**', KeyE: '`' }[e.code] : undefined;
    if (mark) {
      e.preventDefault();
      const [s, t] = [el.selectionStart, el.selectionEnd];
      if (s === t) return;
      write(setCell(table, row, col, `${el.value.slice(0, s)}${mark}${el.value.slice(s, t)}${mark}${el.value.slice(t)}`));
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const next = row * align.length + col + (e.shiftKey ? -1 : 1);
      if (next < 0) return actions.leave(item.at());
      if (next >= rows.length * align.length) return write(addRow(table, rows.length), { r: rows.length, c: 0 });
      focus(Math.floor(next / align.length), next % align.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (row === rows.length - 1) write(addRow(table, rows.length), { r: rows.length, c: col });
      else focus(row + 1, col);
    } else if (e.key === 'ArrowDown' && row < rows.length - 1 && el.selectionEnd === el.value.length) (e.preventDefault(), focus(row + 1, col));
    else if (e.key === 'ArrowUp' && row > 0 && el.selectionStart === 0) (e.preventDefault(), focus(row - 1, col));
    else if (e.key === 'Escape' || (e.key === 'ArrowDown' && el.selectionEnd === el.value.length)) (e.preventDefault(), actions.leave(item.at()));
  };
  const alignOf = (a: Align) => (a ? ALIGN[a].className : 'text-start');
  return (
    <div ref={ref} className="group/tablo py-2" data-blok="table">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-base leading-normal">
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className={cn(i > 0 && 'border-t', i === 0 && 'bg-muted/50 font-semibold')}>
                {row.map((text, k) => (
                  <td key={k} className={cn('min-w-24 p-0 align-top focus-within:bg-selected', k > 0 && 'border-s', alignOf(align[k] ?? null))}>
                    <div className="group/hucre grid [&>*]:[grid-area:1/1]">
                      <span aria-hidden="true" className="px-3 py-2 break-words whitespace-pre-wrap group-focus-within/hucre:invisible"><Cell text={text} />{'\u200b'}</span>
                      <textarea
                        rows={1}
                        value={typing && typing.r === i && typing.c === k && typing.text.trim() === text ? typing.text : text}
                        data-hucre={`${i}-${k}`}
                        aria-label={i === 0 ? pt('Heading of column {n}', { n: k + 1 }) : pt('Row {r}, column {c}', { r: i, c: k + 1 })}
                        onChange={(e) => {
                          setTyping({ r: i, c: k, text: e.target.value });
                          write(setCell(table, i, k, e.target.value));
                        }}
                        onBlur={() => setTyping(null)}
                        onFocus={() => setCurrent({ r: i, c: k })}
                        onKeyDown={(e) => onKey(e, i, k)}
                        className={cn('w-full resize-none overflow-hidden bg-transparent px-3 py-2 opacity-0 outline-none [field-sizing:content] group-focus-within/hucre:opacity-100', alignOf(align[k] ?? null))}
                      />
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1 flex h-8 items-center gap-1 overflow-x-auto opacity-0 transition-opacity [scrollbar-width:none] group-focus-within/tablo:opacity-100 group-hover/tablo:opacity-100 pointer-coarse:h-10 pointer-coarse:opacity-100" role="toolbar" aria-label={pt('Table')}>
        <button type="button" className={textBtn} onClick={() => write(addRow(table, rows.length), { r: rows.length, c })}><Plus className="size-4" />{pt('Row')}</button>
        <button type="button" className={textBtn} onClick={() => write(addColumn(table, align.length), { r: 0, c: align.length })}><Plus className="size-4" />{pt('Column')}</button>
        <DropdownMenu>
          <DropdownMenuTrigger className={textBtn}><Rows3 className="size-4" />{r === 0 ? pt('Heading row') : pt('Row {r}', { r })}</DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            <DropdownMenuItem onSelect={() => write(addRow(table, r + 1), { r: r + 1, c })}><Plus />{pt('Add a row below')}</DropdownMenuItem>
            <DropdownMenuItem disabled={r < 2} onSelect={() => write(moveRow(table, r, -1), { r: r - 1, c })}><ArrowUp />{pt('Move up')}</DropdownMenuItem>
            <DropdownMenuItem disabled={r === 0 || r === rows.length - 1} onSelect={() => write(moveRow(table, r, 1), { r: r + 1, c })}><ArrowDown />{pt('Move down')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={r === 0} onSelect={() => write(removeRow(table, r), { r: Math.max(0, r - 1), c })}><Trash2 />{pt('Delete the row')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger className={textBtn}><Columns3 className="size-4" />{pt('Column {c}', { c: c + 1 })}</DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            {(['left', 'center', 'right'] as const).map((a) => {
              const A = ALIGN[a].icon;
              return <DropdownMenuItem key={a} onSelect={() => write(setAlign(table, c, align[c] === a ? null : a))}><A />{a === 'left' ? pt('Align left') : a === 'center' ? pt('Center') : pt('Align right')}</DropdownMenuItem>;
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => write(addColumn(table, c + 1), { r: 0, c: c + 1 })}><Plus />{pt('Add a column after')}</DropdownMenuItem>
            <DropdownMenuItem disabled={c === 0} onSelect={() => write(moveColumn(table, c, -1), { r, c: c - 1 })}><ArrowLeft />{pt('Move back ##column')}</DropdownMenuItem>
            <DropdownMenuItem disabled={c === align.length - 1} onSelect={() => write(moveColumn(table, c, 1), { r, c: c + 1 })}><ArrowRight />{pt('Move forward ##column')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={align.length < 2} onSelect={() => write(removeColumn(table, c), { r, c: Math.max(0, c - 1) })}><Trash2 />{pt('Delete the column')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" className={cn(btn, 'ms-auto')} onClick={() => actions.source(item.at())} title={pt('Edit as Markdown')} aria-label={pt('Edit as Markdown')}><CodeXml className="size-4" /></button>
        <button type="button" className={cn(btn, 'hover:text-destructive')} onClick={() => actions.remove(item.at())} title={pt('Delete the table')} aria-label={pt('Delete the table')}><Trash2 className="size-4" /></button>
      </div>
    </div>
  );
});
