// Bot: dört seviye. 1 Kolay, 2 Orta, 3 Zor, 4 Çok zor.
// Motor durumunu kopyalayıp üzerinde arama yapar, asıl oyunu değiştirmez.
(function (kok) {
  'use strict';
  const M = (typeof module !== 'undefined' && module.exports) ? require('./motor.js') : kok.Motor;

  function kopya(d) {
    return {
      tohum: d.tohum, tahta: d.tahta, tasSayisi: d.tasSayisi,
      hucre: d.hucre.map(r => r.slice()),
      hamleler: d.hamleler.slice(),
      sira: d.sira, kalan: d.kalan.slice(), bitti: d.bitti,
    };
  }

  // Hızlı hamle üretimi (motor ile aynı kural)
  function hamleler(d) {
    if (d.kalan[d.sira] <= 0) return [];
    const { en, boy, bolge } = d.tahta;
    const h = d.hamleler, n = h.length;
    const son = n ? h[n - 1] : null;
    const y1 = n >= 1 ? bolge[h[n - 1].y][h[n - 1].x] : -1;
    const y2 = n >= 2 ? bolge[h[n - 2].y][h[n - 2].x] : -1;
    const liste = [];
    if (!son) {
      for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) if (d.hucre[y][x] === -1) liste.push(x, y);
      return liste;
    }
    for (let x = 0; x < en; x++) {
      const y = son.y;
      if (d.hucre[y][x] === -1) { const b = bolge[y][x]; if (b !== y1 && b !== y2) liste.push(x, y); }
    }
    for (let y = 0; y < boy; y++) {
      const x = son.x;
      if (y !== son.y && d.hucre[y][x] === -1) { const b = bolge[y][x]; if (b !== y1 && b !== y2) liste.push(x, y); }
    }
    return liste;
  }

  function uygula(d, x, y) {
    d.hucre[y][x] = d.sira;
    d.hamleler.push({ x, y, oyuncu: d.sira });
    d.kalan[d.sira]--;
    d.sira = 1 - d.sira;
  }
  function geriAl(d) {
    const h = d.hamleler.pop();
    d.hucre[h.y][h.x] = -1;
    d.sira = h.oyuncu;
    d.kalan[h.oyuncu]++;
  }

  // Bitmiş oyunun kesin skor farkı (oyuncu p açısından)
  function kesinFark(d, ayar, p) {
    const s = M.puanla(d, ayar);
    return s.toplam[p] - s.toplam[1 - p];
  }

  // Sezgisel değerlendirme (oyuncu p açısından). Kesinleşmiş bölgeler tam,
  // çekişmeli bölgeler oranla sayılır; seçmeli kurallar yarım ağırlıkla eklenir.
  function degerlendir(d, ayar, p) {
    const t = d.tahta;
    let v = 0;
    for (const b of t.bolgeler) {
      let a = 0, c = 0, e = 0;
      for (const [x, y] of b.hucreler) {
        const h = d.hucre[y][x];
        if (h === p) a++; else if (h === -1) e++; else if (h === 1 - p) c++;
      }
      if (a - c > e) v += b.deger;
      else if (c - a > e) v -= b.deger;
      else if (a + c > 0) v += b.deger * 0.6 * (a - c) / (a + c + e);
    }
    if (ayar.alanBonusu) v += 0.5 * (M.enBuyukGrup(d, p) - M.enBuyukGrup(d, 1 - p));
    if (ayar.cizgiBonusu) v += 0.5 * (M.cizgiPuani(d, p).toplam - M.cizgiPuani(d, 1 - p).toplam);
    return v;
  }

  // Negamax + alfa-beta. Dönen değer: sırası gelen oyuncu açısından.
  function ara(d, derinlik, alfa, beta, ayar, saat) {
    if (saat.bitis && (++saat.say & 255) === 0 && Date.now() > saat.bitis) saat.kesildi = true;
    const liste = hamleler(d);
    if (!liste.length) return kesinFark(d, ayar, d.sira) * 1000;
    if (derinlik === 0) return degerlendir(d, ayar, d.sira);
    let en = -Infinity;
    for (let i = 0; i < liste.length; i += 2) {
      uygula(d, liste[i], liste[i + 1]);
      const s = -ara(d, derinlik - 1, -beta, -alfa, ayar, saat);
      geriAl(d);
      if (saat.kesildi) return 0;
      if (s > en) en = s;
      if (en > alfa) alfa = en;
      if (alfa >= beta) break;
    }
    return en;
  }

  // Kök: her hamlenin puanı, sıralı
  function kokAra(d, derinlik, ayar, saat, sira) {
    const sonuc = [];
    let alfa = -Infinity;
    for (const [x, y] of sira) {
      uygula(d, x, y);
      const s = -ara(d, derinlik - 1, -Infinity, -alfa, ayar, saat);
      geriAl(d);
      if (saat.kesildi) return null;
      sonuc.push({ x, y, s });
      if (s > alfa) alfa = s;
    }
    sonuc.sort((a, b) => b.s - a.s);
    return sonuc;
  }

  function rastgeleSec(liste, r) { return liste[Math.floor(r() * liste.length)]; }

  // Ana giriş. seviye 1..4. Dönen [x, y].
  function hamleSec(durum, seviye, ayar = {}, r = Math.random) {
    const d = kopya(durum);
    const duz = hamleler(d);
    const liste = [];
    for (let i = 0; i < duz.length; i += 2) liste.push([duz[i], duz[i + 1]]);
    if (!liste.length) return null;
    if (liste.length === 1) return liste[0];

    // Tek adımlık değerlendirme (hamle sıralama ve kolay/orta için)
    const tek = liste.map(([x, y]) => {
      uygula(d, x, y);
      const s = hamleler(d).length ? -degerlendir(d, ayar, d.sira) : kesinFark(d, ayar, 1 - d.sira) * 1000;
      geriAl(d);
      return { x, y, s };
    }).sort((a, b) => b.s - a.s);

    if (seviye <= 1) {
      // Kolay: çoğunlukla rastgele, bazen iyi hamle
      if (r() < 0.5) return [tek[0].x, tek[0].y];
      const c = rastgeleSec(liste, r);
      return c;
    }
    if (seviye === 2) {
      // Orta: 2 hamle ileri bakar (kendi + rakip), bazen ikinci en iyiyi seçer
      const s = kokAra(d, 2, ayar, {}, tek.map(h => [h.x, h.y]));
      const sec = (r() < 0.2 && s.length > 1) ? s[1] : s[0];
      return [sec.x, sec.y];
    }
    const sira = tek.map(h => [h.x, h.y]);
    if (seviye === 3) {
      // Zor: 4 hamle ileri
      const s = kokAra(d, 4, ayar, {}, sira);
      return [s[0].x, s[0].y];
    }
    // Çok zor: süre sınırlı, derinleşen arama
    const saat = { bitis: Date.now() + (ayar.botSure || 900), say: 0, kesildi: false };
    let enIyi = [tek[0].x, tek[0].y];
    let siraliListe = sira;
    for (let derinlik = 2; derinlik <= 12; derinlik++) {
      const s = kokAra(d, derinlik, ayar, saat, siraliListe);
      if (!s) break;
      enIyi = [s[0].x, s[0].y];
      siraliListe = s.map(h => [h.x, h.y]);
      if (Math.abs(s[0].s) >= 1000) break; // sonuç kesinleşti
    }
    return enIyi;
  }

  const api = { hamleSec, degerlendir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else kok.Bot = api;
})(typeof window !== 'undefined' ? window : globalThis);
