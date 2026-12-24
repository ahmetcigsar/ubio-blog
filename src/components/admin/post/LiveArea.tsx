import { pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/admin/ui/button';
import { cn } from '@/lib/utils';
import type { Editor, EditorOptions } from './cm/editor';
import { WidgetStore } from './cm/widget-store';
import { BlockWidgets, type WidgetActions } from './BlockWidgets';

/** Yazı alanı ilk açılışta ayrı bir dosya olarak yüklenir; sunucu çıktısına hiç girmez. */
const load = () => (import.meta.env.SSR ? null : import('./cm/editor'));

/** Canlı yazı alanı. Metin üst bileşende durur; alan kendi yazdığını geri almaz, dışarıdan gelen değişikliği işler. */
export function LiveArea({ value, onChange, onReady, live, keep, actions, className, ...options }: {
  value: string;
  onChange: (value: string) => void;
  onReady: (editor: Editor | null, blocks: WidgetStore) => void;
  live: boolean;
  /** Alan kapanıp yeniden açılınca (dil ya da görünüm değişince) geri alma geçmişi sürsün diye saklanan yer. */
  keep?: { map: Map<string, unknown>; key: string };
  actions: WidgetActions;
  className?: string;
} & Pick<EditorOptions, 'label' | 'lang' | 'dir' | 'placeholder'> & { on: Omit<EditorOptions['on'], 'change'> }) {
  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const [store] = useState(() => new WidgetStore());
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const now = useRef({ value, onChange, onReady, live, keep, options });
  now.current = { value, onChange, onReady, live, keep, options };
  // Alanın bildirdiği ama henüz `value` olarak dönmemiş metinler: hızlı yazarken eski bir değer yenisini ezmesin.
  const sent = useRef<string[]>([]);

  useEffect(() => {
    let gone = false;
    const on = Object.fromEntries((['type', 'select', 'focus', 'key', 'paste', 'drop', 'dragging', 'typewriter'] as const).map((k) => [k, (...a: unknown[]) => (now.current.options.on[k] as (...x: unknown[]) => unknown)(...a)])) as unknown as EditorOptions['on'];
    on.change = (v) => {
      sent.current.push(v);
      now.current.onChange(v);
    };
    load()
      ?.then(({ createEditor }) => {
        if (gone || !box.current) return;
        const n = now.current;
        const { label, lang, dir, placeholder } = n.options;
        editor.current = createEditor({ parent: box.current, doc: n.value, label, lang, dir, placeholder, live: n.live, saved: n.keep?.map.get(n.keep.key), host: store, on });
        setReady(true);
        n.onReady(editor.current, store);
      })
      .catch((err: Error) => {
        console.error(err);
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      const n = now.current;
      if (!editor.current) return;
      n.keep?.map.set(n.keep.key, editor.current.save());
      n.onReady(null, store);
      editor.current.destroy();
      editor.current = null;
      sent.current = [];
      setReady(false);
    };
  }, [store, attempt]);

  useEffect(() => {
    if (!editor.current) return;
    const i = sent.current.lastIndexOf(value);
    if (i >= 0) return void sent.current.splice(0, i + 1);
    sent.current = [];
    editor.current.setDoc(value);
  }, [value]);
  useEffect(() => editor.current?.setLive(live), [live]);

  return (
    <>
      <div ref={box} className={cn('yazi-alani', !live && 'yazi-duz', className)} />
      {!ready && !failed && <div className="yazi-alani yazi-bekle" aria-busy="true">{value || options.placeholder}</div>}
      {failed && (
        <div className="grid justify-items-start gap-3 rounded-lg border ton-caution kutu-ton p-4 text-sm" role="alert">
          {pt('The text area could not be loaded. Check your connection; nothing you wrote is lost.')}
          <Button size="sm" variant="outline" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>{pt('Try again')}</Button>
        </div>
      )}
      <BlockWidgets store={store} actions={actions} />
    </>
  );
}
