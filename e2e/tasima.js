const E2E_ONEK = "E2E|";
const E2E_SATIR_SINIRI = 384 * 1024;
const ALICI_SINIRI = 32;
const SAYFA_SINIRI = 20;
const GRUP_SAYFA_SINIRI = 100;

function cerceveYaz(veri) {
  const satir = E2E_ONEK + JSON.stringify(veri);
  if (Buffer.byteLength(satir) > E2E_SATIR_SINIRI) throw new Error("Şifreli çerçeve çok büyük.");
  return satir;
}

function cerceveOku(satir) {
  if (!satir.startsWith(E2E_ONEK)) return null;
  try {
    const veri = JSON.parse(satir.slice(E2E_ONEK.length));
    return Array.isArray(veri) ? veri : null;
  } catch {
    return null;
  }
}

module.exports = { E2E_ONEK, E2E_SATIR_SINIRI, ALICI_SINIRI, SAYFA_SINIRI, GRUP_SAYFA_SINIRI, cerceveYaz, cerceveOku };
