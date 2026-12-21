# Bölge

İki kişilik yerleştirme ve alan oyunu. Telefonda tarayıcıdan oynanır.

- Aynı telefonda iki kişi ya da 4 seviyeli bota karşı
- Bölge şekli: serbest (L, Z, T…) ya da dikdörtgen
- Tahta: 8×8 kare ya da her oyunda farklı dış hat (64 hücre)
- Seçmeli alan ve çizgi kuralları

## Dosyalar

- `index.html`, `stil.css`: sayfa ve görünüş
- `motor.js`: tahta üretimi, hamle kuralı, puanlama (DOM'a dokunmaz; aynı tohum + aynı hamle listesi = aynı oyun)
- `bot.js`: bot (alfa-beta arama)
- `arayuz.js`: ekranlar, dokunma, ses
- `cevrimici.js`: iki telefonda oyun (Firebase e-posta girişi, oda kur/katıl, canlı hamle, maç arşivi, istatistik)
- `config.js`: Firebase web ayarı (gizli değil)
- `database.rules.json`: Realtime Database kuralları. **GitHub'a yüklemek kuralları Firebase'e göndermez**; Firebase Console > Realtime Database > Rules ekranına yapıştırıp Publish edilmeli.

Yayın: GitHub Pages, `main` dalının kökü.
