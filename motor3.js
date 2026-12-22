// Küp motoru: 4×4×4 = 64 nokta. Düz tahtadaki kuralın üç boyutlu hali.
// Saf JS, DOM'a dokunmaz. Aynı tohum + aynı hamle listesi = aynı oyun (ağ senkronu için).
//
// Kural farkı: yeni taş, rakibin son taşından geçen herhangi bir düz doğru üzerinde olmalı.
// Doğrular 13 yönde: 3 eksen (x, y, z), 6 yüz çaprazı, 4 cisim çaprazı.
// Son iki taşın bölgesi yine yasak. Bölgeler 2-6 noktalık bitişik küp parçaları.
// Hücre sırası: i = x + 4y + 16z  (z = kat, 0 en alt)
(function (kok) {
  'use strict';
  const M = (typeof module !== 'undefined' && module.exports) ? require('./motor.js') : kok.Motor;
  const rastgele = M.rastgele;

  const N = 4, NN = 16, T = 64;
  const idx = (x, y, z) => x + N * y + NN * z;
  const XYZ = Array.from({ length: T }, (_, i) => [i % N, Math.floor(i / N) % N, Math.floor(i / NN)]);
  const KOMSU6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const icinde = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < N && y < N && z < N;

  // Her hücrenin 6 komşusu (önceden hesaplı)
  const KOMSULAR = XYZ.map(([x, y, z]) => KOMSU6
    .map(([a, b, c]) => [x + a, y + b, z + c]).filter(p => icinde(...p)).map(p => idx(...p)));

  // İki hücre aynı düz doğru üzerinde mi (13 yön)?
  // Fark vektörünün sıfır olmayan bileşenleri eşit büyüklükte olmalı.
  const AYNI_DOGRU = (() => {
    const t = new Uint8Array(T * T);
    for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) {
      if (i === j) continue;
      const [a, b, c] = XYZ[i], [d, e, f] = XYZ[j];
      const v = [Math.abs(a - d), Math.abs(b - e), Math.abs(c - f)].filter(k => k > 0);
      t[i * T + j] = v.every(k => k === v[0]) ? 1 : 0;
    }
    return t;
  })();

  // Küpteki 76 tam doğru (4 nokta): 48 eksen + 24 yüz çaprazı + 4 cisim çaprazı
  const DOGRULAR = (() => {
    const yonler = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      if (!a && !b && !c) continue;
      // her yönü bir kez al (ilk sıfır olmayan bileşen pozitif)
      const ilk = a || b || c;
      if (ilk > 0) yonler.push([a, b, c]);
    }
    const liste = [];
    for (const [a, b, c] of yonler) for (let i = 0; i < T; i++) {
      const [x, y, z] = XYZ[i];
      if (icinde(x - a, y - b, z - c)) continue; // başlangıç değil
      const d = [];
      for (let k = 0; k < N; k++) { const p = [x + a * k, y + b * k, z + c * k]; if (!icinde(...p)) break; d.push(idx(...p)); }
      if (d.length === N) liste.push(d);
    }
    return liste;
  })();

  // Bölgelere ayırma: rastgele büyüyen 2-6 noktalık parçalar; tek kalanlar komşuya katılır.
  // Toplam 14-22 bölge.
  function kupUret(tohum) {
    const r = rastgele(tohum);
    const HAVUZ = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6];
    for (let deneme = 0; deneme < 500; deneme++) {
      const b = new Array(T).fill(-1), parcalar = [];
      const sira = Array.from({ length: T }, (_, i) => i);
      for (let i = T - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [sira[i], sira[j]] = [sira[j], sira[i]]; }
      for (const s of sira) {
        if (b[s] >= 0) continue;
        const hedef = HAVUZ[Math.floor(r() * HAVUZ.length)], no = parcalar.length, p = [s];
        b[s] = no;
        while (p.length < hedef) {
          const aday = [];
          for (const i of p) for (const k of KOMSULAR[i]) if (b[k] < 0 && aday.indexOf(k) < 0) aday.push(k);
          if (!aday.length) break;
          const k = aday[Math.floor(r() * aday.length)];
          b[k] = no; p.push(k);
        }
        parcalar.push(p);
      }
      let tamam = true;
      for (let no = 0; no < parcalar.length; no++) {
        if (parcalar[no].length !== 1) continue;
        const i = parcalar[no][0];
        const aday = [];
        for (const k of KOMSULAR[i]) { const q = b[k]; if (q !== no && parcalar[q].length < 6 && aday.indexOf(q) < 0) aday.push(q); }
        if (!aday.length) { tamam = false; break; }
        aday.sort((p, q) => parcalar[p].length - parcalar[q].length || p - q);
        parcalar[aday[0]].push(i); b[i] = aday[0]; parcalar[no] = [];
      }
      if (!tamam) continue;
      const dolu = parcalar.filter(p => p.length);
      if (dolu.length < 14 || dolu.length > 22) continue;
      if (dolu.filter(p => p.length === 2).length > 7) continue;
      const bolge = new Array(T).fill(-1);
      const bolgeler = dolu.map((p, no) => {
        p.sort((a, c) => a - c);
        for (const i of p) bolge[i] = no;
        return { hucreler: p, deger: p.length };
      });
      return { N, boyut: 3, bolge, bolgeler, hucreSayisi: T };
    }
    throw new Error('Küp üretilemedi');
  }

  function yeniOyun(tohum, ayar = {}) {
    const tahta = kupUret(tohum);
    const tasSayisi = ayar.tasSayisi || (ayar.karaTas ? 25 : 28);
    return {
      tohum, tahta, tasSayisi, boyut: 3,
      hucre: (() => { // -1 boş, 0/1 oyuncu, -3 kara taş
        const h = new Array(T).fill(-1);
        if (ayar.karaTas) for (const i of M.karaTasYerleri(tohum, tahta.bolgeler.map(b => b.hucreler))) h[i] = -3;
        return h;
      })(),
      hamleler: [], // [{x,y,z,oyuncu}]
      sira: 0, kalan: [tasSayisi, tasSayisi], bitti: false,
    };
  }

  function yasakBolgeler(d) {
    const h = d.hamleler, y = new Set();
    if (h.length >= 1) { const s = h[h.length - 1]; y.add(d.tahta.bolge[idx(s.x, s.y, s.z)]); }
    if (h.length >= 2) { const s = h[h.length - 2]; y.add(d.tahta.bolge[idx(s.x, s.y, s.z)]); }
    return y;
  }

  // Geçerli hamleler, hücre sırası olarak
  function gecerliIndeksler(d) {
    if (d.bitti || d.kalan[d.sira] <= 0) return [];
    const son = d.hamleler[d.hamleler.length - 1];
    const s = son ? idx(son.x, son.y, son.z) : -1;
    const yasak = yasakBolgeler(d);
    const liste = [];
    for (let i = 0; i < T; i++) {
      if (d.hucre[i] !== -1) continue;
      if (s >= 0 && !AYNI_DOGRU[s * T + i]) continue;
      if (yasak.has(d.tahta.bolge[i])) continue;
      liste.push(i);
    }
    return liste;
  }
  const gecerliHamleler = d => gecerliIndeksler(d).map(i => XYZ[i].slice());
  const hamleGecerliMi = (d, x, y, z) => icinde(x, y, z) && gecerliIndeksler(d).indexOf(idx(x, y, z)) >= 0;

  function hamleYap(d, x, y, z) {
    if (!hamleGecerliMi(d, x, y, z)) return false;
    d.hucre[idx(x, y, z)] = d.sira;
    d.hamleler.push({ x, y, z, oyuncu: d.sira });
    d.kalan[d.sira]--;
    d.sira = 1 - d.sira;
    if (gecerliIndeksler(d).length === 0) d.bitti = true;
    return true;
  }

  // En büyük yüzden bitişik (6 yön) grup
  function enBuyukGrup(d, oyuncu) {
    const gor = new Uint8Array(T);
    let enb = 0;
    for (let i = 0; i < T; i++) {
      if (gor[i] || d.hucre[i] !== oyuncu) continue;
      let n = 0;
      const yigin = [i]; gor[i] = 1;
      while (yigin.length) {
        const c = yigin.pop(); n++;
        for (const k of KOMSULAR[c]) if (!gor[k] && d.hucre[k] === oyuncu) { gor[k] = 1; yigin.push(k); }
      }
      if (n > enb) enb = n;
    }
    return enb;
  }

  // Çizgi puanı: tamamı tek oyuncunun olan 4'lük doğrular, her biri 4 puan
  function cizgiPuani(d, oyuncu) {
    const diziler = DOGRULAR.filter(l => l.every(i => d.hucre[i] === oyuncu));
    return { toplam: diziler.length * N, diziler };
  }

  function puanla(d, ayar = {}) {
    const puan = [0, 0];
    const sahip = d.tahta.bolgeler.map(b => {
      const s = [0, 0];
      for (const i of b.hucreler) if (d.hucre[i] >= 0) s[d.hucre[i]]++;
      if (s[0] > s[1]) { puan[0] += b.deger; return 0; }
      if (s[1] > s[0]) { puan[1] += b.deger; return 1; }
      return -1;
    });
    const grup = [enBuyukGrup(d, 0), enBuyukGrup(d, 1)];
    const bonus = [0, 0];
    if (ayar.alanBonusu) {
      if (grup[0] > grup[1]) bonus[0] = grup[0] - grup[1];
      else if (grup[1] > grup[0]) bonus[1] = grup[1] - grup[0];
    }
    const cz = [cizgiPuani(d, 0), cizgiPuani(d, 1)];
    const cizgi = [cz[0].toplam, cz[1].toplam];
    const cBonus = [0, 0];
    if (ayar.cizgiBonusu) {
      if (cizgi[0] > cizgi[1]) cBonus[0] = cizgi[0] - cizgi[1];
      else if (cizgi[1] > cizgi[0]) cBonus[1] = cizgi[1] - cizgi[0];
    }
    const toplam = [puan[0] + bonus[0] + cBonus[0], puan[1] + bonus[1] + cBonus[1]];
    const kazanan = toplam[0] > toplam[1] ? 0 : toplam[1] > toplam[0] ? 1 : -1;
    return { puan, bonus, grup, cizgi, cBonus, diziler: [cz[0].diziler, cz[1].diziler], toplam, sahip, kazanan };
  }

  function yenidenKur(tohum, hamleler, ayar) {
    const d = yeniOyun(tohum, ayar);
    for (const h of hamleler) if (!hamleYap(d, h.x, h.y, h.z)) throw new Error('Geçersiz hamle listesi');
    return d;
  }

  const api = { N, idx, XYZ, KOMSULAR, AYNI_DOGRU, DOGRULAR, kupUret, yeniOyun, yasakBolgeler, gecerliIndeksler,
    gecerliHamleler, hamleGecerliMi, hamleYap, enBuyukGrup, cizgiPuani, puanla, yenidenKur };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else kok.Motor3 = api;
})(typeof window !== 'undefined' ? window : globalThis);
