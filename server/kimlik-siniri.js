const KAYIT_KAPASITESI = 4096;

// Adres veya hesap anahtarı bağlantı boyunca değişmez. Süre dolunca sayaç temizlenir.
function denemeSiniriOlustur({ sinir = 20, sureMs = 60_000 } = {}) {
  const denemeler = new Map();

  return (anahtar) => {
    const simdi = performance.now();
    // Kayıtlar sona erme sırasına göre eklenir; süresi dolanları baştan kaldır.
    for (const [anahtar, kayit] of denemeler) {
      if (kayit.bitis > simdi) break;
      denemeler.delete(anahtar);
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
  };
}

module.exports = { denemeSiniriOlustur };
