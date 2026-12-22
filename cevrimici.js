// Çevrimiçi katman: giriş (Google ya da e-posta), profil, rütbe (Elo), sıralama,
// dereceli eşleştirme, arkadaşla oda, eşzamanlı hamle, maç arşivi.
// Firebase ayarı config.js'te (window.BOLGE_CONFIG). Ayar yoksa ya da SDK yüklenemezse
// karşılama ekranında yalnız "Giriş yapmadan oyna" görünür; bot ve aynı telefon çalışır.
//
// Veri düzeni (Realtime Database):
//   profiller/{uid}: { ad, adAnahtar, olusturma, sonMac, puan2, puan3, dereceliOyun2, dereceliOyun3,
//                      istatistik: {oyun, galibiyet, maglubiyet, beraberlik},
//                      gecmis: { {macId}: {rakip, sonuc, benim, rakipPuan, tarih, dereceli, degisim, boyut} } }
//   siralama/{2|3}/{uid}: { ad, puan, oyun }               herkese açık sıralama tablosu
//   kuyruk/{uid}: { ad, puan, boyut, zaman, eslesme? }       dereceli eşleşme bekleyenler
//   maclar/{macId}: biten maçın kalıcı kaydı (bir kez yazılır, değiştirilemez)
//   odalar/{KOD}: { kurucu, olusturma, tohum, ayar, durum, dereceli,
//                   oyuncular: { 0: {uid, ad, bagli, puan}, 1: {...} },
//                   hamleler: { 0: {x, y, z?, o}, ... } }
// Hamle n'yi oyuncu (n % 2) yapar; istemciler hamle listesini motorla doğrular.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const CFG = window.BOLGE_CONFIG || {};
  const A = () => window.Arayuz;
  const BASLANGIC_PUANI = 1000;

  let auth = null, db = null, kullanici = null, profil = null;
  let odaKod = null, odaRef = null, odaDinleyici = null, bagliRef = null;
  let sonOda = null;
  let saatFarki = 0; // sunucu saati - telefon saati (ms)
  let ilkDurumGeldi = false;

  const hazir = !!(CFG.firebase && CFG.firebase.apiKey && window.firebase && firebase.initializeApp);
  const TS = () => firebase.database.ServerValue.TIMESTAMP;

  // ---------- yardımcılar ----------
  function adAnahtari(ham) {
    return String(ham || '').trim().toLocaleLowerCase('tr')
      .replaceAll('ı', 'i').replaceAll('ş', 's').replaceAll('ğ', 'g')
      .replaceAll('ü', 'u').replaceAll('ö', 'o').replaceAll('ç', 'c')
      .replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  }
  function anahtarUret(ad) { return (adAnahtari(ad) + '___').slice(0, 20); }
  const HARFLER = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // karışan harfler yok (I, L, O, 0, 1)
  function kodUret() { let k = ''; for (let i = 0; i < 4; i++) k += HARFLER[Math.floor(Math.random() * HARFLER.length)]; return k; }
  function hata(id, metin) { const e = $(id); if (!e) return; e.textContent = metin || ''; e.classList.toggle('gizli', !metin); }
  function bilgi(metin) { const e = $('girisBilgi'); e.textContent = metin || ''; e.classList.toggle('gizli', !metin); }

  function firebaseHatasi(e) {
    const k = e && e.code;
    if (k === 'auth/email-already-in-use') return 'Bu e-postayla zaten hesap var. "Giriş" sekmesinden gir.';
    if (k === 'auth/account-exists-with-different-credential') return 'Bu e-posta başka bir yöntemle kayıtlı. O yöntemle gir.';
    if (k === 'auth/invalid-email') return 'E-posta adresi geçerli görünmüyor.';
    if (k === 'auth/missing-email') return 'Önce e-posta adresini yaz.';
    if (k === 'auth/invalid-credential' || k === 'auth/wrong-password' || k === 'auth/user-not-found' || k === 'auth/invalid-login-credentials') return 'E-posta ya da şifre yanlış.';
    if (k === 'auth/weak-password') return 'Şifre en az 6 karakter olmalı.';
    if (k === 'auth/unauthorized-domain') return 'Bu site Firebase\'de yetkili alan olarak eklenmemiş (Authentication > Settings > Authorized domains).';
    if (k === 'auth/operation-not-allowed') return 'Bu giriş yöntemi Firebase\'de açık değil (Authentication > Sign-in method).';
    if (k === 'auth/network-request-failed') return 'İnternet bağlantısı yok gibi görünüyor.';
    if (k === 'auth/too-many-requests') return 'Çok fazla deneme oldu, biraz sonra tekrar dene.';
    if (k === 'PERMISSION_DENIED' || /permission/i.test(e && e.message)) return 'Sunucu izin vermedi.';
    return 'Bir şeyler ters gitti: ' + ((e && (e.code || e.message)) || 'bilinmeyen hata');
  }

  // ---------- rütbe ----------
  // 1000 puan = 10. kyu, her 50 puanda bir kyu; 1500'den sonra dan, her 100 puanda bir dan.
  function rutbe(puan) {
    puan = Math.round(puan || BASLANGIC_PUANI);
    if (puan >= 1500) return `${Math.min(9, 1 + Math.floor((puan - 1500) / 100))}. dan`;
    const kyu = Math.max(1, Math.min(20, 10 - Math.floor((puan - 1000) / 50)));
    return `${kyu}. kyu`;
  }
  function eloYeni(benim, rakip, sonuc, oyunSayisi) {
    const beklenen = 1 / (1 + Math.pow(10, (rakip - benim) / 400));
    const K = oyunSayisi < 10 ? 40 : 24;
    return Math.round(benim + K * (sonuc - beklenen));
  }
  const puanim = boyut => (profil && profil['puan' + boyut]) || BASLANGIC_PUANI;

  // ---------- kurulum ----------
  function kur() {
    if (!hazir) { cevrimdisiKur(); return; }
    firebase.initializeApp(CFG.firebase);
    auth = firebase.auth();
    db = firebase.database();
    if (CFG.emulator) { // yalnızca yerel testte
      auth.useEmulator(CFG.emulator.auth);
      db.useEmulator(CFG.emulator.dbHost, CFG.emulator.dbPort);
    }
    db.ref('.info/serverTimeOffset').on('value', s => { saatFarki = s.val() || 0; });
    kaliciligiAyarla().catch(() => {});
    $('chkHatirla').addEventListener('change', () => kaliciligiAyarla().catch(() => {}));
    auth.getRedirectResult().catch(err => hata('karsilamaHata', firebaseHatasi(err)));
    auth.onAuthStateChanged(async u => {
      kullanici = u;
      profil = null;
      ozelTemaKontrol(u);
      if (u) {
        try { profil = await profilHazirla(u); } catch (e) { console.error('Profil yüklenemedi', e); }
        anaCiz();
        const ekr = A().suanki();
        if (ekr === 'karsilama' || ekr === 'giris') A().ekranGoster('ana');
      } else {
        const ekr = A().suanki();
        if (ekr !== 'karsilama' && ekr !== 'giris' && !(ilkDurumGeldi === false)) A().ekranGoster('karsilama');
      }
      ilkDurumGeldi = true;
      $('karsilamaYukleniyor').classList.add('gizli');
      $('karsilamaDugmeler').classList.remove('gizli');
    });
  }

  function cevrimdisiKur() {
    $('karsilamaYukleniyor').classList.add('gizli');
    $('karsilamaDugmeler').classList.remove('gizli');
    $('btnGoogle').classList.add('gizli');
    $('btnEpostaGiris').classList.add('gizli');
    $('chkHatirla').closest('label').classList.add('gizli');
    $('btnCevrimdisi').classList.remove('gizli');
    hata('karsilamaHata', '');
    document.querySelectorAll('.mod-kart[data-mod="dereceli"], .mod-kart[data-mod="online"]').forEach(k => { k.disabled = true; });
    $('btnRutbe').classList.add('gizli');
    $('btnProfil').classList.add('gizli');
    $('btnSiralama').classList.add('gizli');
    $('anaAd').textContent = 'misafir';
    $('anaAlt').textContent = 'Bu sayfada çevrimiçi oyun kapalı.';
  }

  // ---------- özel tema ----------
  // Özel tema tek bir hesaba açılır. Adres koda yazılmaz: sadece tuzlu SHA-256 özeti tutulur ve
  // giriş yapan hesabın adresinin özeti bununla karşılaştırılır.
  const OZEL_OZET = 'c9115abea0dbf8fb7c99fd7b52949524a4f1acceefa759e64d7723c744fa1a90';
  let ozelHak = false;
  async function ozet(metin) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(metin));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  const ozelKapali = () => { try { return localStorage.getItem('bolge_ozel_kapali') === '1'; } catch (e) { return false; } };
  function ozelTemaUygula() {
    const acik = ozelHak && !ozelKapali();
    A().temaUygula(acik);
    $('ozelRozet').classList.toggle('gizli', !acik);
    $('ozelAyar').classList.toggle('gizli', !ozelHak);
    $('chkOzel').checked = acik;
    const on = document.querySelector('.selam-on');
    if (on) on.textContent = acik ? 'Hoş geldin,' : 'Merhaba,';
    try { if (ozelHak) localStorage.setItem('bolge_ozel', '1'); else localStorage.removeItem('bolge_ozel'); } catch (e) { /* yok */ }
  }
  async function ozelTemaKontrol(u) {
    ozelHak = false;
    if (u && u.email && window.crypto && crypto.subtle) {
      try { ozelHak = (await ozet('bolge|tema|v1|' + u.email.trim().toLowerCase())) === OZEL_OZET; } catch (e) { ozelHak = false; }
    }
    ozelTemaUygula();
  }
  // Açılışta giriş doğrulanana kadar beklemeden, bu cihazda daha önce açıldıysa temayı hemen uygula
  try { if (localStorage.getItem('bolge_ozel') === '1' && !ozelKapali()) A().temaUygula(true); } catch (e) { /* yok */ }

  // İlk girişte profil oluştur, eksik alanları tamamla
  async function profilHazirla(u) {
    const ref = db.ref('profiller/' + u.uid);
    const mevcut = (await ref.get()).val();
    if (mevcut && mevcut.ad) return mevcut;
    const ad = ((u.displayName || (u.email || 'Oyuncu').split('@')[0]).trim().split(/\s+/)[0] || 'Oyuncu').slice(0, 24);
    const yeni = Object.assign({ ad, adAnahtar: anahtarUret(ad), olusturma: TS(), puan2: BASLANGIC_PUANI, puan3: BASLANGIC_PUANI }, mevcut || {});
    try { await ref.set(yeni); } catch (e) {
      // E-postayla kayıtta oturum anahtarı yenilenirken ilk yazma reddedilebiliyor; kısa bekleyip bir kez daha dene.
      // Bu arada kayıt ekranı profili yazdıysa onu kullan.
      await new Promise(r => setTimeout(r, 800));
      const simdi = (await ref.get()).val();
      if (simdi && simdi.ad) return simdi;
      await ref.set(yeni);
    }
    return (await ref.get()).val();
  }

  // ---------- giriş ----------
  async function kaliciligiAyarla() {
    const P = firebase.auth.Auth.Persistence;
    await auth.setPersistence($('chkHatirla').checked ? P.LOCAL : P.SESSION);
  }
  async function googleIle() {
    hata('karsilamaHata', '');
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    // Pencere dokunuşun hemen içinde açılmalı: araya bir "await" girerse iPhone Safari pencereyi engelliyor.
    // "Beni hatırla" ayarı bu yüzden önceden (kutu değişince) uygulanıyor.
    const giris = auth.signInWithPopup(p);
    $('btnGoogle').disabled = true;
    try {
      await giris;
    } catch (err) {
      const k = err && err.code;
      if (k === 'auth/popup-closed-by-user' || k === 'auth/cancelled-popup-request') { /* vazgeçti */ }
      else if (k === 'auth/popup-blocked' || k === 'auth/operation-not-supported-in-this-environment') {
        try { await auth.signInWithRedirect(p); } catch (e2) { hata('karsilamaHata', firebaseHatasi(e2)); }
      } else hata('karsilamaHata', firebaseHatasi(err));
    } finally {
      $('btnGoogle').disabled = false;
    }
  }

  let girisModu = 'giris';
  function girisModuAyarla(m) {
    girisModu = m;
    $('segGiris').querySelectorAll('button').forEach(b => b.classList.toggle('secili', b.dataset.v === m));
    $('btnGirisYap').textContent = m === 'kayit' ? 'Hesap oluştur' : 'Giriş yap';
    $('adSatiri').classList.toggle('gizli', m !== 'kayit');
    $('girisAd').required = m === 'kayit';
    $('girisSifre').autocomplete = m === 'kayit' ? 'new-password' : 'current-password';
    $('btnSifreUnuttum').classList.toggle('gizli', m === 'kayit');
    hata('girisHata', '');
    bilgi('');
  }
  async function epostaIle(e) {
    e.preventDefault();
    const ham = $('girisAd').value.trim();
    const eposta = $('girisEposta').value.trim();
    const sifre = $('girisSifre').value;
    if (girisModu === 'kayit' && (ham.length < 1 || ham.length > 24)) return hata('girisHata', 'Oyunda görünecek adını yaz (en çok 24 karakter).');
    if (sifre.length < 6) return hata('girisHata', 'Şifre en az 6 karakter olmalı.');
    bilgi('');
    $('btnGirisYap').disabled = true;
    hata('girisHata', '');
    try {
      await kaliciligiAyarla();
      if (girisModu === 'kayit') {
        const c = await auth.createUserWithEmailAndPassword(eposta, sifre);
        await c.user.updateProfile({ displayName: ham });
        await db.ref('profiller/' + c.user.uid).set({ ad: ham, adAnahtar: anahtarUret(ham), olusturma: TS(), puan2: BASLANGIC_PUANI, puan3: BASLANGIC_PUANI });
        profil = (await db.ref('profiller/' + c.user.uid).get()).val();
        anaCiz();
      } else {
        await auth.signInWithEmailAndPassword(eposta, sifre);
      }
      $('girisSifre').value = '';
      A().ekranGoster('ana');
    } catch (err) {
      hata('girisHata', firebaseHatasi(err));
    } finally {
      $('btnGirisYap').disabled = false;
    }
  }
  async function sifreSifirla() {
    const eposta = $('girisEposta').value.trim();
    hata('girisHata', '');
    if (!eposta) return hata('girisHata', 'Önce e-posta adresini yaz.');
    try {
      auth.languageCode = 'tr';
      await auth.sendPasswordResetEmail(eposta);
      bilgi('Şifre sıfırlama bağlantısı e-postana gönderildi. Gelmezse gereksiz (spam) klasörüne bak.');
    } catch (err) { hata('girisHata', firebaseHatasi(err)); }
  }
  const benimAdim = () => (profil && profil.ad) || (kullanici && kullanici.displayName) || 'Oyuncu';

  // ---------- ana sayfa ----------
  function anaCiz() {
    if (!kullanici) return;
    const boyut = +(A().secim.boyut || 2);
    $('anaAd').textContent = benimAdim();
    const p = puanim(boyut);
    $('anaRutbe').textContent = rutbe(p);
    $('anaPuan').textContent = p;
    const dOyun = (profil && profil['dereceliOyun' + boyut]) || 0;
    $('anaAlt').textContent = dOyun ? `${boyut === 3 ? 'Küpte' : 'Düz tahtada'} ${dOyun} dereceli maç` : (boyut === 3 ? 'Küpte henüz dereceli maç yok' : 'Henüz dereceli maç yok');
    if (A().bulmacaAltYaz) A().bulmacaAltYaz(profil && profil.bulmaca);
    const ist = (profil && profil.istatistik) || {};
    const bk = (profil && profil.botKarne) || {};
    let botOyun = 0;
    for (const b of Object.values(bk)) for (const k of Object.values(b || {})) botOyun += k.oyun || 0;
    const bul = (profil && profil.bulmaca) || {};
    const parca = [];
    if (ist.oyun) parca.push(`${ist.oyun} rakip maçı`);
    if (botOyun) parca.push(`${botOyun} bot maçı`);
    if (bul.toplam) parca.push(`${bul.toplam} bulmaca`);
    $('anaOzetAlt').textContent = parca.length ? parca.join(' · ') : 'Rütbeler, istatistik, maç geçmişi';
    if (A().suanki && A().suanki() === 'profil') profilCiz();
  }

  // ---------- profil sayfası ----------
  const iki = n => String(n).padStart(2, '0');
  function tarihYaz(t) {
    const d = new Date(t), simdi = new Date();
    const gun = Math.round((new Date(simdi.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (gun === 0) return `bugün ${iki(d.getHours())}:${iki(d.getMinutes())}`;
    if (gun === 1) return 'dün';
    if (gun < 7) return `${gun} gün önce`;
    return `${d.getDate()}.${iki(d.getMonth() + 1)}.${d.getFullYear()}`;
  }
  function profilAc() {
    if (!kullanici) return;
    $('prfAdForm').classList.add('gizli');
    $('prfAdSatir').classList.remove('gizli');
    $('prfAdNot').textContent = 'Rakiplerin ve sıralama bu adı görür';
    profilCiz();
    A().ekranGoster('profil');
    // Başka cihazda oynanan maçlar da görünsün: profili tazele
    db.ref('profiller/' + kullanici.uid).get().then(sn => { if (sn.val()) { profil = sn.val(); profilCiz(); anaCiz(); } }).catch(() => {});
  }
  function profilCiz() {
    $('prfAd').textContent = benimAdim();
    $('prfHanko').textContent = (benimAdim().trim()[0] || '盤').toLocaleUpperCase('tr');
    for (const b of [2, 3]) {
      const p = puanim(b);
      $('prfRutbe' + b).textContent = rutbe(p);
      $('prfPuan' + b).textContent = p + ' puan';
      const n = (profil && profil['dereceliOyun' + b]) || 0;
      $('prfOyun' + b).textContent = n ? `${n} dereceli maç` : 'henüz dereceli maç yok';
    }
    // Bulmaca serisi: profil ya da bu cihazdaki kayıt (hangisi daha doluysa)
    let bul = (profil && profil.bulmaca) || {};
    try { const y = JSON.parse(localStorage.getItem('bolge_bulmaca')) || {}; if ((y.toplam || 0) > (bul.toplam || 0)) bul = y; } catch (e) { /* yok */ }
    const bugun = new Date(), dun = new Date(); dun.setDate(dun.getDate() - 1);
    const g = d => `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
    $('prfSeri').textContent = (bul.son === g(bugun) || bul.son === g(dun)) ? (bul.seri || 0) : 0;
    $('prfEnUzun').textContent = bul.enUzun || 0;
    $('prfToplam').textContent = bul.toplam || 0;
    const ist = (profil && profil.istatistik) || {};
    $('istOyun').textContent = ist.oyun || 0;
    $('istG').textContent = ist.galibiyet || 0;
    $('istM').textContent = ist.maglubiyet || 0;
    $('istB').textContent = ist.beraberlik || 0;
    // Bot karnesi: iki tahta türü birlikte
    const kl = $('botKarneListe');
    kl.textContent = '';
    let satir = 0;
    for (const b of ['2', '3']) {
      const karne = (profil && profil.botKarne && profil.botKarne[b]) || {};
      for (const sv of Object.keys(karne).map(Number).sort((a, c) => a - c)) {
        const k = karne[sv];
        const li = document.createElement('li');
        const ad = document.createElement('span'); ad.textContent = SEVIYE_ADI[sv] + (b === '3' ? ' · küp' : '');
        const sk = document.createElement('span'); sk.className = 'skor-kucuk';
        sk.textContent = `${k.galibiyet || 0} G · ${k.maglubiyet || 0} M` + (k.beraberlik ? ` · ${k.beraberlik} B` : '');
        li.append(ad, sk);
        kl.appendChild(li);
        satir++;
      }
    }
    $('botKarneKutu').classList.toggle('gizli', !satir);
    const liste = $('gecmisListe');
    liste.textContent = '';
    const gm = (profil && profil.gecmis) || {};
    const kayitlar = Object.values(gm).sort((a, b) => b.tarih - a.tarih).slice(0, 20);
    $('gecmisKutu').classList.toggle('gizli', !kayitlar.length);
    const ETIKET = { galibiyet: 'Kazandın', maglubiyet: 'Kaybettin', beraberlik: 'Berabere' };
    for (const k of kayitlar) {
      const li = document.createElement('li');
      li.className = k.sonuc;
      const sol = document.createElement('span');
      const ust = document.createElement('b'); ust.textContent = `${ETIKET[k.sonuc] || ''} · ${k.rakip}`;
      const alt = document.createElement('small');
      alt.textContent = [tarihYaz(k.tarih), k.dereceli ? 'dereceli' : '', k.boyut === 3 ? 'küp' : '', k.geriAl ? 'geri alındı' : ''].filter(Boolean).join(' · ');
      sol.append(ust, alt);
      const sag = document.createElement('span');
      sag.className = 'skor-kucuk';
      sag.textContent = `${k.benim} – ${k.rakipPuan}` + (k.dereceli && typeof k.degisim === 'number' ? `  (${k.degisim >= 0 ? '+' : ''}${k.degisim})` : '');
      li.append(sol, sag);
      liste.appendChild(li);
    }
  }
  async function adDegistir(ham) {
    ham = String(ham || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!ham) { $('prfAdNot').textContent = 'Ad boş olamaz'; return; }
    if (adAnahtari(ham).length < 1) { $('prfAdNot').textContent = 'Adda en az bir harf ya da rakam olmalı'; return; }
    $('prfAdNot').textContent = 'Kaydediliyor…';
    try {
      const guncel = { ad: ham, adAnahtar: anahtarUret(ham) };
      await db.ref('profiller/' + kullanici.uid).update(guncel);
      Object.assign(profil = profil || {}, guncel);
      for (const b of [2, 3]) {
        if ((profil['dereceliOyun' + b] || 0) > 0) await db.ref(`siralama/${b}/${kullanici.uid}/ad`).set(ham).catch(() => {});
      }
      try { await kullanici.updateProfile({ displayName: ham }); } catch (e) { /* önemsiz */ }
      $('prfAdForm').classList.add('gizli');
      $('prfAdSatir').classList.remove('gizli');
      $('prfAdNot').textContent = 'Kaydedildi · yeni maçlarda bu ad görünür';
      anaCiz(); profilCiz();
    } catch (err) {
      $('prfAdNot').textContent = firebaseHatasi(err);
    }
  }

  // ---------- sıralama ----------
  let siraBoyut = 2;
  async function siralamaAc() {
    A().ekranGoster('siralama');
    const ol = $('siraListe');
    ol.textContent = '';
    $('siraBos').textContent = 'Yükleniyor…';
    $('siraBos').classList.remove('gizli');
    try {
      const snap = await db.ref('siralama/' + siraBoyut).orderByChild('puan').limitToLast(50).get();
      const satirlar = [];
      snap.forEach(c => { satirlar.push(Object.assign({ uid: c.key }, c.val())); });
      satirlar.sort((a, b) => b.puan - a.puan);
      $('siraBos').textContent = 'Henüz dereceli maç oynanmamış.';
      $('siraBos').classList.toggle('gizli', satirlar.length > 0);
      satirlar.forEach((s, i) => {
        const li = document.createElement('li');
        if (kullanici && s.uid === kullanici.uid) li.classList.add('ben');
        const sira = document.createElement('span'); sira.className = 'sira-no'; sira.textContent = i + 1;
        const ad = document.createElement('span'); ad.className = 'sira-ad'; ad.textContent = s.ad;
        const r = document.createElement('span'); r.className = 'sira-rutbe'; r.textContent = rutbe(s.puan);
        const p = document.createElement('span'); p.className = 'sira-puan'; p.textContent = s.puan;
        li.append(sira, ad, r, p);
        ol.appendChild(li);
      });
    } catch (err) {
      $('siraBos').textContent = firebaseHatasi(err);
    }
  }

  // ---------- arkadaşla oda ----------
  async function odaKur() {
    hata('lobiHata', '');
    $('btnBasla').disabled = true;
    try {
      const ayar = A().secimleriAl();
      for (let deneme = 0; deneme < 8; deneme++) {
        const kod = kodUret();
        const ref = db.ref('odalar/' + kod);
        const oda = {
          kurucu: kullanici.uid, olusturma: TS(), tohum: (Math.random() * 2 ** 31) | 0,
          ayar, durum: 'bekliyor', dereceli: false,
          oyuncular: { 0: { uid: kullanici.uid, ad: benimAdim(), bagli: true } },
        };
        const sonuc = await ref.transaction(mevcut => mevcut === null ? oda : undefined);
        if (sonuc.committed) { await odayaBaglan(kod); return; }
      }
      A().ekranGoster('lobi');
      hata('lobiHata', 'Oda kodu üretilemedi, tekrar dene.');
    } catch (err) {
      A().ekranGoster('lobi');
      hata('lobiHata', firebaseHatasi(err));
    } finally {
      $('btnBasla').disabled = false;
    }
  }

  async function odayaKatil(e) {
    e.preventDefault();
    hata('lobiHata', '');
    const kod = $('katilKod').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(kod)) return hata('lobiHata', 'Oda kodu 4 karakter olmalı.');
    try {
      const oda = (await db.ref('odalar/' + kod).get()).val();
      if (!oda) return hata('lobiHata', 'Bu kodla bir oda yok.');
      const oy = oda.oyuncular || {};
      const ben = [0, 1].find(i => oy[i] && oy[i].uid === kullanici.uid);
      if (ben === undefined) {
        if (oy[0] && oy[1]) return hata('lobiHata', 'Oda dolu.');
        const bos = oy[0] ? 1 : 0;
        await db.ref(`odalar/${kod}/oyuncular/${bos}`).set({ uid: kullanici.uid, ad: benimAdim(), bagli: true });
      }
      $('katilKod').value = '';
      await odayaBaglan(kod);
    } catch (err) {
      hata('lobiHata', firebaseHatasi(err));
    }
  }

  async function odayaBaglan(kod) {
    odadanCik(true);
    odaKod = kod;
    odaRef = db.ref('odalar/' + kod);
    $('beklemeKod').textContent = kod;
    odaDinleyici = odaRef.on('value', s => odaGuncellendi(s.val()), err => {
      A().ekranGoster('lobi');
      hata('lobiHata', firebaseHatasi(err));
    });
  }

  function benimIndeksim(oda) {
    const oy = (oda && oda.oyuncular) || {};
    return [0, 1].find(i => oy[i] && oy[i].uid === kullanici.uid);
  }

  function varlikKur(oda) {
    const ben = benimIndeksim(oda);
    if (ben === undefined) return;
    const yol = `odalar/${odaKod}/oyuncular/${ben}/bagli`;
    if (bagliRef && bagliRef.toString().endsWith(yol)) return;
    if (bagliRef) bagliRef.onDisconnect().cancel(); // rövanşta yerler değişti
    bagliRef = db.ref(yol);
    bagliRef.onDisconnect().set(false);
    bagliRef.set(true);
  }

  function hamleListesi(oda) {
    const ham = oda.hamleler || {}, liste = [];
    for (let i = 0; ham[i]; i++) {
      const h = { x: ham[i].x, y: ham[i].y, t: ham[i].t };
      if (ham[i].z != null) h.z = ham[i].z;
      liste.push(h);
    }
    return liste;
  }

  function odaGuncellendi(oda) {
    if (!oda) {
      if (!odaKod) return;
      odadanCik(true);
      A().ekranGoster('lobi');
      hata('lobiHata', 'Oda kapandı.');
      return;
    }
    sonOda = oda;
    const ben = benimIndeksim(oda);
    if (ben === undefined) { odadanCik(true); A().ekranGoster('lobi'); hata('lobiHata', 'Bu odada yer yok.'); return; }
    varlikKur(oda);
    const oy = oda.oyuncular || {};
    if (!(oy[0] && oy[1])) { A().ekranGoster('bekleme'); return; }
    if (oda.durum === 'bekliyor' && oda.kurucu === kullanici.uid) odaRef.child('durum').set('oynaniyor');

    const hamleler = hamleListesi(oda);
    const rakip = oy[1 - ben];
    const not = rakip && rakip.bagli === false ? `${rakip.ad} bağlantıyı kaybetti · dönmesi bekleniyor` : '';
    A().onlineGuncelle({ tohum: oda.tohum, ayar: oda.ayar || {}, hamleler, adlar: [oy[0].ad, oy[1].ad], dereceli: !!oda.dereceli,
      sureBitti: oda.sureBitti, saatFarki }, ben, not);
    arsivKontrol(oda, hamleler, ben);
  }

  function hamleGonder(n, x, y, o, z) {
    if (!odaRef) return;
    const h = { x, y, o };
    if (sonOda && sonOda.ayar && sonOda.ayar.sure) h.t = TS(); // sunucu saati, sadece zamanlı maçta
    if (z != null) h.z = z;
    odaRef.child('hamleler/' + n).set(h).catch(err => {
      if (sonOda) odaGuncellendi(sonOda); // sunucu reddettiyse sunucudaki duruma dön
      console.error(err);
    });
  }

  // Zamanlı maçta süresi biten oyuncu: iki telefondan biri yazar, ilk yazan geçerli
  function sureBitti(o) {
    if (!odaRef) return;
    odaRef.child('sureBitti').transaction(v => (v === null ? o : undefined)).catch(err => console.error('Süre bildirilemedi', err));
  }

  // Rövanş: kurucu yeni tahta açar, renkler yer değiştirir
  async function rovans() {
    if (!odaRef || !sonOda) return;
    if (sonOda.kurucu !== kullanici.uid) {
      A().onlineGuncelle({ tohum: sonOda.tohum, ayar: sonOda.ayar || {}, hamleler: hamleListesi(sonOda),
        adlar: [sonOda.oyuncular[0].ad, sonOda.oyuncular[1].ad] }, benimIndeksim(sonOda), 'Rövanşı odayı kuran başlatır');
      return;
    }
    const oy = sonOda.oyuncular;
    await odaRef.update({ tohum: (Math.random() * 2 ** 31) | 0, hamleler: null, sureBitti: null, oyuncular: { 0: oy[1], 1: oy[0] }, durum: 'oynaniyor' });
  }

  function odadanCik(sessiz) {
    if (odaRef && odaDinleyici) odaRef.off('value', odaDinleyici);
    if (bagliRef) { bagliRef.onDisconnect().cancel(); bagliRef.set(false).catch(() => {}); }
    if (!sessiz && odaRef && sonOda && kullanici && sonOda.kurucu === kullanici.uid && !(sonOda.oyuncular && sonOda.oyuncular[1])) odaRef.remove().catch(() => {});
    odaRef = null; odaDinleyici = null; bagliRef = null; odaKod = null; sonOda = null;
  }

  // ---------- dereceli eşleşme ----------
  let es = null; // { boyut, ref, dinleyici, zamanlayici, basla, bitti }
  function standartAyar(boyut) {
    return boyut === 3 ? { boyut: 3, alanBonusu: false, cizgiBonusu: false }
      : { sekil: 'serbest', dizilis: 'kare', alanBonusu: false, cizgiBonusu: false };
  }

  async function eslesmeBaslat(boyut) {
    if (!kullanici) { A().ekranGoster('karsilama'); return; }
    eslesmeBitir();
    A().ekranGoster('eslesme');
    $('eslesmeDurum').textContent = 'Rakip aranıyor';
    $('eslesmeAlt').textContent = `${boyut === 3 ? 'Küp' : 'Düz tahta'} · ${rutbe(puanim(boyut))} · ${puanim(boyut)} puan`;
    const ref = db.ref('kuyruk/' + kullanici.uid);
    es = { boyut, ref, basla: Date.now(), bitti: false };
    try {
      await ref.onDisconnect().remove();
      await ref.set({ ad: benimAdim(), puan: puanim(boyut), boyut, zaman: TS() });
    } catch (err) {
      $('eslesmeDurum').textContent = 'Kuyruğa girilemedi';
      $('eslesmeAlt').textContent = firebaseHatasi(err);
      return;
    }
    // Biri beni eşleştirirse buradan haber gelir
    es.dinleyici = ref.child('eslesme').on('value', s => {
      const v = s.val();
      if (v && v.oda && es && !es.bitti) eslesmeTamam(v.oda);
    });
    es.zamanlayici = setInterval(tara, 2500);
    tara();
  }

  async function tara() {
    if (!es || es.bitti || es.tariyor) return;
    es.tariyor = true;
    const sn = Math.floor((Date.now() - es.basla) / 1000);
    $('eslesmeSure').textContent = `${sn} sn`;
    const pencere = 100 + sn * 20; // beklendikçe genişler
    const benim = puanim(es.boyut);
    if (sn > 20) $('eslesmeAlt').textContent = `Arama genişliyor · ±${pencere} puan`;
    try {
      const snap = await db.ref('kuyruk').orderByChild('puan').startAt(benim - pencere).endAt(benim + pencere).limitToFirst(50).get();
      const adaylar = [];
      snap.forEach(c => {
        const v = c.val();
        if (c.key !== kullanici.uid && v && v.boyut === es.boyut && !v.eslesme) adaylar.push(Object.assign({ uid: c.key }, v));
      });
      adaylar.sort((a, b) => Math.abs(a.puan - benim) - Math.abs(b.puan - benim));
      for (const r of adaylar) {
        // Çakışmayı önlemek için yalnız kimliği küçük olan taraf eşleştirmeyi başlatır
        if (kullanici.uid > r.uid) continue;
        if (await eslestir(r)) break;
      }
    } catch (err) {
      console.error('Eşleşme taraması', err);
    } finally {
      if (es) es.tariyor = false;
    }
  }

  async function eslestir(r) {
    const ben = { uid: kullanici.uid, ad: benimAdim(), bagli: true, puan: puanim(es.boyut) };
    const o = { uid: r.uid, ad: r.ad, bagli: true, puan: r.puan };
    const sira = Math.random() < 0.5 ? [ben, o] : [o, ben]; // kim başlayacak: rastgele
    for (let deneme = 0; deneme < 5; deneme++) {
      const kod = kodUret();
      const odaRefi = db.ref('odalar/' + kod);
      const oda = {
        kurucu: kullanici.uid, olusturma: TS(), tohum: (Math.random() * 2 ** 31) | 0,
        ayar: standartAyar(es.boyut), durum: 'oynaniyor', dereceli: true,
        oyuncular: { 0: sira[0], 1: sira[1] },
      };
      const t = await odaRefi.transaction(m => m === null ? oda : undefined);
      if (!t.committed) continue;
      // Rakibi kap: o arada başkası kaptıysa odayı sil
      const k = await db.ref(`kuyruk/${r.uid}/eslesme`).transaction(m => m === null ? { oda: kod, kurucu: kullanici.uid } : undefined);
      if (k.committed && k.snapshot.val() && k.snapshot.val().kurucu === kullanici.uid) { eslesmeTamam(kod); return true; }
      await odaRefi.remove().catch(() => {});
      return false;
    }
    return false;
  }

  function eslesmeTamam(kod) {
    if (!es || es.bitti) return;
    $('eslesmeDurum').textContent = 'Rakip bulundu';
    eslesmeBitir();
    odayaBaglan(kod);
  }

  function eslesmeBitir() {
    if (!es) return;
    es.bitti = true;
    clearInterval(es.zamanlayici);
    if (es.dinleyici) es.ref.child('eslesme').off('value', es.dinleyici);
    es.ref.onDisconnect().cancel();
    es.ref.remove().catch(() => {});
    es = null;
  }

  // ---------- arşiv, istatistik, puan ----------
  const arsivlenen = new Set();
  function arsivKontrol(oda, hamleler, ben) {
    const ayar = oda.ayar || {};
    const kup = ayar.boyut === 3;
    const M = kup ? window.Motor3 : window.Motor;
    if (!M) return;
    const d = M.yeniOyun(oda.tohum, ayar);
    for (const h of hamleler) if (!(kup ? M.hamleYap(d, h.x, h.y, h.z) : M.hamleYap(d, h.x, h.y))) return;
    const sureKaybi = oda.sureBitti === 0 || oda.sureBitti === 1;
    if (!d.bitti && !sureKaybi) return;
    const macId = `${odaKod}_${oda.tohum}`;
    if (arsivlenen.has(macId)) return;
    arsivlenen.add(macId);
    const p = M.puanla(d, ayar);
    if (sureKaybi) p.kazanan = 1 - oda.sureBitti;
    const oy = oda.oyuncular;
    const boyut = kup ? 3 : 2;
    db.ref('maclar/' + macId).set({
      oda: odaKod, tohum: oda.tohum, ayar, dereceli: !!oda.dereceli,
      oyuncular: { 0: { uid: oy[0].uid, ad: oy[0].ad }, 1: { uid: oy[1].uid, ad: oy[1].ad } },
      hamleler: hamleler.map(h => { const k = { x: h.x, y: h.y }; if (h.z != null) k.z = h.z; return k; }),
      puan: { 0: p.toplam[0], 1: p.toplam[1] },
      kazanan: p.kazanan,
      bitis: TS(),
    }).catch(() => { /* öteki oyuncu zaten yazdı */ });

    const sonuc = p.kazanan === -1 ? 'beraberlik' : p.kazanan === ben ? 'galibiyet' : 'maglubiyet';
    const S = p.kazanan === -1 ? 0.5 : p.kazanan === ben ? 1 : 0;
    let degisim = null;
    db.ref('profiller/' + kullanici.uid).transaction(pr => {
      pr = pr || { ad: benimAdim(), adAnahtar: anahtarUret(benimAdim()) };
      if (pr.sonMac === macId || (pr.gecmis && pr.gecmis[macId])) return; // zaten sayıldı
      const ist = pr.istatistik || { oyun: 0, galibiyet: 0, maglubiyet: 0, beraberlik: 0 };
      ist.oyun = (ist.oyun || 0) + 1;
      ist[sonuc] = (ist[sonuc] || 0) + 1;
      pr.istatistik = ist;
      pr.sonMac = macId;
      const kayit = { rakip: oy[1 - ben].ad, sonuc, benim: p.toplam[ben], rakipPuan: p.toplam[1 - ben], tarih: Date.now(), dereceli: !!oda.dereceli, boyut };
      if (oda.dereceli) {
        const anahtar = 'puan' + boyut, sayac = 'dereceliOyun' + boyut;
        const eski = (typeof oy[ben].puan === 'number') ? oy[ben].puan : (pr[anahtar] || BASLANGIC_PUANI);
        const rakipP = (typeof oy[1 - ben].puan === 'number') ? oy[1 - ben].puan : BASLANGIC_PUANI;
        const yeni = Math.max(100, eloYeni(eski, rakipP, S, pr[sayac] || 0));
        degisim = yeni - eski;
        pr[anahtar] = yeni;
        pr[sayac] = (pr[sayac] || 0) + 1;
        kayit.degisim = degisim;
      }
      pr.gecmis = pr.gecmis || {};
      pr.gecmis[macId] = kayit;
      const anahtarlar = Object.keys(pr.gecmis).sort((a, b) => pr.gecmis[a].tarih - pr.gecmis[b].tarih);
      while (anahtarlar.length > 30) delete pr.gecmis[anahtarlar.shift()];
      return pr;
    }).then(r => {
      if (!r.committed) return;
      profil = r.snapshot.val();
      anaCiz();
      if (oda.dereceli) {
        db.ref(`siralama/${boyut}/${kullanici.uid}`).set({ ad: benimAdim(), puan: profil['puan' + boyut], oyun: profil['dereceliOyun' + boyut] || 0 })
          .catch(err => console.error('Sıralama yazılamadı', err));
        if (degisim !== null) A().puanBildir && A().puanBildir(degisim, profil['puan' + boyut], rutbe(profil['puan' + boyut]));
      }
    }).catch(err => console.error('İstatistik kaydedilemedi', err));
  }

  // ---------- bot maçı kaydı ----------
  // m: { boyut, seviye, seviyeAdi, benim, bot, kazanan: 'ben'|'bot'|'berabere', geriAl, kimlik }
  const SEVIYE_ADI = { 1: 'Kolay', 2: 'Orta', 3: 'Zor', 4: 'Çok zor', 5: 'Usta', 6: 'Sensei', 7: 'Meijin' };
  function botMaciKaydet(m) {
    if (!kullanici || !db) return;
    const sonuc = m.kazanan === 'berabere' ? 'beraberlik' : m.kazanan === 'ben' ? 'galibiyet' : 'maglubiyet';
    const macId = 'bot_' + m.kimlik;
    db.ref('profiller/' + kullanici.uid).transaction(pr => {
      pr = pr || { ad: benimAdim(), adAnahtar: anahtarUret(benimAdim()) };
      if (pr.gecmis && pr.gecmis[macId]) return; // zaten kaydedildi
      const b = String(m.boyut), sv = String(m.seviye);
      pr.botKarne = pr.botKarne || {};
      pr.botKarne[b] = pr.botKarne[b] || {};
      const k = pr.botKarne[b][sv] || { oyun: 0, galibiyet: 0, maglubiyet: 0, beraberlik: 0 };
      k.oyun = (k.oyun || 0) + 1;
      k[sonuc] = (k[sonuc] || 0) + 1;
      pr.botKarne[b][sv] = k;
      pr.gecmis = pr.gecmis || {};
      pr.gecmis[macId] = { rakip: 'Bot · ' + SEVIYE_ADI[m.seviye], sonuc, benim: m.benim, rakipPuan: m.bot, tarih: Date.now(),
        dereceli: false, boyut: m.boyut, bot: m.seviye, geriAl: !!m.geriAl };
      const anahtarlar = Object.keys(pr.gecmis).sort((a, c) => pr.gecmis[a].tarih - pr.gecmis[c].tarih);
      while (anahtarlar.length > 30) delete pr.gecmis[anahtarlar.shift()];
      return pr;
    }).then(r => {
      if (!r.committed) return;
      profil = r.snapshot.val();
      anaCiz();
    }).catch(err => console.error('Bot maçı kaydedilemedi', err));
  }

  // ---------- günlük bulmaca serisi ----------
  function bulmacaKaydet(tarih) {
    if (!kullanici || !db) return;
    db.ref('profiller/' + kullanici.uid + '/bulmaca').transaction(k => {
      k = k || {};
      if (k.son === tarih) return; // bugün zaten sayıldı
      const dun = new Date(tarih + 'T12:00:00'); dun.setDate(dun.getDate() - 1);
      const iki = n => String(n).padStart(2, '0');
      const dunS = `${dun.getFullYear()}-${iki(dun.getMonth() + 1)}-${iki(dun.getDate())}`;
      const seri = k.son === dunS ? (k.seri || 0) + 1 : 1;
      return { son: tarih, seri, enUzun: Math.max(seri, k.enUzun || 0), toplam: (k.toplam || 0) + 1 };
    }).then(r => {
      if (!r.committed || !profil) return;
      profil.bulmaca = r.snapshot.val();
      anaCiz();
    }).catch(err => console.error('Bulmaca serisi kaydedilemedi', err));
  }

  // ---------- düğmeler ----------
  $('btnGoogle').addEventListener('click', googleIle);
  $('btnEpostaGiris').addEventListener('click', () => { hata('karsilamaHata', ''); A().ekranGoster('giris'); });
  $('btnCevrimdisi').addEventListener('click', () => A().ekranGoster('ana'));
  $('segGiris').addEventListener('click', e => { const b = e.target.closest('button'); if (b) girisModuAyarla(b.dataset.v); });
  $('girisForm').addEventListener('submit', epostaIle);
  $('btnSifreUnuttum').addEventListener('click', sifreSifirla);
  $('btnOdaKur').addEventListener('click', () => A().hazirlikAc('online'));
  $('katilForm').addEventListener('submit', odayaKatil);
  $('btnCikisYap').addEventListener('click', async () => { eslesmeBitir(); odadanCik(); await auth.signOut(); A().ekranGoster('karsilama'); });
  $('btnBeklemeIptal').addEventListener('click', () => { odadanCik(); A().ekranGoster('lobi'); });
  $('btnEslesmeIptal').addEventListener('click', () => { eslesmeBitir(); A().ekranGoster('ana'); });
  $('btnSiralama').addEventListener('click', siralamaAc);
  $('btnRutbe').addEventListener('click', () => { if (hazir) profilAc(); });
  $('btnProfil').addEventListener('click', () => { if (hazir) profilAc(); });
  $('btnProfilSiralama').addEventListener('click', siralamaAc);
  $('btnAdDegis').addEventListener('click', () => {
    $('prfAdSatir').classList.add('gizli');
    $('prfAdForm').classList.remove('gizli');
    $('prfAdGiris').value = benimAdim();
    $('prfAdGiris').focus();
  });
  $('chkOzel').addEventListener('change', e => {
    try { localStorage.setItem('bolge_ozel_kapali', e.target.checked ? '0' : '1'); } catch (er) { /* yok */ }
    ozelTemaUygula();
  });
  $('prfAdForm').addEventListener('submit', e => { e.preventDefault(); adDegistir($('prfAdGiris').value); });
  $('segSiraBoyut').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $('segSiraBoyut').querySelectorAll('button').forEach(x => x.classList.toggle('secili', x === b));
    siraBoyut = +b.dataset.v; siralamaAc();
  });
  $('btnKodKopyala').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('beklemeKod').textContent); $('btnKodKopyala').textContent = 'Kopyalandı'; }
    catch (e) { $('btnKodKopyala').textContent = 'Kopyalanamadı'; }
    setTimeout(() => { $('btnKodKopyala').textContent = 'Kodu kopyala'; }, 1500);
  });

  window.Cevrimici = { bulmacaKaydet, sureBitti, botMaciKaydet, hamleGonder, rovans, odaKur, eslesmeBaslat, anaCiz, odadanCik: () => odadanCik(), rutbe };
  kur();
})();
