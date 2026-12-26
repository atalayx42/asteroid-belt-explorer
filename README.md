# Asteroit Kuşağı ve Madencilik Keşfi

Türkçe arayüzlü, etkileşimli 3D asteroit kuşağı uygulaması. Yörüngeler MPC verisinden, ekonomik değerler Asterank’tan, teleskop kareleri Skymorph / NEAT arşivinden gelir.

## Çalıştırma

Windows’ta `start.bat` dosyasına çift tıklayın veya:

```bash
node server.js
```

Ardından tarayıcıda [http://localhost:8787](http://localhost:8787) adresini açın.

İlk açılışta sunucu MPC kataloğunu indirip `cache/belt.json` içine yazar. Sonraki açılışlar bu önbellekten hızlanır.

## Veri kaynakları

- MPC: `https://www.asterank.com/api/mpc`
- Asterank: `https://www.asterank.com/api/asterank`
- Skymorph arama: `https://www.asterank.com/api/skymorph/search`
- Skymorph görüntü: `fast_image`, gerekirse `image`

Tarayıcı CORS kısıtı yaşamaması için tüm uzak istekler yerel `/api/*` vekili üzerinden geçer. Arşivde kare yoksa uygulama bunu açıkça yazar; sahte teleskop görseli kullanılmaz.

## Kontroller

- Sahneyi sürükleyerek döndürün, tekerlekle yakınlaşın
- Bir asteroide tıklayarak seçin
- Oynat / Duraklat, hız kaydırıcısı ve Kamerayı Sıfırla
- Üstteki arama kutusu veya Ceres, Vesta, Eros, Psyche gibi hızlı seçimler
