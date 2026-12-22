// Ağır hesapları arka planda yapar (bot hamlesi, günlük bulmaca): ekran donmasın.
importScripts('motor.js?v=2612221130', 'bot.js?v=2612221130', 'motor3.js?v=2612221130', 'bot3.js?v=2612221130', 'usta.js?v=2612221130', 'bulmaca.js?v=2612221130');
self.onmessage = e => {
  const m = e.data;
  let sonuc = null;
  try {
    if (m.islem === 'bulmaca') sonuc = Bulmaca.uret(m.tarih);
    else if (m.islem === 'rakip') sonuc = Bulmaca.rakipHamlesi(m.durum);
    else if (m.islem === 'deger') sonuc = Bulmaca.deger(m.durum);
    else sonuc = BotSec(m.durum, m.seviye, m.ayar);
  } catch (err) { sonuc = null; }
  self.postMessage({ no: m.no, hamle: sonuc });
};
