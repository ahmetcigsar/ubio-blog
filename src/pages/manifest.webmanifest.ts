// Yönetim paneli telefona uygulama olarak kurulabilir. Kurulunca paylaşım menüsünde görünür:
// bir film, kitap ya da şarkı bağlantısı paylaşıldığında ekleme formu dolu açılır (Android, Chrome).
export const GET = () =>
  new Response(
    JSON.stringify({
      name: 'ahmet.bio yönetim',
      short_name: 'ahmet.bio',
      lang: 'tr',
      start_url: '/yonetim',
      scope: '/yonetim',
      display: 'standalone',
      background_color: '#060709',
      theme_color: '#060709',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      share_target: {
        action: '/yonetim/medya/paylas',
        method: 'GET',
        params: { title: 'title', text: 'text', url: 'url' },
      },
      shortcuts: [
        { name: 'Film ekle', url: '/yonetim/medya/yeni?tur=film' },
        { name: 'Kitap ekle', url: '/yonetim/medya/yeni?tur=book' },
        { name: 'Müzik ekle', url: '/yonetim/medya/yeni?tur=music' },
        { name: 'Yeni yazı', url: '/yonetim/yazilar/yeni' },
      ],
    }),
    { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } },
  );
