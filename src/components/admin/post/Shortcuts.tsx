import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Kbd } from '@/components/admin/ui/kbd';

const mod = typeof navigator !== 'undefined' && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘';
const alt = mod === '⌘' ? '⌥' : 'Alt';

export const SHORTCUTS: { group: string; items: [string, string[]][] }[] = [
  {
    group: 'Yazı',
    items: [
      ['Kaydet', [mod, 'S']],
      ['Yayımla / güncelle', [mod, '⇧', '↵']],
      ['Bul ve değiştir', [mod, 'F']],
      ['Bağlantı ara ve ekle', [mod, 'K']],
      ['Blok menüsü', ['/']],
      ['İç bağlantı', ['[', '[']],
      ['Odak modu', [mod, '⇧', 'F']],
      ['Bu liste', [mod, '/']],
    ],
  },
  {
    group: 'Biçim',
    items: [
      ['Kalın', [mod, 'B']],
      ['Üstü çizili', [mod, '⇧', 'X']],
      ['Satır içi kod', [mod, 'E']],
      ['Ara başlık', [mod, alt, '2']],
      ['Küçük başlık', [mod, alt, '3']],
      ['Numaralı liste', [mod, '⇧', '7']],
      ['Madde listesi', [mod, '⇧', '8']],
      ['Alıntı', [mod, '⇧', '9']],
    ],
  },
  {
    group: 'Listeler',
    items: [
      ['Sonraki madde', ['↵']],
      ['Listeyi bitir', ['↵', '↵']],
      ['İçeri / dışarı al', ['⇥', '⇧⇥']],
    ],
  },
];

export function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Klavye kısayolları</DialogTitle>
          <DialogDescription>Yazı alanındayken çalışır. Seçili metnin üstüne adres yapıştırınca bağlantı olur.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-3">
          {SHORTCUTS.map((g) => (
            <section key={g.group}>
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
