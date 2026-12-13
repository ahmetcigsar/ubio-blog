# ahmet.bio yol haritası

13 Aralık 2026 tarihli inceleme. Kod satırı numaraları bu tarihteki `main`'e (6b824d4) göredir.

## 0. Uygulama durumu (13 Aralık 2026, akşam)

Aşağıdaki altı aşamanın kod tarafı uygulandı; çalışma kopyasında, henüz commit edilmedi. Doğrulama: `astro check` 0 hata/0 uyarı (yalnızca bilinçli `execCommand` ipuçları), 184 birim testi ve 47 uçtan uca test geçiyor; üretim derlemesi tarayıcıda CSP ihlali olmadan açıldı, SIGTERM'de temiz kapandı, başarısız göçte göç öncesi kopya alıp hata koduyla çıktı.

### Sizin yapmanız gerekenler (koddan bağımsız)

1. Sunucuya yalnızca Cloudflare erişsin: Cloudflare Tunnel ya da Traefik'te Cloudflare IP'leriyle `ipAllowList`.
2. Cloudflare önbellek kuralına `site_giris` çerezini de ekleyin (README → Cloudflare hazırlığı 5).
3. R2: medya bucket'ında `trash/` için "45 gün sonra sil"; yedek bucket'ında Bucket Lock + "35 gün sonra sil" ve `BACKUP_KEEP=0`.
4. Turnstile anahtarları (yoksa üretimde formlar kapalı), en az iki passkey, `/saglik` için dış çalışma izleme.
5. GitHub'da CI'ın çalıştığını görün; Dokploy'da dağıtımı CI başarısına bağlayın.
6. Yayın günü: deneme içeriklerini silin, gerekirse "Projeler" kategorisini ve serbest sayfaları açın, Search Console'a site haritasını gönderin, eski sitenin adreslerini SEO → Yönlendirmeler'e girin.

### Bilerek farklı yapılan ya da yapılmayanlar

- **Astro'nun yerleşik CSP'si** yerine middleware satır içi betiklerin SHA-256 özetlerini kendisi hesaplıyor: yerleşik özellik stil özetleri eklediği için sitedeki satır içi `style` özniteliklerini kırardı. Sonuç aynı: betiklerde `unsafe-inline` yok.
- **Her yönetim API'sine ayrı `requireAdmin()`** eklenmedi; bunun yerine uçtan uca test bütün `/api/yonetim` rotalarının oturumsuz 401 döndüğünü her çalıştırmada denetliyor (yeni eklenen rota da kendiliğinden kapsanır). Hata ve gövde okuma için ortak `handler()` sarmalayıcısı eklendi.
- **Abone belirteçleri** düz saklanmaya devam ediyor: her e-postadaki çıkış bağlantısı bu belirteçle üretildiği için özetlenemez. Bunun yerine bülten bağlantılarındaki tıklama sayımı kaynak başına günde bire indirildi (sayaç şişirilemez).
- **PostEditor** tamamen parçalanmadı; en riskli kısım olan kayıt sonrası birleştirme saf işleve çıkarılıp test edildi, takvim ayrı dosyaya taşındı, `admin.ts`'ten kayıt işlemleri `records.ts`'e ayrıldı.
- **Webmention** yalnızca alıyor; başka sitelere webmention gönderme eklenmedi (modül kapalı başlar).

## 1. Durum özeti

Proje, kişisel bir site için özellik bakımından fazlasıyla olgun:

- **Ziyaretçi tarafı:** yazılar, kategoriler ve kayıtlar, listeler, Şu sıralar, İstatistik, Yıl özeti, arama, etiketler, seriler, RSS, yorumlar, e-bülten, çok dil, paylaşım kartları.
- **Panel:** otomatik kayıtlı editör, takvim, çöp kutusu, sürüm geçmişi, ⌘K, gelen kutusu, SEO modülü (Rank Math düzeyinde), Search Console, IndexNow, yedekleme, hareket kaydı, passkey.
- **Kalite:** 155 birim testi geçiyor, `astro check` 0 hata veriyor. Ziyaretçiye giden JS yaklaşık 3 KB (gzip). Erişilebilirliğin temelleri (atlama bağlantısı, odak halkaları, azaltılmış hareket) yerinde.

**Dikkat çeken eksik:** ahmet.bio adresinde bu uygulama henüz yayında değil. Canlıdaki sayfa başka bir sürüm; güvenlik başlıkları farklı ve son değişiklik tarihi Ekim. Yerel veritabanında da deneme içerikleri var.

**Ana sonuç:** yeni özellik eklemekten önce üç şey daha çok değer katar:

1. siteyi güvenle yayına almak,
2. veri kaybına ve sessiz hatalara karşı işletimi sağlamlaştırmak,
3. "bio" amacını öne çıkarmak: kim olduğunuz, ne yaptığınız ve sizi nerede bulacağımız.

Panel tarafındaki işler bundan sonra gelir ve çoğu, var olan düzenin parçalarını yeniden kullanmaktan ibaret.

### Öncelik ve efor işaretleri

| İşaret | Anlamı |
|---|---|
| **Ö0** | Yayından önce yapılmalı |
| **Ö1** | Yayından sonraki ilk haftalarda |
| **Ö2** | Sırası geldiğinde |
| **Ö3** | İsteğe bağlı fikir |
| **K** | Birkaç saat |
| **O** | Yaklaşık bir gün |
| **B** | Birkaç gün |

---

## 2. Aşama 0: Yayına çıkış (Ö0)

### 2.1 Güvenlik açıkları

1. **Sunucu yalnızca Cloudflare'den erişilebilir olmalı.** (Ö0, K)
   - Bugün `middleware.ts:69-72` istemci IP'sini `cf-connecting-ip` ya da `x-forwarded-for` başlığından okuyor ve kimden geldiğine bakmıyor. Sunucunun IP'si doğrudan erişilebilirse herkes istediği IP'yi taklit edebilir.
   - Taklit edilebilen IP ile şu korumalar etkisiz kalır: giriş hız sınırı, form ve abonelik sınırları, site parolası denemesi (her deneme `scryptSync` çalıştırdığı için ayrıca CPU yükü), spam kaynağı engeli.
   - Çözüm: Traefik'te Cloudflare IP aralıklarıyla `ipAllowList` ya da Cloudflare Tunnel kullanmak. Kodda `cf-connecting-ip` başlığına yalnızca bağlantı Cloudflare'den geldiğinde güvenilmeli.

2. **Parolalı sitede sayfalar herkese önbellekten sunulabilir.** (Ö0, K)
   - Ziyaretçi parolayı geçince (`gate.ts:50`) sayfa `public, s-maxage=300` başlığıyla dönüyor (`middleware.ts:129-136`). README'deki Cloudflare kuralı yalnızca `ab_oturum` çerezini dışarıda bırakıyor; bu yüzden korumalı sayfa uçta saklanıp parolasız ziyaretçiye de gösterilebilir.
   - Aynı durum OG görselleri (`og/[...path].ts:96`, 1 gün) ve RSS için de geçerli.
   - Çözüm: site açık değilken `private, no-store` gönderilmeli ve `site_giris` çerezi de önbellek kuralına eklenmeli.

3. **E-posta ile giriş bir günlüğüne kilitlenebilir.** (Ö0, K)
   - Kod kotası (`auth.ts:114-122`: günde 10, saatte 5) herkes için ortak. Yönetici e-postasını bilen biri kotayı doldurursa 24 saat boyunca e-postayla giriş yapılamaz.
   - Çözüm: kotayı tarayıcı ya da IP başına uygulamak, ortak sınırı yükseltmek ve sınıra ulaşılınca hareket kaydına yazmak.
   - Yayın günü yapılacak iş: telefon ve bilgisayar için en az iki passkey kaydetmek.

4. **Turnstile anahtarları üretimde zorunlu olmalı.** (Ö0, K)
   - İki anahtar da boşsa formlar yalnızca uyarı yazıp her gönderimi kabul ediyor (`security.ts:43-47`).
   - Çözüm: üretimde anahtar yoksa formlar kapanmalı ve Sistem → Entegrasyonlar'da kırmızı uyarı görünmeli. Ayrıca siteverify isteğine bir zaman aşımı eklenmeli (`security.ts:49`).

5. **Ziyaretçi gövde sınırı atlanabiliyor.** (Ö1, K)
   - 64 KB sınırı yalnızca `Content-Length` başlığına bakıyor (`middleware.ts:76-79`). Parçalı (chunked) gönderim bu denetimi atlayıp 30 MB'lık adaptör sınırına kadar belleğe okunur.
   - Çözüm: oturumsuz POST isteklerinde `Content-Length` zorunlu olmalı (yoksa 411).

### 2.2 İşletim güvencesi

6. **Düzgün kapanma.** (Ö0, K)
   - Kodda SIGTERM işleyicisi yok ve Dockerfile'da init süreci yok. Her yeniden dağıtımda yarıda kalan bülten gönderimi ya da yedek yüklemesi kesiliyor.
   - Çözüm: SIGTERM gelince zamanlayıcılar durdurulmalı, kuyruk bitirilmeli, `wal_checkpoint(TRUNCATE)` çalıştırılıp bağlantı kapatılmalı. Imaja `tini` eklenmeli.

7. **Yedeklerin gerçekten işe yaradığı kanıtlanmalı.** (Ö0, O)
   - Geri yükleme hiç denenmedi. Bir test yedeği açmalı, `PRAGMA integrity_check` çalıştırmalı ve satır sayılarını karşılaştırmalı.
   - Yedek alınamazsa ya da son yedek 26 saatten eskiyse e-posta gitmeli. SEO uyarıları zaten e-postayla gidiyor (`seo-report.ts`), aynı yol kullanılabilir.
   - Yedek bucket'ı uygulamanın kendi anahtarıyla silinebiliyor (`backup.ts:90-101`). R2'de bucket kilidi ve yaşam döngüsü kuralı kullanılmalı; eski yedekleri uygulama değil kural silmeli.
   - Görsellerin (R2) hiç yedeği yok ve silmeler kalıcı. Silinen görsel önce `trash/` önekine taşınmalı (30 günden uzun yaşam döngüsüyle). İsteğe bağlı olarak geceleri başka bir sağlayıcıya kopya alınabilir.
   - Göçlerden önce `VACUUM INTO` ile anlık yedek alınmalı.

8. **Sürekli entegrasyon (CI).** (Ö0, K)
   - Depoda CI yok; dağıtım test edilmeden çıkıyor.
   - Çözüm: GitHub Actions ile her push'ta `pnpm test`, `astro check` ve `pnpm test:e2e` çalıştırmak; Dokploy dağıtımını bu adıma bağlamak.
   - `tsconfig.json:8`'deki `baseUrl` TypeScript 6'da kullanımdan kalktı ve düz `tsc` bu yüzden duruyor; kaldırılmalı. `package.json`'a `"check": "astro check"` eklenmeli.

9. **Dışarıdan izleme.** (Ö0, K)
   - `/saglik` için bir uptime denetimi kurulmalı.
   - Sağlık denetimi şu an yalnızca `select 1` çalıştırıyor. Diske küçük bir yazma denemesi ve "son yedek ne zaman alındı" bilgisi eklenmeli.

### 2.3 Yayın günü kontrol listesi

- Deneme yazılarını ve kayıtları silin; gerçek içerikle başlayın. Ana sayfanın boş görünmemesi için en az 3 yazı ve her kategoride birkaç kayıt olsun.
- Cloudflare: önbellek kuralını (2. maddedeki ekle birlikte), Turnstile'ı, R2 alan adını, görsel dönüştürmeyi ve Email Service'i kurun.
- Eski siteden kalan adresler varsa bunları SEO → Yönlendirmeler'e 301 olarak girin.
- Search Console doğrulamasını yapın ve site haritasını gönderin.
- TMDB şartnamesi, sitede "bu ürün TMDB API'sini kullanır ancak TMDB tarafından onaylanmamıştır" notunu istiyor. Bugün yalnızca çıplak bir "TMDB" yazısı var (`MediaItem.astro:166`); not alt bilgiye ya da Gizlilik sayfasına eklenmeli.
- Dockerfile'da `chown -R node:node /app` yerine yalnızca `/data` sahiplenilmeli. Taban imaj sürümü sabitlenmeli ve `package.json`'a `packageManager` alanı eklenmeli.

---

## 3. Aşama 1: Bulunan hatalar (Ö0–Ö1)

Hepsi kodda doğrulandı.

| # | Hata | Nerede | Etkisi | Çözüm | Efor |
|---|---|---|---|---|---|
| 1 | Görsel temizliği bazı kullanımları görmüyor | `images.ts:127-150` | Sistem → "Kullanılmayan görselleri temizle" şunlardaki görselleri silebilir: bekleyen otomatik kayıtlar (`post_autosaves`), gönderilmiş bültenler (`newsletter_issues.body`), yazı şablonları (settings). Gönderilmiş e-postalardaki görseller kırılır. | Üç kaynak `usedImageIds`'e eklenmeli | K |
| 2 | Zamanlanmış yazı yayına girince IndexNow'a bildirilmiyor | `newsletter.ts:542,558` | Bildirim yalnızca "Abonelere duyur" açık yazılarda gidiyor; bu ayar varsayılan olarak kapalı | Yayına girme denetimi `posts.ts`'te bağımsız bir zamanlayıcıya taşınmalı | K |
| 3 | Görsel silme hatası başarılı kaydı hata gibi gösteriyor | `admin.ts:185,449,520,576`, `site.astro:80-83` | R2 anlık hata verirse kayıt yapılmış olduğu hâlde 500 dönüyor ve editör sonraki kayıtta sahte "çakışma" (409) gösteriyor | `releaseImage` hatası yakalanıp yalnızca günlüğe yazılmalı; artakalanları zaten temizlik süpürüyor | K |
| 4 | Ana sayfada özel bağlantılar görünmüyor | `Home.astro:105` | Bir tane sosyal hesap bile varsa Podcast ya da Mağaza gibi bağlantılar ana sayfaya hiç çıkmıyor. Mobilde ana sayfa link-in-bio olduğu için bu doğrudan amaca dokunuyor. `/baglantilar` mobil menüde de yok (`Base.astro:108`). | Diğer bağlantılar sosyal simgelerin altında `.row-link` satırları olarak gösterilmeli (stilleri zaten var) | K |
| 5 | Ana sayfa karolarında "Otomatik" seçimi çalışmıyor | `site.astro:124-125`, `Home.astro:67-68` | Yalnızca üçüncü karo seçilirse tek bir büyük karo çıkıyor | Üç yuva boşlarıyla birlikte saklanmalı; boş yuvalar otomatik dolmalı | K |
| 6 | Yıl karosu 404'e gidebilir | `Home.astro:51` | İçerik yokken karo bu yıla bağlanıyor ama o yılın özet sayfası 404 veriyor | `activeYears` boşsa karo gizlenmeli | K |
| 7 | Bülten iki kez gidebilir ya da hiç gitmeyebilir | `newsletter.ts:478-523, 556-566` | Gönderim ile "gönderildi" işareti arasında süreç kesilirse aynı kişiye ikinci kez gider. Yazı işaretlenip gönderim başlatılmadan çökerse duyuru hiç gitmez. | Gönderim satırları atomik olarak sahiplenilmeli (`UPDATE … RETURNING` ve kira süresi); işaretleme ve gönderim başlatma tek işlemde (transaction) yapılmalı | O |
| 8 | Uzun çeviri Cloudflare'in 100 saniye sınırına takılabilir | `yz.ts:16`, `ai.ts:35-48` | Uzun yazının çevirisi 524 hatasıyla bitebilir. İstemci iptal etse de istek sürüp ücretlendirilmeye devam ediyor. | Yanıt akış (stream) olarak gönderilmeli; `request.signal` `.stream()` çağrısına iletilmeli | O |
| 9 | 404 kaydı gün içinde sınırsız büyüyebilir | `redirects.ts:140-162` | 2000 satır sınırı günde bir uygulanıyor | `traffic.ts`'teki gibi günlük yeni satır sınırı konmalı | K |
| 10 | Bazı API'lerde hata yakalama eksik | `kayit.ts:55`, `sistem.ts:33-36`, `kategori.ts:31-35`, `gorsel.ts:12` | Bazı hatalar çıplak 500 dönüyor; `kayit.ts:13` silme hatasını "kaydedilemedi" diye bildiriyor | Aşama 5'teki ortak `handler()` ile birlikte çözülür | K |

---

## 4. Aşama 2: Sitenin amacını güçlendirmek (Ö1)

Ana sayfa bugün "yazdıklarım, izlediklerim, okuduklarım, dinlediklerim" diyor. Bir bio sitesinde ziyaretçinin ilk sorusu ise "bu kişi kim, ne yapıyor?". Bu aşama mevcut kavramlarla, yeni şema eklemeden ilerliyor.

1. **Projeler / İşler.** (Ö1, K)
   - Kod gerektirmeyen yol: review modülü kapalı bir "Projeler" kategorisi açmak. Kategori zaten başlık, kapak, not, dış bağlantı ve serbest ek bilgi satırlarını (Rol, Teknoloji, Yıl) taşıyor ve ana sayfa karosu olarak seçilebiliyor.
   - Gereken küçük ayar: review kapalı kategoride "N kayıt" (`Media.astro:87`) yerine kategoriye uygun sayaç ifadesi ve yıla göre gruplamanın isteğe bağlı olması.

2. **Serbest sayfalar.** (Ö1, O)
   - Bugün `pages` tablosu yalnızca `about` ve `privacy` anahtarlarıyla kullanılıyor.
   - Panelde "Sayfa ekle" (başlık, adres, Markdown) ile `/uses`, `/ozgecmis` gibi sayfalar açılabilir. Menüye ekleme Site → Görünüm'deki ek bağlantılarla zaten yapılabiliyor.

3. **Şu sıralar sayfasına yazılı giriş.** (Ö1, K)
   - `Now.astro` tamamen kayıtlardan oluşuyor. Bir /now sayfasının asıl amacı ise "şu an neye odaklanıyorum" sorusunu cevaplamak.
   - Tek bir Markdown alanı ve "son güncelleme" tarihi yeterli.

4. **Ana sayfa canlı görünsün.** (Ö1, K)
   - Kategori karoları son bitirileni gösteriyor (`content.ts:147`, varsayılan `done`).
   - Önce "şu sıralar" durumundaki kayıt gösterilmeli ("Şu sıralar okuyorum"), o yoksa son biten. Böylece `/simdi` sayfası da görünür hale gelir; bugün ona yalnızca alt bilgiden ve mobil menüden ulaşılıyor.

5. **Bülten arşivi.** (Ö1, O)
   - Gönderilen bültenler ve haftalık özetler sitede okunamıyor.
   - `/bulten` arşivi, abone olmayı düşünen ziyaretçiye ne alacağını gösterir ve aynı zamanda dizine girecek içerik üretir.

6. **Seriler sayfası.** (Ö2, K)
   - Seriler bugün yalnızca yazının içindeki kutuda görünüyor (`Post.astro:111`).
   - `/yazilar/seriler` dizini ve seri başına bir sayfa eklenebilir.

7. **Kategori başına RSS.** (Ö2, K)
   - Bugün tek bir `/kayitlar.xml` akışı var. Yalnızca kitapları takip etmek isteyen için `/<kategori>/rss.xml` eklenebilir.

8. **Aramaya listeler ve etiketler.** (Ö2, K)
   - `Search.astro:19` yalnızca yazılarda ve kayıtlarda arıyor.

9. **Webmention.** (Ö3, O)
   - `rel="me"` zaten var. Gelen webmention'lar mevcut onaylı yorum akışına düşürülebilir; dış betik gerekmez.
   - IndieWeb çevresine açılmak isteniyorsa yapılabilir.

---

## 5. Aşama 3: Erişilebilirlik, performans ve dil (Ö1–Ö2)

### 5.1 Erişilebilirlik

- **Bağlantı karolar.** Ana sayfa karolarının tamamı bağlantı (`Home.astro:110-118, 126-144, 169-183, 185-192`). Ekran okuyucuya başlık, özet, tarih ve etiketler tek uzun bağlantı adı olarak okunuyor. `Posts.astro:84`'teki `.card-link` kalıbı (yayılmış bağlantı) burada da kullanılmalı. (Ö1, K)
- **Yalnızca renkle anlatım.** Yıl karosundaki göstergede yalnızca renkli nokta ve sayı var (`Home.astro:178`); bu WCAG 1.4.1'e aykırı. Kısa, görünür bir etiket eklenmeli. (Ö1, K)
- **Hareket.** Bazı üzerine gelme hareketleri azaltılmış hareket tercihine bağlı değil: `global.css:647-648, 746-748, 836, 844`, `Home.astro:346-347, 369-370`, `Post.astro:302-303`. (Ö1, K)
- **Kontrast.** Not kutusu başlığı 4.17:1 (`global.css:826,830`) ve abonelik alanının yer tutucusu 4.35:1 (`Subscribe.astro:28,45`); ikisi de AA eşiğinin altında. (Ö1, K)
- **Küçükler:**
  - Kapaksız kartta başlık iki kez okunuyor (`MediaCard.astro:26`); yer tutucuya `aria-hidden` eklenmeli.
  - "Kopyalandı" bildirimi ekran okuyucuya duyurulmuyor (`fx.ts:134,162`); `aria-live` eklenmeli.

### 5.2 Performans

- **Görsel alan adına önceden bağlanma.** En büyük görseller (LCP) ayrı bir alan adından geliyor; `Base.astro`'ya `<link rel="preconnect">` eklenmeli. (Ö1, K)
- **Speculation rules.** Sayfalar arası görünüm geçişi zaten açık. Aynı sitedeki bağlantılar için orta düzeyde ön yükleme eklenirse gezinme anında olur. Sayaç betiği `document.prerendering` sırasında sayım yapmamalı, yoksa istatistik şişer. (Ö1, K)
- **Yedek font ölçüleri.** Geniş Mona Sans yüklenirken sayfa kayıyor. `size-adjust` ve `ascent-override` ayarlı yerel bir yedek `@font-face` bu kaymayı (CLS) giderir. (Ö2, K)
- **Ana sayfa sorguları.** Ana sayfa her açılışta bütün yazıları gövdeleriyle üç kez yüklüyor (`Home.astro:27`, `content.ts:172,181`). Sonuç istek başına bir kez hesaplanmalı. (Ö2, K)
- **Ayar okumaları.** `getSettings()` her çağrıda tüm ayarlar tablosunu, içindeki büyük JSON'larla birlikte okuyor; 48 yerden çağrılıyor. Yazınca boşalan bellek içi bir önbellek yeterli. (Ö2, K)
- **Türkçe harf alt kümesi.** Bu font dosyası yalnızca Türkçe sayfalarda önceden yükleniyor. Site adında ğ, ş, ı varsa İngilizce sayfalarda başlık titreyebilir. (Ö3, K)

### 5.3 Dil

- **Çoğul biçimler.** İngilizcede "1 entries", "1 posts" çıkıyor. `Media.astro:87,93`, `Posts.astro:62`, `Lists.astro:38`, `List.astro:33,47`, `Tags.astro:28`, `Stats.astro:67`, `SocialList.astro:23` ICU çoğul biçimine çevrilmeli; `searchCount` zaten bu biçimde. Panelden eklenecek, çoğul kuralı karmaşık diller için de gerekli. (Ö1, K)
- **Sağdan sola diller.** Yaklaşık 14 CSS özelliği fiziksel yön kullanıyor (left/right). Ancak sağdan sola bir dil eklenecekse gerekli. (Ö3, K)
- **Küçükler:** biçimlendirilmemiş sayılar (`Home.astro:87`, `Year.astro:49`), `Links.astro:19`'da sabit "Ahmet", yalnızca Türkçe 413/410 metinleri (`middleware.ts:78,104`).

---

## 6. Aşama 4: Panel iş akışları (Ö2)

Mevcut olanlar yeniden yapılmamalı: zamanlama, takvim, çöp kutusu, toplu işlemler, şablonlar, sürümler, j/k ile gezinme, ⌘K, geri alma bildirimleri, içe aktarma, paylaşım hedefi.

1. **Kayıtlar için geri alınabilir silme.** (Ö1, O)
   - Kayıtlar kalıcı siliniyor (`MediaEditor.tsx:514`, `admin.ts:513-577`) ama yazılan notları ve incelemeleri taşıyorlar.
   - Yazılardaki `deletedAt` ve "Geri al" bildirimi düzeni kayıtlara da uygulanmalı.
   - Daha yalın seçenek: silmeyi 10 saniye geciktirip geri alma bildirimi göstermek.

2. **Bülten, Hakkımda ve Gizlilik için editör.** (Ö2, O)
   - Bugün bu üçü düz metin kutusu (`bulten/[id].astro:98`, `site.astro:513,542`).
   - Bültende kaydedilmemiş değişiklik uyarısı yok, önizleme yalnızca son kaydı gösteriyor, görsel ve bağlantı ekleme yok.
   - `MarkdownPane`'i saran ince bir `MarkdownField` adacığı (SEO ve yapay zekâ kısımları olmadan) üçünü birden çözer.

3. **Bülteni ileri bir saate zamanlama.** (Ö2, K)
   - Gönderim alanına `sendAt` eklenmeli; `newsletterTick` haftalık özeti zaten zamanlıyor.

4. **Paylaşım hedefi daha akıllı olmalı.** (Ö2, K)
   - Tanınmayan her bağlantı film aramasına gidiyor (`share.ts:33`).
   - Medya olmayan bağlantı, gövdesinde o bağlantı bulunan bir fikir taslağı olarak açılmalı (`createIdea`).

5. **Dokunmatik ekranda takvim.** (Ö2, K)
   - Takvimdeki yeniden zamanlama yalnızca HTML5 sürükle-bırakla çalışıyor (`PostList.tsx:766-778`) ve bu telefonda işlemiyor.
   - "Tarihi değiştir" için bir tarih seçici eklenmeli.

6. **Ortak klavye ve değişiklik uyarısı.** (Ö2, K)
   - Kayıtlar kitaplığında klavyeyle gezinme yok; yazı listesindeki kod bir `useListKeys` kancasına çıkarılıp orada da kullanılmalı.
   - Kaydedilmemiş değişiklik uyarısı yalnızca `site.astro`'da var; bütün formları kapsayan genel bir uyarı eklenmeli.

7. **Yapay zekâ.** (Ö2, K–O)
   - **Mevcut:** Opus 5.5 ile çeviri, öneri ve yeniden yazma. Uygulama sağlam: yapılandırılmış çıktı, açık efor düzeyi, hata eşleme.
   - **Modül olarak açılıp kapatılabilsin.** Bugün yalnızca ortam değişkenine bağlı. Modüller'e eklenmeli ve Sistem → Entegrasyonlar'da "Dene" düğmesi olmalı.
   - **Alt metin üretimi.** Görsel penceresinde ve SEO → Toplu düzenleme → Görseller'de "eksikleri doldur" olarak sunulabilir. Site taraması eksik alt metni zaten raporluyor.
   - **Kayıt notu çevirisi.** Altyapı (`translateDraft`) hazır. Notu tek dilde olan kaydın diğer dildeki sayfası dizine girmediği için çeviri, dizine girecek sayfa sayısını artırır.
   - **Önerilmeyen:** yorumların yapay zekâyla denetlenmesi. Ziyaretçi verisini üçüncü tarafa gönderir, KVKK metninin değişmesini gerektirir ve Turnstile ile kelime süzgeci zaten yeterli.

---

## 7. Aşama 5: Kod sağlığı (Ö2, sürekli)

Bunlar hata ve tutarsızlıkların tekrar etmesini önler. Mekanik ve düşük riskli işler.

1. **Panel için ortak `api()` yardımcısı.** (O)
   - 27 yerde `res.json().catch(() => ({}))`, 32 yerde aynı JSON başlıkları tekrarlanıyor.
   - `MediaEditor.tsx:114` 5xx HTML sayfasında "Unexpected token '<'" gösteriyor. Ağ hatalarında da tarayıcının İngilizce metni çıkıyor ("Load failed", örneğin `Inbox.tsx:158`).
   - `components/admin/api.ts` bu hataları Türkçe iletiye çevirmeli ve 401'i oturum iletisine eşlemeli.

2. **Sunucuda tek hata sınıfı ve `handler()` sarmalayıcı.** (O)
   - 12 ayrı kullanıcı hatası sınıfı var (FormError, CategoryError…), her rotada elle 400'e çevriliyor. 6 kopya `idOf`, 19 kopya `request.json().catch` bulunuyor.
   - Önerilen yapı: tek bir `UserError(msg, status)` ve `lib/server/http.ts`'te bir `handler()`. Bir şema kitaplığı eklemeye gerek yok.

3. **`admin.ts`'i bölmek.** (K)
   - 750 satırlık dosyada yazılar, kayıtlar, sayfalar, bağlantılar ve sürümler bir arada.
   - Yazıyla ilgili kısımlar `posts.ts`'e taşınmalı; geri kalanı `records.ts`, `pages.ts` ve `errors.ts` olarak ayrılmalı.

4. **`PostEditor.tsx` (1250 satır, 38 `useState`).** (O)
   - Kaydetme, birleştirme ve otomatik kayıt mantığı bir `usePostPersistence` kancasına alınmalı.
   - Anlık görüntü birleştirme (yaklaşık 316-337. satırlar) saf bir işleve çevrilip `editor.test.ts`'te test edilmeli.
   - Takvim (`PostList.tsx:741-871`) ayrı bir dosyaya taşınmalı.

5. **Tek bildirim düzeni.** (K)
   - Bugün 13 ayrı `<Toaster>`, 3 ayrı sessionStorage anahtarı ve `?kaydedildi` şeritleri var.
   - `Admin.astro`'da tek Toaster ve bir `flash(text, undo?)` yardımcısı yeterli.

6. **Eksik testler.** (O–B)
   - Giriş: kod iste/doğrula, passkey, oturum süresi.
   - Abonelik: abone ol, onayla, ayrıl, tek tıkla çıkış (RFC 8058).
   - Dil yönlendirmesi: `resolveLocalePath` ve `/en` yeniden yazmaları.
   - Yedeğin geri yüklenmesi.
   - Parolalı sitede önbellek başlıkları.
   - Yazı gövdesinde XSS.

7. **Her API'de ayrıca yetki denetimi.** (K)
   - 31 yönetim API'si yalnızca middleware'deki önek denetimine dayanıyor.
   - Derinlemesine savunma için her birinin başına `requireAdmin()` eklenmeli.

---

## 8. Aşama 6: Güvenlik sertleştirme ve veri saklama (Ö2)

- **CSP'den `unsafe-inline`'ı kaldırmak.** (O) Astro 7'nin hash tabanlı `security.csp` ayarına geçilmeli. Bugünkü XSS yüzeyi küçük (yorumlar kaçışlanıyor, Markdown temizleniyor) ama CSP şu an bu konuda koruma sağlamıyor.
- **Passkey sınaması sunucuda ve tek kullanımlık olmalı.** (K) Bugün imzalı çerezle durumsuz çalışıyor (`auth.ts:162-170`). Eşitlenen passkey'lerde sayaç hep 0 olduğundan 5 dakika içinde yeniden oynatılabilir.
- **Abone belirteçleri.** (K) Düz metin saklanıyor ve hiç yenilenmiyor (`newsletter.ts:102,108`). `/api/eb/:id` sıralı kimlik kullandığı için tıklama sayıları şişirilebilir.
- **İç ağ denetimi.** (K) `isPrivateAddress` (`seo-rules.ts:84-96`) onaltılık IPv4-eşlemeli adresleri, `64:ff9b::/96` ve `198.18/15` aralıklarını kaçırıyor. Adresler yönetici tarafından girildiği için risk düşük.
- **Veri saklama.** (K)
  - Yorumcu e-postaları, IP özetleri, mesajlar, spam ve `newsletter_deliveries` süresiz tutuluyor.
  - KVKK metniyle uyumlu bir süre belirlenmeli (örneğin spam 30 gün, teslim kayıtları 1 yıl).
  - Görüntüleme, tıklama ve hareket kaydı için saklama süresi zaten var.
- **Günlük kaydı.** (Ö3, K)
  - Bugün düz `console.*` kullanılıyor.
  - Yakalanmamış hatalar (`unhandledRejection`) günlüğe yazılmalı. Ağır bir hata izleme hizmeti yerine, aynı hata tekrarlanınca yöneticiye günlük özet e-postası yeterli.

---

## 9. Bilerek önerilmeyenler

Sade yapı tercihine göre şunlar bu yol haritasının dışında bırakıldı:

- **Çok kullanıcı, roller ya da yazar sistemi.** Tek kişilik bir site.
- **Postgres'e geçiş.** SQLite ve WAL bu ölçek için doğru seçim. Göç sistemi ve yedekleme zaten bunun üzerine kurulu.
- **Ziyaretçi sitesine React ya da ağır istemci kodu.** 3 KB'lık JS bütçesi korunmalı.
- **Yorumlarda yapay zekâ denetimi, sohbet botu ya da "yazıya sor".** Gizlilik yükü getirir ve amaca katkısı düşüktür.
- **Ayrıntılı proje, CV ya da portföy şeması.** Mevcut kategori ve serbest sayfa kavramlarıyla yapılabiliyor.

---

## 10. Önerilen sıra

| Dönem | Kapsam |
|---|---|
| 1. hafta | Aşama 0'ın tamamı ve Aşama 1'in 1–6. maddeleri. Yayına çıkış. |
| 2. hafta | Aşama 1'in kalan maddeleri (bülten güvenilirliği, akışlı çeviri). Aşama 2'nin 1–4. maddeleri (projeler, serbest sayfalar, /now girişi, canlı ana sayfa). |
| 3.–4. hafta | Aşama 3'ün Ö1 maddeleri (erişilebilirlik, preconnect, speculation rules, çoğul biçimler). Kayıtlar için geri alınabilir silme. Bülten arşivi. |
| Sonrası | Aşama 4 ve 5 ihtiyaç duyuldukça. Aşama 6 ayda bir küçük parçalar halinde. |

Yayından sonra yol haritasını gerçek veriyle yeniden önceliklendirmek gerekir. İzlenecek ölçüler:

- Search Console'daki gösterim ve tıklamalar,
- abone sayısı ve onay oranı,
- en çok tıklanan bağlantılar,
- gerçek kullanıcı hızı (LCP, CLS).
