# Açık kaynak ürün raporu

14 Aralık 2026 tarihli inceleme (`main`, 9755847). Soru: bu proje, herkesin kendi sosyal medya personasını ve kişisel markasını yansıtmak için kurup kullanacağı açık kaynak bir ürün olacak; teknik ve özellik olarak ne eklenmeli, ne iyileştirilmeli?

Öncelik ve efor işaretleri: **Ö0** yayımlamadan önce, **Ö1** ilk sürümde, **Ö2** sonraki sürümlerde, **Ö3** isteğe bağlı; **K** birkaç saat, **O** yaklaşık bir gün, **B** birkaç gün, **ÇB** bir haftadan uzun.

## 1. Sonuç

Özellik bakımından proje, benzer açık kaynak kişisel site araçlarının çoğundan ileride: yazılar, puanlı kayıtlar, listeler, link-in-bio ana sayfa, e-bülten, yorumlar, SEO modülü, paylaşım kartları, passkey, yedekleme, 231 test ve CI. Eksik olan özellik değil, **başkasının kurabilmesi**. Bugünkü haliyle proje tek bir kişiye, tek bir dile ve tek bir altyapı sağlayıcısına göre yazılmış:

1. **Kişiye gömülü.** `ahmet.bio` 31 dosyada 48 kez geçiyor; biri derleme anında sabitlenen güvenlik ayarında (`astro.config.mjs`).
2. **Cloudflare'e bağımlı.** Depolama, görsel boyutlandırma, e-posta, bot koruması ve ziyaretçi IP'si Cloudflare'e sabitlenmiş. Cloudflare hesabı olmayan biri üretimde görsel yükleyemez ve ilk girişini yapamaz. Çözüm Cloudflare'i sökmek değil, isteğe bağlı yapmak: hesap gerektirmeyen varsayılanlar ve panelden açılan Cloudflare seçenekleri.
3. **Türkçeye ve Türkiye'ye gömülü.** Varsayılan dil kodda sabit, panel yalnızca Türkçe, saat dilimi 22 dosyada `Europe/Istanbul`, gizlilik metni KVKK'ya göre.
4. **Depo açık kaynağa hazır değil.** Lisans dosyası, katkı kılavuzu ve İngilizce belge yok; projenin kendi adı yok.

Önerdiğim sıra: önce 2. bölümdeki engeller, sonra kurulum deneyimi, sonra özelleştirme. Yeni özellikler (5. bölüm) bunlardan sonra gelmeli; bugün eklenecek her özellik, sökülmesi gereken varsayımları çoğaltır.

## 2. Yayımlamadan önce: engeller (Ö0)

### 2.1 Kişiye gömülü değerler

> **Durum (14 Aralık 2026): tablonun ilk iki satırı düzeltildi.**
> - Köken denetimi artık çalışma anındaki `SITE_URL`'e göre ara katmanda yapılıyor (`src/lib/server/origin.ts`); Astro'nun derleme anındaki alan adına bağlı yerleşik denetimi kapatıldı. `astro.config.mjs`'te sabit alan adı kalmadı: derleme sırasında `SITE_URL` tanımlıysa ondan okunuyor.
> - Üretimde `SITE_URL` yoksa ya da geçersizse sunucu açılışta açık bir hatayla duruyor.
> - Panelde, e-posta konularında, passkey adında ve uygulama bildiriminde görünen `ahmet.bio` yerine sitenin kendi alan adı yazılıyor.
> - Denendi: site alan adı verilmeden derlendi, başka bir alan adıyla üretim kipinde çalıştırıldı. Sitenin kendi kökeninden ve `www` eşinden gelen form kabul edildi; başka siteden, `localhost` kökeninden ve `cross-site` işaretli gelenler 403 aldı.
> - **Ad:** girilmemişse sitenin alan adı kullanılıyor (`siteName()`); "Ahmet" varsayılanı kalktı.
> - **Veritabanı ve yedek:** varsayılan dosya `site.db`, yedekler `site-<tarih>.db.gz`. Yanında önceki adla (`ahmet.db`) bir veritabanı duran kurulum onu açmaya devam ediyor; eski adlı yedekler listeleniyor.
> - **Çerezler:** `ab_*` adları `panel_*` oldu. Eski adla açılmış oturum ve tanınan tarayıcı çerezi okunmaya devam ediyor.
> - **Diğer:** dış isteklerdeki tarayıcı kimlikleri ve passkey kullanıcı kimliği projeden bağımsız adlar taşıyor.
> - **Bilerek bırakılanlar:** commit geçmişindeki e-posta adresi (geçmişi yeniden yazmak ve zorla göndermek gerekir; karar sizin), paket adı `ahmet-bio` ve Sistem sayfasındaki depo bağlantısı (proje adı seçilince değişecek).

| Ne | Nerede | Etkisi | Çözüm | Efor |
|---|---|---|---|---|
| İzinli alan adları `ahmet.bio` ve `www.ahmet.bio` | `astro.config.mjs` (`site`, `security.allowedDomains`) | Derleme anında sabit. Denendi: başka alan adında güncel tarayıcılar `Sec-Fetch-Site` başlığı sayesinde form gönderebiliyor; bu başlığı göndermeyen istemciler (düz HTTP üzerinden erişim, eski tarayıcılar, betikler) 403 alıyor | Değer `SITE_URL`'den okunmalı; hazır imaj için çalışma zamanında çözülmeli | K |
| Üretimde `SITE_URL` yoksa `https://ahmet.bio` | `env.ts:16` | Ayarı unutan kişinin canonical, site haritası ve e-posta bağlantıları sizin sitenize gider | Üretimde zorunlu olmalı; yoksa açılışta hata | K |
| Ad yoksa "Ahmet" | 18 dosya (`content.ts:257`, `privacy.ts`, `Links.astro`…) | Yeni kurulum "Ahmet" adıyla açılır | Kurulumda sorulmalı (bkz. 3) | K |
| Veritabanı `ahmet.db`, yedek `ahmet-<tarih>.db.gz`, çerez `ab_oturum` | `env.ts`, `Dockerfile`, `backup.ts` | Zararsız ama ürün adını taşımalı | Yeni adla değiştirmek; eski adı okumaya devam etmek | K |
| Commit geçmişinde yazarın e-posta adresi | 83 commit | Depo herkese açılınca adres de açılır | Karar sizin: geçmişi tek commit'e indirmek ya da olduğu gibi bırakmak | K |

### 2.2 Cloudflare: zorunluluktan seçeneğe

> **Durum (14 Aralık 2026, `cloudflare-istege-bagli` dalı): uygulandı.** Yerel disk üretimde geçerli depo, boyutlar `sharp` ile üretiliyor, e-posta genel SMTP, sağlayıcılar Sistem → Entegrasyonlar'dan seçiliyor, anahtarlar şifreli saklanıyor, depo değişince dosyalar taşınıyor, e-postasız ilk giriş kurulum bağlantısıyla yapılıyor. Derlenmiş site hiçbir Cloudflare ayarı olmadan üretim kipinde denendi (kurulum girişi, görsel yükleme ve sunma, formlar). Gerçek bir S3 deposuna ve gerçek bir SMTP sunucusuna karşı denenmedi.
>
> Uygularken bu bölümde iki şey değişti:
> - **Ziyaretçi IP'si için yeni ayar gerekmedi.** `client-ip.ts` Cloudflare başlığına zaten yalnızca istek Cloudflare'in adreslerinden geldiyse güveniyor; Cloudflare yokken yerel vekilin `X-Forwarded-For` başlığını ya da bağlanan adresi kullanıyor. Aşağıdaki `TRUSTED_PROXY` önerisi geçersiz.
> - **Bot korumasının varsayılanı "kapalı formlar" olarak kaldı.** Hiçbir seçim yapılmadan formların korumasız açılması yerine, Turnstile'sız kip panelden bilerek seçiliyor.

Bugün üretimde çalışmak için bir Cloudflare hesabı, o hesapta bir alan adı, R2, görsel dönüştürme, Email Service ve Turnstile gerekiyor. Öneri Cloudflare kodunu sökmek değil: her parçanın hesap gerektirmeyen bir varsayılanı olsun, Cloudflare panelden açılan seçenek olarak kalsın. Yapay zekâ sağlayıcıları bugün bu düzende çalışıyor (panelden seçilir, anahtarı yoksa sıradakine düşer).

| Parça | Bugün | Varsayılan (hesap gerekmez) | Panelden açılan seçenek | Efor |
|---|---|---|---|---|
| Depolama | Uç nokta `<hesap>.r2.cloudflarestorage.com` olarak sabit (`storage.ts:17`); yerel disk yalnızca geliştirme modunda (`storage.ts:11`) | Sunucudaki disk (`/data/media`) | R2 ya da herhangi bir S3 uyumlu depo (uç nokta ayarlanabilir: Backblaze, MinIO, AWS) | O |
| Görsel boyutları | AVIF/WebP `/cdn-cgi/image/` adresinden isteniyor (`storage.ts:79`, `images.ts:48-59`) | Sunucuda üretim (`sharp`) | Cloudflare görsel dönüştürme | O |
| E-posta | SMTP sunucusu `smtp.mx.cloudflare.net` olarak sabit (`email.ts:15-20`) | Genel SMTP (sunucu, port, kullanıcı, parola) | Cloudflare Email Service: aynı SMTP'nin hazır ayarı | K |
| Bot koruması | Anahtar yoksa üretimde formlar kapalı | Bal küpü alanı ve hız sınırı (ikisi de var) | Turnstile | K |
| Analitik | Zaten isteğe bağlı | Sitenin kendi çerezsiz sayacı | Cloudflare Web Analytics | yok |

**Yerleşim.** Ayrı bir "Cloudflare modülü" değil, Sistem → Entegrasyonlar'da parça başına seçim: biri yalnızca R2 kullanıp e-postayı başka yerden gönderebilmeli. Her seçimin yanında bugünkü "Dene" düğmesi kalır.

**Bu yaklaşımın getirdiği dört iş:**

1. **Varsayılanlar yine yazılmalı.** (O) Yerel disk ve `sharp`, Cloudflare kapalıyken sitenin çalışması için şart. İş miktarı sökmekle aşağı yukarı aynı; fark, hiçbir kodun silinmemesi ve bugünkü kurulumun aynen çalışmaya devam etmesi.
2. **İlk giriş panele bağlı olamaz.** (K) E-posta panelden ayarlanacaksa, panele e-posta kodu olmadan girilebilmeli. Hiç passkey kayıtlı değilken sunucu günlüğüne tek kullanımlık bir kurulum bağlantısı yazılır.
3. **Anahtarlar veritabanına girer.** (O) R2 ve e-posta anahtarları bugün ortam değişkeninde. Panelden girilenler SQLite'a yazılır ve yedeklerin içine de girer; `APP_SECRET` ile şifrelenerek saklanmalı, panelde bir kez girildikten sonra yalnızca son dört karakteri gösterilmeli. Ortam değişkeni tanımlıysa o geçerli olur ve paneldeki alan kilitli görünür: bugünkü kurulumlar ve anahtarını veritabanında tutmak istemeyenler için.
4. **Depolama sonradan değişirse dosyalar taşınmalı.** (O) Diskte görseller varken R2 açılırsa eskiler kırılmamalı. En yalın çözüm, seçimi değiştirirken çalışan bir "dosyaları taşı" arka plan işi; iş bitene kadar eski depo okunmaya devam eder. Uzun işler için gereken düzen SEO modülünde hazır (`seo-jobs.ts`).

**Panelde olmaması gereken tek ayar:** ziyaretçi IP'sinin okunacağı başlık. Bugün `cf-connecting-ip`'ye göre yazılmış; ayarlanabilir olmalı (`TRUSTED_PROXY`: cloudflare, x-forwarded-for, yok) ama ortam değişkeni olarak. Yanlış seçilirse hız sınırları ve giriş koruması sessizce etkisizleşir; doğrusunu yalnızca sunucuyu kuran kişi bilebilir. (K)

Bu bölüm bitince proje herhangi bir VPS'te, hiçbir dış hesap olmadan, tek kapsayıcıyla çalışır; Cloudflare kullanan ise panelden birkaç seçimle bugünkü kurulumun aynısını elde eder. Açık kaynak için en büyük tek kazanım budur.

### 2.3 Dil ve bölge

1. **Varsayılan dil.** (B) `DEFAULT_LOCALE = 'tr'` kodda sabit ve 40 dosyada 155 kez kullanılıyor; varsayılan dilin içeriği tablonun kendi sütununda, diğerleri `i18n` JSON'unda. Sayfa dosyaları da Türkçe adlı (`src/pages/yazilar`, `hakkimda`…), diğer diller bu yollara yeniden yazılıyor. İngilizce site isteyen kişi bugün `/en/posts` ile yaşamak zorunda.
   - Öneri: varsayılan dil kurulumda seçilsin. Veri modeli değişmek zorunda değil ("varsayılan dilin metni sütunda" kuralı korunur); değişmesi gereken, sabitin ayara dönüşmesi ve sayfa dosyalarının dilden bağımsız adlara taşınması.
   - Bu, raporun en riskli maddesi; adres yönlendirme testleri (`tests/routing.test.ts`) güvence sağlıyor.
2. **Panel dili.** (ÇB) Panelin 63 bileşeninde metinler Türkçe gömülü; çeviri katmanı yok. Panel adresleri de Türkçe (`/yonetim/yazilar`; 107 dosyada 547 kullanım).
   - Öneri: ilk sürümde metinleri ziyaretçi tarafındaki gibi `locales/admin.<kod>.json` dosyalarına çıkarmak ve İngilizceyi eklemek. Adresler için `/admin` takma adı yeterli; içerideki dosya adlarını değiştirmek şart değil.
   - Kullanıcıya dönük hata iletileri de (sunucudaki `UserError` metinleri) aynı dosyalara taşınmalı.
3. **Saat dilimi.** (O) `Europe/Istanbul` 22 dosyada, `+03:00` 9 dosyada sabit. Günlük sayaçlar, yıl özeti, zamanlanmış yazılar ve haftalık bülten buna göre çalışıyor. Öneri: tek bir `siteTimeZone()` yardımcısı ve Site → Kimlik'te ayar.
   > **Durum (14 Aralık 2026): uygulandı.** Bütün gün ve saat hesapları `src/lib/time.ts`'teki yardımcılardan geçiyor; dilim Site → Kimlik → Saat dilimi'nden seçiliyor. Yaz saati uygulayan dilimler destekleniyor (tarih alanları ve haftalık özet geçiş haftasında da yerel saate göre çalışıyor).
   > - Seçilmemişken varsayılan `Europe/Istanbul`; varsayılan dil gibi kurulumda sorulması gereken bir değer (bkz. 3. bölüm, kurulum sihirbazı).
   > - Dilimi değiştirmek geçmiş sayaçların günlerini değiştirmez: sayaçlar günü metin olarak saklıyor.
   > - Panel özetindeki bazı günlük dökümler günü SQL içinde hesaplıyor ve dilimin o anki farkını kullanıyor; yaz saati uygulayan dilimde geçiş gününün gece yarısına yakın kayıtları komşu güne sayılabilir.
4. **Gizlilik metni.** (K) Taslak, İngilizcesi dahil KVKK'ya atıf yapıyor (`privacy.ts`). Öneri: ülkeden bağımsız bir taslak ve isteğe bağlı KVKK/GDPR ekleri.
5. **Tarih biçimi.** (K) İngilizce için `en-GB` sabit (`locale.ts`); dil eklerken bölge seçilebilmeli.

### 2.4 Depo ve lisans

- **Lisans.** (K) `LICENSE` yok; lisanssız depo hukuken "kullanılamaz" demektir. Seçim sizin: MIT (en serbest), AGPL (barındırılan türevlerin de açık kalmasını isterseniz).
- **Proje adı.** (K) Depo, paket ve imaj adı `ahmet-bio`. Ürünün kişiden bağımsız bir adı olmalı.
- **Belgeler.** (O) README Türkçe ve tek bir sitenin işletim notları gibi yazılmış. Gereken: İngilizce README (ne olduğu, ekran görüntüleri, beş dakikada kurulum), ayrı kurulum ve yapılandırma belgeleri, `CONTRIBUTING`, `SECURITY`, `CHANGELOG`, sorun ve PR şablonları. Kod yorumları Türkçe kalabilir; dışarıdan katkı bekleniyorsa yeni kodda İngilizceye geçmek düşünülmeli.
- **Üçüncü taraf koşulları.** (K) Fontlar OFL, simgeler CC0; sorun yok. TMDB, kullanan her sitenin atıf notu göstermesini istiyor; bu, kaynak bağlandığında kendiliğinden görünmeli.
- **Sürümleme.** (K) Sürüm `0.0.1`. Etiketli sürümler, değişiklik günlüğü ve "göçler geriye dönük uyumludur" sözü gerekli; başlangıçtaki otomatik göç ve göç öncesi yedek bunu zaten destekliyor.

## 3. Kurulum deneyimi (Ö1)

Hedef: Docker bilen biri beş dakikada kendi sitesini açsın.

1. **Hazır imaj ve `compose.yaml`.** (K) İmajı GHCR'da yayımlamak; tek dosyalık `compose.yaml` (uygulama, `/data` birimi, üç zorunlu değişken). Bugün yalnızca Dokploy'a göre yazılmış bir Dockerfile var.
2. **Kurulum sihirbazı.** (O) İlk açılışta `/kurulum`: ad, "ne yapıyorum", dil, saat dilimi, ilk passkey, sosyal hesaplar. Bugün bunlar ortam değişkeni ve birkaç panel sayfasına dağılmış.
3. **Açılışta yapılandırma denetimi.** (K) Eksik ya da çelişkili ayar açık bir iletiyle bildirilmeli. Sistem → Entegrasyonlar'daki denemeler iyi bir temel.
4. **Örnek içerik.** (K) Sihirbazda "örnek içerikle başla" seçeneği; tek tıkla silinebilmeli. Boş bir bento ana sayfası ürünü kötü gösterir.
5. **Canlı demo.** (K) Her gece sıfırlanan, herkese açık bir örnek site ve panel. Bu tür araçlarda kurulum kararını en çok bu etkiler.
6. **Güncelleme bildirimi.** (K) Sistem sayfası çalışan commit'i gösteriyor; yayımlanan son sürümle karşılaştırıp "yeni sürüm var" demeli. Dış istek yaptığı için kapatılabilir olmalı.
7. **Tek tık dağıtım şablonları.** (Ö2, K) Coolify, Dokploy, Railway, Fly.io.
8. **İçe aktarma.** (Ö2, O–B) Bugün Letterboxd ve Goodreads var. Ürün için daha önemlileri: Linktree/Beacons bağlantıları, WordPress/Ghost/Medium/Substack yazıları, Markdown klasörü. İnsanlar boş bir araca değil, içeriğini taşıyabildiği araca geçer.

## 4. Özelleştirme (Ö1–Ö2)

Kişiliği ifade etme iddiasındaki bir üründe herkesin sitesi aynı görünmemeli. Bugün tek tema (bento), beş vurgu rengi ve yazı tipi seçimi var; bölüm renkleri beş sabit tonla sınırlı.

1. **Görünüm ayarları.** (Ö1, O) Tasarım belirteçleri zaten CSS değişkenlerinde. Panelden açılacaklar: serbest vurgu rengi (beş hazır ton yerine), köşe yuvarlaklığı, karo yoğunluğu, arka plan stili. Birkaç hazır ön ayar ("sakin", "canlı", "tek renk").
2. **Ana sayfa düzeni.** (Ö1, O) Karoların türü ve sırası kodda sabit; yalnızca üç medya yuvasının kategorisi seçilebiliyor. Öneri: karoları açıp kapatma ve sıralama (profil, öne çıkan yazı, kategoriler, sosyal, yazılar, yıl, serbest metin, bağlantı). Sürükle-bırak düzenleyici değil; sıralı bir liste yeterli.
3. **Özel CSS alanı.** (Ö2, K) İleri kullanıcı için kaçış kapısı; CSP stillerde `unsafe-inline`'a zaten izin veriyor.
4. **Tema olarak ikinci düzen.** (Ö3, B) Görünüm katmanı (`src/views`) veriden ayrı; ikinci bir tema mümkün ama bakım yükünü ikiye katlar. İlk sürüm için önermiyorum.

## 5. Özellikler: persona ve kişisel marka (Ö1–Ö2)

Mevcut kavramlarla, yeni tür kataloğu açmadan.

**Kimlik**

- **Profil alanları.** (K) Kimlik bugün ad, tanıtım cümlesi, "ne yapıyorum" ve meta açıklamadan ibaret (`content.ts:253`). Eklenebilecek az sayıda isteğe bağlı alan: konum, zamirler, "şuna açığım" durumu (iş, konuşma, iş birliği) ve tek bir ana eylem düğmesi.
- **Mikroformatlar.** (K) Webmention modülü var ama sayfalarda `h-card` ve `h-entry` yok; betik gerektirmez.
- **Alan adıyla doğrulama.** (K) Bluesky için `/.well-known/atproto-did`, Mastodon için `rel="me"` (zaten var) ve panelde "hesabını doğrula" yönergesi.
- **Kartvizit.** (Ö3, K) vCard ve link-in-bio sayfası için QR kodu.

**Sosyal medyayla bağ**

- **Ziyaretçi kaynağı.** (Ö1, K) Sayaç yönlendiren alan adını ve `utm_source`'u zaten gönderiyor; sunucu yalnızca yapay zekâ asistanıysa sayıp gerisini atıyor (`src/pages/api/olay.ts:17-19`). Aynı gizlilik düzeniyle (kaynak adı, gün, sayı) ağ başına ziyaret sayılır.
- **Takipçi geçmişi.** (K) Bağlantı başına tek sayı tutuluyor (`schema.ts:229`); güne göre küçük bir tablo büyüme çizgisi verir.
- **Dikey paylaşım görselleri.** (Ö1, O) `/og` yalnızca 1200×630 üretiyor. Hikâye biçimi (1080×1920) kayıt, yazı ve yıl özeti için; Satori altyapısı hazır.
- **Hesaplara gönderim.** (Ö2, O) Yayımlanan yazıyı Bluesky ve Mastodon'a otomatik göndermek (ikisinin de açık API'si var). X ve LinkedIn için hazır metin ve paylaşım penceresi; yapay zekâ modülüne "sosyal medya metni öner".
- **Bağlantı özellikleri.** (Ö2, K) Link-in-bio araçlarında beklenenler: öne çıkan bağlantı, başlangıç ve bitiş tarihi, küçük görsel. Kısa adresler (`/youtube`) yönlendirmelerle bugün de yapılabiliyor; panelde ayrı görünmeli.

**İçerik**

- **Notlar.** (Ö2, O) Uzun yazı ile kayıt arasında kısa gönderi yok. En yalın hali: review kapalı kategoride başlıksız kayıt.
- **Daha çok kaynak.** (Ö2, O) Bugün TMDB, Open Library, Spotify, YouTube. Sık istenecekler: oyun (IGDB), podcast, ve tek seferlik aktarma yerine sürekli eşitleme (Letterboxd RSS, Last.fm, Trakt). Önce kaynakların ortak bir arayüze oturması gerekir (bkz. 6).
- **Tepki düğmesi.** (Ö2, O) Çerezsiz tek beğeni; yorumdan daha düşük eşik.
- **Hoş geldin e-postası.** (K) Abonelik onayında yalnızca kayıt işaretleniyor (`newsletter.ts:113-116`).

## 6. Mimari ve bakım (Ö2)

1. **Sağlayıcı arayüzleri.** (B) 2.2'deki seçimler depolama, görsel üretimi, e-posta ve bot korumasını zaten birer arayüzün arkasına alır; içerik kaynakları da aynı düzene geçmeli (yapay zekâ sağlayıcıları bugün böyle: `ai-providers.ts`). Topluluk katkısının en kolay geleceği yer burası: "şu sağlayıcıyı ekledim".
2. **Modül sistemi.** (Ö3) Modüller kodda sabit bir liste (`modules.ts`, `ModuleKey` birleşim türü); dışarıdan eklenti yüklenemiyor. Tam bir eklenti sistemi önermiyorum: güvenlik ve sürüm uyumluluğu yükü büyük. Sağlayıcı arayüzleri ve özel CSS ihtiyacın çoğunu karşılar.
3. **Salt okunur API.** (Ö2, O) Yazılar, kayıtlar ve bağlantılar için herkese açık JSON uçları. Başka araçların (kısayollar, widget'lar, kişinin başka sitesi) içeriği okumasını sağlar.
4. **Çok kullanıcı.** Önermiyorum. Ürünün tanımı "bir kişinin sitesi"; tek kullanıcı varsayımı kodu ve güvenliği yalın tutuyor.
5. **Veritabanı.** SQLite kalmalı: tek dosya, tek kapsayıcı, yedeği basit. Kendi sunucusunda kuran kişi için en büyük kolaylık bu.
6. **Büyük dosyalar.** (O) `Admin.astro`, `sistem.astro`, `guvenlik.astro`, `site.astro` 480–600 satır; katkı verecek kişi için parçalanmaları gerekir. Acil değil.
7. **Yayın süreci.** (K) Etiket atılınca imajı derleyip yayımlayan ve değişiklik günlüğünü üreten bir GitHub Actions işi. CI ve Dependabot hazır.

## 7. Bilerek önermediklerim

- **Barındırılan çok kiracılı sürüm (SaaS).** Mimariyi baştan değiştirir; önce tek kurulumun kolay olması gerekir.
- **Sürükle-bırak sayfa düzenleyici.** Sıralı karo listesi aynı ihtiyacı çok daha az kodla karşılar.
- **Instagram ya da X akışını gömmek.** Dış betik, çerez ve CSP istisnası ister; 3 KB'lık ziyaretçi betiği bütçesini bozar.
- **Takipçi sayılarını kazımak.** Kırılgan ve ağların koşullarına aykırı; ürün olarak dağıtıldığında sorumluluğu büyür.
- **ActivityPub sunucusu olmak.** Büyük iş; RSS ve hesaplara gönderim ihtiyacın çoğunu karşılıyor.
- **Kullanım telemetrisi.** Bu kitlede güven kaybettirir.

## 8. Önerilen sıra

| Aşama | Kapsam | Sonuç |
|---|---|---|
| 1 | 2.1'in tamamı, lisans, proje adı, 2.2'nin tamamı (yerel disk, `sharp`, genel SMTP, kurulum bağlantısı, panelden sağlayıcı seçimi, şifreli anahtar saklama, dosya taşıma, vekil ayarı) | Dış hesap olmadan, kendi alan adıyla kurulabilir; Cloudflare isteğe bağlı |
| 2 | Saat dilimi ayarı, gizlilik taslağı, hazır imaj ve `compose.yaml`, yapılandırma denetimi, İngilizce README | Türkçe kullanan herkes için yayımlanabilir (0.1) |
| 3 | Varsayılan dil seçimi, panel çevirisi, kurulum sihirbazı, örnek içerik, canlı demo | Uluslararası duyuru yapılabilir (0.2) |
| 4 | Görünüm ayarları, ana sayfa düzeni, ziyaretçi kaynağı, dikey paylaşım görselleri | Ürün "kişiliği yansıtma" iddiasını taşır |
| 5 | İçe aktarıcılar, hesaplara gönderim, notlar, yeni kaynaklar, API | Topluluk isteklerine göre |

1. ve 2. aşama toplam yaklaşık iki haftalık iş (anahtarların şifreli saklanması ve dosya taşıma, sökmeye göre birkaç gün ekler); 3. aşamadaki dil işleri tek başına bir o kadar sürer. Tahminler koda bakılarak verildi, denenmedi.

## 9. Kapsam ve sınırlar

- **Bakılanlar:** depo yapısı, README ve iki yol haritası, şema, modüller, ortam ayarları, depolama, e-posta, görsel hattı, dil katmanı, Dockerfile, CI, ziyaretçi sayfalarının çoğu (kod ve tarayıcı). Gömülü değerler `src`, `scripts`, `tests` ve yapılandırma dosyalarında sayıldı.
- **Bakılmayanlar:** panel ekranları tek tek gezilmedi; uygulama Cloudflare'siz bir ortamda gerçekten kurulup denenmedi; güvenlik denetimi yapılmadı (herkese açılmadan önce ayrıca yapılmalı).
- **Sizin kararlarınız:** lisans, proje adı, commit geçmişi, ilk sürümün yalnızca Türkçe mi çıkacağı, kod yorumlarının dili.
