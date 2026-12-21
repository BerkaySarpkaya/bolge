// Botu arka planda çalıştırır: uzun düşünürken ekran donmasın.
importScripts('motor.js', 'bot.js', 'motor3.js', 'bot3.js', 'usta.js');
self.onmessage = e => {
  const { no, durum, seviye, ayar } = e.data;
  let hamle = null;
  try { hamle = BotSec(durum, seviye, ayar); } catch (err) { hamle = null; }
  self.postMessage({ no, hamle });
};
