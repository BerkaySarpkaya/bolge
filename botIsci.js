// Botu arka planda çalıştırır: uzun düşünürken ekran donmasın.
importScripts('motor.js?v=2612220930', 'bot.js?v=2612220930', 'motor3.js?v=2612220930', 'bot3.js?v=2612220930', 'usta.js?v=2612220930');
self.onmessage = e => {
  const { no, durum, seviye, ayar } = e.data;
  let hamle = null;
  try { hamle = BotSec(durum, seviye, ayar); } catch (err) { hamle = null; }
  self.postMessage({ no, hamle });
};
