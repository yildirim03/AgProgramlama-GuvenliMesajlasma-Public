const { mkdirSync } = require("node:fs");
const { appendFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");

/**
 * Yapılandırılmış denetim ve hata loglayıcısı oluşturur.
 * dizin belirtilirse olayları audit.log ve error.log dosyalarına ekler.
 * Parola, özel anahtar veya mesaj içeriği log kayıtlarına geçirilmez.
 */
function loglayiciOlustur({ dizin, konsol = true } = {}) {
  const hedefDizin = dizin ? resolve(dizin) : null;
  if (hedefDizin) mkdirSync(hedefDizin, { recursive: true, mode: 0o700 });

  let kuyruk = Promise.resolve();
  let kapali = false;

  function yaz(seviye, olay, ayrinti = {}) {
    const kayit = { zaman: new Date().toISOString(), seviye, olay, ...ayrinti };
    const satir = JSON.stringify(kayit);
    if (konsol) {
      if (seviye === "error") console.error(satir);
      else console.log(satir);
    }
    if (!hedefDizin || kapali) return;
    const dosya = join(hedefDizin, seviye === "error" ? "error.log" : "audit.log");
    kuyruk = kuyruk.then(() => appendFile(dosya, satir + "\n", { mode: 0o600 })).catch(() => {});
  }

  return {
    bilgi: (olay, ayrinti) => yaz("info", olay, ayrinti),
    hata: (olay, ayrinti) => yaz("error", olay, ayrinti),
    async kapat() {
      kapali = true;
      await kuyruk;
    },
  };
}

module.exports = { loglayiciOlustur };
