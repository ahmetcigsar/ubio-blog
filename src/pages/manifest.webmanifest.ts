// Yönetim paneli telefona uygulama olarak kurulabilir. Kurulunca paylaşım menüsünde görünür:
// bir film, kitap ya da şarkı bağlantısı paylaşıldığında ekleme formu dolu açılır (Android, Chrome).
import type { APIRoute } from 'astro';
import { panelLocale, pt } from '../lib/pt';
import { adm, isCustomAdmin } from '../lib/admin-path';
import { listCategories } from '../lib/server/categories';
import { siteHost } from '../lib/server/env';
import { getSetting } from '../lib/server/site-settings';

// Site simgesi değişince ana ekrandaki simge de tazelensin diye adreslere sürüm eklenir.
const v = () => (getSetting('siteIconV') ? `?v=${getSetting('siteIconV')}` : '');

export const GET: APIRoute = ({ locals }) => {
  // Panelin adresi değiştirilmişse bildirim onu ele verirdi: yalnızca oturumu olan tarayıcıya verilir ve önbelleğe girmez
  // (panel düzeni dosyayı çerezle ister: crossorigin="use-credentials").
  const hidden = isCustomAdmin();
  if (hidden && !locals.admin) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const q = v();
  return new Response(
    JSON.stringify({
      name: pt('{siteHost} admin', { siteHost }),
      short_name: siteHost,
      lang: panelLocale(),
      start_url: adm(),
      scope: adm(),
      display: 'standalone',
      background_color: '#060709',
      theme_color: '#060709',
      icons: [
        { src: `/icon-192.png${q}`, sizes: '192x192', type: 'image/png' },
        { src: `/icon-512.png${q}`, sizes: '512x512', type: 'image/png' },
        { src: `/icon-maskable.png${q}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      share_target: {
        action: adm('/entries/share'),
        method: 'GET',
        params: { title: 'title', text: 'text', url: 'url' },
      },
      shortcuts: [
        // Ana ekran simgesine basılı tutunca: en sık işler önce (çoğu telefon ilk dördü gösterir).
        { name: pt('Inbox'), url: adm('/inbox') },
        { name: pt('Note an idea'), url: adm('#fikir') },
        ...listCategories().slice(0, 2).map((c) => ({ name: pt('{title}: add an entry', { title: c.title }), url: adm(`/entries/new?category=${c.id}`) })),
        { name: pt('New post'), url: adm('/posts/new') },
      ],
    }),
    { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': hidden ? 'private, no-store' : 'public, max-age=3600' } },
  );
};
