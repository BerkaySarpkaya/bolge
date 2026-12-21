// Çevrimiçi mod: Firebase girişi (e-posta + şifre), oda kur / katıl, eşzamanlı hamle.
// Firebase ayarı config.js'te (window.BOLGE_CONFIG). Ayar yoksa ya da SDK yüklenemezse
// "İki telefonda oyna" düğmesi kapalı kalır, oyunun geri kalanı çalışır.
//
// Veri düzeni (Realtime Database):
//   profiller/{uid}: { ad, adAnahtar, olusturma, sonMac,
//                      istatistik: {oyun, galibiyet, maglubiyet, beraberlik},
//                      gecmis: { {macId}: {rakip, sonuc, benim, rakipPuan, tarih} } }
//   maclar/{macId}: biten maçın kalıcı kaydı (bir kez yazılır, değiştirilemez)
//   odalar/{KOD}: { kurucu, olusturma, tohum, ayar, durum,
//                   oyuncular: { 0: {uid, ad, bagli}, 1: {uid, ad, bagli} },
//                   hamleler: { 0: {x, y, o}, 1: {...} } }
// Hamle n'yi oyuncu (n % 2) yapar; istemciler hamle listesini motorla doğrular.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const CFG = window.BOLGE_CONFIG || {};
  const A = () => window.Arayuz;

  let auth = null, db = null, kullanici = null, profil = null;
  let odaKod = null, odaRef = null, odaDinleyici = null, bagliRef = null;
  let sonOda = null;

  const hazir = !!(CFG.firebase && CFG.firebase.apiKey && window.firebase && firebase.initializeApp);

  // ---------- yardımcılar ----------
  function adAnahtari(ham) {
    return String(ham || '').trim().toLocaleLowerCase('tr')
      .replaceAll('ı', 'i').replaceAll('ş', 's').replaceAll('ğ', 'g')
      .replaceAll('ü', 'u').replaceAll('ö', 'o').replaceAll('ç', 'c')
      .replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  }
  const HARFLER = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // karışan harfler yok (I, L, O, 0, 1)
  function kodUret() { let k = ''; for (let i = 0; i < 4; i++) k += HARFLER[Math.floor(Math.random() * HARFLER.length)]; return k; }
  function hata(id, metin) { const e = $(id); e.textContent = metin || ''; e.classList.toggle('gizli', !metin); }

  function firebaseHatasi(e) {
    const k = e && e.code;
    if (k === 'auth/email-already-in-use') return 'Bu e-postayla zaten hesap var. "Giriş" sekmesinden gir.';
    if (k === 'auth/invalid-email') return 'E-posta adresi geçerli görünmüyor.';
    if (k === 'auth/missing-email') return 'Önce e-posta adresini yaz.';
    if (k === 'auth/invalid-credential' || k === 'auth/wrong-password' || k === 'auth/user-not-found' || k === 'auth/invalid-login-credentials') return 'E-posta ya da şifre yanlış.';
    if (k === 'auth/weak-password') return 'Şifre en az 6 karakter olmalı.';
    if (k === 'auth/network-request-failed') return 'İnternet bağlantısı yok gibi görünüyor.';
    if (k === 'auth/too-many-requests') return 'Çok fazla deneme oldu, biraz sonra tekrar dene.';
    if (k === 'PERMISSION_DENIED' || /permission/i.test(e && e.message)) return 'Sunucu izin vermedi.';
    return 'Bir şeyler ters gitti: ' + ((e && (e.code || e.message)) || 'bilinmeyen hata');
  }

  // ---------- kurulum ----------
  function kur() {
    const btn = $('btnOnline');
    if (!hazir) {
      btn.disabled = true;
      btn.textContent = 'İki telefonda oyna · kurulum bekleniyor';
      return;
    }
    btn.disabled = false;
    btn.textContent = 'İki telefonda oyna';
    firebase.initializeApp(CFG.firebase);
    auth = firebase.auth();
    db = firebase.database();
    if (CFG.emulator) { // yalnızca yerel testte
      auth.useEmulator(CFG.emulator.auth);
      db.useEmulator(CFG.emulator.dbHost, CFG.emulator.dbPort);
    }
    auth.onAuthStateChanged(async u => {
      kullanici = u;
      profil = null;
      if (u) {
        try { profil = (await db.ref('profiller/' + u.uid).get()).val(); } catch (e) { /* yok */ }
      }
      lobiCiz();
    });
    btn.addEventListener('click', () => { lobiCiz(); A().ekranGoster(kullanici ? 'lobi' : 'giris'); });
  }

  // ---------- giriş / kayıt ----------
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
  async function girisYap(e) {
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
      await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      if (girisModu === 'kayit') {
        const c = await auth.createUserWithEmailAndPassword(eposta, sifre);
        await c.user.updateProfile({ displayName: ham });
        profil = { ad: ham, adAnahtar: anahtarUret(ham), olusturma: firebase.database.ServerValue.TIMESTAMP };
        await db.ref('profiller/' + c.user.uid).set(profil);
      } else {
        await auth.signInWithEmailAndPassword(eposta, sifre);
      }
      $('girisSifre').value = '';
      A().ekranGoster('lobi');
    } catch (err) {
      hata('girisHata', firebaseHatasi(err));
    } finally {
      $('btnGirisYap').disabled = false;
    }
  }
  // Profil kaydındaki arama anahtarı (3-20 karakter)
  function anahtarUret(ad) { return (adAnahtari(ad) + '___').slice(0, 20); }
  function bilgi(metin) { const e = $('girisBilgi'); e.textContent = metin || ''; e.classList.toggle('gizli', !metin); }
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

  function lobiCiz() {
    if (!kullanici) return;
    $('lobiAd').textContent = benimAdim();
    const ist = (profil && profil.istatistik) || { oyun: 0, galibiyet: 0, maglubiyet: 0, beraberlik: 0 };
    $('istOyun').textContent = ist.oyun || 0;
    $('istG').textContent = ist.galibiyet || 0;
    $('istM').textContent = ist.maglubiyet || 0;
    $('istB').textContent = ist.beraberlik || 0;
    const liste = $('gecmisListe');
    liste.textContent = '';
    const g = (profil && profil.gecmis) || {};
    const kayitlar = Object.values(g).sort((a, b) => b.tarih - a.tarih).slice(0, 8);
    $('gecmisKutu').classList.toggle('gizli', !kayitlar.length);
    const ETIKET = { galibiyet: 'Kazandın', maglubiyet: 'Kaybettin', beraberlik: 'Berabere' };
    for (const k of kayitlar) {
      const li = document.createElement('li');
      li.className = k.sonuc;
      const sol = document.createElement('span');
      sol.textContent = `${ETIKET[k.sonuc] || ''} · ${k.rakip}`;
      const sag = document.createElement('span');
      sag.className = 'skor-kucuk';
      sag.textContent = `${k.benim} – ${k.rakipPuan}`;
      li.append(sol, sag);
      liste.appendChild(li);
    }
    hata('lobiHata', '');
  }

  // ---------- oda ----------
  async function odaKur() {
    hata('lobiHata', '');
    $('btnOdaKur').disabled = true;
    try {
      const ayar = A().secimleriAl();
      for (let deneme = 0; deneme < 8; deneme++) {
        const kod = kodUret();
        const ref = db.ref('odalar/' + kod);
        const oda = {
          kurucu: kullanici.uid,
          olusturma: firebase.database.ServerValue.TIMESTAMP,
          tohum: (Math.random() * 2 ** 31) | 0,
          ayar,
          durum: 'bekliyor',
          oyuncular: { 0: { uid: kullanici.uid, ad: benimAdim(), bagli: true } },
        };
        // Kod boşsa yaz (aynı kodlu açık oda varsa başka kod dene)
        const sonuc = await ref.transaction(mevcut => mevcut === null ? oda : undefined);
        if (sonuc.committed) { await odayaBaglan(kod); return; }
      }
      hata('lobiHata', 'Oda kodu üretilemedi, tekrar dene.');
    } catch (err) {
      hata('lobiHata', firebaseHatasi(err));
    } finally {
      $('btnOdaKur').disabled = false;
    }
  }

  async function odayaKatil(e) {
    e.preventDefault();
    hata('lobiHata', '');
    const kod = $('katilKod').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(kod)) return hata('lobiHata', 'Oda kodu 4 karakter olmalı.');
    try {
      const snap = await db.ref('odalar/' + kod).get();
      const oda = snap.val();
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
    A().ekranGoster('bekleme');
    odaDinleyici = odaRef.on('value', s => odaGuncellendi(s.val()), err => {
      hata('lobiHata', firebaseHatasi(err));
      A().ekranGoster('lobi');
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

  function odaGuncellendi(oda) {
    if (!oda) { // oda silindi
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
    if (!(oy[0] && oy[1])) {
      A().ekranGoster('bekleme');
      return;
    }
    // Kurucu, iki kişi tamamlanınca durumu "oynaniyor" yapar
    if (oda.durum === 'bekliyor' && oda.kurucu === kullanici.uid) odaRef.child('durum').set('oynaniyor');

    const hamleler = [];
    const ham = oda.hamleler || {};
    for (let i = 0; ham[i]; i++) hamleler.push({ x: ham[i].x, y: ham[i].y });
    const rakip = oy[1 - ben];
    const not = rakip && rakip.bagli === false ? `${rakip.ad} bağlantıyı kaybetti · dönmesi bekleniyor` : '';
    A().onlineGuncelle({ tohum: oda.tohum, ayar: oda.ayar || {}, hamleler, adlar: [oy[0].ad, oy[1].ad] }, ben, not);
    arsivKontrol(oda, hamleler, ben);
  }

  // ---------- arşiv ----------
  const arsivlenen = new Set();
  function arsivKontrol(oda, hamleler, ben) {
    const M = window.Motor;
    const ayar = oda.ayar || {};
    const d = M.yeniOyun(oda.tohum, ayar);
    for (const h of hamleler) if (!M.hamleYap(d, h.x, h.y)) return; // geçersiz liste: kaydetme
    if (!d.bitti) return;
    const macId = `${odaKod}_${oda.tohum}`;
    if (arsivlenen.has(macId)) return;
    arsivlenen.add(macId);
    const p = M.puanla(d, ayar);
    const oy = oda.oyuncular;
    const TS = firebase.database.ServerValue.TIMESTAMP;
    // 1) Maçın kendisi: iki oyuncudan ilk yazan kaydeder, ikincisi reddedilir (bir kez yazılır)
    db.ref('maclar/' + macId).set({
      oda: odaKod, tohum: oda.tohum, ayar,
      oyuncular: { 0: { uid: oy[0].uid, ad: oy[0].ad }, 1: { uid: oy[1].uid, ad: oy[1].ad } },
      hamleler: hamleler.map(h => ({ x: h.x, y: h.y })),
      puan: { 0: p.toplam[0], 1: p.toplam[1] },
      kazanan: p.kazanan,
      bitis: TS,
    }).catch(() => { /* öteki oyuncu zaten yazdı */ });
    // 2) Kendi istatistiğim ve geçmişim: aynı maç iki kez sayılmasın
    const sonuc = p.kazanan === -1 ? 'beraberlik' : p.kazanan === ben ? 'galibiyet' : 'maglubiyet';
    db.ref('profiller/' + kullanici.uid).transaction(pr => {
      pr = pr || { ad: benimAdim(), adAnahtar: anahtarUret(benimAdim()) };
      if (pr.sonMac === macId || (pr.gecmis && pr.gecmis[macId])) return; // zaten sayıldı
      const ist = pr.istatistik || { oyun: 0, galibiyet: 0, maglubiyet: 0, beraberlik: 0 };
      ist.oyun = (ist.oyun || 0) + 1;
      ist[sonuc] = (ist[sonuc] || 0) + 1;
      pr.istatistik = ist;
      pr.sonMac = macId;
      pr.gecmis = pr.gecmis || {};
      pr.gecmis[macId] = { rakip: oy[1 - ben].ad, sonuc, benim: p.toplam[ben], rakipPuan: p.toplam[1 - ben], tarih: Date.now() };
      // Geçmişte en çok 30 maç tut
      const anahtarlar = Object.keys(pr.gecmis).sort((a, b) => pr.gecmis[a].tarih - pr.gecmis[b].tarih);
      while (anahtarlar.length > 30) delete pr.gecmis[anahtarlar.shift()];
      return pr;
    }).then(r => { if (r.committed) { profil = r.snapshot.val(); lobiCiz(); } })
      .catch(err => console.error('İstatistik kaydedilemedi', err));
  }

  function hamleGonder(n, x, y, o) {
    if (!odaRef) return;
    odaRef.child('hamleler/' + n).set({ x, y, o }).catch(err => {
      // Sunucu reddettiyse ekranı sunucudaki duruma geri döndür
      if (sonOda) odaGuncellendi(sonOda);
      console.error(err);
    });
  }

  // Rövanş: kurucu yeni tahta açar, renkler yer değiştirir (diğer oyuncu başlar)
  async function rovans() {
    if (!odaRef || !sonOda) return;
    if (sonOda.kurucu !== kullanici.uid) {
      A().onlineGuncelle(odaVerisi(sonOda), benimIndeksim(sonOda), 'Rövanşı odayı kuran başlatır');
      return;
    }
    const oy = sonOda.oyuncular;
    await odaRef.update({
      tohum: (Math.random() * 2 ** 31) | 0,
      hamleler: null,
      oyuncular: { 0: oy[1], 1: oy[0] },
      durum: 'oynaniyor',
    });
  }
  function odaVerisi(oda) {
    const ham = oda.hamleler || {}, hamleler = [];
    for (let i = 0; ham[i]; i++) hamleler.push({ x: ham[i].x, y: ham[i].y });
    return { tohum: oda.tohum, ayar: oda.ayar || {}, hamleler, adlar: [oda.oyuncular[0].ad, oda.oyuncular[1].ad] };
  }

  function odadanCik(sessiz) {
    if (odaRef && odaDinleyici) odaRef.off('value', odaDinleyici);
    if (bagliRef) { bagliRef.onDisconnect().cancel(); bagliRef.set(false).catch(() => {}); }
    // Kurucu, rakip hiç gelmeden çıkarsa odayı sil
    if (!sessiz && odaRef && sonOda && sonOda.kurucu === kullanici.uid && !(sonOda.oyuncular && sonOda.oyuncular[1])) odaRef.remove().catch(() => {});
    odaRef = null; odaDinleyici = null; bagliRef = null; odaKod = null; sonOda = null;
  }

  // ---------- düğmeler ----------
  if (document.getElementById('giris')) {
    $('segGiris').addEventListener('click', e => { const b = e.target.closest('button'); if (b) girisModuAyarla(b.dataset.v); });
    $('girisForm').addEventListener('submit', girisYap);
    $('btnSifreUnuttum').addEventListener('click', sifreSifirla);
    $('btnOdaKur').addEventListener('click', odaKur);
    $('katilForm').addEventListener('submit', odayaKatil);
    $('btnCikisYap').addEventListener('click', async () => { odadanCik(); await auth.signOut(); A().ekranGoster('menu'); });
    $('btnBeklemeIptal').addEventListener('click', () => { odadanCik(); A().ekranGoster('lobi'); });
    $('btnKodKopyala').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('beklemeKod').textContent); $('btnKodKopyala').textContent = 'Kopyalandı'; }
      catch (e) { $('btnKodKopyala').textContent = 'Kopyalanamadı'; }
      setTimeout(() => { $('btnKodKopyala').textContent = 'Kodu kopyala'; }, 1500);
    });
  }

  window.Cevrimici = { hamleGonder, rovans, odadanCik: () => odadanCik() };
  kur();
})();
