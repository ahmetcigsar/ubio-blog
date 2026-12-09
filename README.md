# ahmet.bio

Kişisel site: yazılar, izlediklerim, okuduklarım, dinlediklerim, hakkımda, iletişim ve bağlantılar. Türkçe kökte (`/yazilar`), İngilizce `/en` altında (`/en/posts`). Yönetim paneli `/yonetim` adresindedir.

- **Astro 7** (sunucu tarafı, Node adaptörü), **SQLite + Drizzle**
- Görseller ve tüm dosyalar **Cloudflare R2**'de; AVIF/WebP boyutları Cloudflare görsel dönüştürmesiyle üretilip R2'ye kaydedilir
- Giriş: **passkey** ya da e-postaya gönderilen **tek kullanımlık kod** (tek kullanıcı)
- E-posta: **Cloudflare Email Service** (SMTP)
- Yorumlar üyeliksiz; onaydan sonra yayımlanır, Turnstile ile korunur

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

## Cloudflare hazırlığı

1. **R2:** Bir bucket açın, `media.ahmet.bio` gibi bir özel alan adı bağlayın. R2 API belirteci (Object Read & Write) oluşturun.
2. **Görsel dönüştürme:** Images > Transformations bölümünde `ahmet.bio` zone'u için dönüştürmeyi açın.
3. **Email Service:** Email Sending bölümünde alan adını ekleyin, "Email Sending: Edit" yetkili bir API belirteci oluşturun.
4. **Turnstile:** Bir widget oluşturup site ve gizli anahtarı alın.

## Diğer anahtarlar

- **TMDB:** film ve dizi araması
- **Spotify:** geliştirici uygulamasının Client ID ve Secret değerleri
- **YouTube Data API:** arama için gerekir; anahtar yoksa yalnızca bağlantı yapıştırarak eklenir
- Kitap araması Open Library ile yapılır, anahtar gerekmez

Tüm değişkenler `.env.example` dosyasında açıklanmıştır.

## Dokploy

1. Depoyu Dokploy'da "Application" olarak ekleyin, derleme türü **Dockerfile**.
2. Ortam değişkenlerini `.env.example` dosyasına göre girin (`APP_SECRET` için `openssl rand -hex 32`).
3. **Kalıcı volume** ekleyin: bağlama yolu `/data`. SQLite veritabanı burada durur.
4. Alan adını `ahmet.bio`, kapsayıcı portunu `4321` olarak ayarlayın.
5. İlk girişte `/yonetim/giris` adresinden e-posta koduyla girin, ardından Güvenlik sayfasından passkey ekleyin.

Sağlık denetimi adresi: `/saglik`.

## Yedek

Görseller R2'dedir. Veritabanı sunucudaki `/data/ahmet.db` dosyasıdır ve günde bir kez sıkıştırılarak R2'ye yedeklenir; son 30 yedek saklanır. Son yedeğin zamanı ve "Şimdi yedekle" düğmesi paneldeki Güvenlik sayfasındadır.

Yedeği açmak için:

1. **Ayrı** bir R2 bucket'ı oluşturun (örneğin `ahmet-bio-yedek`). Bu bucket'a özel alan adı ya da herkese açık erişim bağlamayın: yedekte yorumcu e-postaları ve mesajlar bulunur.
2. R2 API belirtecinin bu bucket'a da yazabildiğinden emin olun.
3. `R2_BACKUP_BUCKET` değişkenini tanımlayın. Medya bucket'ıyla aynı ad verilirse yedekleme kendini kapatır.

Yedekler `veritabani/ahmet-<tarih>.db.gz` adıyla durur. Geri yüklemek için dosyayı indirip açın, uygulamayı durdurun, `/data` içindeki `ahmet.db`, `ahmet.db-wal` ve `ahmet.db-shm` dosyalarını kaldırıp açılmış dosyayı `ahmet.db` adıyla yerine koyun ve uygulamayı başlatın:

```bash
gunzip -c ahmet-<tarih>.db.gz > ahmet.db
```
