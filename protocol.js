const ISTEMCI_SATIR_SINIRI = 8 * 1024;
const SUNUCU_SATIR_SINIRI = 16 * 1024;
const JOIN_BEKLEME_MS = 10_000;
const JOIN_ONAYI = "JOIN_OK";
const JOIN_RED = "JOIN_ERROR|";
const KULLANICI_ADI_HATASI =
  "Kullanıcı adı 1–32 karakter olmalı, harf veya rakamla başlamalı ve yalnızca harf, rakam, nokta, tire ya da alt çizgi içermeli.";

/**
 * girdi, kullanıcıdan veya özel mesajın hedefinden alınan addır.
 * Adın başındaki ve sonundaki boşlukları atar. Geçerliyse NFC biçimini, geçersizse null döndürür.
 * NFC, eşdeğer Unicode gösterimlerini kullanıcı adı karşılaştırması için tek biçime getirir.
 */
function kullaniciAdiniDogrula(girdi) {
  const ad = (girdi ?? "").trim().normalize("NFC");
  const kural = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]{0,31}$/u;
  return kural.test(ad) ? ad : null;
}

/**
 * UTF-8 metin parçalarını alan bir soket veri işleyicisi döndürür.
 * sinir satırın bayt cinsinden üst sınırıdır ve eksik satırın tamponda büyümesini sınırlar.
 * satirGeldi her tam satırı alır. false dönerse satır işleme durur.
 * Bayt sınırı aşılırsa sinirAsildi çağrılır.
 */
function satirOkuyucu(sinir, satirGeldi, sinirAsildi) {
  let tampon = "";
  let tamponBayt = 0;
  let durdu = false;

  return (veri) => {
    if (durdu) return;

    let baslangic = 0;
    while (baslangic < veri.length) {
      const yeniSatir = veri.indexOf("\n", baslangic);
      const parca = veri.slice(baslangic, yeniSatir === -1 ? veri.length : yeniSatir);
      const crVar = (parca || tampon).endsWith("\r");
      tamponBayt += Buffer.byteLength(parca);

      // CRLF bölündüğünde sondaki CR, sonraki parçaya kadar satır sonu olabilir.
      if (tamponBayt - (crVar ? 1 : 0) > sinir) {
        durdu = true;
        tampon = "";
        sinirAsildi();
        return;
      }

      // TCP bir bayt akışıdır. Eksik satırı sonraki veri olayına sakla.
      tampon += parca;
      if (yeniSatir === -1) return;

      const satir = crVar ? tampon.slice(0, -1) : tampon;
      tampon = "";
      tamponBayt = 0;
      if (satirGeldi(satir) === false) {
        durdu = true;
        return;
      }

      // Aynı parçada başka satırlar varsa onları sırayla işle.
      baslangic = yeniSatir + 1;
    }
  };
}

module.exports = {
  ISTEMCI_SATIR_SINIRI,
  SUNUCU_SATIR_SINIRI,
  JOIN_BEKLEME_MS,
  JOIN_ONAYI,
  JOIN_RED,
  KULLANICI_ADI_HATASI,
  kullaniciAdiniDogrula,
  satirOkuyucu,
};
