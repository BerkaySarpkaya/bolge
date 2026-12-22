// Arayüz: ekranlar, tahta çizimi, dokunma, ses, bot sırası.
// Oyun mantığı motor.js'te, bot bot.js'te.
(function () {
  'use strict';
  const M = window.Motor, M3 = window.Motor3;
  const MM = () => ayar.boyut === 3 ? M3 : M; // düz tahta ya da küp motoru
  const $ = id => document.getElementById(id);
  const RENK = ['Çivit', 'Kiremit'];
  const SEVIYE = { 1: 'Kolay', 2: 'Orta', 3: 'Zor', 4: 'Çok zor', 5: 'Usta', 6: 'Sensei', 7: 'Meijin' };

  let oyun = null;
  // mod: 'arkadas' | 'bot'; botOyuncu: botun oynadığı renk (0/1)
  const ayar = { alanBonusu: false, cizgiBonusu: false, mod: 'arkadas', seviye: 2, botOyuncu: 1, sekil: 'serbest', dizilis: 'kare', boyut: 2 };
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
  const secim = { rakip: 'arkadas', seviye: '2', baslayan: 'ben', sekil: 'serbest', dizilis: 'kare', boyut: '2' };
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
  segmentBagla('segDizilis', 'dizilis', onizlemeCiz);

  let suankiEkran = 'karsilama', oncekiEkran = 'ana';
  function ekranGoster(id) {
    if (id === 'geri') id = oncekiEkran;
    if (id !== suankiEkran) { oncekiEkran = suankiEkran; suankiEkran = id; }
    document.querySelectorAll('.ekran').forEach(e => e.classList.toggle('aktif', e.id === id));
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
    hazirlikAc(mod);
  }));

  // Çevrimiçi oyunda isimler odadan gelir
  let onlineAdlar = ['', ''];
  function ad(i) {
    if (ayar.mod === 'online') return i === ayar.benim ? 'Sen' : (onlineAdlar[i] || 'Rakip');
    if (ayar.mod !== 'bot') return RENK[i];
    return i === ayar.botOyuncu ? `Bot · ${SEVIYE[ayar.seviye]}` : 'Sen';
  }
  const botSirasi = () => ayar.mod === 'bot' && oyun && !oyun.bitti && oyun.sira === ayar.botOyuncu;
  const rakipSirasi = () => !!oyun && !oyun.bitti && (botSirasi() || (ayar.mod === 'online' && oyun.sira !== ayar.benim));
  let onlineNot = ''; // örn. "Rakibin bağlantısı koptu" 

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
    const kurallar = [ayar.sekil === 'dikdortgen' ? 'Dikdörtgen bölgeler' : 'Serbest bölgeler', ayar.dizilis === 'kare' ? '8×8' : 'serbest tahta'];
    if (ayar.alanBonusu) kurallar.push('alan');
    if (ayar.cizgiBonusu) kurallar.push('çizgi');
    $('kurallarSatiri').textContent = kurallar.join(' · ');
    $('ad0').textContent = ad(0);
    $('ad1').textContent = ad(1);
  }

  function ciz(yeniHamle) {
    if (ayar.boyut === 3) { kupCiz(yeniHamle); return; }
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

    for (let y = 0; y < t.boy; y++) for (let x = 0; x < t.en; x++) {
      const b = t.bolge[y][x];
      if (b < 0) continue;
      const h = hucreEl[y][x];
      const k = x + ',' + y;
      h.classList.toggle('gecerli', gecerli.has(k));
      h.classList.toggle('s0', oyun.sira === 0);
      h.classList.toggle('s1', oyun.sira === 1);
      h.classList.toggle('yasak', yasak.has(b));
      h.classList.toggle('cizgi', !!son && !oyun.bitti && (x === son.x || y === son.y));
      h.classList.toggle('sahip0', p.sahip[b] === 0);
      h.classList.toggle('sahip1', p.sahip[b] === 1);
      const v = oyun.hucre[y][x];
      let tas = h.querySelector('.tas');
      if (v < 0) { if (tas) tas.remove(); continue; }
      const sonMu = !!son && son.x === x && son.y === y;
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
    kupOyun.guncelle({
      hucre: oyun.hucre, sira: oyun.sira, sahip: p.sahip, dizide, bitti: oyun.bitti,
      gecerli: new Set(benimSiram ? M3.gecerliIndeksler(oyun) : []),
      yasak: oyun.bitti ? new Set() : M3.yasakBolgeler(oyun),
      son: son ? M3.idx(son.x, son.y, son.z) : -1,
      bekle: !benimSiram || oyun.bitti, yeni: !!yeniHamle,
    });
    skorDurumCiz(p, benimSiram, son);
  }

  function skorDurumCiz(p, benimSiram, son) {
    for (const i of [0, 1]) {
      $('puan' + i).textContent = p.toplam[i];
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
    else if (botSirasi()) { d.textContent = 'Bot düşünüyor'; const s = document.createElement('span'); s.className = 'nokta-anim'; d.appendChild(s); }
    else if (ayar.mod === 'online' && oyun.sira !== ayar.benim) { d.textContent = `${ad(oyun.sira)} düşünüyor`; const s = document.createElement('span'); s.className = 'nokta-anim'; d.appendChild(s); }
    else if (!son) d.textContent = ayar.mod === 'arkadas' ? `${ad(oyun.sira)} başlıyor · ilk taş istediğin yere` : 'Sen başlıyorsun · ilk taş istediğin yere';
    else d.textContent = (ayar.mod === 'arkadas' ? `Sıra ${ad(oyun.sira)}` : 'Sıra sende') + (kup ? ' · halkalı noktalardan birini seç' : ' · halkalı hücrelerden birini seç');
  }

  function sonucGoster() {
    const p = MM().puanla(oyun, ayar);
    const sebep = (oyun.kalan[0] + oyun.kalan[1] === 0) ? 'Taşlar bitti.' : `${ad(oyun.sira)} için geçerli hamle kalmadı.`;
    let baslik, muhur = '勝';
    if (p.kazanan === -1) { baslik = 'Berabere'; muhur = '和'; }
    else if (ayar.mod === 'bot') { const bot = p.kazanan === ayar.botOyuncu; baslik = bot ? 'Bot kazandı' : 'Kazandın'; if (bot) muhur = '負'; }
    else if (ayar.mod === 'online') { const ben = p.kazanan === ayar.benim; baslik = ben ? 'Kazandın' : `${ad(p.kazanan)} kazandı`; if (!ben) muhur = '負'; }
    else baslik = `${RENK[p.kazanan]} kazandı`;
    $('sonucMuhur').textContent = muhur;
    $('sonucBaslik').textContent = baslik;
    $('sonucSebep').textContent = sebep;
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
    $('btnYeni').textContent = ayar.mod === 'online' ? (ayar.dereceli ? 'Yeni eşleşme' : 'Rövanş') : 'Yeni oyun';
    // Muhur animasyonu her seferinde yeniden oynasın
    const m = $('sonucMuhur'); m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
    $('sonuc').classList.add('aktif');
  }

  function hamleSonrasi() {
    tik(oyun.hamleler[oyun.hamleler.length - 1].oyuncu === 1);
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) { /* yok */ } }
    ciz(true);
    if (oyun.bitti) { setTimeout(sonucGoster, 700); return; }
    botuCalistir();
  }

  // Bot arka planda (Worker) düşünür; Worker açılamazsa aynı iş ana iş parçacığında yapılır.
  let botIsci = null, botIsNo = 0;
  try {
    botIsci = new Worker('botIsci.js?v=2612220945');
    botIsci.onerror = () => { botIsci = null; };
  } catch (e) { botIsci = null; }
  function botHamlesiIste(no, geri) {
    if (botIsci) {
      const dinle = e => {
        if (e.data.no !== no) return;
        botIsci.removeEventListener('message', dinle);
        geri(e.data.hamle);
      };
      botIsci.addEventListener('message', dinle);
      botIsci.postMessage({ no, durum: oyun, seviye: ayar.seviye, ayar: { alanBonusu: ayar.alanBonusu, cizgiBonusu: ayar.cizgiBonusu } });
      return;
    }
    geri(window.BotSec(oyun, ayar.seviye, ayar));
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
    if (!oyun || !oyun.hamleler.length || ayar.mod === 'online') return false;
    if (ayar.mod !== 'bot') return true;
    return oyun.hamleler.some(h => h.oyuncu !== ayar.botOyuncu);
  }

  function baslat() {
    if (secim.rakip === 'online') { window.Cevrimici && window.Cevrimici.odaKur(); return; }
    clearTimeout(botZamanlayici);
    ayar.alanBonusu = $('chkAlan').checked;
    ayar.cizgiBonusu = $('chkCizgi').checked;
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
    const yeniTahta = !oyun || ayar.mod !== 'online' || oyun.tohum !== oda.tohum || ayar.benim !== benim || ayar.boyut !== boyut ||
      JSON.stringify([ayar.sekil, ayar.dizilis]) !== JSON.stringify([oda.ayar.sekil, oda.ayar.dizilis]);
    Object.assign(ayar, { mod: 'online', benim, dereceli: !!oda.dereceli, sekil: oda.ayar.sekil, dizilis: oda.ayar.dizilis, boyut,
      alanBonusu: !!oda.ayar.alanBonusu, cizgiBonusu: !!oda.ayar.cizgiBonusu });
    onlineAdlar = oda.adlar;
    // Sunucudaki hamle listesinden durumu kur; geçersiz hamle gelirse orada dur
    const d = MM().yeniOyun(oda.tohum, ayar);
    for (const h of oda.hamleler) if (!(boyut === 3 ? M3.hamleYap(d, h.x, h.y, h.z) : M.hamleYap(d, h.x, h.y))) break;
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
  function secimleriAl() {
    const a = { alanBonusu: $('chkAlan').checked, cizgiBonusu: $('chkCizgi').checked };
    if (secim.boyut === '3') a.boyut = 3; else { a.sekil = secim.sekil; a.dizilis = secim.dizilis; }
    return a;
  }
  // Dereceli maç sonrası puan değişimi (sonuç penceresinde)
  function puanBildir(degisim, puan, rutbeAdi) {
    const e = $('sonucPuan');
    e.textContent = `${degisim >= 0 ? '+' : ''}${degisim} puan · ${puan} · ${rutbeAdi}`;
    e.classList.toggle('arti', degisim >= 0);
    e.classList.remove('gizli');
  }
  window.Arayuz = { ekranGoster, puanBildir, onlineGuncelle, secimleriAl, tahtaCiz, tik, hazirlikAc, secim, ayarlariOku,
    suanki: () => suankiEkran, kup: kupOyun, oyun: () => oyun };

  onizlemeCiz();
})();
