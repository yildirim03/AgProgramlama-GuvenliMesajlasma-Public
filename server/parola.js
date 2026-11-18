const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { PAROLA_EN_COK_BAYT } = require("../protocol");

const scryptAsync = promisify(scrypt);
const SALT_BAYT = 16;
const OZET_BAYT = 32;
const PAROLA_EN_AZ_KARAKTER = 10;

// scrypt-v1 bu maliyet ayarlarını tanımlar. Ayarlar değişirse yeni biçim sürümü gerekir.
const SCRYPT_V1 = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const HASH_BICIMI = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const YER_TUTUCU_SALT = randomBytes(SALT_BAYT);
const YER_TUTUCU_OZET = Buffer.alloc(OZET_BAYT);

function parolaGirdisiGecerliMi(parola) {
  return typeof parola === "string"
    && parola.length > 0
    && parola.length <= PAROLA_EN_COK_BAYT
    && parola.isWellFormed()
    && Buffer.byteLength(parola, "utf8") <= PAROLA_EN_COK_BAYT;
}

// Parolayı olduğu gibi hashler. Kayıt koşullarına uymayan girdi için null döndürür.
async function parolaHashle(parola) {
  if (!parolaGirdisiGecerliMi(parola) || [...parola].length < PAROLA_EN_AZ_KARAKTER) {
    return null;
  }

  const salt = randomBytes(SALT_BAYT);
  const ozet = await scryptAsync(parola, salt, OZET_BAYT, SCRYPT_V1);
  return `scrypt-v1$${salt.toString("hex")}$${ozet.toString("hex")}`;
}

// Aday parolayı saklanan sürümlü değerle karşılaştırır.
async function parolaDogrula(parola, parolaHashi) {
  if (!parolaGirdisiGecerliMi(parola)) return false;

  const kayit = typeof parolaHashi === "string" ? HASH_BICIMI.exec(parolaHashi) : null;
  // Kayıt yoksa veya bozuksa da scrypt çalışır. Böylece hesaplama süresi benzer kalır.
  const salt = kayit ? Buffer.from(kayit[1], "hex") : YER_TUTUCU_SALT;
  const beklenen = kayit ? Buffer.from(kayit[2], "hex") : YER_TUTUCU_OZET;
  const hesaplanan = await scryptAsync(parola, salt, OZET_BAYT, SCRYPT_V1);
  const eslesiyor = timingSafeEqual(hesaplanan, beklenen);
  return kayit !== null && eslesiyor;
}

module.exports = { parolaHashle, parolaDogrula };
