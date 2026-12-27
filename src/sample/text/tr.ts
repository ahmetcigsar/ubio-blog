import type { SampleText } from '../../lib/server/sample-content';

export default {
  categories: {
    travel: { title: 'Gezi', intro: 'Işık, su ve uzun yürüyüşler.' },
    kitchen: { title: 'Mutfak', intro: 'Kısa tarifler, iyi alışkanlıklar.' },
    design: { title: 'Tasarım', intro: 'İkinci kez bakmaya değer şeyler.' },
    guide: { title: 'Rehber', intro: 'Bu sitenin nasıl çalıştığı, iki kısa yazıda.' },
  },
  posts: {
    welcome: {
      title: 'Yeni sitenize hoş geldiniz',
      excerpt: 'Bu bir örnek yazı. Siteyi gezin, istediğinizi değiştirin; kendi yazılarınızı yayımlamaya hazır olunca örnekleri silin.',
      tags: ['başlangıç'],
      alt: 'İlk ışıkta karlı dağ sırtları, vadilerde sis',
      body: `
Gördüğünüz yazılar, kategoriler ve görseller örnektir. Tasarımı içi doluyken değerlendirebilmeniz için buradalar.

## Deneyebileceğiniz üç şey

1. Bu yazıyı panelde açıp başlığını değiştirin. Kaydettiğiniz anda sayfa da değişir.
2. **Görünüm** sayfasından başka bir tema seçin. Yazılar aynı kalır, site yenilenir.
3. Kendi taslağınızı yazın. Yayımlayana kadar ziyaretçiler görmez.

> [!TIP]
> Her şeyi sonradan değiştirebilirsiniz: sitenin adını, renklerini, menüsünü, hatta panelin adresini.

## Örnekleri silmek

Panelin **Özet** sayfasında **Örnek içeriği sil** düğmesine basın. Örnek yazılar, kategorileri ve görselleri birlikte silinir. Değiştirdiğiniz yazı artık sizindir, yerinde kalır.
`,
    },
    editor: {
      title: 'Burada neler yazabilirsiniz',
      excerpt: 'Kutular, tablolar, işaretlenen listeler, kod ve dipnotlar: düzenleyicinin en kullanışlı blokları tek yazıda.',
      tags: ['başlangıç', 'markdown'],
      alt: 'Masada üst üste dizilmiş boyalı tahta bloklar',
      body: `
Düzenleyici metni sitede görüneceği gibi gösterir. Altında düz Markdown vardır; yazdıklarınızı istediğiniz yere taşıyabilirsiniz.

## İşaretlenen liste

- [x] Siteye bir ad ver
- [x] Tema seç
- [ ] İlk yazıyı yaz

## Tablo

| Blok | Ne işe yarar |
| --- | --- |
| Kutu | İpucu ya da uyarı |
| Tablo | Karşılaştırılacak şeyler |
| Dipnot | Akışı bölecek bir ayrıntı |

> [!NOTE]
> Boş bir satırda \`/\` yazınca blokların listesi açılır.

## Kod

\`\`\`js
const minutes = Math.ceil(words / 200);
\`\`\`

> [!DETAILS] Açılıp kapanan bölüm
> Uzun bir açıklama, biri okumak isteyene kadar burada bekleyebilir.

Dipnotlar ana metni kısa tutar.[^1]

[^1]: Bunun gibi.
`,
    },
    dunes: {
      title: 'Kumullarda yürümek: ışık, kum ve ayakkabı',
      excerpt: 'Erken çıkın, sırtları izleyin ve gerekeceğini düşündüğünüzden fazla su alın.',
      tags: ['ışık', 'yürüyüş'],
      alt: 'Alçak güneşte keskin sırtlı kum tepeleri',
      body: `
Kumullar en güzel, güneş alçaktayken görünür. Günün ilk ve son saatinde her kıvrımın gölgesi düşer, kum da yürünecek kadar serindir.

## Sırtı izleyin

Rüzgâra bakan yüz sıkı, korunaklı yüz yumuşaktır. Sırt boyunca yürürseniz daha az batar, daha çok şey görürsünüz.

## Yanınıza alın

- İçeceğinizi düşündüğünüzden fazla su
- Rüzgâra karşı ince bir atkı
- Bileği kapatan ayakkabı
- Şarjı dolu bir telefon ve internetsiz çalışan bir harita

> [!WARNING]
> Rüzgâr ayak izlerini çabuk kapatır. Yola çıkmadan bir işaret noktası seçin ve ne zaman döneceğinizi birine söyleyin.
`,
    },
    sea: {
      title: 'Deniz kıyısında, karanlıktan önceki saat',
      excerpt: 'Gün batımında ışık neden bu kadar hızlı değişir ve herhangi bir makineyle nasıl yakalanır?',
      tags: ['ışık', 'fotoğraf'],
      alt: 'Koyu, dalgalı denizin üstünde ufka yaklaşmış güneş',
      body: `
Güneş ufka yaklaşınca ışığı, öğlene göre çok daha kalın bir hava katmanından geçer. Mavinin çoğu yolda saçılır, geriye kırmızı ve altın rengi kalır.

## Basit bir plan

1. Kırk dakika erken gidin ve ön plana koyacak bir şey bulun: bir kaya, bir iskele, bir dalga.
2. Makineyi düz tutun. Eğik ufuk ilk fark edilen şeydir.
3. Pozlamayı gökyüzüne göre yapın. Koyu su sonradan kolayca açılır, patlamış gökyüzü geri gelmez.
4. Güneş batınca kalkmayın. En yumuşak renkler çoğu zaman on ila yirmi dakika sonra gelir.

Bir kez de arkanıza dönün: ışığın orada düştüğü yer daha iyi bir fotoğraf olabilir.
`,
    },
    citrus: {
      title: 'On dakikada narenciye salatası',
      excerpt: 'İki portakal, bir limon ve bıçakla biraz sabır.',
      tags: ['tarif', 'pratik'],
      alt: 'Mavi masada bir kâse portakal ve limon, önünde iki yarım meyve',
      body: `
## İki kişilik

- 2 portakal
- 1 limon
- 1 tatlı kaşığı bal
- 1 yemek kaşığı zeytinyağı
- Birkaç nane yaprağı ve bir tutam tuz

## Yapılışı

1. Portakalların altını ve üstünü kesin, dik koyup kabuğu yukarıdan aşağıya dilimleyerek alın.
2. Meyveyi kurşun kalem kalınlığında yuvarlaklar hâlinde doğrayın. Suyunu ayırın.
3. Bu suyu bal, yağ, tuz ve yarım limonun suyuyla karıştırın.
4. Meyvenin üstüne dökün, naneyi ekleyin ve beş dakika bekleyin.

> [!TIP]
> Tuz portakalın tatlılığını ortaya çıkarır. Bir tutam yeter.
`,
    },
    coffee: {
      title: 'Üç küçük değişiklikle daha iyi kahve',
      excerpt: 'Yeni makine gerekmez: bir tartı, taze çekirdek ve biraz sabır işin çoğunu görür.',
      tags: ['kahve', 'alışkanlık'],
      alt: 'Ahşap masada benekli bir fincan kahve, yanında iki kitap ve bir kaşık',
      body: `
Kötü çıkan kahvenin nedeni çoğu zaman basittir. Her seferinde tek bir şeyi değiştirin ve farkı tadın.

## 1. Tartın

250 gram suya 15 gram kahveyle başlayın. Hafif mi geldi? Bir dahakine bir gram ekleyin.

## 2. Demlemeden hemen önce öğütün

Öğütülmüş kahve kokusunu çabuk kaybeder. Öğütücünüz yoksa küçük paket alın ve ağzını iyi kapatın.

## 3. Suyu dinlendirin

Kaynayan suyu ocaktan alın ve dökmeden önce yarım dakika bekleyin.

| Tadı | Deneyin |
| --- | --- |
| Ekşi | Daha ince öğütün |
| Acı | Daha kalın öğütün |
| Yavan | Daha taze çekirdek alın |
`,
    },
    stairs: {
      title: 'Bir merdiven tasarım hakkında ne öğretir?',
      excerpt: 'İyi bir merdiveni kimse fark etmez. İyi bir sayfa için de aynısı geçerlidir.',
      tags: ['mimari', 'tasarım'],
      alt: 'Tepesinde mavi bir vazo, arkasında bir kemer olan kiremit rengi merdiven',
      body: `
İşini iyi yapan bir merdiveni kimse düşünmez. Ayak her basamağı bakmadan bulur, çünkü hepsi bir öncekiyle aynı yüksekliktedir.

## Ritim

Biraz daha yüksek tek bir basamak, insanların tökezlemesine yeter. Bir sayfa ya da form da farklı değildir: bir ritim kurun ve bozmayın.

## Soluklanacak yer

Uzun merdivenlerin sahanlığı olur. Uzun metinlere de gerekir: bir başlık, bir görsel, boş bir satır.

## Çıkmak için bir neden

Görseldeki kemerin içinde yalnızca koyu mavi bir şekil görünür ve arkasında ne olduğunu merak edersiniz. İnsanlara merak edecekleri bir şey verin.
`,
    },
    window: {
      title: 'Bir duvar, bir pencere, bir öğleden sonra',
      excerpt: 'Küçük bir bakma alıştırması: ışığın duvarda ilerleyişini izleyin ve değişenleri yazın.',
      tags: ['ışık', 'tasarım'],
      alt: 'Turuncu duvarda pencere ışığı, önünde yeşil dallı bir vazo',
      body: `
Öğleden sonra güneş alan bir duvar seçin. Önüne tek bir nesne koyun ve yarım saatte bir bakın.

## Neleri yazmalı

- Işığın kenarı nerede?
- Gölge ne renk? (Nadiren gridir.)
- Daha önce görmediğiniz neyi şimdi fark ediyorsunuz?

## Neye yarar

Bir renk, üstüne düşen ışıkla değişir. Bir öğleden sonranın ardından rengi adına göre değil, duracağı yerde nasıl göründüğüne göre seçersiniz.
`,
    },
  },
} satisfies SampleText;
