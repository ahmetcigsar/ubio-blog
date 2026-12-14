# ahmet.bio önyüz yol haritası

13 Aralık 2026 tarihli inceleme. Satır numaraları bu tarihteki `main`'e (9f6e372) göredir. Öncelik ve efor işaretleri [yol-haritasi.md](yol-haritasi.md) ile aynıdır: Ö1 yayından sonraki ilk haftalar, Ö2 sırası geldiğinde, Ö3 isteğe bağlı; K birkaç saat, O yaklaşık bir gün, B birkaç gün.

## Uygulama durumu (14 Aralık 2026)

Dört aşamanın tamamı uygulandı. Doğrulama: `astro check` 0 hata, 201 birim testi ve 47 uçtan uca test geçiyor; sayfalar 1280, 820 ve 375 genişliklerde, koyu ve açık temada tarayıcıda gezildi.

### Yapılanlar

- **Aşama A.**
  - Sayfa başlığı çerçevesiz ve içeriği kadar yüksek (`Band.astro`); etiket satırı ve süs deseni kalktı.
  - İki başlık ölçeği (`.sec-h`, `.tile-h`) ve tek h1 ölçeği (`--h1`) her sayfada kullanılıyor.
  - Sayımlar başlıklardan çıktı; tarih ve süre hap yerine tek satır.
  - Kategori olmayan sayfalar nötr tonda.
  - Ortak bileşenler: `LeadPost`, `Rows`, `Back`, `SearchField`, `Empty`, `Breakdown`, `Prose`.
- **Aşama B.**
  - Yazı sayfası: kapaklı tek parça başlık, ortalanmış okuma sütunu, sonda tek şerit (yazar, paylaşım, etiketler) ve tek "Okumaya devam" listesi.
  - Yazılar: kapaklı tek karo ve satırlar.
  - Kategori: yelpaze kalktı, kapaklar ilk ekranda.
  - Karışık ızgaralarda kare kapaklar 2:3 alana oturuyor.
  - Hakkımda, Bağlantılar, İstatistik, Yıl özeti, Arama, Şu sıralar, Abonelik, Listeler, kayıt sayfası, bülten arşivi, serbest sayfa, gizlilik ve 404 yeni dile geçti.
- **Aşama C.**
  - Ana sayfa profilinde "ne yapıyorum" satırı: Site → Kimlik'teki alan doluysa görünür.
  - Paylaşım kartlarında noktalı etiket yerine üst satırda bölüm adı.
  - Tasarlanmış boş durumlar.
  - Hızlı arama penceresi (⌘K ya da üst çubuktaki arama).
- **Aşama D.**
  - Dokunma hedefleri 44 piksele çıktı.
  - Liste sayfalarında başlık sırası düzeldi.
  - İletişim ve yorum formlarında sunucunun geçersiz bulduğu alan işaretleniyor.
  - Alt bilgide Yıl özeti bağlantısı içerik yokken gizli; alt bilgi sayfalarında `aria-current` var.
  - Azaltılmış hareket kapsamı genişledi; İstatistik açıklaması herkese görünür.
  - Yıldızlar kart başına 10 yerine 2 yol çiziyor.
  - Kullanılmayan stiller silindi.

### Bilerek farklı yapılan ya da yapılmayanlar

- **Düzeltme:** bu belgedeki "yazı sayfasında abonelik çağrısı iki kez geliyor" tespiti yanlıştı. Yazı kendi formunu gösterdiğinde alt bilgideki bant zaten gizleniyor (`Base.astro`, `ownSubscribe`).
- **Menü ve alt bilgi** düzenine dokunulmadı; menüdeki ve mobil menüdeki sayaçlar duruyor. Alt bilgide yalnızca üç şey değişti: abonelik bandındaki "E-bülten" etiketi kalktı, Yıl özeti bağlantısı koşullu oldu, sayfa bağlantıları `aria-current` aldı.
- **Ana sayfadaki sosyal medya kartları** yeniden tasarımda kalkmıştı, geri geldi: masaüstünde yarım genişlikte karo, mobilde profilin altında simge sırası.
- **Bağlantılar** sayfası kaldırılmadı; etiketsiz satırlara indi (en yeni yazı, bölümler, elle eklenen bağlantılar, iletişim).
- **Hızlı arama** ziyaretçi betiğini 3540 bayttan 3814 bayta çıkardı (gzip, +274 bayt). Yazarken arama sayfasının sonuç bölümünü getirir; betik yoksa bağlantı arama sayfasına gider.
- **Favori işaretinin rengi** değiştirilmedi: işaret koyu bir zemin üstünde durduğu için açık temada da açık pembe doğru.
- **Menülerin aynı adı taşıması** sorun değil: mobil menü kipli açıldığında üst menü zaten erişilemez.
- **Yapılmayanlar:** köşe yarıçaplarının ve 48/50/56rem kırılma noktalarının tekleştirilmesi; alt bilgideki abonelik formunun hatasını yerinde göstermek; kopyalama başarısız olduğunda bildirim.

### Tarayıcıda denenemeyenler

Yerel veride karşılığı olmadığı için yalnızca tip denetiminden geçti:

- bülten arşivi ve tek bülten sayfası (modül kapalı)
- serbest sayfalar
- içeriği olan Seriler sayfası
- ana sayfadaki "ne yapıyorum" satırı (alan boş)
- formlarda alan işaretleri (gerçek bir hatalı gönderimle denenmedi)
- İngilizce sayfalar
- ana sayfada hiç yazı yokken sosyal karonun yerleşimi

---

## 0. Kapsam ve yöntem

- **Tarayıcıda:** 1280×800'de 20 sayfa, 375×812'de 8 sayfa gezildi (yazılar, yazı, kategori, kayıt, Hakkımda, Şu sıralar, listeler, liste, istatistik, yıl özeti, arama, etiketler, seriler, bağlantılar, iletişim, abonelik, gizlilik, 404).
- **Kodda:** `src/views`, `Base.astro`, ortak bileşenler ve `global.css` etiketler, tekrarlar, tutarlılık, erişilebilirlik ve duyarlılık açısından tarandı.
- **Bakılmayanlar:**
  - Gerçek içerik: yerel veritabanında yalnızca deneme kayıtları var.
  - Gerçek hız ölçümü (LCP, CLS).
  - İç sayfaların açık teması.
  - Mobil menü.
  - İngilizce sayfalar: yalnızca Türkçe açık.
  - Ekran okuyucuyla deneme.
  - Paylaşım kartları (`/og`).
  - Bülten arşivi: `/bulten` yerelde 404 dönüyor.

## 1. Genel tablo

Sitenin temeli sağlam: renk ve yazı belirteçleri, açık/koyu tema, odak halkaları, atlama bağlantısı, azaltılmış hareket desteği ve 3 KB'lık JS bütçesi yerinde. İtalik ve kahverengi ton yok.

Asıl sorun, sitenin artık **iki tasarım dili** konuşması. Ana sayfa tek odaklı, etiketsiz ve tekrarsız yeni dile geçti; iç sayfaların tamamı hâlâ eski dilde:

- Her sayfanın tepesinde aynı büyük başlık karosu var. 1280×800'de menü ile bu karo ilk ekranın yaklaşık yarısını (410 piksel) kaplıyor; içerik alt yarıda başlıyor.
- Başlık karosunun üstünde 14 sayfada bir etiket satırı duruyor. Çoğu ya bir sayım ("6 kayıt") ya da başlığın tekrarı ("Merhaba de").
- Bölüm sayıları bir sayfada 3–5 kez görünüyor: menü, mobil menü, alt bilgi, başlık etiketi ve yıl başlığındaki sayaç.
- Aynı iş sayfadan sayfaya farklı çözülmüş: dört ayrı h1 ölçeği, altı ayrı kart başlığı boyutu, üç ayrı "geri" bağlantısı, üç ayrı "tarih + başlık + özet" kartı.

Sitenin amacı (kim olduğunuz, ne yazdığınız, neyi izleyip okuduğunuz, sizi nerede bulacakları) açısından en zayıf iki sayfa da amaca en yakın olanlar: **Hakkımda** ve **yazı sayfası**.

---

## 2. Aşama A: Ana sayfanın dilini ortak parçalara taşımak (Ö1)

Bu aşama tek tek sayfalara dokunmadan, ortak parçalar üzerinden sitenin çoğunu değiştirir. En yüksek getiri burada.

1. **Sayfa başlığını sadeleştirmek.** (Ö1, O)
   - `Band.astro` 17 sayfada kullanılıyor; `min-height: clamp(13rem, 26vw, 19rem)` ve 12 karelik süs deseniyle çiziliyor (`global.css:712-731`).
   - Öneri: süs deseni ve etiket satırı kalksın; başlık, tek satır tanıtım ve gerekiyorsa sağda tek bir bilgi (örneğin güncelleme tarihi) kalsın. Yükseklik içerik kadar olsun.
   - Etiketteki gerçek bilgiler yerini değiştirir: "Güncellendi" tarihi tanıtım satırının yanına, arama sonucu sayısı arama alanının altına.
   - Hiçbir sayfa `index` özelliğini kullanmıyor (`Band.astro:4`); kaldırılabilir.

2. **Sayıları tek yerde göstermek.** (Ö1, K)
   - Menüdeki sayaç (`Base.astro:223`), mobil menü (`:275`) ve alt bilgi (`:349`) aynı sayıyı veriyor. Sayfanın kendisi de bir kez daha tekrarlıyor (`Media.astro:88`, `Lists.astro:26,38`, `Year.astro:45-54,67,84`, `Stats.astro:26-35,134`).
   - Öneri: sayılar alt bilgideki arşivde ve İstatistik sayfasında kalsın; başlık etiketlerinden ve yıl başlıklarındaki sayaçlardan çıksın.

3. **Bölüm başlıklarına tek ölçek.** (Ö1, O)
   - Aynı "bölüm başlığı" rolü bazı yerlerde 0,8rem'lik `h2.kicker`, bazı yerlerde 3,4rem'lik `.year-mark` ile çiziliyor; kimi sayfada ikisi birden var (`Now.astro:43` ve `:70`, `MediaItem.astro:186` ve `:203`).
   - Öneri: iki düzey tanımlansın (sayfa içi bölüm başlığı, karo içi başlık) ve her yerde bunlar kullanılsın. h1 için de tek ölçek: bugün Band, yazı, kayıt ve Bağlantılar dört ayrı değer kullanıyor.

4. **Etiket haplarını ve bilgi haplarını azaltmak.** (Ö1, K)
   - Yazı kartlarında üçer etiket hapı (`Posts.astro:92`), yazı başlığında tarih, okuma süresi ve güncelleme tarihi ayrı ayrı hap (`Post.astro:94-97`).
   - Öneri: tarih ve süre ana sayfadaki gibi tek sakin satır olsun. Etiketler yalnızca yazının sonunda görünsün.

5. **Tekrar eden parçaları bileşene çıkarmak.** (Ö2, O)
   - Geri bağlantısı: `Post.astro:241-243` ile `MediaItem.astro:231-233` birebir aynı; diğer sayfalarda ileri oklu hap ya da alttaki düğme kullanılıyor.
   - Tarih + başlık + özet kartı: `.rel` (`Post.astro:154`), `.s-post` (`Search.astro:51`), `.nf-post` (`404.astro:30`).
   - Arama alanı: `Search.astro:89-95` ile `404.astro:43-49`.
   - Sayı karoları: `Stats.astro:142-146` ile `Year.astro:103-108`.
   - Metin karosu: About, Privacy, Archive, Page ve Post aynı beş özniteliği ve benzer dolguyu tekrar ediyor.

6. **Renklerin anlamını korumak.** (Ö1, K)
   - Bölüm renkleri kategori olmayan sayfalarda da kullanılıyor: Listeler ve 404 izleme pembesi, Şu sıralar dinleme moru, İstatistik okuma yeşili.
   - Öneri: kategoriye ait olmayan sayfalar nötr tonda ya da sitenin vurgu renginde dursun; renk yalnızca "bu bir film", "bu bir kitap" desin.

---

## 3. Aşama B: Sayfa sayfa yeniden düzen (Ö1–Ö2)

1. **Yazı sayfası.** (Ö1, B)
   - Başlık ayrı bir karo, kapak altında ikinci bir karo; 1280×800'de metin ancak ikinci ekranda başlıyor.
   - Yazının yanında ve sonunda dört ayrı etiketli kutu var: "Yazan", "Etiket", "Paylaş", "İçindekiler" (`Post.astro:107-142`).
   - Bir dakikalık deneme yazısı masaüstünde 3549, mobilde 3657 piksel. Yan sütun bittikten sonra sağ taraf yorumlar boyunca boş kalıyor.
   - Mobilde metin karo içinde durduğu için okuma sütunu daralıyor; başlıkların yanındaki `#` bağlantısı mobilde sürekli görünüyor.
   - Öneri: başlık ile kapak ana sayfadaki öne çıkan yazı gibi tek parça olsun. Yazının sonunda tek bir şerit: etiketler, paylaşım ve yazar. Mobilde metin karo çerçevesi olmadan kenardan kenara.

2. **Yazılar listesi.** (Ö1, O)
   - Düzen üç yazıda dengesiz: büyük kart, yanında küçük kart, altında yalnız bir kart.
   - **Hata:** mobilde ilk kartın kapağı kartı doldurmuyor; 348 piksellik kartta 312 piksel, sağda boşluk kalıyor.
   - Etiket bulutunun içine "Seriler" ve "Tüm etiketler" bağlantıları etiketmiş gibi karışmış (`Posts.astro:74-76`). Etiket yoksa Seriler bağlantısı da kayboluyor.
   - Öneri: en yeni yazı ana sayfadaki gibi kapaklı tek kart, kalanı başlık + tarih satırları. Etiketler ve seriler başlığın yanında iki sade bağlantı.

3. **Kategori sayfası.** (Ö1, O)
   - Başlığın yanındaki yelpaze, hemen altındaki ilk satırın kapaklarını tekrar ediyor (`Media.astro:41,89-91`). Mobilde ilk kapak ancak 620. pikselde görünüyor.
   - Her kartta noktalı "Film / Dizi" satırı var; yalnızca karışık kategoride bilgi taşıyor.
   - Yıl başlıkları çok büyük (3,4rem) ve yanlarında sayaç var.
   - Öneri: yelpaze kalksın, süzgeçler başlığın hemen altına gelsin, kapaklar ilk ekranda başlasın.

4. **Kapak ızgaralarında hizalama.** (Ö1, K)
   - Kare albüm kapakları ile 2:3 afişler aynı ızgarada karışınca başlıklar farklı hizalardan başlıyor: Şu sıralar, Yıl özeti ve liste sayfaları.
   - Öneri: ana sayfanın mobil rafındaki çözüm. Her kapak aynı 2:3 alana otursun, kare olanlar alta yaslansın.

5. **Hakkımda.** (Ö1, O)
   - Başlık karosunda yalnızca "Hakkımda" yazıyor ve 190 piksel yer tutuyor. Metin kısaysa sol sütunun altı boş kalıyor, çünkü yan sütun daha uzun.
   - Yan sütundaki hesaplar alt bilgide ve menüde de var; "Şu sıralar" kutusu ana sayfayı ve Şu sıralar sayfasını tekrar ediyor.
   - Öneri: sitenin "bio" sayfası olarak en güçlü sayfa olmalı. Portre ile ilk paragraf tek bir açılış karosunda dursun; ardından metin; hesaplar tek yerde.

6. **Bağlantılar.** (Ö2, O)
   - Ana sayfanın eski mobil tasarımı burada duruyor: her satırın üstünde etiket var.
   - İkinci yeni yazı "Önceki yazı" diye etiketlenmiş (`Links.astro:42`); yanlış.
   - Öneri: sayfa ana sayfanın mobil görünümüyle aynı dili konuşsun ya da yalnızca hesaplar ve elle eklenen bağlantılarla sınırlansın. Karar sizin: iki sayfa bugün aynı işi yapıyor.

7. **İstatistik ve Yıl özeti.** (Ö2, O)
   - İstatistik'in tepesindeki dört sayı karosu alt bilgiyi tekrar ediyor. "Yıllara göre" karosunun yarısı boş. En alttaki "Favoriler / Toplam" satırı başka bir yazı tipiyle çizilmiş.
   - Yıl özeti 3665 piksel; tepede tek başına bir "3 yazı" karosu duruyor.
   - Öneri: iki sayfa da ana sayfadaki yıl şeridinin dilini kullansın (büyük sayı, orantılı çubuk, altında sayılar).

8. **Arama.** (Ö2, K)
   - Başlık karosu arama alanını aşağı itiyor. Sorgu yokken sayfa boş.
   - `autofocus` mobilde klavyeyi kendiliğinden açıyor (`Search.astro:29`).
   - Öneri: arama alanı sayfanın en üstünde olsun. Sorgu yokken son yazılar ve etiketler görünsün.

9. **Şu sıralar.** (Ö2, K)
   - Süren bir şey yokken düz bir cümle çıkıyor. Sayfanın yazılı bir girişi görünmüyor. Alttaki "Son yazı" satırı ana sayfayı tekrar ediyor.
   - Öneri: yazılı giriş alanı doldurulmuşsa en üstte dursun. Boş durum bir sonraki adımı göstersin.

10. **Abonelik.** (Ö2, K)
    - Aynı cümle üç kez söyleniyor: başlık tanıtımı, form başlığı ve form açıklaması (`Subscribe.astro:30-31`).
    - Öneri: tek cümle kalsın. Yerine abonenin ne alacağı gelsin: son bültenlerin başlıkları, gönderim sıklığı.

11. **Kayıt sayfası.** (Ö2, K)
    - Sitenin en derli toplu sayfası. Küçük işler: tarih başlığın üstünde etiket gibi duruyor, "Listeler" etiketi gereksiz, ilgili kayıtlar bölümünün başlığı "Son eklenenler".

12. **Etiketler ve Seriler.** (Ö1, K)
    - **Hata:** etiket sayısının stili yalnızca `Posts.astro:105`'te tanımlı. Etiketler ve Arama sayfalarında sayı etikete yapışık çıkıyor ("kitap1").
    - Seriler sayfası boşken "Henüz yayımlanmış yazı yok." diyor; mesaj yanlış.

---

## 4. Aşama C: Eklenebilecekler (Ö2–Ö3)

Sade yapı tercihine göre yalnızca mevcut kavramlarla yapılabilenler.

1. **Ana sayfada kısa bir "ben kimim".** (Ö2, K) Profil karosunda bugün yalnızca slogan var. İki satırlık bir tanıtım ve varsa "Projeler" kategorisinin karosu, ziyaretçinin ilk sorusunu ana sayfada yanıtlar.
2. **Yazının sonunda tek bir sonraki adım.** (Ö2, K) Bugün önceki yazı, ilgili yazılar, abonelik ve yorumlar art arda geliyor. Tek bir "sıradaki yazı" listesi daha çok tıklanır.
3. **Tasarlanmış boş durumlar.** (Ö2, K) Boş durumların çoğu satır içi stille yazılmış tek cümle (`Posts.astro:80`, `Media.astro:103`, `Lists.astro:27` ve diğerleri). Ortak bir boş durum parçası ne olduğunu ve nereye gidileceğini söyler.
4. **Paylaşım kartlarını yeni dile uydurmak.** (Ö2, O) `/og` görsellerine bakmadım. Ana sayfa değiştiğine göre aynı dili konuştukları doğrulanmalı.
5. **İç sayfalarda açık tema turu.** (Ö2, K) Ana sayfada açık temayı denedim; iç sayfalarda denemedim.
6. **Arama için anında sonuç.** (Ö3, O) Menüdeki ⌘K bugün arama sayfasına götürüyor. Sayfa değiştirmeden sonuç gösteren bir pencere düşünülebilir, ama 3 KB'lık JS bütçesini zorlar.

---

## 5. Aşama D: Erişilebilirlik ve küçük düzeltmeler (Ö1–Ö2)

- **Dokunma hedefleri.** (Ö1, K) 44 pikselin altında kalanlar:
  - etiket hapları: yaklaşık 26 piksel (`global.css:761`)
  - süzgeçler (`:797`)
  - içindekiler bağlantıları (`Post.astro:274`)
  - İstatistik çubukları ve sıralama bağlantıları (`Stats.astro:156,187`)
  - yorumlardaki "Yanıtla"

  Kaba işaretçi kuralı (`global.css:699-707`) bunları kapsamıyor.
- **Başlık sırası.** (Ö1, K) Liste sayfasında h1'den h3'e atlanıyor (`List.astro:59`). Listeler sayfasında hiç h2 yok.
- **Form hataları.** (Ö1, K)
  - İletişim formunda hata tek genel uyarı; alan başına işaret yok (`Contact.astro:35-42`).
  - Alt bilgideki abonelik formunun hatası ancak `/abonelik` sayfasına gidince görünüyor.
- **Kırık ya da yanlış durumlar.** (Ö1, K)
  - Alt bilgideki "Yıl özeti" bağlantısı içerik yokken 404'e gidiyor (`Base.astro:116`).
  - Yıl özetindeki devre dışı sayı karosu hâlâ odaklanabilir bir bağlantı (`Year.astro:48`).
  - Hakkımda ve serbest sayfalar boşken "Henüz kayıt yok." yazıyor (`About.astro:39`, `Page.astro:33`).
  - Form kapalıysa ve bağlantı yoksa İletişim sayfası boş çıkıyor.
- **Hareket.** (Ö2, K) Azaltılmış hareket tercihine bağlı olmayanlar: menüdeki ok dönüşleri (`global.css:485,489,574-575`), basma ölçeklemeleri (`:367,470`), menü noktası (`:306`).
- **Yalnızca renkle anlatım.** (Ö2, K) İstatistik'teki yıl çubuklarının açıklaması ekran okuyucudan gizli; gören kullanıcı için tek işaret renk (`Stats.astro:49-50`).
- **Küçükler.** (Ö2, K)
  - Favori işareti açık temada da koyu temanın pembesiyle çiziliyor (`global.css:779`).
  - Üstteki ve mobildeki menü aynı adı taşıyor (`Base.astro:220,269`).
  - Süzgeçlerde `aria-current="true"` yerine `page` olmalı (`Year.astro:95`).
  - Köşe yarıçapı belirteçleri var ama sayfalarda sekiz ayrı elle yazılmış değer kullanılıyor.
  - 48, 50 ve 56rem kırılma noktaları birbirine çok yakın.
  - Kart başına yıldızlar 10 SVG yolu çiziyor; 60 kayıtlık sayfada 600 yol eder.
  - Ana sayfadaki kitap kenarı gölgesi sıcak gri tonlar kullanıyor (`Home.astro:410`); soğuk griye çekilebilir.

---

## 6. Bilerek önerilmeyenler

- **Yeni bir renk ya da yazı sistemi.** Belirteçler sağlam; sorun kullanımın tutarsızlığı.
- **Daha çok hareket.** Giriş animasyonu ve üzerine gelme tepkileri yeterli; yenisi eklenmemeli.
- **Kaydırmalı şeritler (carousel).** Az öğe için ızgara daha iyi; içerik ekran dışında kalmaz.
- **Ziyaretçi tarafına istemci çatısı.** 3 KB'lık JS bütçesi korunmalı.

---

## 7. Önerilen sıra

| Sıra | Kapsam | Neden önce |
|---|---|---|
| 1 | Aşama A'nın 1–4. maddeleri: başlık karosu, sayılar, bölüm başlıkları, haplar | Tek yerden 17 sayfayı değiştirir; iki tasarım dilini bire indirir |
| 2 | Aşama B'deki iki hata (mobil kapak boşluğu, etiket sayısı) ve Aşama D'nin Ö1 maddeleri | Küçük ve görünür |
| 3 | Yazı sayfası | En çok okunacak sayfa; en çok etiket ve tekrar burada |
| 4 | Yazılar listesi, kategori sayfası, kapak hizalaması | Aynı liste dilini paylaşırlar |
| 5 | Hakkımda ve Bağlantılar | "Bio" amacına en yakın iki sayfa |
| 6 | İstatistik, Yıl özeti, Arama, Şu sıralar, Abonelik | Daha az ziyaret edilirler |
| Sonrası | Aşama C ve Aşama D'nin kalanları | Gerçek içerik ve ziyaret verisi geldikçe |

Bu sıra deneme içeriğiyle çıkarıldı. Site yayına girip gerçek yazılar ve kayıtlar eklendikten sonra en çok ziyaret edilen sayfalara göre yeniden bakılmalı.
