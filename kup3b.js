// Küp çizimi: 4×4×4 noktayı tuvalde (canvas) gösterir. Kütüphane yok.
// İki görünüm: "kup" (parmakla döndürülen perspektif küp) ve "kat" (dört katı yan yana düz gösterir).
// Görünümler arasında noktalar kayarak geçer. Oyun kuralı motor3.js'te; burası sadece çizer ve dokunuşu bildirir.
(function (kok) {
  'use strict';
  const T = 64;
  const XYZ = Array.from({ length: T }, (_, i) => [i % 4, Math.floor(i / 4) % 4, Math.floor(i / 16)]);
  const idx = (x, y, z) => x + 4 * y + 16 * z;

  // Bölge renkleri: açık, soluk Japon tonları (taş renklerinden uzak)
  // Temalar: "klasik" açık kâğıt; "ozel" toz pembe + bej (özel tema)
  const TEMALAR = {
    klasik: { PALET: ['#dcc89c', '#a9c4a5', '#c6b3d1', '#a7c4d8', '#e3b6a5', '#cfd0a0', '#9ec8bf', '#dbb58c', '#b9bfcc'],
      MUREKKEP: [41, 38, 31], KAGIT: [243, 237, 226], OYUNCU: [[44, 71, 102], [196, 96, 47]], KARA: [138, 134, 126] },
    ozel: { PALET: ['#d9b896', '#c2b39f', '#e2a9b0', '#b9a7bb', '#e6b9a5', '#cbbb9f', '#d9a3a6', '#c7a993', '#b3a8ae'],
      MUREKKEP: [74, 52, 56], KAGIT: [246, 236, 230], OYUNCU: [[109, 69, 89], [224, 137, 141]], KARA: [170, 158, 155] },
  };
  let PALET, MUREKKEP, KAGIT, OYUNCU, KARA; // KARA: tarafsız kara taş (gri, oyuncu taşlarından ayrışsın)
  function temaSec(ad) { ({ PALET, MUREKKEP, KAGIT, OYUNCU, KARA } = TEMALAR[ad] || TEMALAR.klasik); }
  temaSec('klasik');
  const ornekler = new Set();
  const hex = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  const karis = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
  const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const yumusak = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  function olustur(tuval, secenek = {}) {
    const onizleme = !!secenek.onizleme;
    const ctx = tuval.getContext('2d');
    let tahta = null, renk = [], komsuCift = [];
    let durum = { hucre: new Array(T).fill(-1), gecerli: new Set(), yasak: new Set(), son: -1, sira: 0, sahip: [], dizide: new Set(), bitti: false, bekle: false };
    let yaw = 0.62, pitch = 0.52, hizYaw = onizleme ? 0.004 : 0, hizPitch = 0;
    let gorunum = 'kup', t = 0, tHedef = 0, tBas = 0, tBasZaman = 0;
    let secili = -1, etkin = false, rafId = 0, W = 0, H = 0, dpr = 1;
    const dusus = new Map(); // hücre -> düşüş başlangıç zamanı
    const ekran = Array.from({ length: T }, () => ({ x: 0, y: 0, r: 0, d: 0 }));
    const api = { onSec: null, onDokun: null, onBilgi: null };

    // ---------- Kurulum ----------
    function kur(yeniTahta) {
      tahta = yeniTahta;
      secili = -1; dusus.clear();
      // Komşu bölgeler farklı renk alsın (açgözlü boyama)
      const n = tahta.bolgeler.length, komsu = Array.from({ length: n }, () => new Set());
      komsuCift = [];
      for (let i = 0; i < T; i++) {
        const [x, y, z] = XYZ[i];
        for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
          if (x + a > 3 || y + b > 3 || z + c > 3) continue;
          const j = idx(x + a, y + b, z + c), p = tahta.bolge[i], q = tahta.bolge[j];
          if (p === q) komsuCift.push([i, j, c === 1]);
          else { komsu[p].add(q); komsu[q].add(p); }
        }
      }
      renk = Array(n).fill(-1);
      for (let b = 0; b < n; b++) {
        const dolu = new Set([...komsu[b]].map(k => renk[k]));
        let k = (b * 5) % PALET.length; // aynı renkler hep aynı yerde toplanmasın
        for (let s = 0; s < PALET.length && dolu.has(k); s++) k = (k + 1) % PALET.length;
        renk[b] = k;
      }
      renk = renk.map(k => hex(PALET[k]));
      ciz();
    }

    function guncelle(s) {
      const oncekiSon = durum.son;
      durum = Object.assign({}, durum, s);
      if (s.yeni && durum.son >= 0 && durum.son !== oncekiSon) dusus.set(durum.son, performance.now());
      if (secili >= 0 && durum.hucre[secili] !== -1) secili = -1;
      if (durum.bekle) secili = -1;
      bilgiYaz();
      ciz();
    }

    function gorunumSec(g) {
      if (g === gorunum) return;
      gorunum = g; tBas = t; tHedef = g === 'kat' ? 1 : 0; tBasZaman = performance.now();
      secili = -1; bilgiYaz();
      dongu();
    }

    function etkinlestir(e) { etkin = e; if (e) { boyutla(); dongu(); } }

    function boyutla() {
      const r = tuval.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      if (tuval.width !== Math.round(W * dpr) || tuval.height !== Math.round(H * dpr)) {
        tuval.width = Math.round(W * dpr); tuval.height = Math.round(H * dpr);
      }
      ciz();
    }

    // ---------- Konumlar ----------
    function kupKonum(i, f, D) {
      const [x, y, z] = XYZ[i];
      return projeksiyon(x - 1.5, z - 1.5, 1.5 - y, f, D);
    }
    function projeksiyon(X, Y, Z, f, D) {
      const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
      const x1 = X * ca + Z * sa, z1 = -X * sa + Z * ca;
      const y2 = Y * cb - z1 * sb, z2 = Y * sb + z1 * cb;
      const s = f / (D - z2);
      return { x: W / 2 + x1 * s, y: H / 2 + 6 - y2 * s, s, d: z2 };
    }
    function katYerlesim() {
      const etiket = 18;
      const yanYana = W / H > 1.7;
      let c, sutun, satir;
      if (yanYana) { c = Math.min(W / 18.5, (H - etiket) / 4.6); sutun = 4; satir = 1; }
      else { c = Math.min(W / 9.4, (H - 2 * etiket) / 9.2); sutun = 2; satir = 2; }
      const g = c * 0.9;
      const gen = sutun * 4 * c + (sutun - 1) * g, yuk = satir * (4 * c + etiket) + (satir - 1) * g * 0.6;
      const x0 = (W - gen) / 2, y0 = (H - yuk) / 2 + etiket;
      // Kat 4 (en üst) sol üstte, kat 1 sağ altta: küpte de üst kat yukarıda
      const panel = z => {
        const sira = 3 - z;
        const sx = yanYana ? sira : sira % 2, sy = yanYana ? 0 : Math.floor(sira / 2);
        return { x: x0 + sx * (4 * c + g), y: y0 + sy * (4 * c + etiket + g * 0.6) };
      };
      return { c, panel, etiket };
    }
    function katKonum(i, yer) {
      const [x, y, z] = XYZ[i], p = yer.panel(z);
      return { x: p.x + (x + 0.5) * yer.c, y: p.y + (y + 0.5) * yer.c };
    }

    function konumlariHesapla() {
      const m = Math.min(W, H * 0.9), D = 8;
      const f = m * (onizleme ? 0.43 : 0.5) * (D - 2.6) / 2.6;
      const yer = katYerlesim();
      const e = yumusak(t);
      for (let i = 0; i < T; i++) {
        const k = kupKonum(i, f, D);
        const rk = 0.31 * k.s;
        const q = katKonum(i, yer), rq = 0.4 * yer.c;
        const o = ekran[i];
        o.x = k.x + (q.x - k.x) * e; o.y = k.y + (q.y - k.y) * e;
        o.r = rk + (rq - rk) * e; o.d = k.d * (1 - e);
        o.sis = gorunum === 'kat' || t > 0.5 ? 1 : 0.55 + 0.45 * (k.d + 2.6) / 5.2; // uzaktakiler soluk
      }
      return { f, D, yer, e };
    }

    // ---------- Çizim ----------
    let cizimIstendi = false;
    function ciz() { if (!cizimIstendi) { cizimIstendi = true; requestAnimationFrame(() => { cizimIstendi = false; kare(performance.now()); }); } }

    function dongu() {
      if (rafId || !etkin) return;
      const adim = zaman => {
        rafId = 0;
        if (!etkin) return;
        kare(zaman);
        if (gerekli(zaman)) rafId = requestAnimationFrame(adim);
      };
      rafId = requestAnimationFrame(adim);
    }
    function gerekli(zaman) {
      if (t !== tHedef || Math.abs(hizYaw) > 1e-4 || Math.abs(hizPitch) > 1e-4) return true;
      if (onizleme) return true;
      if (surukle) return true;
      for (const v of dusus.values()) if (zaman - v < 700) return true;
      return !durum.bekle && !durum.bitti && durum.gecerli.size > 0; // geçerli halkalar nabız gibi atar
    }

    function kare(zaman) {
      if (!tahta || W < 40 || H < 40) return;
      // görünüm geçişi
      if (t !== tHedef) {
        const g = Math.min(1, (zaman - tBasZaman) / 650);
        t = tBas + (tHedef - tBas) * g;
        if (g >= 1) t = tHedef;
      }
      if (!surukle) {
        yaw += hizYaw; pitch = Math.max(-1.25, Math.min(1.25, pitch + hizPitch));
        if (!onizleme) { hizYaw *= 0.93; hizPitch *= 0.93; }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const { f, D, yer, e } = konumlariHesapla();
      const nabiz = 0.5 + 0.5 * Math.sin(zaman / 260);

      // Zemin gölgesi ve küp çerçevesi (küp görünümünde)
      if (e < 1) {
        ctx.globalAlpha = 1 - e;
        const zemin = [[-2.1, -2.1], [2.1, -2.1], [2.1, 2.1], [-2.1, 2.1]].map(([a, b]) => projeksiyon(a, -2.05, b, f, D));
        ctx.beginPath(); zemin.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
        ctx.fillStyle = rgba(MUREKKEP, 0.05); ctx.fill();
        ctx.strokeStyle = rgba(MUREKKEP, 0.12); ctx.lineWidth = 1; ctx.stroke();
        const k = 1.95, kose = [];
        for (const a of [-k, k]) for (const b of [-k, k]) for (const c of [-k, k]) kose.push(projeksiyon(a, b, c, f, D));
        ctx.strokeStyle = rgba(MUREKKEP, 0.13); ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        for (let p = 0; p < 8; p++) for (const bit of [1, 2, 4]) {
          const q = p | bit; if (q === p) continue;
          ctx.beginPath(); ctx.moveTo(kose[p].x, kose[p].y); ctx.lineTo(kose[q].x, kose[q].y); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      // Kat etiketleri (kat görünümünde)
      if (e > 0) {
        ctx.globalAlpha = e;
        ctx.fillStyle = rgba(MUREKKEP, 0.55);
        ctx.font = `600 ${Math.max(10, Math.round(yer.c * 0.3))}px "Zen Kaku Gothic New", sans-serif`;
        ctx.textBaseline = 'bottom';
        for (let z = 0; z < 4; z++) {
          const p = yer.panel(z);
          ctx.textAlign = 'left';
          ctx.fillText(`${z + 1}. kat`, p.x + 2, p.y - 5);
          ctx.fillStyle = rgba(MUREKKEP, 0.045);
          yuvarlakDortgen(p.x - yer.c * 0.12, p.y - yer.c * 0.12, yer.c * 4.24, yer.c * 4.24, yer.c * 0.22); ctx.fill();
          ctx.fillStyle = rgba(MUREKKEP, 0.55);
        }
        ctx.globalAlpha = 1;
      }

      // Çizilecek parçalar: bölge bağları ve noktalar, derinliğe göre
      const parca = [];
      for (const [i, j, dikey] of komsuCift) {
        const a = dikey ? (1 - e) : 1;
        if (a <= 0.01) continue;
        parca.push({ tip: 0, i, j, d: (ekran[i].d + ekran[j].d) / 2 - 0.01, a });
      }
      for (let i = 0; i < T; i++) parca.push({ tip: 1, i, d: ekran[i].d });
      parca.sort((p, q) => p.d - q.d);

      const sonBitti = durum.bitti;
      const vurguBolge = secili >= 0 ? tahta.bolge[secili] : -1;
      for (const p of parca) {
        if (p.tip === 0) {
          const A = ekran[p.i], B = ekran[p.j], b = tahta.bolge[p.i];
          let c = renk[b];
          if (durum.sahip[b] === 0 || durum.sahip[b] === 1) c = karis(c, OYUNCU[durum.sahip[b]], 0.28);
          const sol = !sonBitti && durum.yasak.has(b) ? 0.35 : 1;
          ctx.strokeStyle = rgba(karis(c, KAGIT, 1 - Math.min(A.sis, B.sis)), p.a * sol * (vurguBolge >= 0 && vurguBolge !== b ? 0.45 : 1));
          ctx.lineCap = 'round';
          ctx.lineWidth = Math.min(A.r, B.r) * (vurguBolge === b ? 1.1 : 0.62 + 0.33 * e);
          ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
        } else noktaCiz(p.i, zaman, nabiz, vurguBolge);
      }

      // Kat görünümünde katlar arası bağlar: üst kata bağlıysa ˄, alt kata bağlıysa ˅ işareti
      if (e > 0.5) {
        ctx.globalAlpha = (e - 0.5) / 0.5;
        ctx.lineWidth = Math.max(1.4, yer.c * 0.05); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const isaret = (i, yukari) => {
          const o = ekran[i], k = o.r * 0.32, x = o.x + o.r * 0.95, y = o.y + (yukari ? -o.r * 0.62 : o.r * 0.62);
          ctx.strokeStyle = rgba(renk[tahta.bolge[i]].map(v => v * 0.55));
          ctx.beginPath();
          if (yukari) { ctx.moveTo(x - k, y + k * 0.5); ctx.lineTo(x, y - k * 0.5); ctx.lineTo(x + k, y + k * 0.5); }
          else { ctx.moveTo(x - k, y - k * 0.5); ctx.lineTo(x, y + k * 0.5); ctx.lineTo(x + k, y - k * 0.5); }
          ctx.stroke();
        };
        for (const [i, j, dikey] of komsuCift) if (dikey) { isaret(i, true); isaret(j, false); }
        ctx.globalAlpha = 1;
      }

      // Bölge değerleri: kat görünümünde her bölgenin ilk hücresinde
      if (e > 0.6 && !onizleme) {
        ctx.globalAlpha = (e - 0.6) / 0.4;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const b of tahta.bolgeler) {
          const i = b.hucreler[0];
          if (durum.hucre[i] !== -1) continue;
          const o = ekran[i];
          ctx.fillStyle = rgba(MUREKKEP, 0.5);
          ctx.font = `600 ${Math.round(o.r * 0.8)}px "Shippori Mincho", serif`;
          ctx.fillText(String(b.deger), o.x, o.y + 1);
        }
        ctx.globalAlpha = 1;
      }

      // Seçili nokta: büyük halka ve bölge değeri
      if (secili >= 0) {
        const o = ekran[secili], b = tahta.bolgeler[tahta.bolge[secili]];
        const gecerli = durum.gecerli.has(secili);
        ctx.strokeStyle = gecerli ? rgba(OYUNCU[durum.sira], 0.9) : rgba(MUREKKEP, 0.5);
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r * 1.35, 0, Math.PI * 2); ctx.stroke();
        const etiket = `${b.deger}`;
        ctx.font = `700 ${Math.max(12, Math.round(o.r * 0.9))}px "Shippori Mincho", serif`;
        const w = ctx.measureText(etiket).width + 12, h = Math.max(18, o.r * 1.2);
        const ex = o.x + o.r * 1.4, ey = o.y - o.r * 1.6;
        ctx.fillStyle = rgba(KAGIT, 0.95); yuvarlakDortgen(ex - 2, ey - h / 2, w, h, h / 2); ctx.fill();
        ctx.strokeStyle = rgba(renk[tahta.bolge[secili]].map(v => v * 0.7)); ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = rgba(MUREKKEP); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(etiket, ex + 4, ey + 1);
      }
    }

    function noktaCiz(i, zaman, nabiz, vurguBolge) {
      if (!(ekran[i].r > 0.5)) return;
      const o = ekran[i], b = tahta.bolge[i], v = durum.hucre[i];
      const yasak = !durum.bitti && durum.yasak.has(b);
      const sis = o.sis;
      const soluk = vurguBolge >= 0 && vurguBolge !== b ? 0.55 : 1;
      if (v === -1) {
        const c = renk[b];
        ctx.globalAlpha = (yasak ? 0.4 : 1) * soluk;
        ctx.fillStyle = rgba(karis(c, KAGIT, (1 - sis) * 0.8));
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgba(karis(c.map(k => k * 0.62), KAGIT, (1 - sis) * 0.8));
        ctx.lineWidth = Math.max(1, o.r * 0.09); ctx.stroke();
        // içi oyuk görünsün
        ctx.fillStyle = rgba(MUREKKEP, 0.08 * sis);
        ctx.beginPath(); ctx.arc(o.x, o.y + o.r * 0.06, o.r * 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (durum.gecerli.has(i) && !durum.bekle) {
          ctx.strokeStyle = rgba(OYUNCU[durum.sira], (0.45 + 0.4 * nabiz) * (0.5 + 0.5 * sis));
          ctx.lineWidth = Math.max(1.5, o.r * 0.13);
          ctx.beginPath(); ctx.arc(o.x, o.y, o.r * (0.86 + 0.08 * nabiz), 0, Math.PI * 2); ctx.stroke();
        }
        return;
      }
      // Taş: düşerken büyür
      let olcek = 1;
      const bas = dusus.get(i);
      if (bas != null) {
        const g = Math.max(0, Math.min(1, (zaman - bas) / 260));
        olcek = 0.4 + 0.6 * (1 - Math.pow(1 - g, 3)) + 0.08 * Math.sin(g * Math.PI);
        const h = Math.max(0, (zaman - bas) / 650);
        if (h < 1) {
          ctx.strokeStyle = rgba(v === -3 ? KARA : OYUNCU[v], 0.5 * (1 - h));
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(o.x, o.y, o.r * (1 + 1.6 * h), 0, Math.PI * 2); ctx.stroke();
        }
      }
      const r = Math.max(0.5, o.r * 0.84 * olcek);
      const ana = karis(v === -3 ? KARA : OYUNCU[v], KAGIT, (1 - sis) * 0.55);
      const g = ctx.createRadialGradient(o.x - r * 0.35, o.y - r * 0.4, r * 0.1, o.x, o.y, r);
      g.addColorStop(0, rgba(karis(ana, [255, 255, 255], 0.45)));
      g.addColorStop(0.55, rgba(ana));
      g.addColorStop(1, rgba(ana.map(k => k * 0.72)));
      ctx.globalAlpha = soluk;
      ctx.fillStyle = rgba(MUREKKEP, 0.16 * sis);
      ctx.beginPath(); ctx.ellipse(o.x + r * 0.08, o.y + r * 0.22, r * 0.95, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      if (durum.dizide.has(i)) {
        ctx.strokeStyle = 'rgba(201,162,39,0.95)'; ctx.lineWidth = Math.max(2, r * 0.18);
        ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.12, 0, Math.PI * 2); ctx.stroke();
      }
      if (i === durum.son && !durum.bitti) {
        ctx.fillStyle = rgba(KAGIT, 0.95);
        ctx.beginPath(); ctx.arc(o.x, o.y, Math.max(2, r * 0.22), 0, Math.PI * 2); ctx.fill();
      }
    }

    function yuvarlakDortgen(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }

    // ---------- Dokunma ----------
    let surukle = null;
    tuval.addEventListener('pointerdown', e => {
      tuval.setPointerCapture(e.pointerId);
      surukle = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, tasindi: false, zaman: performance.now() };
      if (!onizleme) { hizYaw = 0; hizPitch = 0; }
      dongu();
    });
    tuval.addEventListener('pointermove', e => {
      if (!surukle) return;
      const dx = e.clientX - surukle.px, dy = e.clientY - surukle.py;
      if (!surukle.tasindi && Math.hypot(e.clientX - surukle.x, e.clientY - surukle.y) > 7) surukle.tasindi = true;
      if (surukle.tasindi && gorunum === 'kup') {
        yaw += dx * 0.011; pitch = Math.max(-1.25, Math.min(1.25, pitch + dy * 0.009));
        hizYaw = dx * 0.011 * 0.6; hizPitch = dy * 0.009 * 0.6;
        ciz();
      }
      surukle.px = e.clientX; surukle.py = e.clientY;
    });
    const birak = e => {
      if (!surukle) return;
      const s = surukle; surukle = null;
      if (onizleme) { hizYaw = 0.004; if (!s.tasindi && api.onDokun) api.onDokun(); return; }
      if (s.tasindi) {
        // bırakınca kendi kendine dönmesin, sadece kısa bir süzülme
        if (performance.now() - s.zaman > 0 && e.type === 'pointerup') dongu();
        return;
      }
      dokun(e);
    };
    tuval.addEventListener('pointerup', birak);
    tuval.addEventListener('pointercancel', () => { surukle = null; });

    function dokun(e) {
      const r = tuval.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      let en = -1, enDeger = Infinity;
      for (let i = 0; i < T; i++) {
        const o = ekran[i], m = Math.hypot(o.x - px, o.y - py);
        if (m > Math.max(o.r * 1.05, 16)) continue;
        // öndeki (derinliği büyük) ve merkeze yakın olan kazanır
        const puan = m / o.r - o.d * 0.35;
        if (puan < enDeger) { enDeger = puan; en = i; }
      }
      if (en < 0) { secili = -1; bilgiYaz(); ciz(); return; }
      const gecerli = durum.gecerli.has(en) && !durum.bekle && !durum.bitti;
      // Kat görünümünde tek dokunuş yeter; küpte önce seç, sonra aynı noktaya tekrar dokun
      if (gecerli && (gorunum === 'kat' || secili === en)) {
        secili = -1;
        if (api.onSec) api.onSec(...XYZ[en]);
        return;
      }
      secili = en;
      bilgiYaz();
      ciz(); dongu();
    }

    function bilgiYaz() {
      if (!api.onBilgi) return;
      if (secili < 0 || !tahta) { api.onBilgi(''); return; }
      const [, , z] = XYZ[secili], b = tahta.bolgeler[tahta.bolge[secili]];
      let ek;
      if (durum.hucre[secili] !== -1) ek = 'dolu';
      else if (durum.gecerli.has(secili) && !durum.bekle) ek = 'koymak için tekrar dokun';
      else if (durum.yasak.has(tahta.bolge[secili])) ek = 'bu bölge şimdi yasak';
      else ek = 'bu noktaya şimdi konmaz';
      api.onBilgi(`${z + 1}. kat · ${b.deger} puanlık bölge · ${ek}`);
    }

    new ResizeObserver(() => { if (etkin || onizleme) boyutla(); }).observe(tuval);

    ornekler.add({ temaYenile: () => { if (tahta) kur(tahta); } });
    return Object.assign(api, {
      kur, guncelle, gorunum: gorunumSec, etkin: etkinlestir, boyutla,
      secimiBirak: () => { secili = -1; bilgiYaz(); ciz(); },
      gorunumAdi: () => gorunum,
      konum: i => ({ x: ekran[i].x, y: ekran[i].y, r: ekran[i].r }),
    });
  }

  kok.Kup3B = { olustur, tema(ad) { temaSec(ad); ornekler.forEach(o => o.temaYenile()); } };
})(window);
