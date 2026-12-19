# Dwarf Ambitions

*Clear the neighborhood. Earn your title.*

![Dwarf Ambitions](docs/screenshots/01_title.jpg)

2006'da Plüton gezegenlikten çıkarıldı, çünkü "yörüngesinin çevresini temizleyememişti". Sen **Clyde**'sın, Plüton'un tek temizlikçisi. Drone'un **Venetia**'nın bir planı var: Plüton'u baştan sona yıka, yüzeye çökmüş taşları uzaya fırlat, IAU da kararını geri alsın.

3D, üçüncü şahıs kameralı bir temizlik oyunu. Plüton'un üstünde yürüyorsun: yarıçapı 120 m olan, yüzeyi tek tek yıkanabilen koca bir gezegen (yaklaşık 180.000 m²). Kraterler, Tenzing dağları, Wright Mons buz volkanı ve Tartarus Dorsa'nın bıçak sırtı tepeleri gerçek Plüton'dan alındı.

## Oynanış
- **Basınçlı yıkama:** Plüton, Kuiper tozuna gömülü. Yıkadıkça gerçek yüzey ortaya çıkıyor: bej ovalar, koyu kırmızı Cthulhu bölgesi, kutuplardaki metan buzu ve en önemlisi **Plüton'un kalbi** (Tombaugh Regio). Kalbin batı yarısındaki Sputnik Planitia, konveksiyon hücreleriyle düz bir buz ovası.
- **Tether (çekim ışını):** Taşları yakala, gücünü doldurup fırlat. Kaçış hızı 28. Daha yavaş atılan taş geri düşer ve düştüğü yeri yeniden kirletir.
- **Göktaşları:** Komşular arada bir "uğrar". Yeni taş düşer, düştüğü yer de kirlenir.
- **Karakterler:** Clyde (oyuncu), Venetia (yardımcı drone), Charon (gökyüzünde asılı duruyor, gelgit kilidi yüzünden hiç hareket etmiyor, laf sokuyor), Eris (telsizden taciz ediyor).
- **Yükseltmeler (TAB):** Geniş Nozul, Basınç Pompası, Tether Bobini, Tutunma Botları, Nitrojen Jetpack.
- **Hedef:** Mahalle Temizliği %97. Yüzey temizliğinin ve fırlatılan taşların toplamından hesaplanıyor.

## Kontroller
WASD hareket · Space zıpla (jetpack varsa havada basılı tut) · Fare: bakış
Sol tık: sprey · Sağ tık: tether ile tut / bırak · Taş tutarken sol tıkı basılı tutup bırak: fırlat · TAB: yükseltmeler · Esc: duraklat

İlerleme otomatik kaydedilir (yüzey haritası IndexedDB'de, geri kalanı localStorage'da).

## Grafik
- Bloom, vinyet ve ACES ton eşleme ile son işleme (post-processing), MSAA kenar yumuşatma
- Yüzeyde 8192×4096 kir haritası; yıkanan yer piksel piksel açılıyor ve GPU'ya sadece değişen parça yükleniyor
- Triplanar detay dokusu ve bump mapping (yakından bakınca kum ve buz tanecikleri)
- Plüton'un mavi pusu (atmosfer), Samanyolu, Güneş, Charon ve Neptün
- Gündüz/gece aydınlatması: gece tarafı karanlık, Clyde'ın kafa lambası yanıyor

## Geliştirme
- Kaynak: `src/main.js` (three.js) ve `src/index.template.html`
- `npm install`, ardından `npm run build`: her şeyi tek dosya halinde `index.html`'e paketler. Tarayıcıda çift tıklayınca açılır, internet gerekmez.
- Ekran görüntüleri: `docs/screenshots/`

| | |
|---|---|
| ![](docs/screenshots/03_spraying.jpg) | ![](docs/screenshots/05_portrait.jpg) |
| ![](docs/screenshots/10_heart_aerial.jpg) | ![](docs/screenshots/09_heart_ground.jpg) |
| ![](docs/screenshots/06_tether_hold.jpg) | ![](docs/screenshots/13_night_headlamp.jpg) |
