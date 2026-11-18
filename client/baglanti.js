const { createHmac, randomBytes } = require("node:crypto");
const { isIP } = require("node:net");
const tls = require("node:tls");
const { tlsDosyasiOku } = require("../tls/ayar");
const { ISTEMCI_SATIR_SINIRI, PAROLA_EN_COK_BAYT } = require("../protocol");

// DNS için SNI kullanılır. DNS ve IP adresleri sertifikanın ilgili alanından doğrulanır.
function tlsBaglantisiKur({ host, port, ca }, baglandi) {
  return tls.connect({
    host, port,
    servername: isIP(host) ? undefined : host,
    ca: ca ?? tlsDosyasiOku("TLS_CA_FILE", "certs/server-cert.pem"),
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
    checkServerIdentity: (_sunucuAdi, sertifika) => tls.checkServerIdentity(host, sertifika),
  }, baglandi);
}

// JSON, paroladaki ayraçları korur. Ağ satırının boyutu ayrıca ölçülür.
function kimlikSatiriYaz(komut, ad, parola) {
  if (typeof parola !== "string" || !parola || !parola.isWellFormed()
    || Buffer.byteLength(parola) > PAROLA_EN_COK_BAYT) {
    throw new Error(`Parola 1 ile ${PAROLA_EN_COK_BAYT} UTF-8 baytı arasında olmalı.`);
  }
  const satir = `${komut}|${JSON.stringify([ad, parola])}`;
  if (Buffer.byteLength(satir) > ISTEMCI_SATIR_SINIRI) {
    throw new Error("Kimlik isteği satır sınırını aşıyor.");
  }
  return satir + "\n";
}

// Yerel kasa ve hesap parolalarını açık metin saklamadan karşılaştırır.
function parolaKarsilastiriciOlustur() {
  const anahtar = randomBytes(32);
  return {
    iz: (parola) => createHmac("sha256", anahtar).update(parola).digest("hex"),
    kapat: () => anahtar.fill(0),
  };
}

module.exports = { tlsBaglantisiKur, kimlikSatiriYaz, parolaKarsilastiriciOlustur };
