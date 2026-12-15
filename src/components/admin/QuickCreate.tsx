import { pt } from '@/lib/pt';
import { Plus } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/admin/ui/dropdown-menu';
import type { CreateItem } from './nav';

/** "Yeni" düğmesi: yazı ya da kayıt eklemenin en kısa yolu. */
export default function QuickCreate({ items }: { items: CreateItem[] }) {
  const post = items.find((i) => i.kind === 'post');
  const idea = items.find((i) => i.kind === 'idea');
  const media = items.filter((i) => i.kind === 'record' || i.kind === 'list');
  if (!post) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="w-full justify-start gap-2">
          <Plus className="size-4" />
          {pt('New')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-52">
        <DropdownMenuItem asChild>
          <a href={post.href}><Dot tone={post.tone} />{post.label}</a>
        </DropdownMenuItem>
        {idea && (
          <DropdownMenuItem asChild>
            <a href={idea.href}><Dot tone={idea.tone} />{idea.label}</a>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('Add entry')}</DropdownMenuLabel>
        {media.map((c) => (
          <DropdownMenuItem key={c.href} asChild>
            <a href={c.href}><Dot tone={c.tone} />{c.label}</a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Dot({ tone }: { tone: string }) {
  return <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--${tone})` }} />;
}
