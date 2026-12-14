// Yönetim paneli telefona uygulama olarak kurulabilir. Kurulunca paylaşım menüsünde görünür:
// bir film, kitap ya da şarkı bağlantısı paylaşıldığında ekleme formu dolu açılır (Android, Chrome).
import { listCategories } from '../lib/server/categories';
import { siteHost } from '../lib/server/env';
import { getSetting } from '../lib/server/site-settings';

// Site simgesi değişince ana ekrandaki simge de tazelensin diye adreslere sürüm eklenir.
const v = () => (getSetting('siteIconV') ? `?v=${getSetting('siteIconV')}` : '');

export const GET = () => {
  const q = v();
  return new Response(
    JSON.stringify({
      name: `${siteHost} yönetim`,
      short_name: siteHost,
      lang: 'tr',
      start_url: '/yonetim',
      scope: '/yonetim',
      display: 'standalone',
      background_color: '#060709',
      theme_color: '#060709',
      icons: [
        { src: `/icon-192.png${q}`, sizes: '192x192', type: 'image/png' },
        { src: `/icon-512.png${q}`, sizes: '512x512', type: 'image/png' },
        { src: `/icon-maskable.png${q}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      share_target: {
        action: '/yonetim/medya/paylas',
        method: 'GET',
        params: { title: 'title', text: 'text', url: 'url' },
      },
      shortcuts: [
        // Ana ekran simgesine basılı tutunca: en sık işler önce (çoğu telefon ilk dördü gösterir).
        { name: 'Gelen kutusu', url: '/yonetim/gelen' },
        { name: 'Fikir not al', url: '/yonetim#fikir' },
        ...listCategories().slice(0, 2).map((c) => ({ name: `${c.title}: kayıt ekle`, url: `/yonetim/medya/yeni?kategori=${c.id}` })),
        { name: 'Yeni yazı', url: '/yonetim/yazilar/yeni' },
      ],
    }),
    { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } },
  );
};
