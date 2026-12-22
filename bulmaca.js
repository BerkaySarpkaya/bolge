// Günlük bulmaca: tarihten belirlenen, herkese aynı gelen bir oyun sonu konumu.
// Konum: tohumlu sabit bir botla oyun oynatılıp sona birkaç hamle kala durdurulur.
// Hedef: kusursuz oynayan rakibe karşı alınabilecek en iyi sonuç (kesin çözümle hesaplanır).
(function (kok) {
  'use strict';
  const NODE = typeof module !== 'undefined' && module.exports;
  const M = NODE ? require('./motor.js') : kok.Motor;
  const B = NODE ? require('./bot.js') : kok.Bot;
  const U = NODE ? require('./usta.js') : kok.Usta;

  const KALAN = 14;          // bulmacada oynanacak toplam hamle (iki taraf)
  const AYAR = { sekil: 'serbest', dizilis: 'kare' };

  // "2026-12-22" -> sayı
  function tarihTohumu(tarih) {
    let h = 2166136261;
    for (const ch of 'bolge-bulmaca-' + tarih) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }

  // Kesin çözüm: sırası gelen için en iyi skor farkı (oyun sonuna kadar), alfa-beta + tablo
  function cozucu(durum, ayar) {
    const c = U.cekirdek(durum.tahta);
    const s = U.durumKur(c, durum);
    const { hamleler, uygula, geriAl, anahtar } = U.ic;
    const tablo = new Map();
    const listeler = [];
    let dugum = 0;
    function ara(alfa, beta, ply) {
      dugum++;
      const liste = hamleler(c, s, listeler[ply] || (listeler[ply] = []));
      if (!liste.length) return U.puanFarki(c, s, ayar, s.sira);
      const [k1, k2] = anahtar(c, s);
      const k = k1 + ':' + k2;
      const t = tablo.get(k);
      if (t) {
        if (t.tip === 0) return t.v;
        if (t.tip === 1 && t.v >= beta) return t.v;
        if (t.tip === 2 && t.v <= alfa) return t.v;
      }
      const alfa0 = alfa;
      let en = -Infinity;
      const kopya = liste.slice();
      for (const m of kopya) {
        uygula(c, s, m);
        const v = -ara(-beta, -alfa, ply + 1);
        geriAl(c, s);
        if (v > en) en = v;
        if (v > alfa) alfa = v;
        if (alfa >= beta) break;
      }
      if (tablo.size > 1e6) tablo.clear(); // telefonda bellek taşmasın
      tablo.set(k, { v: en, tip: en <= alfa0 ? 2 : en >= beta ? 1 : 0 });
      return en;
    }
    // Kökteki her hamlenin kesin değeri (tam pencereyle)
    function kok() {
      const liste = hamleler(c, s, []).slice();
      return liste.map(m => { uygula(c, s, m); const v = -ara(-Infinity, Infinity, 1); geriAl(c, s); return { hucre: c.koordinat(m), v }; });
    }
    function deger() { return ara(-Infinity, Infinity, 0); }
    return { kok, deger, dugum: () => dugum };
  }

  // Tarih için bulmacayı üretir. Aynı tarih her cihazda aynı sonucu verir.
  function uret(tarih) {
    const taban = tarihTohumu(tarih);
    for (let deneme = 0; deneme < 60; deneme++) {
      const tohum = (taban + deneme * 7919) >>> 0;
      const d = M.yeniOyun(tohum, AYAR);
      const r = M.rastgele(tohum ^ 0xabcdef);
      const hedefHamle = 2 * d.tasSayisi - KALAN;
      while (!d.bitti && d.hamleler.length < hedefHamle) {
        const h = B.hamleSec(d, 2, AYAR, r);
        if (!h) break;
        M.hamleYap(d, h[0], h[1]);
      }
      if (d.bitti || d.hamleler.length < hedefHamle) continue;
      const kokler = cozucu(d, AYAR).kok();
      if (kokler.length < 4) continue;
      const enIyi = Math.max(...kokler.map(k => k.v));
      const enIyiSayisi = kokler.filter(k => k.v === enIyi).length;
      const sirali = kokler.map(k => k.v).sort((a, b) => b - a);
      const orta = sirali[Math.floor(sirali.length / 2)];
      // İyi bulmaca: en iyi hamle az sayıda, sıradan bir hamle belirgin şekilde kötü
      if (enIyiSayisi > 2 || enIyi - orta < 2) continue;
      return { tarih, tohum, ayar: AYAR, hamleler: d.hamleler.map(h => ({ x: h.x, y: h.y })), hedef: enIyi, sira: d.sira, kalan: KALAN, deneme };
    }
    return null;
  }

  // Rakibin hamlesi: kesin en iyi hamlelerden biri (aynı değerdekilerden ilki)
  function rakipHamlesi(durum, ayar = AYAR) {
    const k = cozucu(durum, ayar).kok();
    if (!k.length) return null;
    k.sort((a, b) => b.v - a.v);
    return { hucre: k[0].hucre, v: k[0].v };
  }
  // Sırası gelen açısından kesin değer
  const deger = (durum, ayar = AYAR) => cozucu(durum, ayar).deger();

  const api = { uret, rakipHamlesi, deger, tarihTohumu, KALAN, AYAR };
  if (NODE) module.exports = api;
  else kok.Bulmaca = api;
})(typeof window !== 'undefined' ? window : globalThis);
