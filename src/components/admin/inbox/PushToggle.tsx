// Bu cihazda anlık bildirim: yeni yorum ve mesaj, panel kapalıyken de bildirim olarak gelir.
// Service worker yalnızca bildirimler içindir (kapsamı /api/admin/push/), panelin sayfalarına karışmaz.
// iPhone ve iPad'de bildirim, panel ana ekrana eklenip oradan açıldığında çalışır.
import { pt } from '@/lib/pt';
import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';

const SCOPE = '/api/admin/push/';
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const keyBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** Cihazın kısa adı: listede hangi cihazın bildirim aldığı anlaşılsın. */
function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ');
}

async function activeRegistration() {
  const reg = await navigator.serviceWorker.register(`${SCOPE}sw.js`, { scope: SCOPE });
  // Sayfa bu kapsamda olmadığı için `ready` hiç çözülmez: çalışanın etkinleşmesi beklenir.
  const worker = reg.installing ?? reg.waiting;
  if (worker && !reg.active) {
    await new Promise<void>((resolve) => worker.addEventListener('statechange', () => worker.state === 'activated' && resolve()));
  }
  return reg;
}

export function PushToggle() {
  const [state, setState] = useState<'unknown' | 'unsupported' | 'off' | 'on' | 'denied'>('unknown');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    navigator.serviceWorker.getRegistration(SCOPE).then(async (reg) => setState((await reg?.pushManager.getSubscription()) ? 'on' : 'off')).catch(() => setState('off'));
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        setState(Notification.permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const { publicKey } = await api<{ publicKey: string }>('/api/admin/push');
      const reg = await activeRegistration();
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await api('/api/admin/push', { method: 'POST', json: { subscription: sub.toJSON(), label: deviceLabel() } });
      setState('on');
      toast.success(pt('Notifications are on for this device'));
    } catch (e) {
      toast.error((e as Error).message || pt('Notifications could not be turned on.'));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration(SCOPE);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api(`/api/admin/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { method: 'DELETE' });
        await sub.unsubscribe();
      }
      setState('off');
      toast(pt('Notifications are off for this device'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    try {
      await api('/api/admin/push', { method: 'POST', json: { test: true } });
      toast(pt('Test notification sent'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (state === 'unknown') return null;
  if (state === 'unsupported') return <span className="text-xs text-muted-foreground">{pt('This browser cannot show notifications. On iPhone, add the panel to the home screen first.')}</span>;
  if (state === 'denied') return <span className="text-xs text-muted-foreground">{pt('Notifications are blocked for this site in the browser settings.')}</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <Button size="sm" variant="ghost" onClick={state === 'on' ? disable : enable} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : state === 'on' ? <BellOff /> : <Bell />}
        {state === 'on' ? pt('Turn off notifications') : pt('Notify me on this device')}
      </Button>
      {state === 'on' && <Button size="sm" variant="ghost" onClick={test}>{pt('Send a test')}</Button>}
    </span>
  );
}
