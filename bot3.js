// Küp botu: düz tahta botuyla aynı yöntem (negamax + alfa-beta), 4×4×4 için.
// Seviyeler: 1 Kolay, 2 Orta, 3 Zor, 4 Çok zor. Dönen [x, y, z].
(function (kok) {
  'use strict';
  const M3 = (typeof module !== 'undefined' && module.exports) ? require('./motor3.js') : kok.Motor3;
  const T = 64;

  function kopya(d) {
    return { tahta: d.tahta, hucre: d.hucre.slice(), hamleler: d.hamleler.map(h => M3.idx(h.x, h.y, h.z)),
      sira: d.sira, kalan: d.kalan.slice() };
  }

  // Hızlı hamle üretimi (motorla aynı kural). d.hamleler burada hücre sırası listesi.
  function hamleler(d) {
    if (d.kalan[d.sira] <= 0) return [];
    const h = d.hamleler, n = h.length, b = d.tahta.bolge;
    const s = n ? h[n - 1] : -1;
    const y1 = n >= 1 ? b[h[n - 1]] : -1, y2 = n >= 2 ? b[h[n - 2]] : -1;
    const liste = [];
    for (let i = 0; i < T; i++) {
      if (d.hucre[i] !== -1) continue;
      if (s >= 0 && !M3.AYNI_DOGRU[s * T + i]) continue;
      if (b[i] === y1 || b[i] === y2) continue;
      liste.push(i);
    }
    return liste;
  }
  function uygula(d, i) { d.hucre[i] = d.sira; d.hamleler.push(i); d.kalan[d.sira]--; d.sira = 1 - d.sira; }
  function geriAl(d) { const i = d.hamleler.pop(); const o = d.hucre[i]; d.hucre[i] = -1; d.sira = o; d.kalan[o]++; }

  function kesinFark(d, ayar, p) { const s = M3.puanla(d, ayar); return s.toplam[p] - s.toplam[1 - p]; }

  function degerlendir(d, ayar, p) {
    let v = 0;
    for (const b of d.tahta.bolgeler) {
      let a = 0, c = 0, e = 0;
      for (const i of b.hucreler) { const h = d.hucre[i]; if (h === p) a++; else if (h === -1) e++; else if (h === 1 - p) c++; }
      if (a - c > e) v += b.deger;
      else if (c - a > e) v -= b.deger;
      else if (a + c > 0) v += b.deger * 0.6 * (a - c) / (a + c + e);
    }
    if (ayar.alanBonusu) v += 0.5 * (M3.enBuyukGrup(d, p) - M3.enBuyukGrup(d, 1 - p));
    if (ayar.cizgiBonusu) {
      // Tam doğrulara ek olarak rakibin dokunmadığı yarı dolu doğrular da biraz sayılır
      for (const l of M3.DOGRULAR) {
        let a = 0, c = 0;
        for (const i of l) { if (d.hucre[i] === p) a++; else if (d.hucre[i] === 1 - p) c++; }
        if (!c && a) v += a === 4 ? 2 : a * a * 0.05; else if (!a && c) v -= c === 4 ? 2 : c * c * 0.05;
      }
    }
    return v;
  }

  function ara(d, derinlik, alfa, beta, ayar, saat) {
    if (saat.bitis && (++saat.say & 255) === 0 && Date.now() > saat.bitis) saat.kesildi = true;
    const liste = hamleler(d);
    if (!liste.length) return kesinFark(d, ayar, d.sira) * 1000;
    if (derinlik === 0) return degerlendir(d, ayar, d.sira);
    let en = -Infinity;
    for (const i of liste) {
      uygula(d, i);
      const s = -ara(d, derinlik - 1, -beta, -alfa, ayar, saat);
      geriAl(d);
      if (saat.kesildi) return 0;
      if (s > en) en = s;
      if (en > alfa) alfa = en;
      if (alfa >= beta) break;
    }
    return en;
  }

  function kokAra(d, derinlik, ayar, saat, sira) {
    const sonuc = [];
    let alfa = -Infinity;
    for (const i of sira) {
      uygula(d, i);
      const s = -ara(d, derinlik - 1, -Infinity, -alfa, ayar, saat);
      geriAl(d);
      if (saat.kesildi) return null;
      sonuc.push({ i, s });
      if (s > alfa) alfa = s;
    }
    sonuc.sort((a, b) => b.s - a.s);
    return sonuc;
  }

  function hamleSec(durum, seviye, ayar = {}, r = Math.random) {
    const d = kopya(durum);
    const liste = hamleler(d);
    const cevir = i => M3.XYZ[i].slice();
    if (!liste.length) return null;
    if (liste.length === 1) return cevir(liste[0]);
    // İlk taş: her yer serbest; arama gereksiz, ortadaki noktalardan biri
    if (!d.hamleler.length) {
      const orta = liste.filter(i => M3.XYZ[i].every(k => k === 1 || k === 2));
      return cevir(orta[Math.floor(r() * orta.length)]);
    }
    const tek = liste.map(i => {
      uygula(d, i);
      const s = hamleler(d).length ? -degerlendir(d, ayar, d.sira) : kesinFark(d, ayar, 1 - d.sira) * 1000;
      geriAl(d);
      return { i, s };
    }).sort((a, b) => b.s - a.s);

    if (seviye <= 1) return cevir(r() < 0.5 ? tek[0].i : liste[Math.floor(r() * liste.length)]);
    if (seviye === 2) {
      const s = kokAra(d, 2, ayar, {}, tek.map(h => h.i));
      return cevir((r() < 0.2 && s.length > 1) ? s[1].i : s[0].i);
    }
    const sira = tek.map(h => h.i);
    if (seviye === 3) {
      // Zor: 3 hamle ileri, süre sınırıyla (küpte dallanma düz tahtadan fazla)
      const saat = { bitis: Date.now() + 1500, say: 0, kesildi: false };
      const s = kokAra(d, 3, ayar, saat, sira) || kokAra(d, 2, ayar, {}, sira);
      return cevir(s[0].i);
    }
    const saat = { bitis: Date.now() + (ayar.botSure || 1200), say: 0, kesildi: false };
    let enIyi = tek[0].i, siraliListe = sira;
    for (let derinlik = 2; derinlik <= 12; derinlik++) {
      const s = kokAra(d, derinlik, ayar, saat, siraliListe);
      if (!s) break;
      enIyi = s[0].i;
      siraliListe = s.map(h => h.i);
      if (Math.abs(s[0].s) >= 1000) break;
    }
    return cevir(enIyi);
  }

  const api = { hamleSec, degerlendir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else kok.Bot3 = api;
})(typeof window !== 'undefined' ? window : globalThis);
