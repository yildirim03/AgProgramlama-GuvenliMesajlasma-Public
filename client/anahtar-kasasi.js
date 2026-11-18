const { createCipheriv, createDecipheriv, createPrivateKey, randomBytes, randomUUID, scrypt } = require("node:crypto");
const fs = require("node:fs/promises");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { promisify } = require("node:util");
const { kimlikOlustur, sha256 } = require("../e2e/kriptografi");

const scryptAsync = promisify(scrypt);
const KASA_LIMITI = 32 * 1024 * 1024;
const SALT_BAYT = 16;
const NONCE_BAYT = 12;
const ETIKET_BAYT = 16;
const ayarlar = { N: 2 ** 16, r: 8, p: 2, maxmem: 96 * 1024 * 1024 };

// Kasanın yazdığı kanonik base64url biçimini ve sabit kriptografik boyutları denetler.
function kasaAlaniOku(deger, boyut) {
  if (typeof deger !== "string" || !deger) throw new Error("Anahtar kasası biçimi geçersiz.");
  const baytlar = Buffer.from(deger, "base64url");
  if ((boyut !== undefined && baytlar.length !== boyut) || baytlar.toString("base64url") !== deger) {
    throw new Error("Anahtar kasası biçimi geçersiz.");
  }
  return baytlar;
}

// Kasa parolası yereldir; sunucu oturumunun parolasından ayrı girilir.
async function kasayiAc(ad, parola, dizin = process.env.CHAT_KEY_DIR || join(homedir(), ".bsm451-mesajlasma")) {
  if (typeof parola !== "string" || !parola.isWellFormed() || [...parola].length < 15
    || Buffer.byteLength(parola) > 1024) throw new Error("Anahtar parolası 15 karakter ile 1024 UTF-8 baytı arasında olmalı.");
  await fs.mkdir(dizin, { recursive: true, mode: 0o700 });
  const dosya = join(dizin, sha256(ad) + ".kasa");
  let onceki;
  try {
    if ((await fs.stat(dosya)).size > KASA_LIMITI) throw new Error("Anahtar kasası boyut sınırını aştı.");
    onceki = JSON.parse(await fs.readFile(dosya, "utf8"));
  } catch (hata) {
    if (hata.code !== "ENOENT") throw new Error("Anahtar kasası okunamadı.");
  }
  if (onceki !== undefined && onceki?.v !== 1) throw new Error("Anahtar kasası biçimi geçersiz.");
  const salt = onceki ? kasaAlaniOku(onceki.salt, SALT_BAYT) : randomBytes(SALT_BAYT);
  const nonce = onceki && kasaAlaniOku(onceki.nonce, NONCE_BAYT);
  const etiket = onceki && kasaAlaniOku(onceki.t, ETIKET_BAYT);
  const sifreli = onceki && kasaAlaniOku(onceki.c);
  const key = await scryptAsync(parola, salt, 32, ayarlar);
  const aad = Buffer.from("bsm451-kasa-v1:" + ad);
  let durum;
  let kimlik;
  let bekleyen = Promise.resolve();

  // Geçici dosyayı diske yazdıktan sonra tek adımda değiştirir.
  async function yaz(yeni, ilk = false) {
    const nonce = randomBytes(NONCE_BAYT);
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: ETIKET_BAYT });
    cipher.setAAD(aad);
    const sifreli = Buffer.concat([cipher.update(JSON.stringify(yeni), "utf8"), cipher.final()]);
    const veri = JSON.stringify({
      v: 1, salt: salt.toString("base64url"), nonce: nonce.toString("base64url"),
      t: cipher.getAuthTag().toString("base64url"), c: sifreli.toString("base64url"),
    });
    if (Buffer.byteLength(veri) > KASA_LIMITI) throw new Error("Anahtar kasası dolu. Yeni kayıt kaydedilemedi.");
    const gecici = dosya + "." + randomUUID() + ".tmp";
    const fd = await fs.open(gecici, "wx", 0o600);
    try {
      try {
        await fd.writeFile(veri);
        await fd.sync();
      } finally {
        await fd.close();
      }
      if (ilk) await fs.link(gecici, dosya);
      else await fs.rename(gecici, dosya);

      if (process.platform !== "win32") {
        const klasor = await fs.open(dizin, "r");
        try { await klasor.sync(); } finally { await klasor.close(); }
      }
    } finally {
      await fs.rm(gecici, { force: true });
    }
  }

  try {
    if (onceki) {
      const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: ETIKET_BAYT });
      decipher.setAAD(aad);
      decipher.setAuthTag(etiket);
      const metin = decipher.update(sifreli);
      try {
        // GCM doğrulaması tamamlanana kadar açılan metni kullanma.
        decipher.final();
        durum = JSON.parse(metin.toString("utf8"));
      } finally {
        metin.fill(0);
      }
      kimlik = {
        imza: createPrivateKey(durum.anahtarlar.imza),
        sifre: createPrivateKey(durum.anahtarlar.sifre),
      };
      if (kimlik.imza.asymmetricKeyType !== "ed25519" || kimlik.sifre.asymmetricKeyType !== "x25519") {
        throw new Error("Geçersiz anahtar kasası.");
      }
    } else {
      kimlik = kimlikOlustur();
      durum = {
        anahtarlar: Object.fromEntries(Object.entries(kimlik).map(([tur, k]) => [tur, k.export({ type: "pkcs8", format: "pem" })])),
        guven: [], gelen: [], giden: [],
      };
      await yaz(durum, true);
    }
  } catch {
    key.fill(0);
    throw new Error(onceki ? "Anahtar parolası yanlış veya kasa bozuk." : "Anahtar kasası oluşturulamadı.");
  }

  return {
    kimlik,
    oku: () => durum,
    guncelle(islem) {
      const sonuc = bekleyen.then(async () => {
        const yeni = structuredClone(durum);
        islem(yeni);
        await yaz(yeni);
        durum = yeni;
      });
      bekleyen = sonuc.catch(() => {});
      return sonuc;
    },
    async kapat() {
      await bekleyen;
      key.fill(0);
    },
  };
}

module.exports = { kasayiAc };
