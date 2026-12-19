# Dwarf Ambitions (prototip)

*Clear the neighborhood. Earn your title.*

2006'da Plüton gezegenlikten çıkarıldı, çünkü "yörüngesinin çevresini temizleyememişti". Kütlesi, kendi bölgesindeki diğer cisimlerin toplamının yalnızca ~0,07 katı. Bu oyunda Plüton bu durumu düzeltmeye çalışıyor.

## Çalıştırma
`index.html` dosyasını tarayıcıda aç. Kurulum yok, tek dosya.

## Kontroller
- **WASD / ok tuşları:** Plüton'u hareket ettir (nitrojen jetleri)
- **Yakındaki bir cisme tıkla, geri çek, bırak:** sapan atışı
- **Fare tekerleği:** yakınlaştırma · **U:** yükseltmeler · **Esc:** duraklat

## Oynanış
- **Yörünge Hâkimiyeti** = Plüton'un kütlesi / bölgedeki diğer her şeyin kütlesi. 1,00× olunca Plüton gezegen olur.
- Cisimleri **sola, Güneş'e doğru** fırlat, kuyruklu yıldız olsunlar: ün (★) kazanırsın. Diğer kenarlara atılanlar derin kuşağa gider, daha az ün verir. Kenardan çıkmak için hız > 200 gerekir.
- Küçük taşlara çarparak onları **yutarsın**. Kütlelerinin bir kısmı Plüton'a eklenir, gerisi buharlaşır.
- **Neptün** düzenli aralıklarla geçer. Çekim alanına attığın cisimler ×2 ünle kuyruklu yıldız olur. Plüton, 3:2 rezonans sayesinde güvendedir.
- Hızlı fırlatılan taşlar başka taşlara çarpınca parçalanır, yavaş çarpanlar birleşir.
- Özel sakinler: Eris (Plüton'dan ağır), dönen Haumea (Spin Brake gerekir), Makemake, Gonggong, Quaoar, kardan adam Arrokoth.
- İlerleme tarayıcıya (localStorage) otomatik kaydedilir.

## Sonraki adımlar (fikir)
- Prestij: Eris / Makemake / Ceres kampanyaları, her birinin kendine özgü fiziği
- Neptün rezonansını kırma görevi (Triton engelleri)
- Müzik ve ses tasarımı, Steam kabuğu (`desktop/` içindeki Electron + steamworks.js altyapısı)
