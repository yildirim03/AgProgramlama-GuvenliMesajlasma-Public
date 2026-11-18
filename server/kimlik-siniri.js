const ADRES_DENEME_SINIRI = 20;
const ADRES_SURESI_MS = 60_000;
const ADRES_KAPASITESI = 4096;

// Yeniden bağlantı açmak adresin deneme sayısını sıfırlamaz.
function adresSiniriOlustur() {
  const adresler = new Map();

  return (adres) => {
    const simdi = performance.now();
    // Kayıtlar sona erme sırasına göre eklenir; süresi dolanları baştan kaldır.
    for (const [ip, kayit] of adresler) {
      if (kayit.bitis > simdi) break;
      adresler.delete(ip);
    }

    let kayit = adresler.get(adres);
    if (!kayit) {
      if (adresler.size >= ADRES_KAPASITESI) return false;
      kayit = { bitis: simdi + ADRES_SURESI_MS, deneme: 0 };
      adresler.set(adres, kayit);
    }
    if (kayit.deneme >= ADRES_DENEME_SINIRI) return false;
    kayit.deneme++;
    return true;
  };
}

module.exports = { adresSiniriOlustur };
