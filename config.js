// Firebase ayarları. Firebase Console > Proje ayarları > Web uygulaması kısmından kopyalanır.
// Bu değerler gizli değildir; güvenliği database.rules.json sağlar.
// firebase boşken "İki telefonda oyna" kapalı kalır, oyunun geri kalanı çalışır.
window.BOLGE_CONFIG = {
  firebase: null,
  kullaniciAlani: 'bolge.app', // kullanıcı adları arka planda ad@bolge.app olarak saklanır
};
