// Botu arka planda çalıştırır: uzun düşünürken ekran donmasın.
importScripts('motor.js?v=2612221030', 'bot.js?v=2612221030', 'motor3.js?v=2612221030', 'bot3.js?v=2612221030', 'usta.js?v=2612221030');
self.onmessage = e => {
  const { no, durum, seviye, ayar } = e.data;
  let hamle = null;
  try { hamle = BotSec(durum, seviye, ayar); } catch (err) { hamle = null; }
  self.postMessage({ no, hamle });
};
