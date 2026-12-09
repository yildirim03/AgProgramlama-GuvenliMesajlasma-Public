const KAYIT_KAPASITESI = 4096;

// Adres veya hesap anahtarı bağlantı boyunca değişmez. Süre dolunca sayaç temizlenir.
function denemeSiniriOlustur({ sinir = 20, sureMs = 60_000 } = {}) {
  const denemeler = new Map();

  function sinirla(anahtar) {
    const simdi = performance.now();
    // Kayıtlar sona erme sırasına göre eklenir; süresi dolanları baştan kaldır.
    for (const [kayitAnahtari, kayit] of denemeler) {
      if (kayit.bitis > simdi) break;
      denemeler.delete(kayitAnahtari);
    }

    let kayit = denemeler.get(anahtar);
    if (!kayit) {
      if (denemeler.size >= KAYIT_KAPASITESI) return false;
      kayit = { bitis: simdi + sureMs, deneme: 0 };
      denemeler.set(anahtar, kayit);
    }
    if (kayit.deneme >= sinir) return false;
    kayit.deneme++;
    return true;
  }

  // Başarılı kimlik doğrulamasında ilgili hesabın hata sayacını sıfırlar.
  sinirla.sifirla = (anahtar) => {
    denemeler.delete(anahtar);
  };

  return sinirla;
}

module.exports = { denemeSiniriOlustur };
