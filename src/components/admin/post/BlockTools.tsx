import { pt } from '@/lib/pt';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import type { EditorHandle } from './cm/handle';
import { blockAt, type BlockKind, CONVERTIBLE, convertBlock, duplicateBlock, moveBlock, removeBlock, splitBlocks } from './blocks';
import { applyEdit } from './markdown';

export const KIND_LABEL: Record<BlockKind, () => string> = {
  p: () => pt('Paragraph'), h2: () => pt('Heading'), h3: () => pt('Subheading'), ul: () => pt('Bulleted list'), ol: () => pt('Numbered list'), task: () => pt('Task list'),
  quote: () => pt('Quote'), note: () => pt('Note box'), tip: () => pt('Tip box'), warning: () => pt('Warning box'), details: () => pt('Collapsible section'), code: () => pt('Code block'),
  table: () => pt('Table'), hr: () => pt('Divider'), image: () => pt('Image'), button: () => pt('Button'), html: () => 'HTML', uploading: () => pt('Image'),
};

export type BlockAction = { do: 'up' | 'down' | 'duplicate' | 'remove' } | { do: 'convert'; kind: BlockKind };

/** Konumdaki bloğa bir işlem uygular; konum boş satırdaysa bir şey yapmaz. */
export function runBlockAction(el: EditorHandle, pos: number, action: BlockAction) {
  const { value } = el;
  const i = blockAt(splitBlocks(value), pos);
  if (i < 0) return;
  const edit =
    action.do === 'convert' ? convertBlock(value, i, action.kind)
    : action.do === 'up' ? moveBlock(value, i, i - 1)
    : action.do === 'down' ? moveBlock(value, i, i + 2)
    : action.do === 'duplicate' ? duplicateBlock(value, i)
    : removeBlock(value, i);
  if (!edit) return;
  // Taşınan blokta imleç, bloğun içindeki yerinde kalır.
  if (action.do === 'up' || action.do === 'down') edit.cursor += Math.max(0, pos - splitBlocks(value)[i]!.start);
  applyEdit(el, edit);
}

const mod = typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? ['Alt', 'Ctrl'] : ['⌥', '⌘'];

/** Blok menüsünün satırları: yazı alanının yanındaki tutamaçta ve araç çubuğunda aynıdır. */
export function BlockMenuItems({ kind, onAction }: { kind: BlockKind; onAction: (a: BlockAction) => void }) {
  return (
    <>
      {CONVERTIBLE.includes(kind) && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{pt('Turn into')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-52 overflow-y-auto">
            {CONVERTIBLE.filter((k) => k !== kind).map((k) => <DropdownMenuItem key={k} onSelect={() => onAction({ do: 'convert', kind: k })}>{KIND_LABEL[k]()}</DropdownMenuItem>)}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuItem onSelect={() => onAction({ do: 'up' })}><ArrowUp />{pt('Move up')}<DropdownMenuShortcut>{mod[0]}⇧↑</DropdownMenuShortcut></DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onAction({ do: 'down' })}><ArrowDown />{pt('Move down')}<DropdownMenuShortcut>{mod[0]}⇧↓</DropdownMenuShortcut></DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onAction({ do: 'duplicate' })}><Copy />{pt('Duplicate')}<DropdownMenuShortcut>{mod[1]}⇧D</DropdownMenuShortcut></DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => onAction({ do: 'remove' })}><Trash2 />{pt('Delete')}</DropdownMenuItem>
    </>
  );
}

/** Farenin üstünde olduğu bloğun yanında beliren tutamaç: sürükleyince blok taşınır, tıklayınca blok menüsü açılır.
 *  Dokunmatikte ve klavyede aynı işler araç çubuğundaki blok menüsünden ve kısayollardan yapılır. */
export function BlockHandle({ area, box }: { area: RefObject<EditorHandle | null>; box: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ start: number; kind: BlockKind; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [drop, setDrop] = useState<{ to: number; top: number } | null>(null);
  const drag = useRef<{ index: number; y: number; moving: boolean; to: number } | null>(null);
  const busy = useRef(false);
  busy.current = open;

  useEffect(() => {
    const wrap = box.current;
    if (!wrap) return;
    const place = (e: PointerEvent) => {
      const el = area.current;
      if (e.pointerType !== 'mouse' || e.buttons || !el || busy.current || drag.current) return;
      const blocks = splitBlocks(el.value);
      const b = blocks[blockAt(blocks, el.posAtRow(e.clientY))];
      if (!b) return setAt(null);
      const row = el.rowAt(b.start);
      // Tutamaç (28 px) ilk satırın yazısıyla ortalanır; tablo ve görsel gibi yüksek parçalarda üst kenardadır.
      const line = el.coords(b.start);
      const first = line && line.bottom - line.top < 60 ? (line.top + line.bottom) / 2 - 14 : row.top;
      const top = first - wrap.getBoundingClientRect().top;
      setAt((x) => (x && x.start === b.start && x.kind === b.kind && Math.abs(x.top - top) < 1 ? x : { start: b.start, kind: b.kind, top }));
    };
    const away = () => !busy.current && !drag.current && setAt(null);
    const key = () => !busy.current && setAt(null);
    wrap.addEventListener('pointermove', place);
    wrap.addEventListener('pointerleave', away);
    wrap.addEventListener('keydown', key);
    return () => {
      wrap.removeEventListener('pointermove', place);
      wrap.removeEventListener('pointerleave', away);
      wrap.removeEventListener('keydown', key);
    };
  }, [area, box]);

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = area.current;
    const wrap = box.current;
    if (!d || !el || !wrap) return;
    if (!d.moving && Math.abs(e.clientY - d.y) < 5) return;
    d.moving = true;
    if (e.clientY < 150) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
    const rows = splitBlocks(el.value).map((b) => ({ top: el.rowAt(b.start).top, bottom: el.rowAt(b.end).bottom }));
    let to = rows.findIndex((r) => e.clientY < (r.top + r.bottom) / 2);
    if (to < 0) to = rows.length;
    d.to = to;
    const y = to === 0 ? rows[0]!.top : to === rows.length ? rows[to - 1]!.bottom : (rows[to - 1]!.bottom + rows[to]!.top) / 2;
    setDrop({ to, top: y - wrap.getBoundingClientRect().top });
  };
  const end = (cancel: boolean) => {
    const d = drag.current;
    const el = area.current;
    drag.current = null;
    setDrop(null);
    if (!d?.moving) return;
    setAt(null);
    if (cancel || !el) return;
    const edit = moveBlock(el.value, d.index, d.to);
    if (edit) applyEdit(el, edit);
  };

  return (
    <>
      {drop && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 rounded-full bg-primary" style={{ top: drop.top }} />}
      {at && (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              tabIndex={-1}
              title={pt('Drag to move, click for the block menu')}
              aria-label={pt('Block menu')}
              // Menü, basınca değil bırakınca açılır: basıp sürüklemek bloğu taşır.
              onPointerDown={(e) => {
                e.preventDefault();
                const el = area.current;
                if (e.button !== 0 || !el) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { index: blockAt(splitBlocks(el.value), at.start), y: e.clientY, moving: false, to: 0 };
              }}
              onPointerMove={move}
              onPointerUp={() => {
                const clicked = drag.current && !drag.current.moving;
                end(false);
                if (clicked) setOpen(true);
              }}
              onPointerCancel={() => end(true)}
              className="absolute -start-7 z-10 grid h-7 w-6 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing pointer-coarse:hidden"
              style={{ top: at.top }}
            >
              <GripVertical className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
            <BlockMenuItems kind={at.kind} onAction={(a) => { if (area.current) runBlockAction(area.current, at.start, a); setAt(null); }} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
