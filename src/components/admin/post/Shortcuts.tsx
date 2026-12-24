import { pt } from '@/lib/pt';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';

const mod = typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘';
const alt = mod === '⌘' ? '⌥' : 'Alt';

export const shortcuts = (): { group: string; items: [string, string[]][] }[] => [
  {
    group: pt('Post'),
    items: [
      [pt('Save'), [mod, 'S']],
      [pt('Publish / update'), [mod, '⇧', '↵']],
      [pt('Find and replace'), [mod, 'F']],
      [pt('Search and add a link'), [mod, 'K']],
      [pt('Block menu'), ['/']],
      [pt('Internal link'), ['[', '[']],
      [pt('Focus mode'), [mod, '⇧', 'F']],
      [pt('Plain Markdown'), [mod, alt, 'M']],
      [pt('This list'), [mod, '/']],
    ],
  },
  {
    group: pt('Format'),
    items: [
      [pt('Bold'), [mod, 'B']],
      [pt('Strikethrough'), [mod, '⇧', 'X']],
      [pt('Inline code'), [mod, 'E']],
      [pt('Heading'), [mod, alt, '2']],
      [pt('Subheading'), [mod, alt, '3']],
      [pt('Numbered list'), [mod, '⇧', '7']],
      [pt('Bulleted list'), [mod, '⇧', '8']],
      [pt('Quote'), [mod, '⇧', '9']],
    ],
  },
  {
    group: pt('Blocks'),
    items: [
      [pt('Move up'), [alt, '⇧', '↑']],
      [pt('Move down'), [alt, '⇧', '↓']],
      [pt('Duplicate'), [mod, '⇧', 'D']],
    ],
  },
  {
    group: pt('Lists'),
    items: [
      [pt('Next item'), ['↵']],
      [pt('End the list'), ['↵', '↵']],
      [pt('Indent / outdent'), ['⇥', '⇧⇥']],
    ],
  },
];

export function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{pt('Keyboard shortcuts')}</DialogTitle>
          <DialogDescription>{pt('Works while you are in the text area. Pasting an address over selected text turns it into a link.')}</DialogDescription>
        </DialogHeader>
        <div className="gap-6 sm:columns-2">
          {shortcuts().map((g) => (
            <section key={g.group} className="mb-6 break-inside-avoid">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">{g.group}</h3>
              <ul className="grid gap-1.5 text-sm">
                {g.items.map(([label, keys]) => (
                  <li key={label} className="flex items-center justify-between gap-3">
                    <span>{label}</span>
                    <span className="flex shrink-0 gap-1">{keys.map((k, i) => <Kbd key={i}>{k}</Kbd>)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
