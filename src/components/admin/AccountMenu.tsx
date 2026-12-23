import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../lib/admin-path';
import { useEffect, useState } from 'react';
import { Activity, ChevronsUpDown, LogOut, Monitor, Moon, MonitorSmartphone, ShieldCheck, Sun, UserRound } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/admin/ui/dropdown-menu';
import { applyTheme, readTheme, type Theme } from './theme';
import { cn } from '@/lib/utils';

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'system', get label() { return pt('System'); }, icon: Monitor },
  { value: 'light', get label() { return pt('Light'); }, icon: Sun },
  { value: 'dark', get label() { return pt('Dark'); }, icon: Moon },
];

/** Hesap menüsü: profil görseli (yoksa adın baş harfi) ile açılır; yan menüde (`side`) adı da yazar. Profil, güvenlik,
 *  oturumlar ve hareket kaydına gider; panel temasını seçtirir; çıkış yapar (düzendeki #cikis-formu POST ile gönderilir). */
export default function AccountMenu({ name, avatar, sessions, side = false }: { name: string; avatar: string | null; sessions: number; side?: boolean }) {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => {
    setTheme(readTheme());
    const on = (e: Event) => setTheme((e as CustomEvent<Theme>).detail);
    window.addEventListener('yonetim:tema', on);
    return () => window.removeEventListener('yonetim:tema', on);
  }, []);
  const initial = name.slice(0, 1).toLocaleUpperCase('tr');
  const face = (size: string) =>
    avatar ? <img src={avatar} alt="" className={cn(size, 'rounded-full object-cover ring-offset-2 ring-offset-background transition-shadow')} /> : <span className={cn(size, 'grid place-items-center rounded-full bg-ink text-xs font-bold text-ink-foreground ring-offset-2 ring-offset-background transition-shadow')} aria-hidden="true">{initial}</span>;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {side ? (
          <button type="button" aria-label={pt('Account: {name}', { name })} title={pt('Account')}
            className="flex h-10 w-full items-center gap-2.5 rounded-md px-1.5 text-start text-sm font-medium outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/60 data-[state=open]:bg-foreground/5">
            {face('size-6')}
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <button type="button" aria-label={pt('Account: {name}', { name })} title={pt('Account')}
            className="ms-1 grid size-10 place-items-center rounded-full outline-none focus-visible:[&>*]:ring-[3px] focus-visible:[&>*]:ring-ring/60 data-[state=open]:[&>*]:ring-2 data-[state=open]:[&>*]:ring-primary/40">
            {face('size-8')}
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={side ? 'start' : 'end'} className="w-64 p-1">
        <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2 font-normal">
          {face('size-9')}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <span className="block text-xs text-muted-foreground">{pt('Administrator')}</span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild><a href={adm('/site?section=identity')} className="no-underline"><UserRound className="size-4" />{pt('Profile and identity')}</a></DropdownMenuItem>
          <DropdownMenuItem asChild><a href={adm('/security')} className="no-underline"><ShieldCheck className="size-4" />{pt('Security and sign-in')}</a></DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={adm('/security#h-oturum')} className="no-underline">
              <MonitorSmartphone className="size-4" /><Rich text={pt('Open sessions<0>{sessions}</0>', { sessions })} tags={[<span className="tnum ms-auto rounded-md bg-muted px-1.5 text-xs font-semibold leading-5" />]} />
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild><a href={adm('/security#h-hareket')} className="no-underline"><Activity className="size-4" />{pt('Activity log')}</a></DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{pt('Panel theme')}</DropdownMenuLabel>
        {/* Tema seçilince menü açık kalır: farkı hemen görürsünüz. */}
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => applyTheme(v as Theme)}>
          {THEMES.map(({ value, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={value} value={value} onSelect={(e) => e.preventDefault()}>
              <Icon className="size-4" />{label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => document.querySelector<HTMLFormElement>('#cikis-formu')?.requestSubmit()} className="text-destructive focus:text-destructive">
          <LogOut className="size-4" />{pt('Sign out')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
