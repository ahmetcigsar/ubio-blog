# ahmet.bio

[English](README.md)

Kişisel site: yazılar, panelden yönetilen kategoriler (izlediklerim, okuduklarım, dinlediklerim…), hakkımda, iletişim ve bağlantılar. Türkçe kökte (`/yazilar`), diğer diller kendi kodlarıyla (`/en/posts`, `/de/…`). Yönetim paneli `/yonetim` adresindedir.

- **Astro 7** (sunucu tarafı, Node adaptörü), **SQLite + Drizzle**
- Görseller varsayılan olarak **sunucudaki diskte** durur, AVIF/WebP boyutları sunucuda üretilir; istenirse S3 uyumlu bir depo (Cloudflare R2 ve benzerleri) ve Cloudflare görsel dönüştürmesi seçilir
- Giriş: **passkey** ya da e-postaya gönderilen 8 haneli **tek kullanımlık kod** (tek kullanıcı); e-posta ayarlı değilken ilk giriş sunucu günlüğündeki kurulum bağlantısıyla
- E-posta: **genel SMTP** (Cloudflare Email Service hazır ayar olarak)
- Yorumlar üyeliksiz; onaydan sonra yayımlanır; bot koruması gizli alan ve hız sınırı ya da Turnstile
- Cloudflare zorunlu değildir: depolama, görsel boyutları, e-posta ve bot koruması **Sistem → Entegrasyonlar**'dan ya da ortam değişkenleriyle seçilir (aşağıda "Altyapı seçenekleri")

## Özellikler

- **Diller:** Türkçe varsayılan dildir; İngilizce hazır gelir, başka diller Panel → Diller'den eklenir. Arayüz metinleri ICU MessageFormat biçimindedir: Türkçe ve İngilizce `src/locales/<kod>.json` dosyalarında, panelden eklenen dillerin çevirileri (ve dosyadaki metinlerin panelde değiştirilenleri) veritabanında. Adres sözcükleri de çevrilebilir metinlerdir (`routes.posts` → `/de/beitraege`). Yeni dil kapalı eklenir; çeviriler hazırlanınca açılır. Bir dilde çevrilmemiş metin ya da içerik sırasıyla İngilizceye ve Türkçeye düşer. İçerikte varsayılan dilin metni tablonun kendi sütunundadır, diğer diller `i18n` JSON alanında (`{ "en": { "title": "…" } }`); yazılar ve sabit sayfalar dil başına ayrı satırdır. Diğer dillerin adresleri middleware'de sayfanın Türkçe dosya yoluna yeniden yazılır, sayfa dili `Astro.locals.locale`'den okur. Astro'nun yerleşik `i18n` ayarı dil listesini derleme anında sabitlediğinden kullanılmaz.
- **Saat dilimi:** Panel → Site → Kimlik'ten seçilir (seçilmemişken `Europe/Istanbul`). Günlük sayaçlar, yıl özeti, zamanlanmış yazılar, bülten saatleri ve paneldeki tarih alanları bu dilime göre çalışır; yardımcılar `src/lib/time.ts`'tedir.
- **Kategoriler:** İzlediklerim, Okuduklarım gibi bölümler Panel → Kategoriler'den yönetilir. Bir kategori başlık ve adresten (her dil için) oluşur; ikisi de sonradan değiştirilebilir, eski adres ve içindeki kayıt sayfaları yenisine 301 ile gider. **Review modülü** açık kategorilerde kayıtlar puan, durum, tekrar sayısı, favori, yıl ve adı kategoriye göre değişen bir "kim" alanı (Yönetmen, Yazar…) taşır ve istatistiklere girer; kapalıyken kayıt başlık, kapak, not ve bağlantıdan ibarettir. Kategoriye otomatik doldurma kaynağı (TMDB, Open Library, Spotify/YouTube) bağlanabilir. Her kayda serbest "ek bilgi" satırları (Platform: PC gibi) eklenebilir.
- **Modüller:** sitenin isteğe bağlı özellikleri Panel → Modüller'de listelenir; her modül pasifleştirilebilir ve kendi ayarları vardır. Tanımlar `src/lib/modules.ts`'te, durum ve ayarlar `settings` tablosunda `module:<anahtar>` altında tutulur. İlk modül **Review**: pasifken puan, durum, favori ve "kim" alanları panelde ve sitede gizlenir, Şu sıralar ve İstatistik sayfaları 404 verir; kayıtlı bilgiler silinmez. Ayarlarından puanlar ve favoriler sitede ayrı ayrı gizlenebilir (panelde görünmeye devam eder).
- **SEO modülü:** Panel → SEO sitenin bütün arama motoru ayarlarını toplar (Rank Math benzeri): genel bakış (site SEO puanı, denetimler, yazıların puanları), başlık şablonları (`%title% %sep% %site%`, kayıtlarda `%category%`, `%creator%`, `%year%`) ve ana sayfa başlığı/açıklaması, tür bazında noindex kuralları, `max-image-preview`/`max-snippet`, robots.txt (yapay zekâ tarayıcılarını engelleme, ek satırlar), site haritasına girecek bölümler, dış bağlantılarda nofollow/yeni sekme, schema.org kimliği (kişi ya da kuruluş) ve yazı türü, X hesabı, Google/Bing/Yandex/Pinterest/Baidu doğrulama kodları, IndexNow (elle bildirim dahil), elle yönlendirmeler (301/302/307/410, kullanım sayısıyla) ve 404 izleyici. Yazı düzenleyicisinde yazı başına "Arama motorlarında gösterme" ve canonical adres, iç bağlantı önerileri ve (Search Console bağlıysa) yazıyı getiren aramalar vardır; kayıt ve liste düzenleyicilerinde dile göre arama başlığı, açıklama ve noindex. SEO sayfasında ayrıca yazıların SEO alanlarını tek tabloda düzenleme, site taraması (kırık ve yönlendirilen iç bağlantılar, kopya başlık/açıklama, iç bağlantı almayan yazılar, alt metni olmayan görseller, canonical çelişkileri), günlük puan geçmişi, `/eski/*` biçiminde önek yönlendirmeleri ve 404 izleyicide yok sayma kalıpları (açık taramaları ve betik isteklerini kaydetmez) bulunur. Site haritası yazı kapaklarını ve kayıt afişlerini `image:image` olarak taşır; IndexNow kayıt, liste ve kategori değişikliklerini ve silmeleri de bildirir. Search Console için sunucuda `GSC_SERVICE_ACCOUNT` (servis hesabı JSON'u) tanımlanır; veri 12 saatte bir `search_queries` tablosuna çekilir. Search Console bölümünde ayrıca odak kelimelerin sıra takibi, değer kaybeden sayfalar, kelime çakışması, odak kelime uyumsuzluğu ve Google'ın URL denetimiyle dizin durumu vardır (günde 100 adres). Yazı başına paylaşım başlığı, açıklaması ve görseli (og:) ayrı girilebilir. Toplu düzenleme yazıların yanında kayıtları, listeleri ve görsellerin alt metnini de kapsar. Site taraması haftada bir kendiliğinden çalışır, sayfaları sunucunun iç adresinden ister (`INTERNAL_URL`, varsayılan `http://127.0.0.1:$PORT`); yönlendirilen iç bağlantılar tek tıkla yazılarda yeni adrese çevrilir. İstenirse yöneticiye haftalık SEO raporu ve önemli sorunlarda uyarı e-postası gider. SEO sayfasının bölümleri `src/components/admin/seo/` altındadır. Kategori sayfaları ve sabit sayfalar (Yazılar, Etiketler, Listeler, Hakkımda, İletişim…) için özel arama başlığı, açıklama ve noindex Toplu düzenleme → Sayfalar'dadır; kayıt ve liste düzenleyicilerinde arama sonucu önizlemesi vardır. Site taraması Hakkımda sayfasını ve liste açıklamalarını da kapsar, dış bağlantıları (ölmüş ya da iki taramada üst üste ulaşılamayan) ve sayfaların JSON-LD'sini (zorunlu alanlar, puan aralığı) denetler. Yazıların JSON-LD'si bağlantı verdikleri kayıtları `mentions` olarak taşır. Search Console bölümünde beklenen tıklanma oranına göre fırsatlar ve başlığı zayıf sayfalar, arama başlığı/açıklaması değişikliklerinin önce/sonra etkisi (`seo_changes`) bulunur; Türkçe harfler (İ/I/ı/i) sorgu eşleşmesinde aynı sayılır. Sayfa hızı haftada bir Google PageSpeed ile ölçülür (`PAGESPEED_API_KEY` isteğe bağlı). Özet sayfasında SEO kutucuğu ve tarama/dizin sorunları görünür. Uzun işler (site taraması, Search Console eşitlemesi, dizin denetimi, sayfa hızı) arka planda çalışır: panel isteği hemen döner, sayfa iş bitene kadar `/api/yonetim/seo-is`'i sorar (Cloudflare'in 100 saniyelik sınırına takılmasın diye); aynı iş aynı anda bir kez çalışır. Dış bağlantı denetimi iç ağ adreslerine (özel IP'ler, localhost, 169.254.169.254) ve onlara giden yönlendirmelere istek atmaz. Tarama, ikinci bir dil açıkken dil karşılıklarının (hreflang) açıldığını ve iki yönlü olduğunu da denetler. Search Console bölümünde ve haftalık raporda yeni görünen aramalar vardır. Modül pasifken kayıt, liste, kategori ve sabit sayfa SEO alanları uygulanmaz. Testler: `pnpm test` (saf kurallar ve geçici veritabanı) ve `pnpm test:e2e` (site derlenir, geçici veritabanıyla gerçek sunucu açılır; ziyaretçi sayfaları — robots meta, canonical, site haritası, yönlendirmeler, 404 izleyici — ve oturumla yönetim akışları — SEO bölümleri, toplu düzenleme, yönlendirme formu, arka plan taraması, bağlantı çevirme — denenir). Ayarlar `settings` tablosunda `seo` anahtarındadır; modül pasifken site varsayılanlarla çalışır, doğrulama kodları ve yönlendirmeler etkin kalır.
- **Kayıt sayfaları:** her kaydın kendi adresi var (`/izlediklerim/yedinci-muhur-1957`); review kategorilerinde puan ve not varsa arama motorlarına inceleme (schema.org Review) olarak bildirilir.
- **Yıl özeti:** `/ozet/2026` (`/en/year/2026`): o yılın yazıları, kayıtları ve en beğenilenleri.
- **Paylaşım kartları:** her sayfa için `/og/<sayfa>.png` adresinde 1200×630 görsel üretilir (Satori + resvg). Kapağı olan yazıda kart kapağın üzerine, başlıkla birlikte çizilir; böylece her ağda aynı oranda görünür. Fontları `fonts/` klasöründedir.
- **SEO:** `/sitemap.xml` (hreflang'li; bölüm sayfaları içlerindeki en yeni içeriğin tarihini `lastmod` olarak taşır), `/robots.txt`, JSON-LD (Person, WebSite, BlogPosting, Review), `x-default`, `max-image-preview:large`, yazılarda `article:author` ve `article:tag`. Bağlantılarda X hesabı varsa `twitter:site` olarak yazılır. Metni yalnızca tek dilde olan Hakkımda sayfasının diğer dildeki kopyası asıl adres olarak onu gösterir.
- **Dışarıdan aktarma:** Panel → Kayıtlar → "Letterboxd / Goodreads'ten aktar". Afiş, kapak ve yönetmen arka planda tamamlanır.
- **Telefondan paylaşarak ekleme:** panel Android'de ana ekrana eklenince paylaşım menüsünde görünür (`/manifest.webmanifest`, `share_target`). iPhone için Kestirmeler tarifi aktarma sayfasındadır.
- **Takipçi sayıları:** YouTube, Bluesky, GitHub ve Spotify sanatçı hesapları günde bir kez kendiliğinden güncellenir; diğerleri elle girilir.
- **Yorum bildirimi:** yorumcu isterse yorumu onaylanınca e-postayla haber alır.
- **Gizlilik (KVKK) sayfası:** `/gizlilik`; taslak site ayarlarından üretilir, Panel → Site'den düzenlenir.
- **Güvenlik başlıkları** (CSP, HSTS, nosniff…) üretimde middleware'de eklenir. Turnstile ve Cloudflare Web Analytics dışında dış betik çalışmaz.
- **Kullanılmayan görseller** Panel → Sistem'den temizlenir.
- **Arama:** `/ara` (`/en/search`); yazılar ve kayıtlar, Türkçe harf ve büyük-küçük farkı gözetmeden. Betik gerektirmez.
- **Etiket sayfaları:** `/yazilar/etiket/sinema`; en az iki yazısı olan etiketler dizine girer. Eski `?etiket=` adresleri 301 ile buraya gider. Bütün etiketler `/yazilar/etiketler` (`/en/posts/tags`) sayfasındadır; her etiketin kendi RSS akışı vardır (`/yazilar/etiket/sinema/rss.xml`).
- **Adres değişikliği:** yayımlanmış bir yazının adresi değişirse eski adres 301 ile yenisine yönlendirilir (`redirects` tablosu).
- **Sayfalama:** yazılar 12, kayıtlar 60'ar (`?sayfa=2`, `?page=2`).
- **Yazı sayfası:** içindekiler (okunan bölüm işaretlenir), başlık bağlantıları, kod renklendirme (Shiki) ve kod kopyalama düğmesi, dipnotlar (`metin[^1]` ve ayrı satırda `[^1]: açıklama`), görsele tıklayınca büyütme, paylaş / bağlantıyı kopyala, etikete göre ilgili yazılar, yanıtlı yorumlar.
- **Kayıtlar:** durum (bitti, şu sıralar, listemde), İngilizce başlık, tekrar sayısı; TMDB'den tür, süre ve özet. Notu tek dilde olan kaydın diğer dildeki sayfasının canonical'ı asıl dile gider; notu olmayan kayıt (yalnızca puanı olsa bile) dizine girmez.
- **Şu sıralar** (`/simdi`), **İstatistik** (`/istatistik`) ve **Listeler** (`/listeler`; Panel → Listeler).
- **E-posta aboneliği:** çift onaylı ve Turnstile korumalı; onay ve çıkış e-postadaki bağlantı açıldıktan sonra bir düğmeyle tamamlanır. Yeni yazı, son kayıttan 10–15 dakika sonra onaylı abonelere bir kez duyurulur (bu sürede düzeltilebilir ya da taslağa alınabilir); her e-postada çıkış bağlantısı vardır (Panel → Aboneler, Site → Tercihler).
- **Sayaçlar:** sayfa görüntüleme ve bağlantı tıklaması çerezsiz ve kişisel veri saklamadan sayılır (yalnızca adres + gün). Özet sayfasında görünür.
- **Tema:** ziyaretçi sistem / açık / koyu arasında seçebilir; seçim yalnızca kendi tarayıcısında saklanır.
- **RSS:** yazılar tam metin (`/rss.xml`), kayıtlar ayrı akış (`/kayitlar.xml`, `/en/log.xml`).
- **Dışa aktarma:** Panel → Sistem → "İçeriği indir": yazılar Markdown, kayıtlar JSON ve CSV olarak tek zip.
- **Taslak önizleme bağlantısı:** düzenleyicideki "Önizleme bağlantısı" ile taslak, giriş gerektirmeyen gizli bir adresten okutulur (`?onizleme=<belirteç>`); bağlantı kapatılınca çalışmaz, sayfa dizine girmez ve önbelleğe alınmaz.
- **Yazı başına duyuru:** "Abonelere duyur" anahtarı kapalıysa o yazı için e-posta gitmez. "Taslak kopyasını oluştur" yazıyı kapaksız bir taslak olarak çoğaltır; etiket alanı sitedeki etiketleri önerir.
- **Görsel kütüphanesi:** düzenleyicide "Kütüphane" ile daha önce yüklenmiş bir görsel yazıya ya da kapağa yeniden yüklenmeden eklenir. Bir görsel birden çok yerde kullanılabildiği için kapak değişince ya da yazı silinince, başka yerde kullanılan görsel silinmez.
- **Duyuru e-postası:** HTML ve düz metin birlikte gider. Düzenleyicideki "E-postayı önizle" e-postayı tarayıcıda gösterir, "Bana deneme gönder" yalnızca yönetici adresine yollar; Panel → Aboneler'de son duyurular ve kaç aboneye gittiği görünür.
- **İstenmeyen yorumlar:** Site → Tercihler'de girilen kelimelerden birini ya da ikiden fazla bağlantı içeren yorum onaya düşmeden spam olarak kaydedilir. Gelen kutusunda bir yorumun kaynağı engellenebilir (IP'nin kendisi değil özeti saklanır) ve Spam süzgeci topluca boşaltılabilir.
- **İstatistik:** panel özetinde 7 gün, 30 gün, 90 gün ve 1 yıllık görünüm (1 yılda çubuklar haftalıktır); yazı listesinde yazı başına son 30 günün görüntülemesi.
- **Yedek listesi:** Panel → Sistem'de yedekler listelenir ve indirilir; her indirme hareket kaydına yazılır. Geri yükleme elle yapılır (aşağıdaki "Yedek" bölümü).
- **Bağlantı gizleme:** bağlantı silinmeden sitede gizlenebilir; sırası ve tıklama sayıları korunur.
- **Paylaşım:** yazı, kayıt ve liste sayfalarında X, Bluesky, WhatsApp ve LinkedIn bağlantıları (betik gerektirmez), sistem paylaşım menüsü ve bağlantı kopyalama.
- **Sürüm geçmişi:** yazı metninin eski hâlleri (dil başına son 30) düzenleyiciden geri yüklenebilir.
- **Serbest sayfalar:** Panel → Sayfalar'dan başlık + Markdown sayfaları açılır (`/kullandiklarim`, `/en/kullandiklarim`). Adres bütün dillerde aynıdır; kategori ve sitenin kendi adresleriyle çakışamaz; değişirse eski adres 301 ile yenisine gider. Site haritasına ve paylaşım kartlarına girer. Menüye eklemek için Site → Görünüm → Ek bağlantılar kullanılır. Aynı sayfada **Şu sıralar** sayfasının başına yazılan serbest metin ("şu an neye odaklanıyorum") düzenlenir.
- **Projeler / işler:** review modülü kapalı bir kategori ("Projeler") açmak yeterli: kayıt başlık, kapak, not, bağlantı ve serbest ek bilgi satırlarını (Rol, Teknoloji) taşır, ana sayfa karosu olarak seçilebilir.
- **Ana sayfa:** kategori karoları önce şu sıralar okunan/izlenen/dinlenen kaydı gösterir, yoksa son biteni. Elle eklenen bağlantılar (podcast, mağaza…) dar ekranda sosyal simgelerin altında listelenir. Karolar bütünüyle tıklanır ama ekran okuyucuya yalnızca başlık bağlantı olarak okunur.
- **Seriler:** aynı "Seri" adını taşıyan yazılar `/yazilar/seriler` (`/en/posts/series`) sayfasında toplanır; yazıdaki seri kutusu oraya bağlanır.
- **Kategori akışları:** her kategorinin kendi RSS akışı vardır (`/izlediklerim/rss.xml`).
- **Bülten arşivi:** E-bülten modülünde "Gönderilen bültenleri sitede yayımla" açıksa panelden yazılıp gönderilen bültenler `/bulten` (`/en/newsletter`) adresinde okunur. Bülten taslağı ileri bir saate zamanlanabilir.
- **Webmention (isteğe bağlı modül):** başka bir site yazınıza bağlantı verip bildirirse bahsetme onaya düşer; onaylanınca yorumların arasında kaynağına bağlantıyla görünür. Kaynak sayfa iç ağa istek atılmadan (DNS yeniden bağlama dahil) okunur.
- **Yapay zekâ modülü:** Modüller'den kapatılabilir. Yazı düzenleyicisindeki çeviri, özet, SEO önerisi ve yeniden yazmanın yanında görsel penceresinde alt metin önerisi, SEO → Toplu düzenleme → Görseller'de "boş alt metinleri öner" ve kayıt notunu diğer dile çevirme vardır. Uzun istekler satır satır akar (Cloudflare'in 100 saniye sınırına takılmaz); pencere kapanınca istek de iptal edilir. Sağlayıcı Claude, ChatGPT (OpenAI) ya da Gemini olabilir (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`; en az biri). Modül ayarlarından seçilir, "Otomatik"te anahtarı tanımlı ilk sağlayıcı kullanılır; seçilen sağlayıcı geçici olarak yanıt vermezse istek sıradakine gider. Sistem → Entegrasyonlar'daki deneme her sağlayıcıyı ayrı ayrı sınar. Sağlayıcılar `src/lib/server/ai-providers.ts`'tedir; model adları `*_MODEL` değişkenleriyle değiştirilebilir.
- **Kayıt çöp kutusu:** silinen kayıt 30 gün Kayıtlar → Silinenler'de durur, aynı adres ve liste yerleriyle geri alınabilir; silme bildirimindeki "Geri al" da çalışır.
- **Panel:** takvimde yazının tarihi dokunmatik ekranda takvim simgesinden de değiştirilir; Kayıtlar kitaplığında j/k/x/↵ ile gezinilir; Hakkımda, Gizlilik, serbest sayfa ve bülten metinleri yazı düzenleyicisinin Markdown alanını (görsel yükleme, kütüphane, "/" menüsü) kullanır; kaydedilmemiş değişiklikte sayfadan çıkarken uyarılır. Telefondan paylaşılan, film/kitap/müzik olmayan bağlantı yazı fikri (taslak) olarak açılır.

## Yerelde çalıştırma

```bash
pnpm install
```

```bash
pnpm dev
```

`.env` içinde en az `ADMIN_EMAIL` olmalı. Yerelde R2 ve e-posta ayarı yoksa görseller `data/dev-media` klasörüne yazılır ve giriş kodu sunucu günlüğüne basılır (`pnpm astro dev logs`). Bu kolaylıklar yalnızca geliştirme modunda açıktır.

Şemayı değiştirdikten sonra göç dosyası üretin; göçler sunucu açılırken kendiliğinden uygulanır:

```bash
pnpm drizzle-kit generate
```

## Altyapı seçenekleri

Site hiçbir dış hesap olmadan çalışır; her parçanın bir varsayılanı ve isteğe bağlı bir seçeneği vardır.

| Parça | Varsayılan | Seçenek |
|---|---|---|
| Görsel depolama | Sunucudaki disk (`MEDIA_DIR`, yoksa veritabanının yanındaki `media`; `/media/...` adresinden sunulur) | S3 uyumlu depo: R2, Backblaze, MinIO, AWS |
| Görsel boyutları | Sunucuda (`sharp`) | Cloudflare görsel dönüştürme (yalnızca S3 depoda) |
| E-posta | Yok (ayarlanana kadar e-posta gitmez) | Genel SMTP; Cloudflare Email Service hazır ayarı |
| Bot koruması | Seçilene kadar üretimde formlar kapalı | Gizli alan + hız sınırı ya da Turnstile |

- **Nereden ayarlanır:** Panel → Sistem → Entegrasyonlar'da ilgili satır açılır. Aynı ayar ortam değişkeniyle tanımlıysa (`S3_*`, `SMTP_*`, `TURNSTILE_*`; bkz. `.env.example`) o geçerlidir ve paneldeki alan kilitli görünür. Ayar değişikliği kimliğin yeniden doğrulanmasını ister.
- **Anahtarlar:** panelden girilen gizli anahtarlar veritabanında `APP_SECRET`'ten türetilen anahtarla şifreli durur ve forma geri yazılmaz. `APP_SECRET` değişirse bu anahtarlar yeniden girilmelidir.
- **Depo değiştirmek:** panelden yeni depo seçilince bütün görseller arka planda yenisine kopyalanır; kopyalama bitene kadar site eski depodan sunulur. Eski depodaki dosyalar silinmez. Depo ortam değişkeniyle değiştirilirse dosyalar kendiliğinden taşınmaz.
- **Silinen görseller:** yerel diskte `media/trash/` altına taşınır ve 45 gün sonra kalıcı silinir; S3'te aynı önek için yaşam döngüsü kuralı kurulur (aşağıda).
- **Yedek:** veritabanı yedeği yalnızca ortam değişkenleriyle tanımlanan ayrı bir S3 bucket'ına alınır (`S3_BACKUP_BUCKET`). Yerel diskteki görsellerin yedeği için `/data` biriminin kendisi yedeklenmelidir.
- **İlk giriş:** hiç passkey yokken ve e-posta ayarlı değilken sunucu açılışta günlüğe 60 dakika geçerli, tek kullanımlık bir kurulum bağlantısı yazar. Girdikten sonra Güvenlik sayfasından passkey ekleyin.
- **Önceki kurulumlar:** `R2_*` ve `CF_EMAIL_API_TOKEN` adları okunmaya devam eder; `R2_ACCOUNT_ID` tanımlı bir kurulumda görsel boyutları, başka seçim yapılmadıkça Cloudflare ile üretilir.

## Cloudflare hazırlığı (isteğe bağlı)

Aşağıdaki adımlar yalnızca ilgili Cloudflare hizmetini kullanacaksanız gerekir.


1. **R2:** Bir bucket açın, `media.ahmet.bio` gibi bir özel alan adı bağlayın. R2 API belirteci (Object Read & Write) oluşturun.
2. **Görsel dönüştürme:** Images > Transformations bölümünde `ahmet.bio` zone'u için dönüştürmeyi açın.
3. **Email Service:** Email Sending bölümünde alan adını ekleyin, "Email Sending: Edit" yetkili bir API belirteci oluşturun.
4. **Turnstile:** Bir widget oluşturup site ve gizli anahtarı alın.

5. **Sayfa önbelleği (isteğe bağlı, önerilir):** ziyaretçi sayfaları `Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=86400` başlığıyla gelir (site bakımdayken ya da parolalıyken `private, no-store`). Cloudflare HTML'i kendiliğinden önbelleğe almaz; Caching → Cache Rules'ta şu kuralı ekleyin:
   - Koşul: alan adı `ahmet.bio`, adres `/yonetim` ve `/api/` ile **başlamıyor**, `panel_oturum` ve `site_giris` çerezleri **yok**.
   - Eylem: "Eligible for cache", Edge TTL "Use cache-control header if present".
   Böylece sayfalar uçta 5 dakika saklanır; yeni yazı ya da onaylanan yorum en geç 5 dakikada görünür. Kural eklenmezse site eskisi gibi çalışır.

6. **Sunucuya yalnızca Cloudflare erişsin:** uygulama ziyaretçinin IP'sini `cf-connecting-ip` başlığından yalnızca istek gerçekten Cloudflare'den geldiyse okur (bkz. `src/lib/server/client-ip.ts`), ama sunucunun IP'si doğrudan erişilebilir kalırsa saldırgan Cloudflare'i atlayabilir. Cloudflare Tunnel kullanın ya da Traefik'te Cloudflare IP aralıklarıyla `ipAllowList` tanımlayın (https://www.cloudflare.com/ips).
7. **R2 yaşam döngüsü kuralları:** medya bucket'ında `trash/` önekine "45 gün sonra sil" kuralı ekleyin (silinen görseller önce oraya taşınır, bu süre içinde geri getirilebilir). Yedek bucket'ında bkz. "Yedek".

## Diğer anahtarlar

- **TMDB:** film ve dizi araması
- **Spotify:** geliştirici uygulamasının Client ID ve Secret değerleri
- **YouTube Data API:** arama için gerekir; anahtar yoksa yalnızca bağlantı yapıştırarak eklenir
- Kitap araması Open Library ile yapılır, anahtar gerekmez

- **Cloudflare Web Analytics** (isteğe bağlı): `CF_ANALYTICS_TOKEN`; çerez kullanmaz

Tüm değişkenler `.env.example` dosyasında açıklanmıştır.

## Dokploy

1. Depoyu Dokploy'da "Application" olarak ekleyin, derleme türü **Dockerfile**.
2. Ortam değişkenlerini `.env.example` dosyasına göre girin (`APP_SECRET` için `openssl rand -hex 32`).
3. **Kalıcı volume** ekleyin: bağlama yolu `/data`. SQLite veritabanı burada durur.
4. Alan adını `ahmet.bio`, kapsayıcı portunu `4321` olarak ayarlayın.
5. İlk girişte `/yonetim/giris` adresinden e-posta koduyla girin, ardından Güvenlik sayfasından **en az iki** passkey ekleyin (telefon ve bilgisayar). Giriş yapılmış tarayıcı, tanımadık tarayıcıların kod kotası dolsa bile kod isteyebilir.
6. Turnstile anahtarlarını girin: üretimde anahtar yoksa yorum, iletişim ve abonelik formları kapalıdır (bilerek Turnstile'sız çalıştırmak için `TURNSTILE_OFF=1`).
7. Dokploy'da "yalnızca CI başarılıysa dağıt" seçeneğini GitHub Actions'taki `CI` işine bağlayın (`.github/workflows/ci.yml`: tip denetimi, birim ve uçtan uca testler).

**Hazır imaj:** her sürümün imajı `ghcr.io/ahmetcigsar/ahmet-bio` adresinde yayımlanır (`linux/amd64` ve `linux/arm64`; etiketler `latest`, `1.0`, `1.0.0`). Depoyu derlemek yerine 1. adımda kaynak olarak **Docker** seçip bu imajı verebilirsiniz; diğer adımlar aynıdır. Depo özelken imaj da özeldir: Dokploy'a `ghcr.io` için kullanıcı adınızı ve `read:packages` yetkili bir kişisel erişim belirtecini (classic) tanımlayın. `docker pull` ve `docker run` ile kurulum [README.md](README.md) dosyasında anlatılır; Docker Compose için kökteki [compose.yaml](compose.yaml) kullanılabilir.

## İşletim

- **Başlangıç** (`scripts/start.mjs`): bekleyen veritabanı göçü varsa önce `/data/gocten-once-<tarih>.db` kopyası alınır (son üçü saklanır), göçler sunucu açılmadan uygulanır; göç başarısız olursa kapsayıcı hata koduyla çıkar ve eski sürüm çalışmaya devam eder. Sunucu açılınca zamanlanmış işler ilk ziyaretçiyi beklemeden başlar.
- **Kapanış:** SIGTERM'de (yeniden dağıtım) süren bülten gönderimi ve yedek yüklemesi en çok 8 saniye beklenir, WAL veritabanına işlenip bağlantı kapatılır. İmajda `tini` PID 1'dir.
- **Sağlık denetimi:** `/saglik` veritabanını okur ve veri klasörüne yazmayı dener; JSON döner (`ok`, `db`, `disk`, son yedek). Dışarıdan bir çalışma izleme hizmetiyle (ör. UptimeRobot, Better Stack) bu adresi izleyin.
- **Hatalar:** sunucunun son 50 hatası Panel → Sistem → "Son sunucu hataları"nda görünür, Özet'te 24 saatlik sayı çıkar; tamamı kapsayıcı günlüğündedir.
- **Güvenlik başlıkları:** CSP'de satır içi betiklere yalnızca sayfadaki her betiğin SHA-256 özetiyle izin verilir (`unsafe-inline` yok, `script-src-attr 'none'`); stiller için `unsafe-inline` açıktır.
- **Veri saklama:** spam yorumlar 30 gün, yorumlarla tutulan IP özetleri bir yıl, bir yıldan eski gönderimlerin teslim kayıtları bir yıl sonra kendiliğinden silinir (Gizlilik metniyle uyumlu).

Sağlık denetimi adresi: `/saglik`.

## Yedek

Görseller yerel diskte ya da seçtiğiniz S3 deposundadır; silinen görseller `trash/` önekine taşınır (yaşam döngüsü kuralı bkz. Cloudflare hazırlığı). Veritabanı sunucudaki `/data/site.db` dosyasıdır (bu addan önce kurulmuş sitede `ahmet.db`; uygulama onu kendiliğinden bulur) ve günde bir kez sıkıştırılarak R2'ye yedeklenir; varsayılan olarak son 30 yedek saklanır (`BACKUP_KEEP`). Son yedeğin zamanı ve "Şimdi yedekle" düğmesi paneldeki Sistem sayfasındadır. Son başarılı yedek 26 saatten eskiyse yöneticiye günde bir e-posta gider ve Özet'te uyarı çıkar. Yedeğin açılıp bütünlük denetiminden geçtiği `tests/backup.test.ts` ile her test çalıştırmasında denenir.

**Önerilen sertleştirme:** yedek bucket'ında R2 **Bucket Lock** (örneğin 7 gün) ve "35 gün sonra sil" yaşam döngüsü kuralı açın, uygulamada `BACKUP_KEEP=0` verin. Böylece uygulama hiçbir yedeği silmez; sızan bir anahtar ya da ele geçirilen uygulama yedekleri yok edemez. Ayrıca ayda bir yedeği indirip açarak geri yükleme provası yapın.

Yedeği açmak için:

1. **Ayrı** bir R2 bucket'ı oluşturun (örneğin `site-yedek`). Bu bucket'a özel alan adı ya da herkese açık erişim bağlamayın: yedekte yorumcu e-postaları ve mesajlar bulunur.
2. R2 API belirtecinin bu bucket'a da yazabildiğinden emin olun.
3. `R2_BACKUP_BUCKET` değişkenini tanımlayın. Medya bucket'ıyla aynı ad verilirse yedekleme kendini kapatır.

Yedekler `veritabani/site-<tarih>.db.gz` adıyla durur. Geri yüklemek için dosyayı indirip açın, uygulamayı durdurun, `/data` içindeki `site.db`, `site.db-wal` ve `site.db-shm` dosyalarını kaldırıp açılmış dosyayı `site.db` adıyla yerine koyun ve uygulamayı başlatın:

```bash
gunzip -c site-<tarih>.db.gz > site.db
```

## Katkı ve güvenlik

Katkı kuralları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasındadır (İngilizce). Güvenlik açığını herkese açık sorun olarak değil, [SECURITY.md](SECURITY.md) dosyasındaki yolla bildirin.

## Lisans

[MIT](LICENSE). Fontlar SIL Open Font License 1.1 ile dağıtılır (bkz. `fonts/OFL.txt`).
