// Usta bot: düz tahta ve küp için ortak, güçlü arama motoru.
// Negamax + alfa-beta + yer değiştirme tablosu (Zobrist) + katil hamle / geçmiş sıralaması,
// süreye bağlı derinleşen arama. Oyun sonuna yakın kesin sonuca kadar arar.
// Asıl oyunu değiştirmez; durumu kendi düz dizilerine çevirip onun üstünde çalışır.
(function (kok) {
  'use strict';
  const NODE = typeof module !== 'undefined' && module.exports;
  const M = NODE ? require('./motor.js') : kok.Motor;
  const M3 = NODE ? require('./motor3.js') : kok.Motor3;

  // ---------- Tahtayı düz yapıya çevir (tahta başına bir kez) ----------
  const onbellek = new WeakMap();
  function cekirdek(tahta) {
    let c = onbellek.get(tahta);
    if (c) return c;
    c = tahta.boyut === 3 ? kupCekirdek(tahta) : duzCekirdek(tahta);
    // Zobrist anahtarları (iki 32 bit parça)
    const r = M.rastgele(0x5eed);
    const sayi = () => (r() * 4294967296) >>> 0;
    const n = c.n;
    c.z1 = new Uint32Array(n * 2 + n + c.bolgeSayisi + 1); c.z2 = new Uint32Array(c.z1.length);
    for (let i = 0; i < c.z1.length; i++) { c.z1[i] = sayi(); c.z2[i] = sayi(); }
    onbellek.set(tahta, c);
    return c;
  }

  function duzCekirdek(t) {
    const no = Array.from({ length: t.boy }, () => Array(t.en).fill(-1));
    const xy = [];
    for (let y = 0; y < t.boy; y++) for (let x = 0; x < t.en; x++) if (t.bolge[y][x] >= 0) { no[y][x] = xy.length; xy.push([x, y]); }
    const n = xy.length;
    const bolge = Int16Array.from(xy.map(([x, y]) => t.bolge[y][x]));
    const cizgi = xy.map(([x, y], i) => {
      const l = [];
      for (let j = 0; j < n; j++) if (j !== i && (xy[j][0] === x || xy[j][1] === y)) l.push(j);
      return Int16Array.from(l);
    });
    const komsu = xy.map(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([a, b]) => (no[y + b] || [])[x + a]).filter(k => k != null && k >= 0));
    // Çizgi kuralı için tüm doğrultular (tahta dışı hücre -1 = dizi kırıcı), en az 5'lik diziler sayılır
    const diziler = [];
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      for (let y = 0; y < t.boy; y++) for (let x = 0; x < t.en; x++) {
        const px = x - dx, py = y - dy;
        if (px >= 0 && py >= 0 && px < t.en && py < t.boy) continue; // başlangıç noktası değil
        const d = [];
        for (let cx = x, cy = y; cx >= 0 && cy >= 0 && cx < t.en && cy < t.boy; cx += dx, cy += dy) d.push(no[cy][cx]);
        if (d.length >= 5) diziler.push(d);
      }
    }
    return { boyut: 2, n, xy, bolge, bolgeSayisi: t.bolgeler.length, bolgeler: t.bolgeler.map(b => ({ deger: b.deger, h: Int16Array.from(b.hucreler.map(([x, y]) => no[y][x])) })),
      cizgi, komsu, diziler, enAzDizi: 5, hucreNo: (x, y) => no[y][x], koordinat: i => xy[i].slice() };
  }

  function kupCekirdek(t) {
    const n = 64;
    const cizgi = [];
    for (let i = 0; i < n; i++) { const l = []; for (let j = 0; j < n; j++) if (M3.AYNI_DOGRU[i * n + j]) l.push(j); cizgi.push(Int16Array.from(l)); }
    return { boyut: 3, n, bolge: Int16Array.from(t.bolge), bolgeSayisi: t.bolgeler.length,
      bolgeler: t.bolgeler.map(b => ({ deger: b.deger, h: Int16Array.from(b.hucreler) })),
      cizgi, komsu: M3.KOMSULAR, diziler: M3.DOGRULAR, enAzDizi: 4,
      hucreNo: (x, y, z) => M3.idx(x, y, z), koordinat: i => M3.XYZ[i].slice() };
  }

  // ---------- Puan (motorla birebir aynı) ----------
  function enBuyukGrup(c, h, p, gor) {
    gor.fill(0);
    let enb = 0;
    const yigin = [];
    for (let i = 0; i < c.n; i++) {
      if (gor[i] || h[i] !== p) continue;
      let say = 0; yigin.length = 0; yigin.push(i); gor[i] = 1;
      while (yigin.length) {
        const k = yigin.pop(); say++;
        for (const m of c.komsu[k]) if (!gor[m] && h[m] === p) { gor[m] = 1; yigin.push(m); }
      }
      if (say > enb) enb = say;
    }
    return enb;
  }
  function diziPuani(c, h, p) {
    let top = 0;
    for (const d of c.diziler) {
      let k = 0;
      for (let j = 0; j <= d.length; j++) {
        const v = j < d.length && d[j] >= 0 ? h[d[j]] : -9;
        if (v === p) k++;
        else { if (k >= c.enAzDizi) top += k; k = 0; }
      }
    }
    return top;
  }
  // p açısından toplam puan farkı
  function puanFarki(c, s, ayar, p) {
    const h = s.h;
    let v = 0;
    for (const b of c.bolgeler) {
      let a = 0, d = 0;
      for (const i of b.h) { if (h[i] === p) a++; else if (h[i] === 1 - p) d++; }
      if (a > d) v += b.deger; else if (d > a) v -= b.deger;
    }
    if (ayar.alanBonusu) v += enBuyukGrup(c, h, p, s.gor) - enBuyukGrup(c, h, 1 - p, s.gor);
    if (ayar.cizgiBonusu) v += diziPuani(c, h, p) - diziPuani(c, h, 1 - p);
    return v;
  }

  // ---------- Değerlendirme ----------
  // Kesinleşen bölgeler tam; çekişmeliler, bölgeye kalan taş ve sıra avantajıyla oranlanır.
  function degerlendir(c, s, ayar, p, P) {
    const h = s.h;
    const kalanBen = s.kalan[p], kalanO = s.kalan[1 - p];
    let v = 0;
    for (const b of c.bolgeler) {
      let a = 0, d = 0, e = 0;
      for (const i of b.h) { const x = h[i]; if (x === p) a++; else if (x === -1) e++; else if (x === 1 - p) d++; }
      // Bölgeye en çok kaç taş daha girebilir (taş sınırı da sayılır)
      const eB = Math.min(e, kalanBen), eO = Math.min(e, kalanO);
      if (a > d + eO) v += b.deger;
      else if (d > a + eB) v -= b.deger;
      else if (a + d > 0) v += b.deger * P.k * (a - d) / (a + d + e);
    }
    if (ayar.alanBonusu) v += 0.6 * (enBuyukGrup(c, h, p, s.gor) - enBuyukGrup(c, h, 1 - p, s.gor));
    if (ayar.cizgiBonusu) v += 0.6 * (diziPuani(c, h, p) - diziPuani(c, h, 1 - p));
    return v;
  }

  // ---------- Arama ----------
  const TT_BIT = 19, TT_N = 1 << TT_BIT, TT_MASKE = TT_N - 1;
  let tt = null;
  function ttHazirla() {
    if (!tt) tt = { k: new Uint32Array(TT_N), der: new Int8Array(TT_N), tip: new Uint8Array(TT_N), deg: new Float32Array(TT_N), en: new Int16Array(TT_N) };
    tt.k.fill(0); tt.der.fill(-1);
  }
  const KESIN = 0, ALT = 1, UST = 2;
  const BUYUK = 1000;

  function durumKur(c, d) {
    const h = new Int8Array(c.n).fill(-1);
    // Kara taşlar (tarafsız engeller) oyunun başından dolu
    for (let i = 0; i < c.n; i++) {
      const v = c.boyut === 3 ? d.hucre[i] : d.hucre[c.xy[i][1]][c.xy[i][0]];
      if (v === -3) h[i] = -3;
    }
    const gecmis = [];
    for (const m of d.hamleler) {
      const i = c.boyut === 3 ? c.hucreNo(m.x, m.y, m.z) : c.hucreNo(m.x, m.y);
      h[i] = m.oyuncu; gecmis.push(i);
    }
    let z1 = 0, z2 = 0;
    for (let i = 0; i < c.n; i++) if (h[i] >= 0) { z1 ^= c.z1[i * 2 + h[i]]; z2 ^= c.z2[i * 2 + h[i]]; }
    return { h, gecmis, sira: d.sira, kalan: d.kalan.slice(), z1, z2, gor: new Uint8Array(c.n) };
  }

  // Bağlam anahtarı: son hamlenin hücresi ve ondan önceki hamlenin bölgesi (geçerli hamleleri bunlar belirler)
  function anahtar(c, s) {
    const g = s.gecmis, n = g.length;
    let a1 = s.z1, a2 = s.z2;
    if (n >= 1) { a1 ^= c.z1[c.n * 2 + g[n - 1]]; a2 ^= c.z2[c.n * 2 + g[n - 1]]; }
    if (n >= 2) { const b = c.bolge[g[n - 2]]; a1 ^= c.z1[c.n * 3 + b]; a2 ^= c.z2[c.n * 3 + b]; }
    return [a1 >>> 0, a2 >>> 0];
  }

  function hamleler(c, s, cikti) {
    cikti.length = 0;
    if (s.kalan[s.sira] <= 0) return cikti;
    const g = s.gecmis, n = g.length, h = s.h;
    if (!n) { for (let i = 0; i < c.n; i++) if (h[i] === -1) cikti.push(i); return cikti; }
    const y1 = c.bolge[g[n - 1]], y2 = n >= 2 ? c.bolge[g[n - 2]] : -1;
    for (const i of c.cizgi[g[n - 1]]) if (h[i] === -1 && c.bolge[i] !== y1 && c.bolge[i] !== y2) cikti.push(i);
    return cikti;
  }
  function uygula(c, s, i) {
    const p = s.sira;
    s.h[i] = p; s.gecmis.push(i); s.kalan[p]--; s.sira = 1 - p;
    s.z1 ^= c.z1[i * 2 + p]; s.z2 ^= c.z2[i * 2 + p];
  }
  function geriAl(c, s) {
    const i = s.gecmis.pop(), p = s.h[i];
    s.h[i] = -1; s.kalan[p]++; s.sira = p;
    s.z1 ^= c.z1[i * 2 + p]; s.z2 ^= c.z2[i * 2 + p];
  }

  function hamleSec(durum, ayar = {}, secenek = {}) {
    const tahta = durum.tahta;
    const c = cekirdek(tahta);
    const s = durumKur(c, durum);
    const sure = secenek.sure || 2000;
    const bitis = Date.now() + sure;
    const enDerin = secenek.derinlik || 60;
    const P = Object.assign({ k: 2, q: false, mob: 0 }, secenek.P || {});
    const tampon = [];
    ttHazirla();
    const katil = Array.from({ length: 128 }, () => [-1, -1]);
    const tarih = new Float64Array(c.n * 2);
    const listeler = Array.from({ length: 128 }, () => []);
    let dugum = 0, kesildi = false;

    const ilk = hamleler(c, s, []).slice();
    if (!ilk.length) return null;
    if (ilk.length === 1) return c.koordinat(ilk[0]);
    // İlk taş: tahta boşken arama anlamsız derecede geniş; en değerli bölgelerin ortalarından birini seç
    if (!s.gecmis.length) {
      const puan = ilk.map(i => {
        const b = c.bolgeler[c.bolge[i]].deger;
        return { i, v: b + c.cizgi[i].length * 0.05 + Math.random() * 0.8 };
      }).sort((a, b) => b.v - a.v);
      return c.koordinat(puan[0].i);
    }

    function ara(derinlik, alfa, beta, ply) {
      if ((++dugum & 1023) === 0 && Date.now() > bitis) kesildi = true;
      if (kesildi) return 0;
      const liste = hamleler(c, s, listeler[ply]);
      if (!liste.length) return puanFarki(c, s, ayar, s.sira) * BUYUK;
      if (derinlik <= 0) {
        let v = degerlendir(c, s, ayar, s.sira, P);
        if (P.mob) v += P.mob * Math.min(liste.length, 8);
        if (P.q) {
          // bir hamle daha: sırası gelen en iyi anlık hamlesini yapabilir
          let en = -Infinity;
          const l2 = liste.slice();
          for (const m of l2) {
            uygula(c, s, m);
            const l3 = hamleler(c, s, tampon);
            const w = l3.length ? -degerlendir(c, s, ayar, s.sira, P) : puanFarki(c, s, ayar, 1 - s.sira) * BUYUK;
            geriAl(c, s);
            if (w > en) en = w;
          }
          v = en;
        }
        return v;
      }

      const [k1, k2] = anahtar(c, s);
      const yer = k1 & TT_MASKE;
      let ttHamle = -1;
      if (tt.k[yer] === k2 && tt.der[yer] >= 0) {
        ttHamle = tt.en[yer];
        if (tt.der[yer] >= derinlik) {
          const v = tt.deg[yer], tip = tt.tip[yer];
          if (tip === KESIN) return v;
          if (tip === ALT && v >= beta) return v;
          if (tip === UST && v <= alfa) return v;
        }
      }
      // Sıralama: tablo hamlesi, katil hamleler, geçmiş puanı
      const kt = katil[ply], p = s.sira;
      const puan = new Float64Array(liste.length);
      for (let j = 0; j < liste.length; j++) {
        const m = liste[j];
        puan[j] = m === ttHamle ? 1e12 : (m === kt[0] ? 1e11 : m === kt[1] ? 1e10 : tarih[m * 2 + p]);
      }
      const sira = Array.from(liste.keys()).sort((a, b) => puan[b] - puan[a]).map(j => liste[j]);

      const alfa0 = alfa;
      let en = -Infinity, enHamle = sira[0];
      for (let j = 0; j < sira.length; j++) {
        const m = sira[j];
        uygula(c, s, m);
        let v;
        if (j === 0) v = -ara(derinlik - 1, -beta, -alfa, ply + 1);
        else {
          v = -ara(derinlik - 1, -alfa - 0.01, -alfa, ply + 1); // dar pencere (PVS)
          if (v > alfa && v < beta && !kesildi) v = -ara(derinlik - 1, -beta, -alfa, ply + 1);
        }
        geriAl(c, s);
        if (kesildi) return 0;
        if (v > en) { en = v; enHamle = m; }
        if (v > alfa) alfa = v;
        if (alfa >= beta) {
          if (kt[0] !== m) { kt[1] = kt[0]; kt[0] = m; }
          tarih[m * 2 + p] += derinlik * derinlik;
          break;
        }
      }
      tt.k[yer] = k2; tt.der[yer] = Math.min(derinlik, 127); tt.deg[yer] = en; tt.en[yer] = enHamle;
      tt.tip[yer] = en <= alfa0 ? UST : en >= beta ? ALT : KESIN;
      return en;
    }

    // Kök: derinleşen arama, her turda en iyi hamle başa alınır
    let sira = ilk.slice();
    let enIyi = sira[0], derinlikUlasilan = 0, sonDeger = 0;
    for (let derinlik = 1; derinlik <= enDerin; derinlik++) {
      let alfa = -Infinity, enHamle = sira[0], enDeger = -Infinity;
      const degerler = new Map();
      for (const m of sira) {
        uygula(c, s, m);
        let v = -ara(derinlik - 1, -Infinity, -alfa, 1);
        geriAl(c, s);
        if (kesildi) break;
        degerler.set(m, v);
        if (v > enDeger) { enDeger = v; enHamle = m; }
        if (v > alfa) alfa = v;
      }
      if (kesildi) {
        // Yarım kalan turda daha iyi bir hamle bulunduysa onu kullan
        if (degerler.size && enDeger > sonDeger && degerler.has(enIyi)) enIyi = enHamle;
        break;
      }
      enIyi = enHamle; sonDeger = enDeger; derinlikUlasilan = derinlik;
      sira = sira.slice().sort((a, b) => (degerler.get(b) ?? -Infinity) - (degerler.get(a) ?? -Infinity));
      if (Math.abs(enDeger) >= BUYUK * 0.5) break; // kesin kazanç ya da kesin kayıp bulundu
      if (derinlik >= s.kalan[0] + s.kalan[1]) break; // oyun sonuna kadar arandı
    }
    if (secenek.rapor) secenek.rapor({ derinlik: derinlikUlasilan, dugum, deger: sonDeger });
    return c.koordinat(enIyi);
  }

  // Seviye → bot. 1-4 eski botlar, 5-7 usta motoru (düşünme süresi artar).
  const USTA_SURE = { 5: 1500, 6: 4000, 7: 9000 };
  function botSec(durum, seviye, ayar = {}) {
    if (seviye >= 5) return hamleSec(durum, ayar, { sure: USTA_SURE[seviye] || 1500 });
    const B = durum.tahta.boyut === 3 ? (NODE ? require('./bot3.js') : kok.Bot3) : (NODE ? require('./bot.js') : kok.Bot);
    return B.hamleSec(durum, seviye, ayar);
  }

  const api = { hamleSec, puanFarki, cekirdek, durumKur, botSec, USTA_SURE, ic: { hamleler, uygula, geriAl, anahtar } };
  if (NODE) module.exports = api;
  else { kok.Usta = api; kok.BotSec = botSec; }
})(typeof window !== 'undefined' ? window : globalThis);
