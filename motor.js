// Oyun motoru: tahta üretimi, hamle kuralı, puanlama.
// Saf JS, DOM'a dokunmaz. Aynı tohum + aynı hamle listesi = aynı oyun (ağ senkronu için).
(function (kok) {
  'use strict';

  // Tohumlu rastgele sayı üreteci (mulberry32)
  function rastgele(tohum) {
    let a = tohum >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function karistir(dizi, r) {
    for (let i = dizi.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [dizi[i], dizi[j]] = [dizi[j], dizi[i]];
    }
    return dizi;
  }

  const KOMSU = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // Tahta üretimi.
  // secenek.sekil: 'serbest' (L, Z, T gibi şekiller) | 'dikdortgen' (1x2, 1x3, 2x2, 2x3)
  // secenek.dizilis: 'kare' (8x8) | 'serbest' (her oyunda farklı dış şekil, en çok 10x10)
  // Her iki durumda 64 hücre. Boş (tahta dışı) hücrelerde bolge = -1.
  // Dönen: { en, boy, bolge: [y][x], bolgeler: [{hucreler:[[x,y]], deger}], hucreSayisi }
  function tahtaUret(tohum, secenek = {}) {
    const sekil = secenek.sekil || 'serbest';
    const dizilis = secenek.dizilis || 'kare';
    const r = rastgele(tohum);
    for (let deneme = 0; deneme < 400; deneme++) {
      const maske = dizilis === 'kare' ? kareMaske(8) : serbestMaske(r, 64, 10);
      if (!maske) continue;
      const sonuc = sekil === 'dikdortgen' ? dikdortgenBol(r, maske) : serbestBol(r, maske);
      if (sonuc) return sonuc;
    }
    throw new Error('Tahta üretilemedi');
  }

  function kareMaske(n) {
    return Array.from({ length: n }, () => Array(n).fill(true));
  }

  // Delik içermeyen, rastgele dış hatlı bağlı 64 hücrelik şekil; sınır kutusu en çok 10x10.
  // Tam 8x8 kare çıkarsa reddedilir.
  function serbestMaske(r, hedef, enCok) {
    const N = enCok;
    const m = Array.from({ length: N }, () => Array(N).fill(false));
    const bas = [Math.floor(N / 2), Math.floor(N / 2)];
    m[bas[1]][bas[0]] = true;
    let say = 1;
    while (say < hedef) {
      const aday = [];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        if (m[y][x]) continue;
        let k = 0;
        for (const [dx, dy] of KOMSU) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < N && ny < N && m[ny][nx]) k++; }
        if (k) aday.push([x, y, k]);
      }
      // Komşusu çok olan hücreler daha olası: şekil toplu kalır ama kenarları girintili olur
      let top = 0;
      const agirlik = aday.map(([, , k]) => { const w = k === 1 ? 1 : k === 2 ? 3.2 : 9; top += w; return w; });
      let t = r() * top, i = 0;
      while (t > agirlik[i]) { t -= agirlik[i]; i++; }
      const [x, y] = aday[Math.min(i, aday.length - 1)];
      m[y][x] = true; say++;
    }
    // Sınır kutusuna kırp
    let x0 = N, x1 = -1, y0 = N, y1 = -1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (m[y][x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const en = x1 - x0 + 1, boy = y1 - y0 + 1;
    if (en === 8 && boy === 8) return null;
    if (en < 7 || boy < 7) return null; // çok uzun ince şekiller olmasın
    const k = Array.from({ length: boy }, (_, y) => Array.from({ length: en }, (_, x) => m[y + y0][x + x0]));
    // Delik kontrolü: dışarıdan taşma ile ulaşılamayan boş hücre olmamalı
    const gor = Array.from({ length: boy + 2 }, () => Array(en + 2).fill(false));
    const yigin = [[0, 0]]; gor[0][0] = true;
    const dolu = (x, y) => x >= 1 && y >= 1 && x <= en && y <= boy && k[y - 1][x - 1];
    let dis = 0;
    while (yigin.length) {
      const [x, y] = yigin.pop(); dis++;
      for (const [dx, dy] of KOMSU) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx > en + 1 || ny > boy + 1 || gor[ny][nx] || dolu(nx, ny)) continue;
        gor[ny][nx] = true; yigin.push([nx, ny]);
      }
    }
    if (dis + hedef !== (en + 2) * (boy + 2)) return null;
    return k;
  }

  function sonuclandir(maske, bolge, bolgeler) {
    const boy = maske.length, en = maske[0].length;
    bolgeler.forEach(b => { b.deger = b.hucreler.length; });
    let hucreSayisi = 0;
    for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) if (maske[y][x]) hucreSayisi++;
    if (bolgeler.length < 14 || bolgeler.length > 22) return null;
    if (bolgeler.filter(b => b.deger === 2).length > 7) return null;
    return { en, boy, bolge, bolgeler, hucreSayisi };
  }

  // Serbest şekilli bölgeler (2..6 hücre)
  function serbestBol(r, maske) {
    const boy = maske.length, en = maske[0].length;
    const bolge = Array.from({ length: boy }, (_, y) => Array.from({ length: en }, (_, x) => maske[y][x] ? -2 : -1));
    const bolgeler = [];
    const boyHavuzu = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6];
    const hucreler = [];
    for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) if (maske[y][x]) hucreler.push([x, y]);
    karistir(hucreler, r);
    const icinde = (x, y) => x >= 0 && y >= 0 && x < en && y < boy;

    for (const [sx, sy] of hucreler) {
      if (bolge[sy][sx] !== -2) continue;
      const hedef = boyHavuzu[Math.floor(r() * boyHavuzu.length)];
      const no = bolgeler.length;
      const uye = [[sx, sy]];
      bolge[sy][sx] = no;
      while (uye.length < hedef) {
        const aday = [];
        for (const [x, y] of uye) for (const [dx, dy] of KOMSU) {
          const nx = x + dx, ny = y + dy;
          if (icinde(nx, ny) && bolge[ny][nx] === -2) aday.push([nx, ny]);
        }
        if (!aday.length) break;
        const [nx, ny] = aday[Math.floor(r() * aday.length)];
        bolge[ny][nx] = no;
        uye.push([nx, ny]);
      }
      bolgeler.push({ hucreler: uye });
    }
    // Tek hücreli bölgeleri komşuya kat (6'yı geçmeden)
    for (let no = 0; no < bolgeler.length; no++) {
      const b = bolgeler[no];
      if (b.hucreler.length !== 1) continue;
      const [x, y] = b.hucreler[0];
      const komsular = [];
      for (const [dx, dy] of KOMSU) {
        const nx = x + dx, ny = y + dy;
        if (icinde(nx, ny) && bolge[ny][nx] >= 0 && bolge[ny][nx] !== no && bolgeler[bolge[ny][nx]].hucreler.length < 6) komsular.push(bolge[ny][nx]);
      }
      if (!komsular.length) return null;
      komsular.sort((a, c) => bolgeler[a].hucreler.length - bolgeler[c].hucreler.length);
      bolgeler[komsular[0]].hucreler.push([x, y]);
      bolge[y][x] = komsular[0];
      b.hucreler = [];
    }
    const yeni = [], esle = {};
    bolgeler.forEach((b, i) => { if (b.hucreler.length) { esle[i] = yeni.length; yeni.push(b); } });
    for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) if (bolge[y][x] >= 0) bolge[y][x] = esle[bolge[y][x]];
    return sonuclandir(maske, bolge, yeni);
  }

  // Dikdörtgen bölgeler: 1x2, 1x3, 2x2, 2x3 (iki yönde). Geri izlemeli döşeme.
  const PARCALAR = [[2, 3, 3], [3, 2, 3], [2, 2, 3.4], [1, 3, 1.6], [3, 1, 1.6], [1, 2, 1], [2, 1, 1]]; // [en, boy, ağırlık]
  function dikdortgenBol(r, maske) {
    const boy = maske.length, en = maske[0].length;
    const bolge = Array.from({ length: boy }, (_, y) => Array.from({ length: en }, (_, x) => maske[y][x] ? -2 : -1));
    const bolgeler = [];
    let adim = 0;
    function sigar(x, y, w, h) {
      if (x + w > en || y + h > boy) return false;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (bolge[y + j][x + i] !== -2) return false;
      return true;
    }
    function siraliParcalar() {
      // Ağırlıklı rastgele sıra
      const l = PARCALAR.map(p => [p, Math.pow(r(), 1 / p[2])]);
      l.sort((a, b) => b[1] - a[1]);
      return l.map(a => a[0]);
    }
    function doldur() {
      if (++adim > 20000) return false;
      let bx = -1, by = -1;
      outer: for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) if (bolge[y][x] === -2) { bx = x; by = y; break outer; }
      if (bx < 0) return true;
      for (const [w, h] of siraliParcalar()) {
        if (!sigar(bx, by, w, h)) continue;
        const no = bolgeler.length, uye = [];
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { bolge[by + j][bx + i] = no; uye.push([bx + i, by + j]); }
        bolgeler.push({ hucreler: uye });
        if (doldur()) return true;
        bolgeler.pop();
        for (const [x, y] of uye) bolge[y][x] = -2;
      }
      return false;
    }
    if (!doldur()) return null;
    return sonuclandir(maske, bolge, bolgeler);
  }

  // Oyun durumu. oyuncu 0 başlar. ayar.sekil / ayar.dizilis tahtayı belirler.
  function yeniOyun(tohum, ayar = {}) {
    const tahta = tahtaUret(tohum, ayar);
    // 64 hücre için 28; kara taşlı oyunda 25 (her zaman yaklaşık 8 hücre boş kalır)
    const tasSayisi = ayar.tasSayisi || Math.floor((tahta.hucreSayisi - 8 - (ayar.karaTas ? 6 : 0)) / 2);
    // -1 boş, 0/1 oyuncu, -2 tahta dışı, -3 kara taş (tarafsız engel)
    const hucre = tahta.bolge.map(satir => satir.map(b => b === -1 ? -2 : -1));
    if (ayar.karaTas) for (const [x, y] of karaTasYerleri(tohum, tahta.bolgeler.map(b => b.hucreler))) hucre[y][x] = -3;
    return {
      tohum, tahta, tasSayisi,
      hucre,
      hamleler: [], // [{x,y,oyuncu}]
      sira: 0,
      kalan: [tasSayisi, tasSayisi],
      bitti: false,
    };
  }

  // Kara taşlar: tohumdan belirlenen 6 tarafsız engel. Her bölgeye en çok bir tane, 2'lik bölgelere hiç konmaz.
  // Hücre listesi verilir (düz tahtada [x,y], küpte sıra numarası); aynı tohum her cihazda aynı yeri verir.
  function karaTasYerleri(tohum, bolgeHucreleri, adet = 6) {
    const r = rastgele((tohum ^ 0x5bd1e995) >>> 0);
    const adaylar = bolgeHucreleri.map((h, i) => i).filter(i => bolgeHucreleri[i].length >= 3);
    karistir(adaylar, r);
    return adaylar.slice(0, adet).map(i => bolgeHucreleri[i][Math.floor(r() * bolgeHucreleri[i].length)]);
  }

  // Yasak bölgeler: son iki hamlenin bölgeleri
  function yasakBolgeler(d) {
    const h = d.hamleler, y = new Set();
    if (h.length >= 1) y.add(d.tahta.bolge[h[h.length - 1].y][h[h.length - 1].x]);
    if (h.length >= 2) y.add(d.tahta.bolge[h[h.length - 2].y][h[h.length - 2].x]);
    return y;
  }

  function gecerliHamleler(d) {
    if (d.bitti || d.kalan[d.sira] <= 0) return [];
    const { en, boy, bolge } = d.tahta;
    const liste = [];
    const son = d.hamleler[d.hamleler.length - 1];
    const yasak = yasakBolgeler(d);
    for (let y = 0; y < boy; y++) {
      for (let x = 0; x < en; x++) {
        if (d.hucre[y][x] !== -1) continue;
        if (son && x !== son.x && y !== son.y) continue;
        if (yasak.has(bolge[y][x])) continue;
        liste.push([x, y]);
      }
    }
    return liste;
  }

  function hamleGecerliMi(d, x, y) {
    return gecerliHamleler(d).some(([a, b]) => a === x && b === y);
  }

  // Hamleyi uygular (durumu değiştirir). Geçersizse false.
  function hamleYap(d, x, y) {
    if (!hamleGecerliMi(d, x, y)) return false;
    d.hucre[y][x] = d.sira;
    d.hamleler.push({ x, y, oyuncu: d.sira });
    d.kalan[d.sira]--;
    d.sira = 1 - d.sira;
    if (gecerliHamleler(d).length === 0) d.bitti = true;
    return true;
  }

  // En büyük yatay/dikey bağlı grup
  function enBuyukGrup(d, oyuncu) {
    const { en, boy } = d.tahta;
    const gor = Array.from({ length: boy }, () => Array(en).fill(false));
    let enb = 0;
    for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) {
      if (gor[y][x] || d.hucre[y][x] !== oyuncu) continue;
      let n = 0;
      const yigin = [[x, y]];
      gor[y][x] = true;
      while (yigin.length) {
        const [cx, cy] = yigin.pop();
        n++;
        for (const [dx, dy] of KOMSU) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < en && ny < boy && !gor[ny][nx] && d.hucre[ny][nx] === oyuncu) {
            gor[ny][nx] = true;
            yigin.push([nx, ny]);
          }
        }
      }
      enb = Math.max(enb, n);
    }
    return enb;
  }

  // Çizgi puanı: yatay, dikey ya da çapraz en az 5 taşlık kesintisiz dizilerin taş sayıları toplamı.
  // Her azami dizi bir kez sayılır (7'lik dizi = 7 puan).
  function cizgiPuani(d, oyuncu) {
    const { en, boy } = d.tahta;
    const yonler = [[1, 0], [0, 1], [1, 1], [1, -1]];
    let toplam = 0;
    const diziler = [];
    for (const [dx, dy] of yonler) {
      for (let y = 0; y < boy; y++) for (let x = 0; x < en; x++) {
        if (d.hucre[y][x] !== oyuncu) continue;
        const px = x - dx, py = y - dy; // dizinin başı mı?
        if (px >= 0 && py >= 0 && px < en && py < boy && d.hucre[py][px] === oyuncu) continue;
        let n = 0, cx = x, cy = y;
        while (cx >= 0 && cy >= 0 && cx < en && cy < boy && d.hucre[cy][cx] === oyuncu) { n++; cx += dx; cy += dy; }
        if (n >= 5) { toplam += n; diziler.push({ x, y, dx, dy, n }); }
      }
    }
    return { toplam, diziler };
  }

  // Puanlama. ayar.alanBonusu / ayar.cizgiBonusu: farklar bonus olarak eklenir.
  function puanla(d, ayar = {}) {
    const puan = [0, 0];
    const sahip = d.tahta.bolgeler.map(b => {
      let s = [0, 0];
      for (const [x, y] of b.hucreler) if (d.hucre[y][x] >= 0) s[d.hucre[y][x]]++;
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

  // Hamle listesinden durumu yeniden kurar (ağdan gelen veriyle senkron için)
  function yenidenKur(tohum, hamleler, ayar) {
    const d = yeniOyun(tohum, ayar);
    for (const h of hamleler) if (!hamleYap(d, h.x, h.y)) throw new Error('Geçersiz hamle listesi');
    return d;
  }

  const api = { rastgele, karaTasYerleri, cizgiPuani, tahtaUret, yeniOyun, gecerliHamleler, hamleGecerliMi, hamleYap, puanla, yenidenKur, yasakBolgeler, enBuyukGrup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else kok.Motor = api;
})(typeof window !== 'undefined' ? window : globalThis);
