// Arayüz: ekranlar, tahta çizimi, dokunma, ses, bot sırası.
// Oyun mantığı motor.js'te, bot bot.js'te.
(function () {
  'use strict';
  const M = window.Motor, M3 = window.Motor3;
  const MM = () => ayar.boyut === 3 ? M3 : M; // düz tahta ya da küp motoru
  const $ = id => document.getElementById(id);
  const RENK_KLASIK = ['Çivit', 'Kiremit'], RENK_OZEL = ['Mürdüm', 'Gül'];
  let RENK = RENK_KLASIK;
  const SEVIYE = { 1: 'Kolay', 2: 'Orta', 3: 'Zor', 4: 'Çok zor', 5: 'Usta', 6: 'Sensei', 7: 'Meijin' };

  let oyun = null;
  // mod: 'arkadas' | 'bot'; botOyuncu: botun oynadığı renk (0/1)
  const ayar = { alanBonusu: false, cizgiBonusu: false, mod: 'arkadas', seviye: 2, botOyuncu: 1, sekil: 'serbest', dizilis: 'kare', boyut: 2, sis: false, karaTas: false, sure: 0, ek: 0 };
  let hucreEl = [];
  let botZamanlayici = null;
  let onizlemeTohum = yeniTohum();

  function yeniTohum() { return (Math.random() * 2 ** 31) | 0; }

  // ---------- Ses: kısa ahşap tıkırtısı (WebAudio ile üretilir, dosya yok) ----------
  let sesBag = null;
  function tik(guclu) {
    if (!$('chkSes').checked) return;
    try {
      sesBag = sesBag || new (window.AudioContext || window.webkitAudioContext)();
      const c = sesBag, t = c.currentTime;
      const uz = Math.floor(c.sampleRate * 0.05);
      const buf = c.createBuffer(1, uz, c.sampleRate);
      const v = buf.getChannelData(0);
      for (let i = 0; i < uz; i++) v[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / uz, 6);
      const gurultu = c.createBufferSource(); gurultu.buffer = buf;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = guclu ? 1500 : 2100; bp.Q.value = 3.5;
      const g1 = c.createGain(); g1.gain.value = 0.9;
      gurultu.connect(bp).connect(g1).connect(c.destination);
      const os = c.createOscillator(); os.type = 'sine';
      os.frequency.setValueAtTime(guclu ? 190 : 240, t); os.frequency.exponentialRampToValueAtTime(110, t + 0.08);
      const g2 = c.createGain(); g2.gain.setValueAtTime(0.35, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      os.connect(g2).connect(c.destination);
      gurultu.start(t); os.start(t); os.stop(t + 0.12);
    } catch (e) { /* ses yoksa sessiz devam */ }
  }

  // ---------- Menü seçimleri ----------
  const secim = { rakip: 'arkadas', seviye: '2', baslayan: 'ben', sekil: 'serbest', dizilis: 'kare', boyut: '2', sure: '180', ek: '2' };
  function segmentBagla(id, anahtar, sonra) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      $(id).querySelectorAll('button').forEach(x => x.classList.toggle('secili', x === b));
      secim[anahtar] = b.dataset.v;
      if (sonra) sonra();
    });
  }
  segmentBagla('segBoyut', 'boyut', () => { if (window.Cevrimici) window.Cevrimici.anaCiz(); });
  const SEVIYE_NOT = {
    5: 'Usta: daha derin arayan yeni motor, hamle başına 1,5 saniyeye kadar düşünür.',
    6: 'Sensei: aynı motor, hamle başına 4 saniyeye kadar düşünür.',
    7: 'Meijin: en güçlüsü, hamle başına 9 saniyeye kadar düşünür.',
  };
  function seviyeNotu() { $('seviyeNot').textContent = SEVIYE_NOT[secim.seviye] || ''; }
  segmentBagla('segSeviye', 'seviye', seviyeNotu);
  // "Maçı kaydet" tercihi bu cihazda hatırlanır
  try { $('chkKaydet').checked = localStorage.getItem('bolge_kaydet') !== '0'; } catch (e) { /* gizli sekme */ }
  $('chkKaydet').addEventListener('change', () => { try { localStorage.setItem('bolge_kaydet', $('chkKaydet').checked ? '1' : '0'); } catch (e) { /* yok */ } });
  segmentBagla('segBaslayan', 'baslayan');
  segmentBagla('segSekil', 'sekil', onizlemeCiz);
  segmentBagla('segSure', 'sure');
  segmentBagla('segEk', 'ek');
  $('chkSure').addEventListener('change', () => $('sureAyar').classList.toggle('gizli', !$('chkSure').checked));
  segmentBagla('segDizilis', 'dizilis', onizlemeCiz);

  let suankiEkran = 'karsilama', oncekiEkran = 'ana';
  function ekranGoster(id) {
    if (id === 'geri') id = oncekiEkran;
    if (id !== suankiEkran) { oncekiEkran = suankiEkran; suankiEkran = id; }
    document.querySelectorAll('.ekran').forEach(e => e.classList.toggle('aktif', e.id === id));
    document.body.dataset.ekran = id;
    kupOyun.etkin(id === 'oyun' && ayar.boyut === 3);
    kupOnizleme.etkin(id === 'menu' && secim.boyut === '3');
    if (id === 'oyun') boyutla();
  }

  // Ana sayfadaki mod kartları
  const MOD_BASLIK = { bot: 'Bota karşı', arkadas: 'Aynı telefonda', online: 'Oda kur' };
  function hazirlikAc(mod) {
    secim.rakip = mod;
    $('menuBaslik').textContent = MOD_BASLIK[mod];
    $('botAyar').classList.toggle('gizli', mod !== 'bot');
    $('lblKaydet').classList.toggle('gizli', mod !== 'bot');
    $('btnBasla').textContent = mod === 'online' ? 'Odayı kur' : 'Başla';
    const kup = secim.boyut === '3';
    $('duzAyar').classList.toggle('gizli', kup);
    $('onizleme').classList.toggle('gizli', kup);
    $('onizleme3').classList.toggle('gizli', !kup);
    $('btnKaristir').textContent = kup ? 'Başka küp' : 'Başka tahta';
    $('cizgiAciklama').textContent = kup ? 'Küpte 4 taşlık tam diziler (düz ya da çapraz) puan getirir' : '5 ve üstü taşlık düz ya da çapraz diziler puan getirir';
    onizlemeCiz();
    ekranGoster('menu');
  }
  document.querySelectorAll('.mod-kart').forEach(k => k.addEventListener('click', () => {
    const mod = k.dataset.mod;
    if (k.disabled) return;
    if (mod === 'dereceli') { window.Cevrimici && window.Cevrimici.eslesmeBaslat(+secim.boyut); return; }
    if (mod === 'online') { ekranGoster('lobi'); return; }
    if (mod === 'bulmaca') { bulmacaAc(); return; }
    hazirlikAc(mod);
  }));

  // Çevrimiçi oyunda isimler odadan gelir
  let onlineAdlar = ['', ''];
  function ad(i) {
    if (ayar.mod === 'bulmaca') return i === ayar.benim ? 'Sen' : 'Usta';
    if (ayar.mod === 'online') return i === ayar.benim ? 'Sen' : (onlineAdlar[i] || 'Rakip');
    if (ayar.mod !== 'bot') return RENK[i];
    return i === ayar.botOyuncu ? `Bot · ${SEVIYE[ayar.seviye]}` : 'Sen';
  }
  const botSirasi = () => !!oyun && !oyun.bitti && ((ayar.mod === 'bot' && oyun.sira === ayar.botOyuncu) || (ayar.mod === 'bulmaca' && oyun.sira !== ayar.benim));
  const rakipSirasi = () => !!oyun && !oyun.bitti && (botSirasi() || (ayar.mod === 'online' && oyun.sira !== ayar.benim));
  let onlineNot = ''; // örn. "Rakibin bağlantısı koptu" 
  // Sis modunda ekrana bakan oyuncu: bota karşı sen, çevrimiçi sen, aynı telefonda sırası gelen
  const goren = () => ayar.mod === 'bot' ? 1 - ayar.botOyuncu : (ayar.mod === 'online' || ayar.mod === 'bulmaca') ? ayar.benim : oyun.sira;
  const sisAcik = () => !!(ayar.sis && oyun && !oyun.bitti);
  function sisteGizli(v, sonMu) { return sisAcik() && v >= 0 && v !== goren() && !sonMu; }

  // ---------- Tahta çizimi ----------
  // Komşu bölgelerden farklı ton (açgözlü boyama, 4 ton)
  function tonlar(t) {
    const n = t.bolgeler.length;
    const komsu = Array.from({ length: n }, () => new Set());
    for (let y = 0; y < t.boy; y++) for (let x = 0; x < t.en; x++) {
      const a = t.bolge[y][x];
      if (a < 0) continue;
      const sag = x + 1 < t.en ? t.bolge[y][x + 1] : -1, alt = y + 1 < t.boy ? t.bolge[y + 1][x] : -1;
      if (sag >= 0 && sag !== a) { komsu[a].add(sag); komsu[sag].add(a); }
      if (alt >= 0 && alt !== a) { komsu[a].add(alt); komsu[alt].add(a); }
    }
    const ton = Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const dolu = new Set([...komsu[i]].map(k => ton[k]));
      let k = 0; while (dolu.has(k) && k < 3) k++;
      ton[i] = k;
    }
    return ton;
  }

  // Tahtayı bir kaba çizer, hücre elemanlarını döndürür
  function tahtaCiz(el, t, degerGoster) {
    el.innerHTML = '';
    el.style.setProperty('--en', t.en);
    el.style.setProperty('--boy', t.boy);
    const ton = tonlar(t);
    const etiket = t.bolgeler.map(b => b.hucreler.slice().sort((p, q) => p[1] - q[1] || p[0] - q[0])[0]);
    const B = (x, y) => (x < 0 || y < 0 || x >= t.en || y >= t.boy) ? -1 : t.bolge[y][x];
    const hucreler = [];
    for (let y = 0; y < t.boy; y++) {
      hucreler.push([]);
      for (let x = 0; x < t.en; x++) {
        const b = t.bolge[y][x];
        const h = document.createElement('div');
        if (b < 0) { h.className = 'hucre yok'; el.appendChild(h); hucreler[y].push(h); continue; }
        h.className = 'hucre k' + ton[b];
        const ust = B(x, y - 1), sol = B(x - 1, y);
        if (ust < 0) h.classList.add('dsu'); else if (ust !== b) h.classList.add('su');
        if (sol < 0) h.classList.add('dss'); else if (sol !== b) h.classList.add('ss');
        if (B(x, y + 1) < 0) h.classList.add('dsa');
        if (B(x + 1, y) < 0) h.classList.add('dsg');
        if (degerGoster && etiket[b][0] === x && etiket[b][1] === y) {
          const s = document.createElement('span');
          s.className = 'deger';
          s.textContent = t.bolgeler[b].deger;
          h.appendChild(s);
        }
        h.dataset.x = x; h.dataset.y = y;
        el.appendChild(h);
        hucreler[y].push(h);
      }
    }
    return hucreler;
  }

  function onizlemeCiz() {
    if (secim.boyut === '3') { kupOnizleme.kur(M3.kupUret(onizlemeTohum)); return; }
    const t = M.tahtaUret(onizlemeTohum, { sekil: secim.sekil, dizilis: secim.dizilis });
    const el = $('onizleme');
    el.style.setProperty('--h', Math.floor(Math.min(180 / t.en, 180 / t.boy)) + 'px');
    tahtaCiz(el, t, false);
  }
  function karistir() { onizlemeTohum = yeniTohum(); onizlemeCiz(); tik(false); }
  $('onizleme').addEventListener('click', karistir);
  $('btnKaristir').addEventListener('click', karistir);

  // Hücre boyunu ekrana sığdır
  function boyutla() {
    if (!oyun) return;
    if (ayar.boyut === 3) { kupOyun.boyutla(); return; }
    const kap = $('tahtaKap');
    const W = kap.clientWidth - 24, H = kap.clientHeight - 44;
    if (W <= 0 || H <= 0) return;
    const h = Math.max(22, Math.min(64, Math.floor(Math.min(W / oyun.tahta.en, H / oyun.tahta.boy))));
    $('tahta').style.setProperty('--h', h + 'px');
  }
  new ResizeObserver(boyutla).observe($('tahtaKap'));

  function tahtaKur() {
    const kup = ayar.boyut === 3;
    $('tahta').classList.toggle('gizli', kup);
    $('kupTuval').classList.toggle('gizli', !kup);
    $('kupAlt').classList.toggle('gizli', !kup);
    $('tahtaKap').classList.toggle('kup-modu', kup);
    $('ad0').textContent = ad(0);
    $('ad1').textContent = ad(1);
    if (ayar.mod === 'bulmaca') { $('kurallarSatiri').textContent = `Günlük bulmaca · ${bulmaca.tarih} · son ${bulmaca.veri.kalan} hamle`; }
    if (kup) {
      kupOyun.kur(oyun.tahta);
      kupOyun.etkin(suankiEkran === 'oyun');
      const k = ['Küp 4×4×4'];
      if (ayar.alanBonusu) k.push('alan');
      if (ayar.cizgiBonusu) k.push('çizgi');
      $('kurallarSatiri').textContent = k.join(' · ');
      return;
    }
    hucreEl = tahtaCiz($('tahta'), oyun.tahta, true);
    boyutla();
    if (ayar.mod === 'bulmaca') return;
    const kurallar = [ayar.sekil === 'dikdortgen' ? 'Dikdörtgen bölgeler' : 'Serbest bölgeler', ayar.dizilis === 'kare' ? '8×8' : 'serbest tahta'];
    if (ayar.alanBonusu) kurallar.push('alan');
    if (ayar.cizgiBonusu) kurallar.push('çizgi');
    $('kurallarSatiri').textContent = kurallar.join(' · ');
    $('ad0').textContent = ad(0);
    $('ad1').textContent = ad(1);
  }

  let oncekiSahip = null, oncekiOyun = null;
  function ciz(yeniHamle) {
    if (ayar.boyut === 3) { kupCiz(yeniHamle); return; }
    if (oncekiOyun !== oyun || !yeniHamle) oncekiSahip = null;
    const t = oyun.tahta;
    const benimSiram = !rakipSirasi();
    const gecerli = new Set(benimSiram ? M.gecerliHamleler(oyun).map(([x, y]) => x + ',' + y) : []);
    const yasak = oyun.bitti ? new Set() : M.yasakBolgeler(oyun);
    const son = oyun.hamleler[oyun.hamleler.length - 1];
    const p = M.puanla(oyun, ayar);
    const dizide = new Set();
    if (oyun.bitti && ayar.cizgiBonusu) {
      for (const liste of p.diziler) for (const z of liste) for (let i = 0; i < z.n; i++) dizide.add((z.x + z.dx * i) + ',' + (z.y + z.dy * i));
    }

    // Bu hamleyle sahibi değişen bölgeler mürekkep gibi boyansın
    const degisen = new Set();
    if (yeniHamle && oncekiSahip && !sisAcik()) p.sahip.forEach((s, b) => { if (s !== oncekiSahip[b] && (s === 0 || s === 1)) degisen.add(b); });
    oncekiSahip = p.sahip.slice(); oncekiOyun = oyun;
    for (let y = 0; y < t.boy; y++) for (let x = 0; x < t.en; x++) {
      const b = t.bolge[y][x];
      if (b < 0) continue;
      const h = hucreEl[y][x];
      const k = x + ',' + y;
      if (degisen.has(b)) {
        h.classList.remove('murekkep'); void h.offsetWidth;
        h.style.setProperty('--gecikme', (son ? Math.hypot(x - son.x, y - son.y) * 45 : 0) + 'ms');
        h.classList.add('murekkep');
        setTimeout(() => h.classList.remove('murekkep'), 1400);
      }
      h.classList.toggle('gecerli', gecerli.has(k));
      h.classList.toggle('s0', oyun.sira === 0);
      h.classList.toggle('s1', oyun.sira === 1);
      h.classList.toggle('yasak', yasak.has(b));
      h.classList.toggle('cizgi', !!son && !oyun.bitti && (x === son.x || y === son.y));
      h.classList.toggle('sahip0', !sisAcik() && p.sahip[b] === 0);
      h.classList.toggle('sahip1', !sisAcik() && p.sahip[b] === 1);
      const v = oyun.hucre[y][x];
      let tas = h.querySelector('.tas');
      const sonMu = !!son && son.x === x && son.y === y;
      if ((v < 0 && v !== -3) || sisteGizli(v, sonMu)) { if (tas) tas.remove(); continue; }
      if (!tas) {
        tas = document.createElement('span');
        h.appendChild(tas);
        if (yeniHamle && sonMu) {
          tas.classList.add('yeni');
          const halka = document.createElement('span');
          halka.className = 'halka';
          halka.style.color = v === 0 ? 'var(--o0)' : 'var(--o1)';
          h.appendChild(halka);
          setTimeout(() => halka.remove(), 700);
        }
      }
      tas.classList.add('tas');
      tas.classList.toggle('t0', v === 0);
      tas.classList.toggle('t1', v === 1);
      tas.classList.toggle('tk', v === -3);
      tas.classList.toggle('son', sonMu && !oyun.bitti);
      tas.classList.toggle('dizi', dizide.has(k));
    }

    skorDurumCiz(p, benimSiram, son);
  }

  // Küp görünümünü günceller
  function kupCiz(yeniHamle) {
    const benimSiram = !rakipSirasi();
    const p = M3.puanla(oyun, ayar);
    const son = oyun.hamleler[oyun.hamleler.length - 1];
    const dizide = new Set();
    if (oyun.bitti && ayar.cizgiBonusu) for (const liste of p.diziler) for (const l of liste) for (const i of l) dizide.add(i);
    const sonI = son ? M3.idx(son.x, son.y, son.z) : -1;
    kupOyun.guncelle({
      hucre: oyun.hucre.map((v, i) => sisteGizli(v, i === sonI) ? -1 : v), sira: oyun.sira,
      sahip: sisAcik() ? [] : p.sahip, dizide, bitti: oyun.bitti,
      gecerli: new Set(benimSiram ? M3.gecerliIndeksler(oyun) : []),
      yasak: oyun.bitti ? new Set() : M3.yasakBolgeler(oyun),
      son: son ? M3.idx(son.x, son.y, son.z) : -1,
      bekle: !benimSiram || oyun.bitti, yeni: !!yeniHamle,
    });
    skorDurumCiz(p, benimSiram, son);
  }

  function skorDurumCiz(p, benimSiram, son) {
    for (const i of [0, 1]) {
      const e = $('puan' + i), yeni = String(sisAcik() ? '?' : p.toplam[i]);
      if (e.textContent !== yeni) {
        const artti = +yeni > +e.textContent;
        e.textContent = yeni;
        if (artti) { e.classList.remove('zipla'); void e.offsetWidth; e.classList.add('zipla'); }
      }
      $('kalan' + i).textContent = oyun.kalan[i];
      $('kart' + i).classList.toggle('sirada', !oyun.bitti && oyun.sira === i);
    }
    $('btnGeri').disabled = !geriAlinabilir();
    $('tahta').classList.toggle('bekle', !benimSiram || oyun.bitti);
    const kup = ayar.boyut === 3;

    const d = $('durum');
    d.textContent = '';
    if (oyun.bitti) d.textContent = 'Oyun bitti';
    else if (onlineNot) d.textContent = onlineNot;
    else if (ayar.mod === 'bulmaca' && !botSirasi()) d.textContent = bulmaca.not || `Hedef: ${hedefYazi(bulmaca.veri.hedef)} · rakip kusursuz oynar`;
    else if (botSirasi()) { d.textContent = ayar.mod === 'bulmaca' ? 'Usta düşünüyor' : 'Bot düşünüyor'; const s = document.createElement('span'); s.className = 'nokta-anim'; d.appendChild(s); }
    else if (ayar.mod === 'online' && oyun.sira !== ayar.benim) { d.textContent = `${ad(oyun.sira)} düşünüyor`; const s = document.createElement('span'); s.className = 'nokta-anim'; d.appendChild(s); }
    else if (!son) d.textContent = ayar.mod === 'arkadas' ? `${ad(oyun.sira)} başlıyor · ilk taş istediğin yere` : 'Sen başlıyorsun · ilk taş istediğin yere';
    else d.textContent = (ayar.mod === 'arkadas' ? `Sıra ${ad(oyun.sira)}` : 'Sıra sende') + (kup ? ' · halkalı noktalardan birini seç' : ' · halkalı hücrelerden birini seç');
  }

  function sonucGoster() {
    const p = MM().puanla(oyun, ayar);
    const sureli = oyun.sureKaybeden != null;
    if (sureli) p.kazanan = 1 - oyun.sureKaybeden; // süresi biten kaybeder, skor ne olursa olsun
    const sebep = sureli ? (ad(oyun.sureKaybeden) === 'Sen' ? 'Süren bitti.' : `Süre bitti: ${ad(oyun.sureKaybeden)}.`)
      : (oyun.kalan[0] + oyun.kalan[1] === 0) ? 'Taşlar bitti.' : `${ad(oyun.sira)} için geçerli hamle kalmadı.`;
    let baslik, muhur = '勝';
    if (p.kazanan === -1) { baslik = 'Berabere'; muhur = '和'; }
    else if (ayar.mod === 'bot') { const bot = p.kazanan === ayar.botOyuncu; baslik = bot ? 'Bot kazandı' : 'Kazandın'; if (bot) muhur = '負'; }
    else if (ayar.mod === 'online') { const ben = p.kazanan === ayar.benim; baslik = ben ? 'Kazandın' : `${ad(p.kazanan)} kazandı`; if (!ben) muhur = '負'; }
    else baslik = `${RENK[p.kazanan]} kazandı`;
    let sebepYazi = sebep;
    if (ayar.mod === 'bulmaca') {
      const fark = p.toplam[ayar.benim] - p.toplam[1 - ayar.benim];
      bulmaca.cozuldu = fark >= bulmaca.veri.hedef;
      baslik = bulmaca.cozuldu ? 'Çözdün' : 'Olmadı';
      muhur = bulmaca.cozuldu ? '解' : '負';
      sebepYazi = `Sonuç ${isaretli(fark)}, hedef ${isaretli(bulmaca.veri.hedef)}.`;
    }
    $('sonucMuhur').textContent = muhur;
    $('sonucBaslik').textContent = baslik;
    $('sonucSebep').textContent = sebepYazi;
    const say = i => p.sahip.filter(s => s === i).length;
    const satir = (et, a, b) => `<tr><td>${et}</td><td>${a}</td><td>${b}</td></tr>`;
    let html = `<tr><th></th><th style="color:var(--o0)">${ad(0)}</th><th style="color:var(--o1)">${ad(1)}</th></tr>`;
    html += satir('Bölge', say(0), say(1));
    html += satir('Bölge puanı', p.puan[0], p.puan[1]);
    if (ayar.alanBonusu) {
      html += satir('En büyük grup', p.grup[0], p.grup[1]);
      html += satir('Alan bonusu', p.bonus[0], p.bonus[1]);
    }
    if (ayar.cizgiBonusu) {
      html += satir('Çizgi puanı', p.cizgi[0], p.cizgi[1]);
      html += satir('Çizgi bonusu', p.cBonus[0], p.cBonus[1]);
    }
    html += satir('Toplam', p.toplam[0], p.toplam[1]);
    $('sonucTablo').innerHTML = html;
    $('sonucPuan').classList.add('gizli');
    // Bot maçı bir kez kaydedilir (sonradan geri alıp yeniden bitirmek yeni kayıt açmaz)
    if (ayar.mod === 'bot' && oyun.kaydet && oyun.kimlik && !oyun.kaydedildi && window.Cevrimici && window.Cevrimici.botMaciKaydet) {
      oyun.kaydedildi = true;
      const ben = 1 - ayar.botOyuncu;
      window.Cevrimici.botMaciKaydet({ boyut: ayar.boyut === 3 ? 3 : 2, seviye: ayar.seviye, benim: p.toplam[ben], bot: p.toplam[ayar.botOyuncu],
        kazanan: p.kazanan === -1 ? 'berabere' : p.kazanan === ben ? 'ben' : 'bot', geriAl: !!oyun.geriAlindi, kimlik: oyun.kimlik });
    }
    $('btnYeni').textContent = ayar.mod === 'bulmaca' ? (bulmaca.cozuldu ? 'Ana sayfa' : 'Tekrar dene')
      : ayar.mod === 'online' ? (ayar.dereceli ? 'Yeni eşleşme' : 'Rövanş') : 'Yeni oyun';
    if (ayar.mod === 'bulmaca' && bulmaca.cozuldu && !bulmaca.kaydedildi) {
      bulmaca.kaydedildi = true;
      const k = bulmacaSerisiYaz(bulmaca.tarih);
      puanBildirMetin(`Seri: ${k.seri} gün · en uzun ${k.enUzun}`, true);
      if (window.Cevrimici && window.Cevrimici.bulmacaKaydet) window.Cevrimici.bulmacaKaydet(bulmaca.tarih);
    }
    // Muhur animasyonu her seferinde yeniden oynasın
    const m = $('sonucMuhur'); m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
    $('sonuc').classList.add('aktif');
    const benKazandim = ayar.mod === 'bulmaca' ? bulmaca.cozuldu
      : ayar.mod === 'bot' ? p.kazanan === 1 - ayar.botOyuncu
      : ayar.mod === 'online' ? p.kazanan === ayar.benim : p.kazanan >= 0;
    if (benKazandim) setTimeout(kutla, 250);
  }

  function hamleSonrasi() {
    saatHamle();
    bulmacaKontrol();
    tik(oyun.hamleler[oyun.hamleler.length - 1].oyuncu === 1);
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) { /* yok */ } }
    ciz(true);
    if (oyun.bitti) { setTimeout(sonucGoster, 700); return; }
    botuCalistir();
  }

  // Bot arka planda (Worker) düşünür; Worker açılamazsa aynı iş ana iş parçacığında yapılır.
  let botIsci = null, botIsNo = 0;
  try {
    botIsci = new Worker('botIsci.js?v=2612221335');
    botIsci.onerror = () => { botIsci = null; };
  } catch (e) { botIsci = null; }
  // İşçiye iş gönder; cevap gelince geri(sonuc). İşçi yoksa aynı iş burada yapılır.
  let isNo = 1e6;
  function isciIste(mesaj, geri) {
    const no = mesaj.no != null ? mesaj.no : ++isNo;
    if (botIsci && !mesaj.anaDene) {
      const dinle = e => {
        if (e.data.no !== no) return;
        botIsci.removeEventListener('message', dinle);
        if (e.data.hata) console.error('İşçi hatası:', e.data.hata);
        // İşçide hata çıktıysa aynı işi bir kez de ana iş parçacığında dene
        if (e.data.hamle == null && e.data.hata && !mesaj.anaDene) { isciIste(Object.assign({}, mesaj, { no: undefined, anaDene: true }), geri); return; }
        geri(e.data.hamle, e.data.hata);
      };
      botIsci.addEventListener('message', dinle);
      botIsci.postMessage(Object.assign({}, mesaj, { no }));
      return;
    }
    setTimeout(() => {
      const B = window.Bulmaca;
      let s = null, hata = '';
      try {
        s = mesaj.islem === 'bulmaca' ? B.uret(mesaj.tarih) : mesaj.islem === 'rakip' ? B.rakipHamlesi(mesaj.durum)
          : mesaj.islem === 'deger' ? B.deger(mesaj.durum) : window.BotSec(mesaj.durum, mesaj.seviye, mesaj.ayar);
      } catch (e) { s = null; hata = String(e && (e.message || e)); console.error('Hesap hatası:', e); }
      geri(s, hata);
    }, 30);
  }
  function botHamlesiIste(no, geri) {
    if (ayar.mod === 'bulmaca') { isciIste({ no, islem: 'rakip', durum: oyun }, r => geri(r ? r.hucre : null)); return; }
    isciIste({ no, durum: oyun, seviye: ayar.seviye, ayar: { alanBonusu: ayar.alanBonusu, cizgiBonusu: ayar.cizgiBonusu, karaTas: ayar.karaTas } }, geri);
  }
  function botuCalistir() {
    clearTimeout(botZamanlayici);
    const no = ++botIsNo;
    if (!botSirasi()) return;
    botZamanlayici = setTimeout(() => {
      const bas = Date.now(), hamleSayisi = oyun.hamleler.length, buOyun = oyun;
      botHamlesiIste(no, h => {
        // Bu arada geri alındı ya da yeni oyun başladıysa cevabı yok say
        if (no !== botIsNo || buOyun !== oyun || oyun.hamleler.length !== hamleSayisi) return;
        const bekle = Math.max(0, 550 - (Date.now() - bas)); // çok hızlı oynamasın
        botZamanlayici = setTimeout(() => {
          if (!h || !botSirasi() || no !== botIsNo) return;
          MM().hamleYap(oyun, ...h);
          hamleSonrasi();
        }, bekle);
      });
    }, 80);
  }

  function geriAlinabilir() {
    if (ayar.mod === 'bulmaca') return !!oyun && oyun.hamleler.length > bulmaca.baslangic;
    if (!oyun || !oyun.hamleler.length || ayar.mod === 'online' || ayar.sure || oyun.bitti && oyun.sureKaybeden != null) return false;
    if (ayar.mod !== 'bot') return true;
    return oyun.hamleler.some(h => h.oyuncu !== ayar.botOyuncu);
  }

  function baslat() {
    if (secim.rakip === 'online') { window.Cevrimici && window.Cevrimici.odaKur(); return; }
    clearTimeout(botZamanlayici);
    ayar.alanBonusu = $('chkAlan').checked;
    ayar.cizgiBonusu = $('chkCizgi').checked;
    Object.assign(ayar, varyantAyarlari());
    ayar.mod = secim.rakip;
    ayar.seviye = +secim.seviye;
    ayar.botOyuncu = secim.baslayan === 'bot' ? 0 : 1;
    ayar.sekil = secim.sekil;
    ayar.dizilis = secim.dizilis;
    ayar.boyut = secim.boyut === '3' ? 3 : 2;
    oyun = MM().yeniOyun(onizlemeTohum, ayar); // menüde görülen tahta oynanır
    oyun.kimlik = `${oyun.tohum}_${Date.now()}`; // bot maçı kaydı için
    oyun.geriAlindi = false;
    oyun.kaydet = $('chkKaydet').checked;
    saatKur();
    onizlemeTohum = yeniTohum();
    onizlemeCiz();
    $('sonuc').classList.remove('aktif');
    ekranGoster('oyun');
    tahtaKur();
    ciz(false);
    botuCalistir();
  }

  // Sayfa yenilenirse oyun kaybolmasın
  window.claude?.hot?.snapshot?.(() => oyun ? { tohum: oyun.tohum, hamleler: oyun.hamleler, ayar } : {});
  window.claude?.hot?.ready?.(d => {
    if (!d || d.tohum == null || (d.ayar && d.ayar.mod === 'online')) return;
    try {
      Object.assign(ayar, d.ayar || {});
      oyun = MM().yenidenKur(d.tohum, d.hamleler || [], ayar);
      ekranGoster('oyun'); tahtaKur(); ciz(false); botuCalistir();
    } catch (e) { /* bozuk veri: menüde kal */ }
  });

  function oyuncuHamlesi(x, y, z) {
    if (!oyun || oyun.bitti || rakipSirasi()) return;
    const n = oyun.hamleler.length, kup = ayar.boyut === 3;
    if (!(kup ? M3.hamleYap(oyun, x, y, z) : M.hamleYap(oyun, x, y))) return;
    if (ayar.mod === 'online') window.Cevrimici.hamleGonder(n, x, y, 1 - oyun.sira, kup ? z : undefined);
    hamleSonrasi();
  }
  $('tahta').addEventListener('click', e => {
    const h = e.target.closest('.hucre');
    if (!h || h.classList.contains('yok')) return;
    oyuncuHamlesi(+h.dataset.x, +h.dataset.y);
  });

  // ---------- Küp ----------
  const kupOyun = window.Kup3B.olustur($('kupTuval'));
  const kupOnizleme = window.Kup3B.olustur($('onizleme3'), { onizleme: true });
  const KUP_IPUCU = { kup: 'Döndürmek için sürükle · noktaya dokun, tekrar dokununca taş konur', kat: 'Dört kat yan yana · noktaya bir dokunuş taşı koyar' };
  kupOyun.onSec = oyuncuHamlesi;
  kupOyun.onBilgi = metin => { $('kupIpucu').textContent = metin || KUP_IPUCU[kupOyun.gorunumAdi()]; };
  kupOnizleme.onDokun = () => karistir();
  $('segKupGorunum').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    $('segKupGorunum').querySelectorAll('button').forEach(x => x.classList.toggle('secili', x === b));
    kupOyun.gorunum(b.dataset.v);
    $('kupIpucu').textContent = KUP_IPUCU[b.dataset.v];
  });

  $('btnGeri').addEventListener('click', () => {
    if (!geriAlinabilir()) return;
    if (ayar.mod === 'bulmaca') { bulmacaBaslat(); return; } // bulmacada geri al = baştan
    clearTimeout(botZamanlayici);
    const h = oyun.hamleler.slice();
    if (ayar.mod === 'bot') {
      // Senin son hamlen (ve ondan sonraki bot hamlesi) geri alınır
      while (h.length && h[h.length - 1].oyuncu === ayar.botOyuncu) h.pop();
      h.pop();
    } else {
      h.pop();
    }
    const { kimlik, kaydedildi, kaydet } = oyun;
    oyun = MM().yenidenKur(oyun.tohum, h, ayar);
    Object.assign(oyun, { kimlik, kaydedildi, kaydet, geriAlindi: true });
    $('sonuc').classList.remove('aktif');
    ciz(false);
    botuCalistir();
  });

  $('btnBasla').addEventListener('click', baslat);
  $('btnYeni').addEventListener('click', () => {
    $('sonuc').classList.remove('aktif');
    if (ayar.mod === 'bulmaca') { if (bulmaca.cozuldu) ekranGoster('ana'); else bulmacaBaslat(); return; }
    if (ayar.mod === 'online' && ayar.dereceli) window.Cevrimici.eslesmeBaslat(ayar.boyut || 2);
    else if (ayar.mod === 'online') window.Cevrimici.rovans();
    else ekranGoster('menu');
  });
  $('btnTahtaGor').addEventListener('click', () => $('sonuc').classList.remove('aktif'));
  $('btnMenu').addEventListener('click', () => {
    clearTimeout(botZamanlayici);
    if (ayar.mod === 'online') window.Cevrimici.odadanCik();
    ekranGoster('ana');
  });
  $('btnKurallar').addEventListener('click', () => ekranGoster('kurallar'));
  document.querySelectorAll('[data-git]').forEach(b => b.addEventListener('click', () => ekranGoster(b.dataset.git)));

  // ---------- Çevrimiçi modun kullandığı arayüz kapısı ----------
  // oda: { tohum, ayar, hamleler: [{x,y}], adlar: [a,b] }, benim: 0/1
  function onlineGuncelle(oda, benim, not) {
    onlineNot = not || '';
    const boyut = oda.ayar && oda.ayar.boyut === 3 ? 3 : 2;
    const oa = oda.ayar || {};
    const yeniTahta = !oyun || ayar.mod !== 'online' || oyun.tohum !== oda.tohum || ayar.benim !== benim || ayar.boyut !== boyut ||
      JSON.stringify([ayar.sekil, ayar.dizilis, ayar.karaTas]) !== JSON.stringify([oa.sekil, oa.dizilis, !!oa.karaTas]);
    Object.assign(ayar, { mod: 'online', benim, dereceli: !!oda.dereceli, sekil: oa.sekil, dizilis: oa.dizilis, boyut,
      alanBonusu: !!oa.alanBonusu, cizgiBonusu: !!oa.cizgiBonusu, sis: !!oa.sis, karaTas: !!oa.karaTas, sure: oa.sure || 0, ek: oa.ek || 0 });
    onlineAdlar = oda.adlar;
    // Sunucudaki hamle listesinden durumu kur; geçersiz hamle gelirse orada dur
    const d = MM().yeniOyun(oda.tohum, ayar);
    for (const h of oda.hamleler) if (!(boyut === 3 ? M3.hamleYap(d, h.x, h.y, h.z) : M.hamleYap(d, h.x, h.y))) break;
    if (oda.sureBitti === 0 || oda.sureBitti === 1) { d.bitti = true; d.sureKaybeden = oda.sureBitti; }
    // Çevrimiçi saat: sunucu zaman damgalarından hesaplanır, iki telefonda aynı sonucu verir
    saat = ayar.sure ? { online: true, zamanlar: oda.hamleler.map(h => h.t), fark: oda.saatFarki || 0 } : null;
    const oncekiSayi = (!yeniTahta && oyun) ? oyun.hamleler.length : -1;
    const bittiOnce = !!(oyun && oyun.bitti);
    oyun = d;
    if (yeniTahta) { $('sonuc').classList.remove('aktif'); ekranGoster('oyun'); tahtaKur(); }
    const rakipOynadi = oncekiSayi >= 0 && d.hamleler.length > oncekiSayi;
    if (rakipOynadi) { tik(d.hamleler[d.hamleler.length - 1].oyuncu === 1); }
    ciz(rakipOynadi);
    if (d.bitti && (!bittiOnce || yeniTahta)) setTimeout(sonucGoster, 700);
  }
  function ayarlariOku() {
    return { alanBonusu: $('chkAlan').checked, cizgiBonusu: $('chkCizgi').checked, ses: $('chkSes').checked };
  }
  function varyantAyarlari() {
    const sureli = $('chkSure').checked;
    return { sis: $('chkSis').checked, karaTas: $('chkKara').checked,
      sure: sureli ? +secim.sure * 1000 : 0, ek: sureli ? +secim.ek * 1000 : 0 };
  }
  function secimleriAl() {
    const a = { alanBonusu: $('chkAlan').checked, cizgiBonusu: $('chkCizgi').checked };
    // Varyantlar sadece açıksa yazılır (kapalı ayarlar odaya hiç girmez)
    const v = varyantAyarlari();
    for (const k of Object.keys(v)) if (v[k]) a[k] = v[k];
    if (secim.boyut === '3') a.boyut = 3; else { a.sekil = secim.sekil; a.dizilis = secim.dizilis; }
    return a;
  }
  // ---------- Kutlama ve tema ----------
  // Kazanınca ekrana kâğıt parçaları (özel temada pembe yapraklar) saçılır
  function kutla() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const kap = document.createElement('div');
    kap.className = 'kutlama';
    const ozel = document.body.classList.contains('ozel');
    const renkler = ozel ? ['#f2c4ca', '#e0898d', '#6d4559', '#e8d6c3', '#fff1ef'] : ['#2c4766', '#c4602f', '#b23a26', '#d8b88a', '#a9c4a5'];
    for (let i = 0; i < 46; i++) {
      const p = document.createElement('i');
      const x = Math.random() * 100, dx = (Math.random() - 0.5) * 40, don = (Math.random() - 0.5) * 900;
      p.style.cssText = `left:${x}%;background:${renkler[i % renkler.length]};--dx:${dx}vw;--don:${don}deg;` +
        `animation-delay:${Math.random() * 350}ms;animation-duration:${1600 + Math.random() * 1300}ms;` +
        `width:${6 + Math.random() * 7}px;height:${8 + Math.random() * 10}px;border-radius:${Math.random() < 0.4 ? '50%' : '2px'}`;
      kap.appendChild(p);
    }
    document.body.appendChild(kap);
    setTimeout(() => kap.remove(), 3400);
  }
  function temaUygula(ozel) {
    document.body.classList.toggle('ozel', !!ozel);
    RENK = ozel ? RENK_OZEL : RENK_KLASIK;
    if (oyun && suankiEkran === 'oyun') { $('ad0').textContent = ad(0); $('ad1').textContent = ad(1); }
    if (window.Kup3B && window.Kup3B.tema) window.Kup3B.tema(ozel ? 'ozel' : 'klasik');
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', ozel ? '#f6ece6' : '#f3ede2');
  }

  // ---------- Günlük bulmaca ----------
  let bulmaca = null; // { veri, tarih, baslangic, not, cozuldu, kaydedildi }
  const isaretli = n => (n > 0 ? '+' : '') + n;
  const hedefYazi = h => h > 0 ? `en az ${h} farkla kazan` : h === 0 ? 'berabere bitir' : `en fazla ${-h} farkla kaybet`;
  const iki = n => String(n).padStart(2, '0');
  function bugun() { const d = new Date(); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`; }
  function bulmacaAc() {
    const tarih = bugun();
    if (bulmaca && bulmaca.tarih === tarih && bulmaca.veri) { bulmacaBaslat(); return; }
    $('bulmacaAlt').textContent = 'Hazırlanıyor…';
    isciIste({ islem: 'bulmaca', tarih }, (veri, hata) => {
      bulmacaAltYaz();
      if (!veri) { $('bulmacaAlt').textContent = 'Bugünkü bulmaca üretilemedi' + (hata ? ` (${String(hata).slice(0, 80)})` : ' (sonuç boş)'); return; }
      bulmaca = { veri, tarih };
      bulmacaBaslat();
    });
  }
  function bulmacaBaslat() {
    const v = bulmaca.veri;
    clearTimeout(botZamanlayici); botIsNo++;
    Object.assign(ayar, { mod: 'bulmaca', boyut: 2, sekil: v.ayar.sekil, dizilis: v.ayar.dizilis, alanBonusu: false, cizgiBonusu: false,
      sis: false, karaTas: false, sure: 0, ek: 0, benim: v.sira });
    oyun = M.yenidenKur(v.tohum, v.hamleler, ayar);
    Object.assign(bulmaca, { baslangic: v.hamleler.length, not: '', cozuldu: !!bulmaca.cozuldu });
    saat = null;
    $('sonuc').classList.remove('aktif');
    ekranGoster('oyun');
    tahtaKur();
    ciz(false);
  }
  // Her hamlenden sonra: hedef hâlâ tutturulabilir mi? (kesin çözümle)
  function bulmacaKontrol() {
    if (ayar.mod !== 'bulmaca' || oyun.bitti) return;
    const son = oyun.hamleler[oyun.hamleler.length - 1];
    if (son.oyuncu !== ayar.benim) return;
    const buOyun = oyun, n = oyun.hamleler.length;
    isciIste({ islem: 'deger', durum: oyun }, v => {
      if (v == null || buOyun !== oyun || oyun.hamleler.length < n) return;
      const enIyi = -v; // rakip açısından değer, bizim için ters
      bulmaca.not = enIyi < bulmaca.veri.hedef ? `Bu hamleyle en iyi sonuç artık ${isaretli(enIyi)} (hedef ${isaretli(bulmaca.veri.hedef)}) · ↺ ile baştan dene` : '';
      if (!oyun.bitti) ciz(false);
    });
  }
  // Seri: bu cihazda tutulur, girişliyse profile de yazılır
  function bulmacaKaydi() { try { return JSON.parse(localStorage.getItem('bolge_bulmaca')) || {}; } catch (e) { return {}; } }
  function seriHesapla(k, tarih) {
    if (k.son === tarih) return k;
    const dun = new Date(tarih + 'T12:00:00'); dun.setDate(dun.getDate() - 1);
    const dunS = `${dun.getFullYear()}-${iki(dun.getMonth() + 1)}-${iki(dun.getDate())}`;
    const seri = k.son === dunS ? (k.seri || 0) + 1 : 1;
    return { son: tarih, seri, enUzun: Math.max(seri, k.enUzun || 0), toplam: (k.toplam || 0) + 1 };
  }
  function bulmacaSerisiYaz(tarih) {
    const k = seriHesapla(bulmacaKaydi(), tarih);
    try { localStorage.setItem('bolge_bulmaca', JSON.stringify(k)); } catch (e) { /* yok */ }
    bulmacaAltYaz();
    return k;
  }
  function bulmacaAltYaz(profilKaydi) {
    const yerel = bulmacaKaydi();
    const k = profilKaydi && (profilKaydi.toplam || 0) >= (yerel.toplam || 0) ? profilKaydi : yerel;
    const t = bugun();
    let seri = k.seri || 0;
    const dun = new Date(); dun.setDate(dun.getDate() - 1);
    const dunS = `${dun.getFullYear()}-${iki(dun.getMonth() + 1)}-${iki(dun.getDate())}`;
    if (k.son !== t && k.son !== dunS) seri = 0;
    $('bulmacaAlt').textContent = k.son === t ? `Bugünkü çözüldü · seri ${seri} gün` : seri ? `Seri ${seri} gün · bugünkü seni bekliyor` : 'Her gün herkese aynı oyun sonu';
  }
  bulmacaAltYaz();

  // ---------- Zamanlı maç ----------
  // İlk hamle saatsiz; saatler ilk taştan sonra işlemeye başlar. Her hamlede hamleyi yapana ek süre eklenir.
  // Bota karşı sadece insanın saati işler.
  let saat = null; // yerel: { kalan:[ms,ms], son } | çevrimiçi: { online, zamanlar:[t], fark }
  function saatKur() {
    saat = ayar.sure ? { kalan: [ayar.sure, ayar.sure], son: null } : null;
    saatCiz();
  }
  function saatHamle() {
    if (!saat || saat.online) return;
    const n = oyun.hamleler.length, simdi = performance.now();
    const yapan = oyun.hamleler[n - 1].oyuncu;
    if (n > 1 && saat.son != null && !(ayar.mod === 'bot' && yapan === ayar.botOyuncu)) {
      saat.kalan[yapan] = saat.kalan[yapan] - (simdi - saat.son) + ayar.ek;
    }
    saat.son = simdi;
  }
  // Şu anki kalan süreler (sırası gelenin işleyen süresi dahil)
  function kalanSureler() {
    if (!saat) return null;
    const isliyor = oyun && !oyun.bitti && oyun.hamleler.length > 0;
    if (!saat.online) {
      const k = saat.kalan.slice();
      if (isliyor && saat.son != null && !(ayar.mod === 'bot' && oyun.sira === ayar.botOyuncu)) k[oyun.sira] -= performance.now() - saat.son;
      return k;
    }
    const z = saat.zamanlar, k = [ayar.sure, ayar.sure];
    for (let i = 1; i < z.length; i++) {
      if (typeof z[i] !== 'number' || typeof z[i - 1] !== 'number') continue;
      const o = oyun.hamleler[i] ? oyun.hamleler[i].oyuncu : i % 2;
      k[o] = k[o] - (z[i] - z[i - 1]) + ayar.ek;
    }
    const sonT = z[z.length - 1];
    if (isliyor && typeof sonT === 'number') k[oyun.sira] -= (Date.now() + saat.fark) - sonT;
    return k;
  }
  const sureYaz = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  function saatCiz() {
    const k = oyun ? kalanSureler() : null;
    for (const i of [0, 1]) {
      const e = $('saat' + i);
      const gizle = !k || (ayar.mod === 'bot' && i === ayar.botOyuncu);
      e.classList.toggle('gizli', gizle);
      if (gizle) continue;
      e.textContent = sureYaz(k[i]);
      e.classList.toggle('az', !oyun.bitti && oyun.sira === i && oyun.hamleler.length > 0 && k[i] < 10000);
    }
    return k;
  }
  function sureBitir(o) {
    if (!oyun || oyun.bitti) return;
    clearTimeout(botZamanlayici); botIsNo++;
    oyun.bitti = true; oyun.sureKaybeden = o;
    ciz(false);
    setTimeout(sonucGoster, 500);
  }
  setInterval(() => {
    if (!saat || !oyun || suankiEkran !== 'oyun') return;
    const k = saatCiz();
    if (!k || oyun.bitti || !oyun.hamleler.length) return;
    const o = oyun.sira;
    if (k[o] > 0 || (ayar.mod === 'bot' && o === ayar.botOyuncu)) return;
    if (saat.online) { if (!saat.bildirildi && window.Cevrimici) { saat.bildirildi = true; window.Cevrimici.sureBitti(o); } }
    else sureBitir(o);
  }, 250);

  // Dereceli maç sonrası puan değişimi (sonuç penceresinde)
  function puanBildirMetin(metin, arti) {
    const e = $('sonucPuan');
    e.textContent = metin; e.classList.toggle('arti', !!arti); e.classList.remove('gizli');
  }
  function puanBildir(degisim, puan, rutbeAdi) {
    const e = $('sonucPuan');
    e.textContent = `${degisim >= 0 ? '+' : ''}${degisim} puan · ${puan} · ${rutbeAdi}`;
    e.classList.toggle('arti', degisim >= 0);
    e.classList.remove('gizli');
  }
  window.Arayuz = { ekranGoster, puanBildir, onlineGuncelle, secimleriAl, tahtaCiz, tik, hazirlikAc, secim, ayarlariOku,
    suanki: () => suankiEkran, kup: kupOyun, oyun: () => oyun, bulmacaAltYaz, bulmacaVeri: () => bulmaca, temaUygula, kutla };

  onizlemeCiz();
})();
