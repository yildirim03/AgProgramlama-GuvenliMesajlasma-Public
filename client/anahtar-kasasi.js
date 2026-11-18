const { createCipheriv, createDecipheriv, createPrivateKey, randomBytes, randomUUID, scrypt, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs/promises");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { promisify } = require("node:util");
const { kimlikOlustur, sha256 } = require("../e2e/kriptografi");
const { yeniParolaGecerliMi, PAROLA_EN_AZ_KARAKTER, PAROLA_EN_COK_BAYT } = require("../protocol");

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

function parolayiDogrula(parola) {
  if (!yeniParolaGecerliMi(parola)) {
    throw new Error(`Anahtar parolası en az ${PAROLA_EN_AZ_KARAKTER} karakter ve en fazla ${PAROLA_EN_COK_BAYT} UTF-8 baytı olmalı.`);
  }
}

// mkdir aynı yerel dosya sistemindeki süreçler arasında atomiktir. Kilit süreye göre düşürülmez.
async function kasayiKilitle(dosya) {
  const kilit = dosya + ".kilit";
  try {
    await fs.mkdir(kilit, { mode: 0o700 });
  } catch (hata) {
    if (hata.code === "EEXIST") throw new Error("Anahtar kasası kilitli. Diğer istemciyi kapat veya README'deki kilit kurtarma adımını izle.");
    throw hata;
  }
  return async () => {
    try {
      await fs.rmdir(kilit);
    } catch (hata) {
      if (hata.code !== "ENOENT") console.warn("Anahtar kasası kilidi kaldırılamadı. README'deki kilit kurtarma adımını izle.");
    }
  };
}

// ad hesabı, dizin yerel kasa profilini belirtir. Kilit, dosya okunmadan önce alınır.
async function kasayiAc(ad, parola, dizin = process.env.CHAT_KEY_DIR || join(homedir(), ".bsm451-mesajlasma")) {
  parolayiDogrula(parola);
  await fs.mkdir(dizin, { recursive: true, mode: 0o700 });
  const gercekDizin = await fs.realpath(dizin);
  const dosya = join(gercekDizin, sha256(ad) + ".kasa");
  const kilidiBirak = await kasayiKilitle(dosya);
  try {
    return await kilitliKasayiAc(ad, parola, gercekDizin, dosya, kilidiBirak);
  } catch (hata) {
    await kilidiBirak();
    throw hata;
  }
}

async function kilitliKasayiAc(ad, parola, dizin, dosya, kilidiBirak) {
  let onceki;
  try {
    if ((await fs.stat(dosya)).size > KASA_LIMITI) throw new Error("Anahtar kasası boyut sınırını aştı.");
    onceki = JSON.parse(await fs.readFile(dosya, "utf8"));
  } catch (hata) {
    if (hata.code !== "ENOENT") throw new Error("Anahtar kasası okunamadı.");
  }
  if (onceki !== undefined && onceki?.v !== 1) throw new Error("Anahtar kasası biçimi geçersiz.");
  let salt = onceki ? kasaAlaniOku(onceki.salt, SALT_BAYT) : randomBytes(SALT_BAYT);
  const nonce = onceki && kasaAlaniOku(onceki.nonce, NONCE_BAYT);
  const etiket = onceki && kasaAlaniOku(onceki.t, ETIKET_BAYT);
  const sifreli = onceki && kasaAlaniOku(onceki.c);
  let key = await scryptAsync(parola, salt, 32, ayarlar);
  const aad = Buffer.from("bsm451-kasa-v1:" + ad);
  let durum;
  let kimlik;
  let bekleyen = Promise.resolve();
  let kapanis;
  let esitlemeGerekli = false;

  async function diziniEsitle() {
    if (!esitlemeGerekli) return;
    if (process.platform !== "win32") {
      const klasor = await fs.open(dizin, "r");
      try { await klasor.sync(); } finally { await klasor.close(); }
    }
    esitlemeGerekli = false;
  }

  // Geçici dosyayı aynı dizinde eşitler ve atomik değiştirir. Sonraki dizin eşitlemesi ayrı bir adımdır.
  async function yaz(yeni, anahtar, yazmaSalt, ilk = false) {
    const nonce = randomBytes(NONCE_BAYT);
    const cipher = createCipheriv("aes-256-gcm", anahtar, nonce, { authTagLength: ETIKET_BAYT });
    cipher.setAAD(aad);
    const sifreli = Buffer.concat([cipher.update(JSON.stringify(yeni), "utf8"), cipher.final()]);
    const veri = JSON.stringify({
      v: 1, salt: yazmaSalt.toString("base64url"), nonce: nonce.toString("base64url"),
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
      esitlemeGerekli = true;
    } finally {
      await fs.rm(gecici, { force: true }).catch(() => console.warn("Geçici şifreli kasa kopyası kaldırılamadı."));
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
      await yaz(durum, key, salt, true);
    }
    // Önceki işlem zorla kapandıysa görünür dosya adını teslimden önce diske eşitle.
    esitlemeGerekli = true;
    await diziniEsitle();
  } catch {
    key.fill(0);
    throw new Error(onceki ? "Anahtar parolası yanlış veya kasa bozuk." : "Anahtar kasası oluşturulamadı.");
  }

  function sirala(islem) {
    if (kapanis) return Promise.reject(new Error("Anahtar kasası kapalı."));
    const sonuc = bekleyen.then(islem);
    bekleyen = sonuc.catch(() => {});
    return sonuc;
  }

  async function parolaEslesiyor(parola) {
    const aday = await scryptAsync(parola, salt, 32, ayarlar);
    try {
      return timingSafeEqual(aday, key);
    } finally {
      aday.fill(0);
    }
  }

  return {
    kimlik,
    oku: () => durum,
    esitle: () => sirala(diziniEsitle),
    // Kasa parolası ağ üzerinden paylaşılmadan aynı parola kullanımı denetlenir.
    parolayaEsitMi(parola) {
      parolayiDogrula(parola);
      return sirala(() => parolaEslesiyor(parola));
    },
    guncelle(islem) {
      return sirala(async () => {
        const yeni = structuredClone(durum);
        islem(yeni);
        await yaz(yeni, key, salt);
        durum = yeni;
        await diziniEsitle();
      });
    },
    // Aynı kasa gövdesini yeni salt ve anahtarla yazar. Dosya değişmeden eski anahtar korunur.
    parolaDegistir(eskiParola, yeniParola) {
      return sirala(async () => {
        parolayiDogrula(eskiParola);
        parolayiDogrula(yeniParola);
        if (!await parolaEslesiyor(eskiParola)) throw new Error("Mevcut kasa parolası yanlış.");
        if (eskiParola === yeniParola) throw new Error("Yeni kasa parolası eskisinden farklı olmalı.");
        const yeniSalt = randomBytes(SALT_BAYT);
        const yeniKey = await scryptAsync(yeniParola, yeniSalt, 32, ayarlar);
        try {
          await yaz(durum, yeniKey, yeniSalt);
        } catch (hata) {
          yeniKey.fill(0);
          throw hata;
        }
        key.fill(0);
        key = yeniKey;
        salt = yeniSalt;
        try {
          await diziniEsitle();
          return { esitlendi: true };
        } catch {
          return { esitlendi: false };
        }
      });
    },
    kapat() {
      kapanis ??= bekleyen.then(async () => {
        key.fill(0);
        await diziniEsitle().catch(() => console.warn("Kasa kapanırken disk eşitlemesi doğrulanamadı."));
        await kilidiBirak();
      });
      return kapanis;
    },
  };
}

module.exports = { kasayiAc };
