const { readFileSync } = require("node:fs");

const YEREL_ADRES = "127.0.0.1";

// CHAT_PORT yalnızca geçerli bir TCP port numarası olmalıdır.
function sohbetPortunuOku() {
  const girdi = process.env.CHAT_PORT ?? "3000";
  const port = Number(girdi);
  if (!/^\d+$/.test(girdi) || port < 1 || port > 65535) {
    throw new Error("CHAT_PORT 1 ile 65535 arasında bir port numarası olmalı.");
  }
  return port;
}

// degisken, dosya yolunu taşıyan ortam değişkenidir. Dosyanın içeriği hata çıktısına yazılmaz.
function tlsDosyasiOku(degisken, varsayilanYol) {
  try {
    return readFileSync(process.env[degisken] ?? varsayilanYol);
  } catch (hata) {
    throw new Error(`${degisken} için TLS dosyası okunamadı (${hata.code ?? "dosya hatası"}).`);
  }
}

module.exports = { YEREL_ADRES, sohbetPortunuOku, tlsDosyasiOku };
